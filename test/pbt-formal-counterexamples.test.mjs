// Regression & property-based tests for all 12 formally discovered counterexamples (M-01, M-02, C-01, T-01, T-02, INV-TODO-LOCATE, I-01, R-01, E-01..E-04).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { forAll, gen } from './helpers/pbt.mjs';
import { MonitorLedger, monitorQuery } from '../src/monitor-ledger.mjs';
import { preparationStop } from '../src/context/core.mjs';
import { createTodoStore } from '../src/todolist.mjs';
import { TODOLIST_EVENT, readTaskSnapshot } from '../src/task-ledger.mjs';
import { requestImages, imageOffloadTargets } from '../src/image-budget.mjs';
import { EvidenceStore } from '../src/result-reduction/evidence.mjs';
import { installResultReduction } from '../src/result-reduction/service.mjs';
import { searchOriginal, clearOriginalSearchCache } from '../src/context/original-search.mjs';
import { monitorCallPrice, monitorPriceCatalog } from '../src/monitor-pricing.mjs';
import { structuralSearch } from '../src/result-reduction/ast.mjs';
import { articleView } from '../src/result-reduction/views.mjs';
import { closeToolComputations } from '../src/compute.mjs';
import { createPluginRuntime } from '../vendor/opencu/src/dsh/runtime.mjs';
import { FixtureSession, user } from './context-fixture.mjs';

test('CE-M01: rejected replace cannot attach firstTokenMs to an existing call', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omd-ce-m01-'));
  const ledger = new MonitorLedger(dir, { now: () => 1000 });
  try {
    assert.equal(ledger.append({ id: 'c', sessionId: 'A', kind: 'main', source: 'native', at: 1, eventSeq: 1 }), true);
    // Cross-session rejected replace with firstTokenMs
    assert.equal(ledger.append({ id: 'c', sessionId: 'B', kind: 'main', source: 'native', at: 2, replace: true, firstTokenMs: 7 }), true);
    // Same-session older eventSeq rejected replace with firstTokenMs
    assert.equal(ledger.append({ id: 'c', sessionId: 'A', kind: 'main', source: 'native', at: 2, eventSeq: 0, replace: true, firstTokenMs: 9 }), true);
    const res = ledger.query([], new Set(), monitorQuery({ range: 'all' }, 2000));
    assert.equal(res.activity[0].sessionId, 'A');
    assert.equal(res.activity[0].firstTokenMs, null);
    assert.equal(res.performance.firstTokenCalls, 0);
  } finally { ledger.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('CE-M02: MonitorLedger nextCursor is always accepted by the same query even for 512-char multibyte/escaped IDs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omd-ce-m02-'));
  const ledger = new MonitorLedger(dir, { now: () => 1000 });
  try {
    for (const id of ['中'.repeat(512), '\u0001'.repeat(512)]) {
      ledger.db.exec('DELETE FROM calls');
      ledger.append({ id, sessionId: 's', kind: 'main', source: 'native', at: 2 });
      ledger.append({ id: 'older', sessionId: 's', kind: 'main', source: 'native', at: 1 });
      const page1 = ledger.query([], new Set(), monitorQuery({ range: 'all', limit: 1 }, 2000));
      assert.ok(page1.nextCursor);
      const page2 = ledger.query([], new Set(), monitorQuery({ range: 'all', limit: 1, cursor: page1.nextCursor }, 2000));
      assert.equal(page2.activity.length, 1);
      assert.equal(page2.activity[0].id, 'older');
    }
  } finally { ledger.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('CE-C01: preparationStop tracks duplicate tool-call IDs as a multiset, not a set', () => {
  const session = new FixtureSession('ce-c01');
  session.append('assistant/message', {
    message: {
      id: 'a1', role: 'assistant',
      content: [
        { type: 'tool-call', id: 'dup', name: 'read', arguments: '{}' },
        { type: 'tool-call', id: 'dup', name: 'read', arguments: '{}' },
        { type: 'tool-result', toolCallId: 'dup', content: [{ type: 'text', text: 'first' }] },
      ],
    },
  }, { surfaceOp: 'append' });
  assert.equal(preparationStop(session, { keepTailEvents: 0 }), 0);
  session.append('tool/result', {
    message: { id: 'r2', role: 'tool', toolCallId: 'dup', content: [{ type: 'text', text: 'second' }] },
  }, { surfaceOp: 'append' });
  assert.equal(preparationStop(session, { keepTailEvents: 0 }), 2);
});

test('CE-T01/T02/INV-TODO-LOCATE: todolist rejects duplicate edits, counter overflow, and inverted/truncated from->to spans', () => {
  const todo = createTodoStore({});
  const session = new FixtureSession('ce-todo');
  user(session, 'Build the parser and verify all edge cases.');

  // INV-TODO-LOCATE: to ending before from ends must be rejected
  const inv = todo.execTaskMap(session, { op: 'excerpt', from: 'Build the parser', to: 'Build' });
  assert.equal(inv.isError, true);

  // T-01: op:edit cannot create duplicate (title, excerpt, start, end)
  const okEx = todo.execTaskMap(session, {
    op: 'excerpt', from: 'Build', to: 'cases',
    tasks: [
      { title: 'x', anchor: { from: 'Build', to: 'Build' } },
      { title: 'y', anchor: { from: 'Build', to: 'Build' } },
    ],
  });
  assert.ok(!okEx.isError);
  const dupEdit = todo.execTaskMap(session, { op: 'edit', tasks: [{ id: 'T2', title: 'x' }] });
  assert.equal(dupEdit.isError, true);

  // T-02: MAX_SAFE_INTEGER counter overflow must fail before committing unreadable snapshot
  const s2 = new FixtureSession('ce-t02');
  user(s2, 'alpha');
  s2.append(TODOLIST_EVENT, {
    excerpts: [{ id: 'E1', msg: 1, from: 'alpha', to: 'alpha', text: 'alpha' }],
    tasks: [], nextE: 2, nextT: Number.MAX_SAFE_INTEGER, nextL: 1,
  });
  const overflow = todo.execTaskMap(s2, { op: 'add', tasks: [{ title: 't', anchor: { from: 'alpha', to: 'alpha' } }] });
  assert.equal(overflow.isError, true);
  assert.doesNotThrow(() => readTaskSnapshot(s2));
});

test('CE-R01: concurrent restore(session) keeps cachedCharacters === sum(results[k].source.length)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omd-ce-r01-'));
  try {
    const ctx = { on: () => () => {}, effect: () => () => {}, get: () => undefined, logger: { warn() {} } };
    const hub = { store: { dir }, config: () => ({ contextOptimizationEnabled: true }) };
    const service = installResultReduction(ctx, hub, () => true);
    const s = new FixtureSession('ce-r01');
    const content = [{ type: 'text', text: 'abcde' }];
    const rec = await service.evidence.save({ sessionId: s.id, callId: 'c1', tool: 'read', args: {}, text: 'abcde', complete: true });
    await service.evidence.prepare(rec.ref, content);
    s.append('tool/call', { callId: 'c1', name: 'read', arguments: '{}' });
    const ev = s.append('tool/result', {
      message: { id: 'm1', role: 'tool', toolCallId: 'c1', content, isError: false },
    }, { surfaceOp: 'append' });
    await service.evidence.commit(rec.ref, ev);
    await Promise.all([service.restore(s), service.restore(s)]);
    const expectedChars = [...service.results.values()].reduce((n, it) => n + it.source.length, 0);
    assert.equal(service.results.size, 1);
    assert.equal(service.cachedCharacters, expectedChars);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('CE-I01: imageOffloadTargets preserves exact object identity among duplicate-content images in one message', () => {
  const att = { attachmentId: 'same', width: 100, height: 100, mediaType: 'image/png', bytes: 10 };
  const p = { type: 'image', attachment: att };
  const q = { type: 'image', attachment: { ...att } };
  const origMsg = { id: 'm1', role: 'user', content: [p, q] };
  const projMsg = { id: 'm1', role: 'user', content: [q] };
  const event = { seq: 0, type: 'user/message', data: origMsg };
  const session = { surface: { nodes: [0] }, eventAt: () => event, deriveEventMessage: () => origMsg };
  const selected = requestImages([projMsg]);
  assert.deepEqual(imageOffloadTargets(session, selected), [{ seq: 0, imageIndexes: [1] }]);
});

test('CE-E01/E02/E03/E04: evidence tail, query UTF-16 well-formedness, search/read parity, and page-1 hit inclusion', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omd-ce-ev-'));
  const store = new EvidenceStore(dir);
  try {
    const makeSessionWithRef = async (id, text) => {
      const s = new FixtureSession(id);
      const content = [{ type: 'text', text }];
      const rec = await store.save({ sessionId: s.id, callId: 'c1', tool: 'read', args: {}, text, complete: true });
      await store.prepare(rec.ref, content);
      s.append('tool/call', { callId: 'c1', name: 'read', arguments: '{}' });
      const ev = s.append('tool/result', {
        message: { id: 'm1', role: 'tool', toolCallId: 'c1', content, isError: false },
      }, { surfaceOp: 'append' });
      await store.commit(rec.ref, ev);
      return { s, rec };
    };

    // E-01: tail page 1 always ends at text.length and is well-formed
    const t1 = '😀' + 'x'.repeat(255);
    const { s: s1, rec: r1 } = await makeSessionWithRef('e1', t1);
    const p1 = await store.read(s1, { rawRef: r1.ref, mode: 'tail', maxChars: 256 });
    assert.equal(p1.endCharacter, t1.length);
    assert.equal(p1.hasMore, false);
    assert.equal(p1.text.isWellFormed(), true);

    // E-02: query slice never starts on a lone low surrogate
    const t2 = '😀' + 'x'.repeat(239) + 'z';
    const { s: s2, rec: r2 } = await makeSessionWithRef('e2', t2);
    const p2 = await store.read(s2, { rawRef: r2.ref, mode: 'query', query: 'z' });
    assert.equal(p2.text.isWellFormed(), true);
    assert.ok(p2.text.includes('z'));

    // E-03: direct query read and evidence search agree on long-s (ſ vs s)
    const { s: s3, rec: r3 } = await makeSessionWithRef('e3', 'ſ');
    const qRead = await store.read(s3, { rawRef: r3.ref, mode: 'query', query: 's' });
    const qSearch = await store.search(s3, { query: 's' });
    assert.equal(Boolean(qRead.matched ?? qRead.text.length > 0), qSearch.matchedRecords > 0);

    // E-04: query page 1 with maxLines=1 still contains the matched hit
    const { s: s4, rec: r4 } = await makeSessionWithRef('e4', '\nz');
    const p4 = await store.read(s4, { rawRef: r4.ref, mode: 'query', query: 'z', maxLines: 1 });
    assert.ok(p4.text.includes('z'), `expected page 1 to include 'z', got ${JSON.stringify(p4.text)}`);

    let serial = 0;
    await forAll(gen.record({
      prefix: gen.unicodeString(0, 260),
      needle: gen.oneOf('NEEDLE', '中文命中', 'x99'),
      suffix: gen.unicodeString(0, 60),
      maxLines: gen.int(1, 5),
    }), async ({ prefix, needle, suffix, maxLines }) => {
      const cleanPrefix = prefix.replace(/[\uD800-\uDFFF]/g, '😀');
      const cleanSuffix = suffix.replace(/[\uD800-\uDFFF]/g, '🧪');
      const body = cleanPrefix + '\n' + needle + cleanSuffix;
      const { s, rec } = await makeSessionWithRef(`pbt-${++serial}`, body);
      const qRes = await store.read(s, { rawRef: rec.ref, mode: 'query', query: needle, maxLines, maxChars: 256 });
      assert.equal(qRes.text.isWellFormed(), true);
      assert.ok(qRes.text.toLowerCase().includes(needle.toLowerCase()));
      const tailRes = await store.read(s, { rawRef: rec.ref, mode: 'tail', maxChars: 256 });
      assert.equal(tailRes.text.isWellFormed(), true);
      assert.equal(tailRes.endCharacter, body.length);
    }, { runs: 25, label: 'evidence E-01/E-02/E-04 invariants' });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('ADV-2/3/4: original-search handles unbounded ASCII phrases, supplementary-plane Han, and concurrent warm extension', async () => {
  const freeze = v => { if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
  clearOriginalSearchCache();
  try {
    // ADV-2: "foo bar" inside "xfoo barz"
    const s1 = new FixtureSession('adv-2');
    user(s1, 'xfoo barz');
    const f1 = { id: s1.id, header: s1.header, inheritedEventCount: 0, snapshotEvents: () => freeze(structuredClone(s1.snapshotEvents())) };
    assert.deepEqual(await searchOriginal(f1, { query: 'foo bar' }), await searchOriginal(s1, { query: 'foo bar' }));
    assert.equal((await searchOriginal(f1, { query: 'foo bar' })).totalMatches, 1);

    // ADV-3: supplementary-plane Han "𠀀中文"
    const s2 = new FixtureSession('adv-3');
    user(s2, '𠀀中文');
    const f2 = { id: s2.id, header: s2.header, inheritedEventCount: 0, snapshotEvents: () => freeze(structuredClone(s2.snapshotEvents())) };
    assert.deepEqual(await searchOriginal(f2, { query: '𠀀中文' }), await searchOriginal(s2, { query: '𠀀中文' }));
    assert.equal((await searchOriginal(f2, { query: '𠀀中文' })).totalMatches, 1);

    // ADV-4: concurrent extension of warm index never duplicates events
    const s3 = new FixtureSession('adv-4');
    user(s3, 'alpha');
    const e0 = freeze(structuredClone(s3.snapshotEvents()[0]));
    let snap = Object.freeze([e0]);
    const f3 = { id: s3.id, header: s3.header, inheritedEventCount: 0, snapshotEvents: () => snap };
    assert.equal((await searchOriginal(f3, { query: 'alpha' })).totalMatches, 1);
    user(s3, 'beta');
    const e1 = freeze(structuredClone(s3.snapshotEvents()[1]));
    snap = Object.freeze([e0, e1]);
    const [rA, rB] = await Promise.all([searchOriginal(f3, { query: 'beta' }), searchOriginal(f3, { query: 'BETA' })]);
    assert.equal(rA.totalMatches, 1);
    assert.equal(rB.totalMatches, 1);
    assert.deepEqual(rA.results.map(r => r.seq), [1]);
    assert.deepEqual(rB.results.map(r => r.seq), [1]);
  } finally { clearOriginalSearchCache(); }
});

test('ADV-5: evidence query mode preserves exact UTF-16 offsets when text contains U+0130 (İ)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'omd-adv-5-'));
  const store = new EvidenceStore(dir);
  try {
    const body = 'İ'.repeat(300) + 'needle';
    const s = new FixtureSession('adv-5');
    const content = [{ type: 'text', text: body }];
    const rec = await store.save({ sessionId: s.id, callId: 'c1', tool: 'read', args: {}, text: body, complete: true });
    await store.prepare(rec.ref, content);
    s.append('tool/call', { callId: 'c1', name: 'read', arguments: '{}' });
    const ev = s.append('tool/result', { message: { id: 'm1', role: 'tool', toolCallId: 'c1', content, isError: false } }, { surfaceOp: 'append' });
    await store.commit(rec.ref, ev);
    const page = await store.read(s, { rawRef: rec.ref, mode: 'query', query: 'needle' });
    assert.ok(page.text.includes('needle'));
    assert.ok(page.startCharacter <= 300 && page.endCharacter === body.length);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('ADV-6/7/8/9: MonitorLedger DST midnight buckets, null vs SOH model keys, compensated duration sum, and non-replace timing isolation', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omd-adv-mon-'));
  const prevTz = process.env.TZ;
  const ledger = new MonitorLedger(dir, { now: () => 1000 });
  try {
    // ADV-7: null vs '\x01' models remain distinct
    ledger.append({ id: 'm1', sessionId: 'A', kind: 'main', source: 'native', at: 100, provider: 'p', model: null, durationMs: 1000000000 });
    ledger.append({ id: 'm2', sessionId: 'A', kind: 'main', source: 'native', at: 101, provider: 'p', model: '\x01', durationMs: 0.00000005 });
    ledger.append({ id: 'm3', sessionId: 'A', kind: 'main', source: 'native', at: 102, provider: 'p', model: '\x01', durationMs: 0.00000005 });
    const grp = ledger.metricGroups('1=1', []);
    assert.equal(grp.models.length, 2);
    // ADV-8: compensated sum matches SQLite SUM()
    assert.equal(grp.totals.durationMs, 1000000000.0000001);

    // ADV-9: non-replace duplicate from different session cannot attach firstTokenMs
    ledger.append({ id: 'dup-id', sessionId: 'A', kind: 'main', source: 'native', at: 200 });
    ledger.append({ id: 'dup-id', sessionId: 'B', kind: 'main', source: 'native', at: 200, firstTokenMs: 7 });
    const q = ledger.query([], new Set(), monitorQuery({ range: 'all' }, 300));
    assert.equal(q.activity.find(r => r.id === 'dup-id').firstTokenMs, null);

    // ADV-6: midnight DST gap in America/Sao_Paulo keeps Nov 4 and Nov 5 distinct
    process.env.TZ = 'America/Sao_Paulo';
    const d4 = Date.parse('2018-11-04T03:10:00Z'); // 01:10 local Nov 4
    const d5 = Date.parse('2018-11-05T02:10:00Z'); // 00:10 local Nov 5
    ledger.db.exec('DELETE FROM calls');
    ledger.append({ id: 'dst4', sessionId: 'A', kind: 'main', source: 'native', at: d4 });
    ledger.append({ id: 'dst5', sessionId: 'A', kind: 'main', source: 'native', at: d5 });
    ledger.overviewCache = null;
    const ov = ledger.overviewMetrics('1=1', [], undefined, '%Y-%m-%d');
    assert.deepEqual(ov.buckets.map(b => [b.label, b.calls]), [['2018-11-04', 1], ['2018-11-05', 1]]);
  } finally {
    if (prevTz === undefined) delete process.env.TZ; else process.env.TZ = prevTz;
    ledger.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('ADV-10/11/12/13/14: pricing NUL/offset isolation, AST caller mutability, warm article abort, and OpenCU async rejection', async () => {
  // ADV-10: NUL byte cannot collide provider/model cache keys
  assert.ok(monitorCallPrice({ provider: 'openai\0bogus', model: 'gpt-4o', usage: {} }, []));
  assert.equal(monitorCallPrice({ provider: 'openai', model: 'bogus\0gpt-4o', usage: {} }, []), null);

  // ADV-11: string offset does not poison numeric offset catalog cache
  const strPage = monitorPriceCatalog({ offset: '1', limit: 2 });
  const numPage = monitorPriceCatalog({ offset: 1, limit: 2 });
  assert.equal(typeof numPage.offset, 'number');
  assert.equal(numPage.items.length, 2);
  assert.equal(typeof strPage.offset, 'string');

  try {
    // ADV-12: AST result stays caller-mutable and never mutates cache
    const a1 = await structuralSearch('f(1); f(2);', 'javascript', 'f($A)');
    assert.equal(a1.matches.length, 2);
    a1.matches.pop();
    const a2 = await structuralSearch('f(1); f(2);', 'javascript', 'f($A)');
    assert.equal(a2.matches.length, 2);

    // ADV-13: warm articleView honors synchronous abort after call
    const html = '<article><p>' + 'A readable sentence for extraction. '.repeat(30) + '</p></article>';
    await articleView(html, 'https://example.invalid/');
    const ac = new AbortController();
    const p = articleView(html, 'https://example.invalid/', ac.signal);
    ac.abort('stop');
    await assert.rejects(p, err => err === 'stop');
  } finally {
    await closeToolComputations();
  }

  // ADV-14: OpenCU request() returns rejected promise rather than throwing synchronously when getConfig throws
  let failConfig = false;
  const rt = createPluginRuntime({ getConfig: () => { if (failConfig) throw new Error('config unavailable'); return { dataDir: tmpdir() }; } });
  try {
    failConfig = true;
    const promise = rt.request('state', {});
    assert.equal(typeof promise?.then, 'function');
    await assert.rejects(promise, /config unavailable/);
  } finally {
    failConfig = false;
    await rt.close();
  }
});
