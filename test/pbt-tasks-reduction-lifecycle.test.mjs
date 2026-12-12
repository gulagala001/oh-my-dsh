// Property-based tests covering historical task-ledger, result-reduction, image-budget, compute, and workspace-rules bug fixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { forAll, gen } from './helpers/pbt.mjs';
import { normalizeTaskSnapshot, todosOf, readTaskSnapshot, TODOLIST_EVENT } from '../src/task-ledger.mjs';
import { minifyJson, repeatedLines, dataView } from '../src/result-reduction/reducers.mjs';
import { requestImages, imageOffloadTargets } from '../src/image-budget.mjs';
import { structuralSearch } from '../src/result-reduction/ast.mjs';
import { closeToolComputations } from '../src/compute.mjs';
import { checkLegacyIdentityText, checkCommentHygieneText, checkBulkProcessKillText, checkTrackedPaths } from '../scripts/check-workspace-rules.mjs';

test('PBT-P12: normalizeTaskSnapshot is idempotent, frozen, and computes strictly greater monotonic IDs', async () => {
  const snapGen = gen.record({
    excerptCount: gen.int(0, 5),
    taskCount: gen.int(0, 8),
    doneMask: gen.int(0, 255),
    inProgressMask: gen.int(0, 255),
    useLegacy: gen.bool(),
  });
  await forAll(snapGen, ({ excerptCount, taskCount, doneMask, inProgressMask, useLegacy }) => {
    let raw;
    if (useLegacy) {
      raw = {
        todos: Array.from({ length: taskCount }, (_, i) => ({
          content: `Legacy task ${i}`,
          status: (doneMask & (1 << i)) ? 'completed' : (inProgressMask & (1 << i)) ? 'in_progress' : 'pending',
        })),
      };
    } else {
      raw = {
        excerpts: Array.from({ length: excerptCount }, (_, i) => ({ id: `E${i + 1}`, msg: 1, text: `Excerpt ${i}` })),
        tasks: Array.from({ length: taskCount }, (_, i) => ({
          id: `T${i + 1}`, title: `Task ${i}`, done: Boolean(doneMask & (1 << i)),
          ...(inProgressMask & (1 << i) ? { inProgress: true } : {}),
          links: i % 2 === 0 ? [{ id: `L${i + 1}`, kind: 'text', note: 'verified' }] : [],
        })),
      };
    }
    const once = normalizeTaskSnapshot(raw);
    const twice = normalizeTaskSnapshot(once);
    assert.deepEqual(twice, once, 'normalizeTaskSnapshot must be idempotent');
    assert.ok(Object.isFrozen(once) && Object.isFrozen(once.tasks) && Object.isFrozen(once.excerpts));
    assert.ok(once.nextE > excerptCount || useLegacy);
    assert.ok(once.nextT > taskCount);
    const todos = todosOf(once.tasks);
    assert.equal(todos.length, taskCount);

    // readTaskSnapshot append-only cache coherence
    const events = [{ seq: 0, type: TODOLIST_EVENT, data: raw }];
    const session = { snapshotEvents: () => events };
    const snap1 = readTaskSnapshot(session);
    events.push({ seq: 1, type: 'user/message', data: { content: [] } });
    const snap2 = readTaskSnapshot(session);
    assert.strictEqual(snap2.record, snap1.record, 'unrelated appended events preserve cached task snapshot identity');
  }, { runs: 100, label: 'task-ledger normalization & cache coherence' });
});

test('PBT-P13: minifyJson is lossless, idempotent, preserves strings verbatim; repeatedLines preserves short lines', async () => {
  const jsonValGen = gen.record({
    a: gen.int(-1000, 1000),
    b: gen.unicodeString(0, 30),
    c: gen.array(gen.oneOf('hello   world', 'quote"here', 'slash\\n\\t', '  spaces  ', 42, true, null), 0, 8),
  });
  await forAll(jsonValGen, obj => {
    const pretty = JSON.stringify(obj, null, 2);
    const min1 = minifyJson(pretty);
    assert.notEqual(min1, null);
    assert.deepEqual(JSON.parse(min1), obj, 'minifyJson must preserve parsed JSON semantics');
    assert.equal(minifyJson(min1), min1, 'minifyJson must be idempotent');
    const dv = dataView(pretty);
    assert.ok(dv && dv.lossless === true);
  }, { runs: 120, label: 'minifyJson lossless & idempotent' });

  await forAll(gen.array(gen.oneOf('short', 'a'.repeat(30), 'b'.repeat(30), gen.asciiString(1, 20)), 1, 25), lines => {
    const text = lines.join('\n');
    const res = repeatedLines(text);
    assert.equal(res.lossless, true);
    assert.ok(res.text.length > 0);
  }, { runs: 80, label: 'repeatedLines invariants' });
});

test('PBT-P14: requestImages excludes offloaded blocks and imageOffloadTargets produces sorted per-seq indices', async () => {
  const imgGen = gen.array(gen.record({
    id: gen.oneOf('img-1', 'img-2', 'img-3', 'img-4'),
    offloaded: gen.bool(),
    inToolResult: gen.bool(),
  }), 1, 10);
  await forAll(imgGen, items => {
    const blocks = items.map((it, idx) => {
      const img = { type: 'image', offloaded: it.offloaded, attachment: { attachmentId: `${it.id}-${idx}`, width: 100, height: 100, mediaType: 'image/png', bytes: 123 } };
      return it.inToolResult ? { type: 'tool-result', toolCallId: `tc-${idx}`, content: [img] } : img;
    });
    const messages = [{ id: 'm1', role: 'user', content: blocks }];
    const found = requestImages(messages);
    const expectedLive = items.filter(it => !it.offloaded).length;
    assert.equal(found.length, expectedLive);
    assert.ok(found.every(entry => !entry.block.offloaded));

    // Top-level non-offloaded user images resolve cleanly via imageOffloadTargets
    const topOnly = found.filter(e => e.path.length === 1);
    const event = { seq: 0, type: 'user/message', data: messages[0] };
    const session = { surface: { nodes: [0] }, eventAt: () => event, deriveEventMessage: () => messages[0] };
    if (topOnly.length) {
      const targets = imageOffloadTargets(session, topOnly);
      assert.ok(Array.isArray(targets) && targets.length === 1);
      const idxs = targets[0].imageIndexes;
      assert.equal(idxs.length, topOnly.length);
      for (let i = 1; i < idxs.length; i++) assert.ok(idxs[i] > idxs[i - 1], 'imageIndexes must be strictly increasing');
    }
  }, { runs: 80, label: 'image-budget requestImages & offload targets' });
});

test('PBT-P15: falsy abort reasons are preserved identically by structuralSearch', async () => {
  const sample = 'export function f(x) { console.log(x); return x; }\n'.repeat(800);
  try {
    await structuralSearch(sample, 'javascript', 'console.log($A)');
    for (const reason of [0, '', false, null]) {
      const ac = new AbortController();
      const pending = structuralSearch(sample, 'javascript', 'console.log($A)', ac.signal);
      ac.abort(reason);
      await assert.rejects(pending, err => err === reason);
    }
  } finally {
    await closeToolComputations();
  }
});

test('PBT-P16: workspace governance checkers catch every forbidden pattern and allow clean inputs', async () => {
  const banKill = 'p' + 'kill', banAll = 'kill' + 'all';
  const cleanRe = new RegExp(`trisoul|${banKill}|${banAll}|TODO|FIXME|HACK|XXX`, 'gi');
  await forAll(gen.asciiString(1, 20), word => {
    const clean = `const x = ${JSON.stringify(word.replace(cleanRe, 'safe'))};\n`;
    assert.deepEqual(checkLegacyIdentityText('src/foo.mjs', clean), []);
    assert.deepEqual(checkCommentHygieneText('src/foo.mjs', clean), []);
    assert.deepEqual(checkBulkProcessKillText('scripts/foo.mjs', clean), []);
    assert.ok(checkLegacyIdentityText('src/foo.mjs', 'const a = "trisoul-x";').length > 0);
    assert.deepEqual(checkLegacyIdentityText('src/legacy-identity.mjs', 'const a = "trisoul-x";'), []);
    assert.ok(checkBulkProcessKillText('scripts/foo.mjs', `exec("${banKill} node")`).length > 0);
    assert.ok(checkTrackedPaths(['AGENTS.md'], { branch: 'main' }).length > 0);
    assert.ok(checkTrackedPaths(['lib/client.js'], { branch: 'main' }).length > 0);
    assert.ok(checkTrackedPaths(['lib/client.js'], { branch: 'HEAD' }).length > 0);
    assert.deepEqual(checkTrackedPaths(['src/index.mjs'], { branch: 'main' }), []);
  }, { runs: 50, label: 'workspace rules checkers' });
});
