// Property-based tests covering historical Dream, session-migration, BC context protection, and lifecycle bug fixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { forAll, gen } from './helpers/pbt.mjs';
import { DreamStore } from '../src/dream/store.mjs';
import { remapOwned } from '../src/session-migration.mjs';
import { protectBcContext } from '../src/context/bc.mjs';
import { FixtureSession } from './context-fixture.mjs';

test('PBT-P17: DreamStore lease exclusivity, monotonic takeover epochs, and quota admission bounds', async () => {
  const opGen = gen.array(gen.record({
    who: gen.int(0, 1),
    stepMs: gen.int(0, 600),
    ttlMs: gen.int(100, 400),
  }), 3, 14);

  await forAll(opGen, ops => {
    const dir = mkdtempSync(join(tmpdir(), 'omd-pbt-dream-'));
    let now = 10_000;
    const stores = [new DreamStore(dir, { now: () => now }), new DreamStore(dir, { now: () => now })];
    try {
      let currentWho = -1, currentEpoch = 0, expiresAt = 0;
      for (const op of ops) {
        now += op.stepMs;
        const epoch = stores[op.who].acquire(op.ttlMs);
        if (currentWho === -1 || currentWho === op.who || now >= expiresAt) {
          assert.ok(epoch && epoch > 0, 'lease acquisition must succeed when vacant, same owner, or expired');
          if (currentWho !== -1 && currentWho !== op.who) {
            assert.ok(epoch > currentEpoch, 'takeover must strictly increase epoch');
          }
          currentWho = op.who;
          currentEpoch = epoch;
          expiresAt = now + op.ttlMs;
        } else {
          assert.equal(epoch, null, 'competing owner must be denied during live lease');
        }
      }
      // Verify active owner can reserve up to cap and stale epoch is rejected
      const cap = 100;
      const activeStore = stores[currentWho];
      const job = activeStore.enqueue('global', 'global');
      activeStore.claimJob(currentEpoch);
      if (currentEpoch > 1) {
        assert.throws(() => activeStore.reserve(10, cap, { jobId: job.id }, currentEpoch - 1), /租约已失效/);
      }
      const r1 = activeStore.reserve(60, cap, { jobId: job.id }, currentEpoch);
      assert.ok(r1);
      const r2 = activeStore.reserve(50, cap, { jobId: job.id }, currentEpoch);
      assert.equal(r2, null, 'reservation exceeding cap must be rejected');
    } finally {
      for (const s of stores) s.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, { runs: 25, label: 'DreamStore lease exclusivity & quota admission' });
});

test('PBT-P18: remapOwned remaps owned seqs by composition while leaving opaque fields and foreign ranges intact', async () => {
  const mapGen = gen.record({
    shift: gen.int(1, 50),
    seqA: gen.int(0, 10),
    seqB: gen.int(0, 10),
    opaqueSeq: gen.int(0, 10),
  });
  await forAll(mapGen, ({ shift, seqA, seqB, opaqueSeq }) => {
    const mapping = Array.from({ length: 12 }, (_, i) => i + shift);
    const input = {
      sessionId: 'owned-session',
      throughSeq: seqA,
      ranges: [
        { sessionId: 'owned-session', from: seqA, to: seqB },
        { sessionId: 'foreign-session', from: seqA, to: seqB },
      ],
      content: { seq: opaqueSeq, items: [{ type: 'text', text: 'immutable' }] },
    };
    const out = remapOwned(input, mapping, 'owned-session', {});
    assert.equal(out.throughSeq, seqA + shift);
    assert.equal(out.ranges[0].from, seqA + shift);
    assert.equal(out.ranges[0].to, seqB + shift);
    assert.equal(out.ranges[1].from, seqA, 'foreign session range must not be remapped');
    assert.equal(out.ranges[1].to, seqB, 'foreign session range must not be remapped');
    assert.equal(out.content.seq, opaqueSeq, 'opaque content payload must not be remapped');
    assert.notStrictEqual(out.content, input.content, 'opaque payload must be deep-cloned');
  }, { runs: 80, label: 'session-migration remapOwned invariants' });
});

test('PBT-P19: protectBcContext appends at most one text-only state message and never duplicates image payloads or mutates input', async () => {
  const msgGen = gen.array(gen.record({
    role: gen.oneOf('user', 'assistant'),
    hasImage: gen.bool(),
    text: gen.asciiString(1, 30),
  }), 1, 10);
  await forAll(msgGen, items => {
    const session = new FixtureSession('bc-pbt');
    const messages = items.map((it, idx) => ({
      id: `m-${idx}`,
      role: it.role,
      source: it.role === 'user' ? { kind: 'user' } : { kind: 'model' },
      content: [
        { type: 'text', text: it.text },
        ...(it.hasImage ? [{ type: 'image', attachment: { attachmentId: `img-${idx}`, width: 10, height: 10, mediaType: 'image/png', bytes: 5 } }] : []),
      ],
    }));
    const snapshot = structuredClone(messages);
    const out = protectBcContext({ messages }, session);
    assert.deepEqual(messages, snapshot, 'protectBcContext must not mutate original messages');
    if (out.messages.length > messages.length) {
      assert.equal(out.messages.length, messages.length + 1);
      const extra = out.messages.at(-1);
      assert.ok(extra.content.every(b => b.type === 'text'), 'appended BC state message must never duplicate image blocks');
    }
  }, { runs: 80, label: 'protectBcContext non-mutation & zero image duplication' });
});
