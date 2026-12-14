import { measureRequest } from '../src/metering/estimate.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Session } from '@deepseek-ai/dsh-session';
import { markAgentLoopRequest, isAgentLoopRequest } from '@deepseek-ai/dsh-llm';
import { ContextPipeline, contextConfig } from '../src/context/pipeline.mjs';
import { createHostAdapter } from '../src/context/host.mjs';
import { installAdaptiveCapture } from '../src/context/adaptive.mjs';
import { Hub } from '../src/hub.mjs';
import { user, system, exchange } from './context-fixture.mjs';

async function fixture(t, overrides = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'omd-memory-cache-'));
  const cfg = contextConfig({ memoryCacheEnabled: true, traceEnabled: false, keepTailEvents: 0,
    prepareContinueTokens: 1, digestWindow: 48, coordinatorEvery: 99, jobTimeoutMs: 0,
    unifiedBackground: { provider: 'background', model: 'small', temperature: 0.1, effort: 'off' }, ...overrides });
  const session = Session.create('memory-cache');
  system(session); const requestUser = user(session, 'Preserve the original records.');
  const work = exchange(session, 'Observed command result. '.repeat(220), 'Earlier analysis.');
  const calls = [], records = [], ready = Promise.withResolvers();
  let reply = async request => request.tools?.[0]?.name === 'prepare_segment'
    ? [{ type: 'tool-call', id: 'prepared', name: 'prepare_segment', arguments: { summary: 'Observed command result.', documents: [] } }]
    : [{ type: 'text', text: JSON.stringify({ summary: 'Observed command result.', documents: [],
      decisions: [{ text: 'Preserve originals.', seq: requestUser.seq, quote: 'Preserve the original records.' }] }) }];
  const hub = { store: { dir }, config: () => cfg, scope: () => ({ mode: 'session', project: 'cache-probe' }),
    action() {}, event() {}, record(_session, kind, value) { records.push({ kind, ...value }); }, live: new Map(), calls: new Map(),
    ctx: { sessions: { async flush() { return true; } }, llm: { async prepareCall(config, signal, select) {
      const finalConfig = select(config, { reasoning: { efforts: [{ id: 'high' }, { id: 'off' }] } });
      return { config: finalConfig, async *stream(request) {
        calls.push(request); ready.resolve(request);
        const blocks = await reply(request);
        for (const [index, block] of blocks.entries()) yield { type: 'block-end', index, block };
        yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 10, cacheReadTokens: 1000 } };
        yield { type: 'finish', reason: { kind: 'stop' } };
      } };
    } } } };
  hub.route = Hub.prototype.route.bind(hub); hub.call = Hub.prototype.call.bind(hub);
  const pipeline = hub.context = new ContextPipeline(hub, createHostAdapter(hub));
  const agent = { session, status: 'idle', options: { provider: 'main', model: 'large' } };
  pipeline.agents.set(session.id, agent);
  const state = pipeline.state(session); state.initialized = true; state.eventsSincePrepare = 48;
  let capture;
  installAdaptiveCapture({ sessions: { get: () => session }, on(_name, handler) { capture = handler; } }, () => true, pipeline);
  const main = extra => markAgentLoopRequest({ provider: 'main', model: 'large', temperature: 0.8, reasoningEffort: 'high', maxTokens: 2048,
    sessionId: session.id, messages: session.deriveMessages(), tools: [{ name: 'read', description: 'Real main tool', parameters: { type: 'object' } }],
    signal: new AbortController().signal, ...extra });
  const take = (request = main(), confirmed = true) => {
    capture(request, () => {});
    if (confirmed) pipeline.mainSucceeded(session, { provider: request.provider, model: request.model });
    return request;
  };
  t.after(async () => { await pipeline.dispose(); await rm(dir, { recursive: true, force: true }); });
  return { cfg, session, work, state, hub, pipeline, agent, calls, records, ready, main, take,
    reply(fn) { reply = fn; } };
}

test('cached preparation preserves the real main request, original cadence and coordinator contract', async t => {
  const f = await fixture(t), main = f.take(), before = structuredClone(main.messages);
  f.state.eventsSincePrepare = 0;
  await f.pipeline.prepare(f.agent);
  assert.equal(f.calls.length, 0, 'Cache mode does not bypass the event cadence');
  await f.pipeline.prepare(f.agent, true);
  assert.equal(f.calls.length, 1);
  const sent = f.calls[0];
  for (const key of ['provider', 'model', 'temperature', 'reasoningEffort', 'maxTokens', 'tools', 'system', 'toolHistory', 'sessionId'])
    assert.deepEqual(sent[key], main[key], key);
  assert.deepEqual(sent.messages.slice(0, -1), before);
  assert.deepEqual(main.messages, before);
  assert.notEqual(sent.signal, main.signal);
  assert.equal(isAgentLoopRequest(sent), false);
  assert.equal(sent.purpose, 'compaction');
  const tail = sent.messages.at(-1).content[0].text;
  assert.ok(tail.includes('content_paths') && !tail.includes('Observed command result. '.repeat(10)), 'New suffix references old output without copying it');
  assert.equal(f.state.records.length, 1);
  assert.equal(f.state.records[0].decisions[0].seq, 1);
  assert.equal(f.state.review.needed, true);
  assert.equal(f.state.memoryCache.cacheReadTokens, 1000);
  assert.equal(f.records[0].kind, 'prepare');
  assert.equal(f.hub.route(f.agent, 'coordinate').provider, 'background');
});

for (const mode of ['cached', 'bounded', 'adaptive', 'autoCompact']) test(`${mode} keeps image originals and retries with the rejected quote index`, async t => {
  const adaptive = mode === 'adaptive', auto = mode === 'autoCompact', bounded = mode === 'bounded';
  const f = await fixture(t, { memoryCacheEnabled: !bounded, contextEnabled: !auto, autoCompactEnabled: auto,
    coordinatorMinGapMs: 0, backgroundMaxRetries: auto || adaptive ? 2 : 0 });
  if (adaptive) { f.state.compressionMode = 'adaptive'; f.state.eventsSincePrepare = 0; }
  if (auto) f.hub.ctx.tokenMeter = { measure: () => ({ totalTokens: f.session.surface.nodes.includes(f.work[0].seq) ? 550000 : 50000, nodes: [] }) };
  const image = { type: 'image', attachment: { attachmentId: 'pic', width: 10, height: 10, bytes: 100, mediaType: 'image/png' } };
  const append = (id, content) => f.session.append('user/message', { id, role: 'user', source: { kind: 'user' }, content }, { surfaceOp: 'append' });
  const photo = append('photo', [image]);
  append('blank', [{ type: 'text', text: ' \n ' }]);
  const mixed = append('mixed', [image, { type: 'text', text: '保留图片。' }]);
  exchange(f.session);
  const main = f.take();
  f.reply(async () => {
    const prepared = { summary: '已读取文件。', documents: [], decisions: [{ seq: mixed.seq, text: '保留图片', quoteIndex: f.calls.length === 1 ? '0' : 0 }] };
    if (bounded) return [{ type: 'tool-call', name: 'prepare_segment', arguments: prepared }];
    return [{ type: 'text', text: JSON.stringify(adaptive ? { action: 'compress', choices: [{ id: 'new-window', action: 'brief' }], prepared } : prepared) }];
  });
  const run = () => auto ? f.pipeline.autoCompact.check(f.agent) : f.pipeline.prepare(f.agent, true);
  await run();
  assert.equal(f.state.records.length, 0);
  const rejection = adaptive ? f.state.adaptive.rejectionDetails : f.state.failures[auto ? 'autoCompact' : 'prepare'].details;
  assert.equal(rejection.reason, 'invalid-index-type');
  if (!auto && !adaptive) assert.match(f.state.notices.at(-1).text, /quoteIndex.*"0".*自动重试/);
  await run();
  const request = f.calls[1], tail = request.messages.at(-1).content[0].text;
  if (!bounded) assert.deepEqual(request.messages.slice(0, -1), main.messages);
  assert.match(bounded ? request.system : tail, /quotes.length - 1/);
  const input = JSON.parse(bounded ? tail : tail.slice(tail.lastIndexOf('\n\n') + 2));
  assert.deepEqual(input.previous_rejection_details, rejection);
  const window = adaptive ? input.candidates[0] : input;
  assert.deepEqual(window.decision_sources.map(row => row.seq), [1, mixed.seq]);
  assert.ok(window.user_messages.some(row => row.seq === photo.seq));
  const record = f.state.records[0];
  assert.equal(record.decisions[0].quote, '保留图片。');
  assert.deepEqual(record.userOriginals.find(row => row.seq === photo.seq).content, [image]);
  assert.ok(record.assets.some(asset => asset.sources.some(source => source.seq === photo.seq)));
  assert.equal(adaptive ? f.state.adaptive.rejectionDetails : f.state.failures[auto ? 'autoCompact' : 'prepare'], undefined);
});

test('disabled cache keeps the independent preparation request and tool response', async t => {
  const f = await fixture(t, { memoryCacheEnabled: false });
  f.take();
  assert.equal(f.pipeline.cachedPreparation.requests.size, 0);
  await f.pipeline.prepare(f.agent, true);
  assert.equal(f.calls[0].provider, 'background');
  assert.equal(f.calls[0].model, 'small');
  assert.equal(f.calls[0].messages.length, 1);
  assert.equal(f.calls[0].tools[0].name, 'prepare_segment');
  assert.equal(f.state.records.length, 1);
});

for (const scenario of ['missing','unconfirmed','incomplete','oversized']) test(`cache ${scenario} uses a bounded complete segment without waiting`, async t => {
  const f=await fixture(t,{prepareInputTokens:6000});
  if(scenario==='unconfirmed')f.take(f.main(),false);
  if(scenario==='incomplete')f.take(f.main({messages:f.main().messages.slice(0,2)}));
  if(scenario==='oversized')f.take(f.main({system:'x'.repeat(40000)}));
  await f.pipeline.prepare(f.agent,true);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].tools[0].name,'prepare_segment');
  assert.ok(measureRequest(f.calls[0]).tokens<=f.cfg.prepareInputTokens);
  assert.equal(f.state.records.length,1);
});

test('source paths exclude recall/task payloads, and generated tool calls never execute or publish', async t => {
  const f = await fixture(t);
  f.session.append('assistant/message', { turn: 1, step: 2, message: { id: 'mixed', role: 'assistant', source: { kind: 'model', model: 'large' },
    content: [{ type: 'text', text: 'New observed fact.' }, { type: 'tool-call', id: 'recall-call', name: 'recall', arguments: '{}' }] } }, { surfaceOp: 'append' });
  f.session.append('tool/result', { turn: 1, step: 2, message: { id: 'recall-result', role: 'tool', toolCallId: 'recall-call',
    content: [{ type: 'text', text: 'Historical memory, not new work.' }] } }, { surfaceOp: 'append' });
  f.take();
  f.reply(async () => [{ type: 'tool-call', id: 'bad', name: 'read', arguments: '{}' }]);
  await f.pipeline.prepare(f.agent, true);
  const text = f.calls[0].messages.at(-1).content[0].text;
  const payload = JSON.parse(text.slice(text.lastIndexOf('\n\n') + 2));
  assert.deepEqual(payload.segment.find(e => e.seq === 4).content_paths, [[0]]);
  assert.ok(!payload.summary_scope.event_seqs.includes(5));
  assert.equal(f.state.records.length, 0);
  assert.equal(f.state.failures.prepare.validation, true);
});

test('tool-call rejection recovers with a bounded summary-only request and the next window reuses cache', async t => {
  const f=await fixture(t), main=f.take(), original=f.session.snapshotEvents();
  f.reply(async request=>{
    if(f.calls.length===1)return [{type:'tool-call',name:'read',arguments:'{"file_path":"/must-not-run"}'}];
    if(request.tools?.[0]?.name==='prepare_segment') {
      const inputs=JSON.parse(request.messages[0].content[0].text), source=inputs.decision_sources[0];
      return [{type:'tool-call',name:'prepare_segment',arguments:{summary:'Observed result.',documents:[],decisions:[{text:'Preserve originals.',seq:source.seq,quoteIndex:0}]}}];
    }
    return [{type:'text',text:'{"summary":"New observed result.","documents":[]}'}];
  });
  await f.pipeline.prepare(f.agent,true);
  assert.deepEqual(f.session.snapshotEvents(),original);
  assert.equal(f.state.records.length,0);assert.equal(f.state.failures.prepare.details.reason,'tool-call');
  await f.pipeline.prepare(f.agent,true);
  assert.deepEqual(f.calls[1].tools.map(t=>t.name),['prepare_segment']);
  assert.equal(f.calls[1].messages.length,1);
  assert.equal(f.state.records[0].decisions[0].quote,'Preserve the original records.');
  assert.equal(f.state.failures.prepare,undefined);
  assert.deepEqual(main.messages,original.flatMap(e=>{const m=f.session.deriveEventMessage(e);return m?[m]:[]}));
  exchange(f.session,'New factual work. '.repeat(220));const next=f.take();
  await f.pipeline.prepare(f.agent,true);
  assert.deepEqual(f.calls.at(-1).messages.slice(0,-1),next.messages);
  assert.deepEqual(f.calls.at(-1).tools,next.tools);
});

test('bounded recovery survives an intervening provider failure without resetting retry limits',async t=>{
  const f=await fixture(t,{backgroundMaxRetries:2});f.take();const original=f.session.snapshotEvents();
  f.reply(async()=>{
    if(f.calls.length===1)return [{type:'tool-call',name:'read',arguments:'{}'}];
    throw Error('Provider unavailable');
  });
  await f.pipeline.prepare(f.agent,true);
  f.state.prepareRetryAt=0;await f.pipeline.prepare(f.agent,true,{retry:true});
  assert.equal(f.state.failures.prepare.count,2);assert.equal(f.state.failures.prepare.boundedPreparation,true);
  f.state.prepareRetryAt=0;await f.pipeline.prepare(f.agent,true,{retry:true});
  assert.equal(f.calls.length,3);assert.deepEqual(f.calls[2].tools.map(t=>t.name),['prepare_segment']);
  f.state.prepareRetryAt=0;await f.pipeline.prepare(f.agent,false,{retry:true});
  assert.equal(f.calls.length,3,'The fallback cannot grant a fresh retry burst');
  assert.deepEqual(f.session.snapshotEvents(),original);assert.equal(f.state.records.length,0);
});

test('Auto Compact retains originals after a cached tool call and recovers through the bounded contract', async t=>{
  const f=await fixture(t,{contextEnabled:false,autoCompactEnabled:true,autoCompactMode:'brief'});
  f.hub.ctx.tokenMeter={measure:()=>({totalTokens:f.session.surface.nodes.includes(f.work[0].seq)?550000:50000,nodes:[]})};
  f.take();const original=f.session.snapshotEvents();
  f.reply(async request=>request.tools?.[0]?.name==='prepare_segment'
    ? [{type:'tool-call',name:'prepare_segment',arguments:{summary:'Observed result.',documents:[]}}]
    : [{type:'tool-call',name:'read',arguments:'{}'}]);
  await f.pipeline.autoCompact.check(f.agent);
  assert.deepEqual(f.session.snapshotEvents(),original);assert.equal(f.state.records.length,0);
  assert.equal(f.state.failures.autoCompact.details.reason,'tool-call');
  await f.pipeline.autoCompact.check(f.agent);
  assert.equal(f.calls.length,2);assert.deepEqual(f.calls[1].tools.map(t=>t.name),['prepare_segment']);
  assert.equal(f.state.records[0].mode,'brief');assert.equal(f.state.failures.autoCompact,undefined);
});

test('adaptive tool-call rejection uses the bounded read-only path once, preserving cache for later checks', async t=>{
  const f=await fixture(t,{coordinatorMinGapMs:0});f.state.compressionMode='adaptive';f.state.eventsSincePrepare=0;
  const main=f.take();
  f.reply(async()=>f.calls.length===1?[{type:'tool-call',name:'read',arguments:'{}'}]:[{type:'text',text:'{"action":"skip","reason":"Keep originals."}'}]);
  await f.pipeline.adaptive.check(f.agent,{force:true});
  assert.equal(f.state.adaptive.rejectionDetails.reason,'tool-call');assert.equal(f.state.records.length,0);
  await f.pipeline.adaptive.check(f.agent,{force:true});
  assert.deepEqual(f.calls[1].tools,[]);assert.equal(f.calls[1].messages.length,1);
  assert.equal(f.state.adaptive.rejectionDetails,undefined);
  await f.pipeline.adaptive.check(f.agent,{force:true});
  assert.deepEqual(f.calls[2].tools,main.tools);assert.deepEqual(f.calls[2].messages.slice(0,-1),main.messages);
});

test('disabled, released, changed-route and replaced-source requests cannot publish late replies', async t => {
  for (const change of ['disabled', 'released', 'route', 'source']) {
    const f = await fixture(t), late = Promise.withResolvers();
    f.take(); f.reply(async () => late.promise);
    const job = f.pipeline.prepare(f.agent, true);
    await f.ready.promise;
    let disposed;
    if (change === 'disabled') { f.cfg.memoryCacheEnabled = false; f.pipeline.cachedPreparation.configure(); }
    else if (change === 'released') disposed = f.pipeline.dispose(f.session.id);
    else if (change === 'route') f.take(f.main({ model: 'other' }), false);
    else {
      const a = f.work[0].seq, b = f.work[1].seq;
      f.session.append('user/message', { id: 'replacement', role: 'user', source: { kind: 'plugin:synthetic' }, content: [{ type: 'text', text: 'Already compressed.' }] },
        { surfaceOp: { op: 'replace', startSeq: a, endSeq: b }, sourceEventSeqs: [a, b] });
    }
    late.resolve([{ type: 'text', text: '{"summary":"Late result.","documents":[]}' }]);
    await Promise.all([job, disposed]);
    assert.equal(f.state.records.length, 0, change);
    assert.deepEqual(f.state.failures, {}, change);
  }
});

test('Auto Compact can compress a cold session without a cached prefix or normal background work', async t => {
  const f=await fixture(t,{contextEnabled:false,autoCompactEnabled:true,autoCompactMode:'brief'});
  f.hub.ctx.tokenMeter={measure:()=>({totalTokens:f.session.surface.nodes.includes(f.work[0].seq)?550000:50000,nodes:[]})};
  await f.pipeline.autoCompact.check(f.agent);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].tools[0].name,'prepare_segment');
  assert.equal(f.state.records[0].mode,'brief');assert.ok(!f.session.surface.nodes.includes(f.work[0].seq));
  assert.equal(f.state.failures.autoCompact,undefined);
});

test('a growing main request retains a smaller confirmed prefix and the deferred preparation', async t => {
  const f = await fixture(t, { prepareInputTokens: 6000 }), first = f.take();
  const large = f.main({ system: 'Reference context. '.repeat(2000) });
  f.take(large);
  await f.pipeline.prepare(f.agent, true);
  assert.equal(f.calls.length, 1, 'An oversized main request must not erase an already usable prefix');
  assert.deepEqual(f.calls[0].messages.slice(0, -1), first.messages);
  assert.ok(measureRequest(f.calls[0]).tokens <= f.cfg.prepareInputTokens);
  assert.equal(f.state.records.length, 1);
});

test('a newer prefix that leaves no room for the task falls back to a smaller successful prefix', async t => {
  const f = await fixture(t, { prepareInputTokens: 6000 }), first = f.take();
  const newer = f.main();
  newer.system = 'x'.repeat(f.cfg.prepareInputTokens * 4 - Buffer.byteLength(JSON.stringify(newer)) - 30);
  f.take(newer);
  await f.pipeline.prepare(f.agent, true);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].system, first.system);
  assert.deepEqual(f.calls[0].messages.slice(0, -1), first.messages);
});

test('request growth cannot cancel an in-flight cached preparation', async t => {
  const f = await fixture(t, { prepareInputTokens: 6000 }), late = Promise.withResolvers();
  f.take(); f.reply(() => late.promise);
  const job = f.pipeline.prepare(f.agent, true);
  await f.ready.promise;
  f.take(f.main({ system: 'x'.repeat(30000) }));
  late.resolve([{ type: 'text', text: '{"summary":"Completed observations.","documents":[]}' }]);
  await job;
  assert.equal(f.state.records.length, 1);
  assert.deepEqual(f.state.failures, {});
});

test('an oversized first prefix does not block an explicit preparation', async t => {
  const f=await fixture(t,{prepareInputTokens:6000});f.state.eventsSincePrepare=0;
  f.take(f.main({system:'x'.repeat(30000)}));await f.pipeline.prepare(f.agent,true);
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].tools[0].name,'prepare_segment');
  assert.equal(f.state.records.length,1);
});

test('raising the budget resumes a waiting preparation without another main request', async t => {
  const f = await fixture(t), main = f.take();
  f.cfg.prepareInputTokens = Math.ceil(Buffer.byteLength(JSON.stringify(main)) / 4);
  await f.pipeline.prepare(f.agent, true);
  assert.equal(f.calls.length, 0);
  f.cfg.prepareInputTokens = 300000; f.pipeline.reconfigure();
  await new Promise(setImmediate);
  await f.pipeline.jobs.get(f.session.id + ':prepare');
  assert.equal(f.state.records.length, 1);
  assert.equal(f.state.memoryCache?.waitingReason ?? null, null);
});

for (const scenario of ['growth', 'suffix', 'unconfirmed']) test('adaptive preparation preserves successful prefixes: ' + scenario, async t => {
  const f = await fixture(t, { memoryCacheEnabled: false, prepareInputTokens: 6000, coordinatorMinGapMs: 0 });
  f.state.compressionMode = 'adaptive'; f.state.eventsSincePrepare = 0;
  const first = f.take();
  await f.pipeline.jobs.get(f.session.id + ':adaptive');
  const later = exchange(f.session, 'New observed tool result. '.repeat(40));
  const newer = f.main();
  newer.system = scenario === 'growth' ? 'x'.repeat(30000)
    : 'x'.repeat(f.cfg.prepareInputTokens * 4 - Buffer.byteLength(JSON.stringify(newer)) - 30);
  f.reply(async () => [{ type: 'text', text: JSON.stringify({ action: 'compress', choices: [{ id: 'new-window', action: 'brief' }],
    prepared: { summary: 'Recorded both tool results.', documents: [] } }) }]);
  f.take(newer, scenario !== 'unconfirmed');
  await f.pipeline.adaptive.check(f.agent, { force: true });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].system, first.system);
  assert.deepEqual(f.calls[0].messages.slice(0, -1), first.messages);
  const payload = JSON.parse(f.calls[0].messages.at(-1).content[0].text.split('\n\n').at(-1));
  const candidate = payload.candidates.find(c => c.id === 'new-window');
  assert.ok(candidate.segment.some(entry => entry.seq === later[1].seq && entry.new_since_snapshot));
  assert.equal(f.state.records.length, 1);
  assert.match(f.calls.at(-1).messages.at(-1).content.map(b => b.text ?? '').join('\n'), /independent, read-only summary-preparation/);
  assert.match(f.calls.at(-1).messages.at(-1).content.map(b => b.text ?? '').join('\n'), /no tool calls/);
  assert.equal(f.state.pending.source, 'adaptive');
  assert.equal(f.state.adaptive.error, null);
});

test('adaptive request growth does not discard an in-flight result, but a new route does', async t => {
  for (const change of ['growth', 'route']) {
    const f = await fixture(t, { memoryCacheEnabled: false, prepareInputTokens: 6000, coordinatorMinGapMs: 0 }), late = Promise.withResolvers();
    f.state.compressionMode = 'adaptive'; f.reply(() => late.promise);
    f.take();
    await f.ready.promise;
    const job = f.pipeline.jobs.get(f.session.id + ':adaptive');
    if(change==='route')f.reply(async()=>[{type:'text',text:'{"action":"skip","reason":"New route checked."}'}]);
    f.take(f.main({ system: 'x'.repeat(30000), ...(change === 'route' ? { model: 'other' } : {}) }));
    late.resolve([{ type: 'text', text: JSON.stringify({ action: 'compress', choices: [{ id: 'new-window', action: 'brief' }],
      prepared: { summary: 'Observed tool result.', documents: [] } }) }]);
    await job;
    await new Promise(setImmediate);
    assert.equal(f.state.records.length, change === 'growth' ? 1 : 0, change);
    if (change === 'route') assert.ok(f.calls.every(call=>measureRequest(call).tokens<=f.cfg.prepareInputTokens));
    assert.equal(f.state.adaptive.error, null);
  }
});

test('Auto Compact resumes a new successful route arriving while its cancelled job is settling', async t => {
  const f = await fixture(t, { contextEnabled: false, autoCompactEnabled: true, autoCompactMode: 'brief' });
  f.hub.ctx.tokenMeter = { measure: () => ({ totalTokens: f.session.surface.nodes.includes(f.work[0].seq) ? 550000 : 50000, nodes: [] }) };
  const late = Promise.withResolvers(); f.reply(() => late.promise);
  f.take();
  await f.ready.promise;
  const first = f.pipeline.jobs.get(f.session.id + ':autoCompact');
  f.reply(async () => [{ type: 'text', text: '{"summary":"Recovered observations.","documents":[]}' }]);
  f.take(f.main({ model: 'recovered-route' }));
  late.resolve([{ type: 'text', text: '{"summary":"Old route result.","documents":[]}' }]);
  await first;
  await new Promise(setImmediate);
  await f.pipeline.jobs.get(f.session.id + ':autoCompact');
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].model, 'recovered-route');
  assert.equal(f.state.records.length, 1);
  assert.equal(f.state.records[0].mode, 'brief');
  assert.equal(f.state.records[0].summary, 'Recovered observations.');
});

test('maintenance exclusion defers adaptive work without losing the successful request', async t => {
  const f = await fixture(t, { memoryCacheEnabled: false, coordinatorMinGapMs: 0 });
  f.state.compressionMode = 'adaptive';
  f.pipeline.manualSessions.set(f.session.id, 'auto-compact');
  f.reply(async () => [{ type: 'text', text: '{"action":"skip","reason":"Keep these observations."}' }]);
  f.take();
  assert.equal(f.calls.length, 0);
  assert.equal(f.pipeline.adaptive.snapshots.candidates(f.session).length, 1);
  f.pipeline.manualSessions.delete(f.session.id);
  await f.pipeline.adaptive.check(f.agent);
  assert.equal(f.calls.length, 1);
  assert.equal(f.state.adaptive.lastDecision, 'skip');
});

test('a manual adaptive check can run on a cold session', async t => {
  const f=await fixture(t,{memoryCacheEnabled:false,coordinatorMinGapMs:0});
  f.state.compressionMode='adaptive';f.state.eventsSincePrepare=0;
  f.reply(async()=>[{type:'text',text:'{"action":"skip","reason":"Keep the recorded work."}'}]);
  await f.pipeline.adaptive.check(f.agent,{force:true});
  assert.equal(f.calls.length,1);assert.equal(f.state.adaptive.lastDecision,'skip');
  assert.equal(f.pipeline.adaptive.forced.size,0);
});

test('automatic cached preparation waits for a full first factual window and excludes PTC task wrappers', async t => {
  const f = await fixture(t);
  f.take(); await f.pipeline.prepare(f.agent);
  assert.equal(f.calls.length, 0);
  assert.equal(f.state.prepareDeferred.events, 2);
  const control = f.session.append('assistant/message', { turn: 1, step: 2, message: { id: 'ptc-control', role: 'assistant', source: { kind: 'model' },
    content: [{ type: 'tool-call', id: 'ptc-todo', name: 'run_code', arguments: JSON.stringify({ code: 'console.log(await tools.todo_write({op:"list"}));' }) }] } }, { surfaceOp: 'append' });
  const result = f.session.append('tool/result', { turn: 1, step: 2, message: { id: 'ptc-control-result', role: 'tool', toolCallId: 'ptc-todo',
    content: [{ type: 'text', text: 'Historical task snapshot' }] } }, { surfaceOp: 'append' });
  for (let i = 0; i < 23; i++) exchange(f.session, 'New measured result. '.repeat(10));
  const main = f.take(); await f.pipeline.prepare(f.agent);
  assert.equal(f.calls.length, 1);
  const payload = JSON.parse(f.calls[0].messages.at(-1).content[0].text.split('\n\n').at(-1));
  assert.equal(payload.summary_scope.event_seqs.length, 48);
  assert.ok(!payload.segment.some(entry => [control.seq, result.seq].includes(entry.seq)));
  assert.deepEqual(f.calls[0].messages.slice(0, -1), main.messages);
});

test('rapid main growth advances an adaptive check, but a keep does not repeat or edit the main prefix', async t => {
  const f = await fixture(t, { coordinatorMinGapMs: 0 });
  const { pipeline: p, session, state, agent } = f;
  state.compressionMode = 'adaptive';
  state.eventsSincePrepare = 2;
  let tokens = 380000, pressure = 0.4;
  p.adapter.measureContext = () => ({ totalTokens: tokens });
  p.adapter.pressure = () => pressure;
  f.reply(async () => [{ type: 'text', text: '{"action":"skip","reason":"Still working."}' }]);
  const before = structuredClone(session.snapshotEvents());
  const main = () => {
    const request = f.take(f.main(), false);
    p.mainSucceeded(session, request, { inputTokens: tokens, cacheReadTokens: 0, cacheWriteTokens: 0 });
  };
  main();
  await p.adaptive.check(agent);
  assert.equal(f.calls.length, 0);
  tokens = 430000;
  main();
  await p.jobs.get(session.id + ':adaptive');
  assert.equal(f.calls.length, 1);
  assert.equal(state.adaptive.lastDecision, 'skip');
  assert.equal(p.feedback.read(session, state).kept, true);
  pressure = 0.75;
  state.eventsSincePrepare = 2;
  await p.adaptive.check(agent);
  assert.equal(state.adaptive.waitingReason, '等待新增内容或上下文压力增长');
  assert.equal(f.calls.length, 1);
  assert.equal(state.pending, null);
  assert.deepEqual(session.snapshotEvents(), before);
});
