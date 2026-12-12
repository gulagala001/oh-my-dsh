import { handleContextApi } from '../src/context/api.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Session } from '@deepseek-ai/dsh-session';
import { ContextPipeline } from '../src/context/pipeline.mjs';
import { ContextStore } from '../src/context/store.mjs';
import { createHostAdapter } from '../src/context/host.mjs';
import { BillionContext } from '../src/context/bc.mjs';
import { user, exchange } from './context-fixture.mjs';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'context-controls-'));
  const session = Session.create('controls'), agent = { session, status: 'running' };
  const hub = { store: { dir: directory }, agents: new Map([[session.id, agent]]),
    scope: () => ({ mode: 'session', project: session.id }),
    config: () => ({ contextEnabled: false, stateHintsEnabled: true }),
    ctx: { sessions: { async flush() { return true; } } }, action() {}, event() {} };
  const p = hub.context = new ContextPipeline(hub, createHostAdapter(hub));
  const state = p.state(session);
  state.migrationVersion = 1; p.store.save(state);
  p.start = () => {}; p.publishMemory = () => {};
  t.after(async () => { await p.dispose(); await rm(directory, { recursive: true, force: true }); });
  return { p, state, session, agent, hub, recover: () => new ContextStore(directory).peek(session.id) };
}

test('a rejected mode change leaves the running work and saved mode intact', async t => {
  const { p, session, state, recover } = await fixture(t);
  const controller = new AbortController(); p.controllers.set(session.id + ':prepare', controller);
  const before = structuredClone(state), write = p.store.write.bind(p.store), failure = Error('disk unavailable');
  p.store.write = () => { throw failure; };
  assert.throws(() => p.setMode(session, 'adaptive'), error => error === failure);
  p.store.write = write;
  assert.equal(controller.signal.aborted, false);
  assert.deepEqual(state, before); assert.deepEqual(recover(), JSON.parse(JSON.stringify(before)));
});

test('a rejected enqueue cannot execute later from unsaved memory', async t => {
  const { p, session, state, recover } = await fixture(t);
  const write = p.store.write.bind(p.store); p.store.write = () => { throw Error('disk unavailable'); };
  assert.throws(() => p.queueManual(session, { operation: 'full' }), /disk unavailable/);
  p.store.write = write;
  assert.deepEqual(state.manualQueue, []); assert.deepEqual(recover().manualQueue, []);
});

test('failed queue acknowledgement neither consumes the next request nor reports success', async t => {
  const { p, session, agent, state, recover } = await fixture(t);
  p.queueManual(session, { operation: 'full' }); p.queueManual(session, { operation: 'processed' });
  const before = structuredClone(state.manualQueue), write = p.store.write.bind(p.store);
  p.runManual = async () => ({ source: 'compact-f' });
  let failed = false;
  p.store.write = (path, next) => {
    if (!failed && next.manualQueue.length === 1) { failed = true; throw Error('acknowledgement failed'); }
    return write(path, next);
  };
  await assert.rejects(p.preStep(agent), /acknowledgement failed/);
  assert.deepEqual(state.manualQueue, before); assert.deepEqual(recover().manualQueue, before);
});

test('cancelling the request boundary retains queued work for the next request', async t => {
  const { p, session, agent, state, recover } = await fixture(t), abort = new AbortController();
  p.queueManual(session, { operation: 'full' });
  p.runManual = async () => { abort.abort(Error('user stopped')); throw abort.signal.reason; };
  await assert.rejects(p.preStep(agent, abort.signal), /user stopped/);
  assert.equal(state.manualQueue.length, 1); assert.equal(recover().manualQueue.length, 1);
});

test('failed backend persistence cannot activate BC in memory', async t => {
  const { p, session, hub, recover } = await fixture(t);
  hub.bc = new BillionContext(hub); hub.bc.connect = async () => 'http://localhost:1';
  const write = p.store.write.bind(p.store);
  p.store.write = (path, next) => { if (next.contextBackend === 'bc') throw Error('backend save failed'); return write(path, next); };
  await assert.rejects(hub.bc.choose(session, 'bc'), /backend save failed/);
  p.store.write = write;
  assert.equal(hub.bc.backend(session), 'omd');
  assert.notEqual(recover().contextBackend, 'bc');
});

test('cold transaction recovery completes the matching request once and retains work queued during the call', async t => {
  const { p, session, agent, hub, recover } = await fixture(t);
  user(session, 'Keep my original requirement.'); exchange(session, 'Measured source material. '.repeat(500));
  const originalEvents = structuredClone(session.snapshotEvents());
  p.queueManual(session, { operation: 'full' });
  let calls = 0, failed = false;
  hub.call = async () => {
    calls++; p.queueManual(session, { operation: 'processed' });
    return { blocks: [{ type: 'tool-call', id: 'summary', name: 'compact_conversation', arguments: { summary: 'Source material was measured; originals remain available.' } }] };
  };
  const write = p.store.write.bind(p.store);
  p.store.write = (path, next) => {
    if (!failed && next.lastReplacement?.source === 'compact-f' && !next.transaction) {
      failed = true; throw Error('final commit failed');
    }
    return write(path, next);
  };
  await assert.rejects(p.preStep(agent), /final commit failed/);
  assert.equal(calls, 1); assert.equal(recover().manualQueue.length, 2); assert.ok(recover().transaction);
  const eventCount = session.snapshotEvents().length;
  p.store = new ContextStore(hub.store.dir);
  await p.preStep(agent);
  const restored = recover();
  assert.equal(calls, 1, 'Recovery must not request another model summary');
  assert.equal(session.snapshotEvents().length, eventCount, 'Recovery must not append a duplicate replacement');
  assert.deepEqual(session.snapshotEvents().slice(0, originalEvents.length), originalEvents);
  assert.deepEqual(restored.manualQueue, [{ operation: 'processed' }]);
  assert.equal(restored.transaction, null); assert.equal(restored.failures.compactFull, undefined);
});

test('a disposed request owner cannot acknowledge queued work or resurrect its state', async t => {
  const { p, session, agent, recover } = await fixture(t);
  p.queueManual(session, { operation: 'full' });
  const started = Promise.withResolvers(), finish = Promise.withResolvers();
  p.runManual = async () => { started.resolve(); await finish.promise; throw Error('owner stopped'); };
  const running = p.preStep(agent); await started.promise;
  await p.dispose(session.id); finish.resolve();
  await assert.rejects(running, /owner stopped/);
  assert.equal(recover().manualQueue.length, 1); assert.equal(p.agents.has(session.id), false); assert.equal(p.store.cache.has(session.id), false);
});

test('disposal during backend handoff cannot recreate the released session cache', async t => {
  const { p, session, agent, hub } = await fixture(t);
  const started = Promise.withResolvers(), finish = Promise.withResolvers();
  hub.bc = { active: () => false, async applyChoice() { started.resolve(); await finish.promise; } };
  const running = p.preStep(agent); await started.promise;
  await p.dispose(session.id); finish.resolve();
  await assert.rejects(running, /上下文已释放/);
  assert.equal(p.agents.has(session.id), false); assert.equal(p.store.cache.has(session.id), false);
});

test('panel force checks explicitly reject busy prepare and coordinate instead of reporting admission', async t => {
  const {handleContextApi}=await import('../src/context/api.mjs'), {hub,agent,p}=await fixture(t);
  for(const kind of ['prepare','coordinate']) {
    const key=agent.session.id+':'+kind; p.jobs.set(key,Promise.resolve());let result;
    await handleContextApi({hub,ctx:hub.ctx,req:{method:'POST'},res:{},url:new URL('http://localhost/oh-my-dsh/api/context/'+kind),agent,session:agent.session,send:(_,code,data)=>{result={code,data};}});
    assert.equal(result.code,409);assert.equal(result.data.queued,false);p.jobs.delete(key);
  }
});

test('frequency is session-local, durable, reversible and does not interrupt ongoing work', async t => {
  const { p, state, session, recover, hub } = await fixture(t);
  const other = Session.create('other');
  const controller = new AbortController();
  p.controllers.set(session.id + ':prepare', controller);
  p.adapter.measureContext = () => ({ totalTokens: 425000 });
  const original = p.config();
  assert.equal(original.frequencyTargetK, 400);
  assert.equal(p.autoCompact.threshold(session), 550000);
  p.setFrequency(session, 500);
  assert.equal(recover().frequencyTargetK, 500);
  assert.equal(p.autoCompact.threshold(session), 650000);
  assert.equal(p.autoCompact.threshold(other), 550000);
  assert.ok(p.cadence(session, state).coordinatorEvery > original.coordinatorEvery);
  assert.equal(controller.signal.aborted, false);
  assert.equal(state.pending ?? null, null);
  for (const value of [199, 601, 424.5, '500', undefined, NaN]) assert.throws(() => p.setFrequency(session, value));
  assert.throws(() => p.setFrequency({ header: { origin: 'subagent' } }, 400), /主会话/);
  const write = p.store.write;
  p.store.write = () => { throw Error('disk unavailable'); };
  assert.throws(() => p.setFrequency(session, null), /disk unavailable/);
  p.store.write = write;
  assert.equal(state.frequencyTargetK, 500);
  hub.config = () => ({ frequencyTargetK: 317, autoCompactThreshold: 400000 });
  assert.equal(p.autoCompact.threshold(other), 467000);
  assert.equal(p.autoCompact.threshold(session), 650000);
  p.setFrequency(session, null);
  assert.equal(recover().frequencyTargetK, null);
  assert.equal(p.autoCompact.threshold(session), 467000);
  p.adapter.safetyThreshold = () => 123456;
  assert.equal(p.autoCompact.threshold(session), 123456);
});

test('soft targets control only check intervals, with bounded feedback and meter fallback', async t => {
  const { p, state, session } = await fixture(t);
  const base = p.config();
  for (const target of [200, 321, 400, 600]) {
    p.setFrequency(session, target);
    let prior = Infinity;
    for (let k = 0; k <= 1050; k += 5) {
      p.adapter.measureContext = () => ({ totalTokens: k * 1000 });
      const cfg = p.cadence(session, state);
      const { digestEvery, coordinatorEvery, coordinatorMinGapMs } = cfg;
      assert.deepEqual(cfg, { ...base, digestEvery, coordinatorEvery, coordinatorMinGapMs });
      assert.ok(coordinatorMinGapMs <= prior);
      assert.ok(coordinatorMinGapMs >= 30000 && coordinatorMinGapMs <= 120000);
      if (k >= target && k <= target + 50) assert.deepEqual(cfg, base);
      prior = coordinatorMinGapMs;
    }
  }
  const fast = p.cadence(session, state);
  assert.ok(fast.digestEvery < base.digestEvery && fast.coordinatorEvery < base.coordinatorEvery);
  state.lastReplacement = { inputTokens: 20000, outputTokens: 19600 };
  state.steps = state.lastReplacementStep = 100;
  assert.ok(p.cadence(session, state).digestEvery > fast.digestEvery);
  state.steps += 30;
  assert.deepEqual(p.cadence(session, state), fast);
  p.adapter.measureContext = () => { throw Error('not ready'); };
  assert.deepEqual(p.cadence(session, state), base);
});

test('Auto Compact is opt-in and follows the effective band, not the soft upper edge', async t => {
  const { p, agent, session, state, hub } = await fixture(t);
  p.agents.set(session.id, agent);
  let totalTokens = 900000;
  p.adapter.measureContext = () => ({ totalTokens });
  await p.autoCompact.check(agent);
  assert.equal(state.autoCompact?.lastAt, undefined);
  hub.config = () => ({ contextEnabled: false, autoCompactEnabled: true });
  p.setFrequency(session, 503);
  totalTokens = 652999;
  await p.autoCompact.check(agent);
  assert.equal(state.autoCompact?.lastAt, undefined);
  totalTokens++;
  await p.autoCompact.check(agent);
  assert.equal(state.autoCompact.threshold, 653000);
  assert.deepEqual(state.records, []);
  assert.equal(session.surface.nodes.length, 0);
});

test('a cold session override rechecks existence and delegation after reading the request', async t => {
  const { hub, p } = await fixture(t);
  const id = 'cold';
  const post = async current => {
    let code;
    await handleContextApi({ hub, id, url: new URL('http://localhost/context/frequency'), req: { method: 'POST' },
      inspection: { meta: { id } }, readBody: async () => ({ targetK: 544 }),
      refreshSession: async () => current, send: (_, status) => { code = status; } });
    return code;
  };
  assert.equal(await post({ found: false }), 404);
  assert.equal(await post({ inspection: { meta: { id: 'other' } } }), 404);
  await assert.rejects(post({ inspection: { meta: { id, delegationDepth: 1 } } }), /主会话/);
  assert.ok(!p.store.peek(id));
  assert.equal(await post({ inspection: { meta: { id } } }), 200);
  assert.equal(p.store.peek(id).frequencyTargetK, 544);
  assert.ok(!p.agents.has(id));
});

test('a burst can wake an existing summary without forcing review, replacing text or producing a new segment', async t => {
  const { p, hub, session, state, agent } = await fixture(t);
  const { newRecord } = await import('../src/context/core.mjs');
  hub.config = () => ({ contextEnabled: true, coordinatorMinGapMs: 0 });
  p.agents.set(session.id, agent);
  user(session, 'Keep the source.');
  const original = exchange(session);
  const before = structuredClone(session.snapshotEvents());
  state.records.push(newRecord(session, original, { summary: 'Observation.', documents: [] }, state.binding, { state }));
  state.review.newRecords = 1;
  const calls = [];
  hub.call = async (_agent, kind) => {
    calls.push(kind);
    return { blocks: [{ type: 'tool-call', name: 'submit_context_choices', arguments: { choices: [] } }] };
  };
  const sample = inputTokens => {
    p.adapter.measureContext = () => ({ totalTokens: inputTokens });
    p.mainSucceeded(session, { provider: 'local', model: 'one' }, { inputTokens, cacheReadTokens: 0, cacheWriteTokens: 0 });
  };
  sample(380000);
  assert.equal(p.reviewTimers.size, 0);
  sample(430000);
  assert.equal(p.reviewTimers.get(session.id + ':coordinate')?.force, false);
  assert.deepEqual(calls, []);
  await p.coordinate(agent);
  assert.deepEqual(calls, ['coordinate']);
  assert.equal(p.feedback.read(session, state).kept, true);
  assert.equal(state.records.length, 1);
  assert.deepEqual(session.snapshotEvents(), before);
});

test('cold overview reads use the optional session data service, not a non-injected property', async () => {
  const session = Session.create('cold-read'), queries = [];
  const ctx = { sessions: {}, get(key) { queries.push(key); }, get sessionData() { throw Error('without inject'); } };
  let receipt;
  await handleContextApi({ hub: { context: { view: replay => replay.id } }, ctx, id: session.id,
    req: { method: 'GET' }, url: new URL('http://localhost/oh-my-dsh/api/context'),
    inspection: { meta: session.header, events: session.snapshotEvents(), inheritedEventCount: 0 },
    send: (_, status, value) => { receipt = { status, value }; } });
  assert.deepEqual(queries, ['sessionData']);
  assert.deepEqual(receipt, { status: 200, value: session.id });
});
