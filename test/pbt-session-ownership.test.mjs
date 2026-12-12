import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ContextPipeline } from '../src/context/pipeline.mjs';
import { eventKey, ProgramOutputs } from '../src/result-reduction/program.mjs';
import { ResultReduction } from '../src/result-reduction/service.mjs';
import { forAll, gen } from './helpers/pbt.mjs';

const parts = gen.record({ a: gen.unicodeString(1, 15), b: gen.unicodeString(1, 15), c: gen.unicodeString(1, 15) });
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'omd-lifetime-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { store: { dir }, config: () => ({}) };
}

test('PTC dispatch and release preserve exact (session, call) ownership across all colon splits', () =>
  forAll(parts, ({ a, b, c }) => {
    const first = { agent: { session: { id: a } }, callId: b + ':' + c };
    const second = { agent: { session: { id: a + ':' + b } }, callId: c };
    assert.notEqual(eventKey(first.agent.session, first.callId), eventKey(second.agent.session, second.callId));
    const outputs = new ProgramOutputs();
    for (const owner of [first, second]) outputs.observe({ ...owner, rootCallId: owner.callId, parent: {}, name: 'read' }, {});
    assert.equal(outputs.runs.size, 2);
    outputs.release(a);
    assert.equal(outputs.take(first), undefined);
    assert.equal(outputs.take(second).dispatched, 1);
    assert.equal(outputs.runs.size, 0);
  }));

test('context disposal cancels only the selected session, including delayed review and chained IDs', async t => {
  const hub = fixture(t);
  await forAll(parts, async ({ a, b }) => {
    const p = new ContextPipeline(hub, {}), other = a + ':' + b;
    const keys = [a, other].map(id => id + ':coordinate');
    const controls = keys.map(() => new AbortController());
    try {
      for (const [i, key] of keys.entries()) {
        p.controllers.set(key, controls[i]);
        p.timers.set(key, setTimeout(() => assert.fail('timer fired'), 60000).unref());
        p.reviewTimers.set(key, {});
      }
      await p.dispose(a);
      assert.deepEqual(controls.map(c => c.signal.aborted), [true, false]);
      for (const map of [p.timers, p.reviewTimers]) assert.deepEqual([...map.keys()], [keys[1]]);
    } finally { await p.dispose(); }
    assert.equal(p.timers.size + p.reviewTimers.size, 0);
  });
});

test('restore cannot republish results after release, reopen or cancellation (404992d5, f28fd814)', async t => {
  const hub = fixture(t);
  await forAll(gen.record({
    id: gen.unicodeString(1, 20), reason: gen.oneOf(false, 0, null, ''), phase: gen.oneOf('list', 'text'), end: gen.oneOf('session', 'service', 'cancel'),
  }), async ({ id, reason, phase, end }) => {
    const service = new ResultReduction({}, hub, () => true);
    await service.evidence.ready;
    const session = { id, header: {}, snapshotEvents: () => [] };
    const entered = Promise.withResolvers(), done = Promise.withResolvers();
    const delay = async () => { entered.resolve(); await done.promise; };
    const signal = new AbortController();
    const records = [{ callId: 'x', tool: 'read', characters: 3 }];
    service.evidence.list = async () => { if (phase === 'list') await delay(); return records; };
    service.evidence.text = async () => { if (phase === 'text') await delay(); return 'old'; };
    const pending = service.restore(session, signal.signal);
    await entered.promise;
    if (end === 'cancel') signal.abort(reason);
    else service.release(end === 'session' ? id : undefined);
    if (end === 'session') {
      service.evidence.list = async () => [];
      await service.restore(session);
    }
    done.resolve();
    if (end === 'cancel') {
      const outcome = await Promise.allSettled([pending]);
      assert.equal(outcome[0].status, 'rejected');
      assert.equal(outcome[0].reason, reason);
    } else await pending;
    assert.equal(service.results.size, 0);
    assert.equal(service.cachedCharacters, 0);
    if (end === 'cancel') {
      await service.restore(session);
      assert.equal(service.cachedCharacters, 3);
    }
    service.release();
  });
});

test('late archive writes are abandoned exactly once when their session is released', async t => {
  const service = new ResultReduction({}, fixture(t), () => true);
  await service.evidence.ready;
  await forAll(parts, async ({ a, b, c }) => {
    const saved = Promise.withResolvers(), abandoned = [];
    service.evidence.save = () => saved.promise;
    service.evidence.abandon = async ref => abandoned.push(ref);
    const pending = service.archive({ agent: { session: { id: a } }, token: {}, callId: b, name: 'read' }, c, 'read');
    service.release(a);
    saved.resolve({ ref: c });
    await assert.rejects(pending, /停止/);
    assert.deepEqual(abandoned, [c]);
    assert.equal(service.pending.size, 0);
  });
});
