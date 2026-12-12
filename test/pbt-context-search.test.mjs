// Property-based tests covering historical context, original-search, compaction, and validation bug fixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { forAll, gen } from './helpers/pbt.mjs';
import { searchOriginal, clearOriginalSearchCache, originalEvent } from '../src/context/original-search.mjs';
import { decisionQuotes, validatePrepared, preparationStop } from '../src/context/core.mjs';
import { FixtureSession, user } from './context-fixture.mjs';

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

const wordPool = ['alpha', 'Beta', 'RUN_CODE', 'needle-lookup', 'a/b/c', 'foo_bar', '中文短词', '文件工具', '测试边界', 'K', 'ſ', 'İ', '😀', '[Foo]+(bar)'];

test('PBT-P1/P2/P3: original-search frozen index === mutable scan, pagination is exact, mutation invalidates cursor', async () => {
  const caseGen = gen.record({
    texts: gen.array(gen.array(gen.oneOf(...wordPool, 'plain', 'gap', '123'), 1, 6), 3, 18),
    query: gen.oneOf('alpha', 'beta', 'RUN_CODE', 'needle-lookup', 'a/b', '中文短词', '短词', '文件工具', '测试边', 'K', '[Foo]+(bar)', 'missing_xyz'),
    limit: gen.int(1, 5),
  });

  await forAll(caseGen, async ({ texts, query, limit }) => {
    clearOriginalSearchCache();
    const session = new FixtureSession('pbt-search');
    for (const parts of texts) user(session, parts.join(' '));
    const frozenEvents = deepFreeze(structuredClone(session.snapshotEvents()));
    const indexed = { id: session.id, header: session.header, inheritedEventCount: 0, snapshotEvents: () => frozenEvents };

    // P1: Frozen inverted index matches uncached mutable scan bit-for-bit on page 1 and all continuation pages
    let cursor;
    const seenSeqs = new Set();
    let lastScore = Infinity, lastSeq = -1, expectedTotal = null;
    for (let pageNo = 0; pageNo < 20; pageNo++) {
      const a = await searchOriginal(indexed, { query, limit, ...(cursor ? { cursor } : {}) });
      const b = await searchOriginal(session, { query, limit, ...(cursor ? { cursor } : {}) });
      assert.deepEqual(a, b, 'indexed search must match mutable scan bit-for-bit');
      if (expectedTotal === null) expectedTotal = a.totalMatches;
      assert.equal(a.totalMatches, expectedTotal, 'totalMatches stays constant across fixed-prefix pages');
      for (const r of a.results) {
        assert.ok(!seenSeqs.has(r.seq), `duplicate seq ${r.seq}`);
        seenSeqs.add(r.seq);
        assert.ok(r.score < lastScore || (r.score === lastScore && r.seq > lastSeq), 'strict (score DESC, seq ASC) ordering');
        lastScore = r.score; lastSeq = r.seq;
      }
      if (!a.nextCursor) break;
      cursor = a.nextCursor;
    }
    assert.equal(seenSeqs.size, expectedTotal, 'pagination must visit every matching event exactly once');

    // P2: Appending after page 1 preserves page 2 on frozen cursor
    const first = await searchOriginal(indexed, { query, limit });
    if (first.nextCursor) {
      user(session, `${query} appended_after_cursor`);
      const extended = Object.freeze([...frozenEvents, deepFreeze(structuredClone(session.snapshotEvents().at(-1)))]);
      const indexed2 = { ...indexed, snapshotEvents: () => extended };
      const nextA = await searchOriginal(indexed2, { query, limit, cursor: first.nextCursor });
      const nextB = await searchOriginal(session, { query, limit, cursor: first.nextCursor });
      assert.deepEqual(nextA, nextB);

      // P3: Mutating event 0 invalidates cursor
      const tampered = structuredClone(frozenEvents);
      tampered[0].data.content[0].text += ' TAMPERED';
      const tamperedSession = { ...indexed, snapshotEvents: () => deepFreeze(tampered) };
      await assert.rejects(searchOriginal(tamperedSession, { query, limit, cursor: first.nextCursor }), /快照已变化/);
    }
  }, { runs: 45, label: 'original-search equivalence & pagination' });
  clearOriginalSearchCache();
});

test('PBT-P4: reasoning-only and echo-tool events never leak into original search', async () => {
  const tokenGen = gen.asciiString(4, 16);
  await forAll(tokenGen, async raw => {
    const token = raw.replace(/[^a-zA-Z0-9_]/g, '') || 'SECRET_TOKEN';
    const session = new FixtureSession('pbt-echo');
    session.append('assistant/message', {
      message: { id: 'a1', role: 'assistant', source: { kind: 'model', model: 'm' },
        content: [{ type: 'reasoning', text: `hidden ${token}` }] },
    }, { surfaceOp: 'append' });
    session.append('tool/call', { callId: 'c-echo', name: 'recall', arguments: JSON.stringify({ query: token }) });
    session.append('tool/result', {
      message: { id: 'r1', role: 'tool', toolCallId: 'c-echo', content: [{ type: 'text', text: `echo ${token}` }] },
    }, { surfaceOp: 'append' });
    const res = await searchOriginal(session, { query: token });
    assert.equal(res.totalMatches, 0);
    assert.deepEqual(res.results, []);
  }, { runs: 30, label: 'no reasoning/echo leakage' });
});

test('PBT-P5: decisionQuotes is lossless, bounded <=600 UTF-16 units, never splits surrogate pairs', async () => {
  const chunkPiece = gen.oneOf(
    'a'.repeat(50), '句子结束。', 'sentence. ', 'line\n', '\uD83D\uDE80', '中'.repeat(40), 'x'.repeat(299),
  );
  await forAll(gen.array(chunkPiece, 1, 35), pieces => {
    const text = pieces.join('');
    const quotes = decisionQuotes(text);
    assert.equal(quotes.join(''), text, 'decisionQuotes must be lossless');
    for (const q of quotes) {
      assert.ok(q.length > 0 && q.length <= 600, `chunk length ${q.length} out of (0, 600]`);
      if (q.length > 0) {
        const lastCode = q.charCodeAt(q.length - 1);
        assert.ok(!(lastCode >= 0xd800 && lastCode <= 0xdbff), 'must not end with unpaired high surrogate');
      }
    }
  }, { runs: 100, label: 'decisionQuotes lossless & surrogate-safe' });
});

test('PBT-P6: validatePrepared accepts valid quoteIndex/verbatim quotes and rejects forged quotes or >12 decisions', async () => {
  const sourceGen = gen.record({
    body: gen.array(gen.oneOf('Keep strict compatibility.', '保留中文原话。', 'Use UTF-8 safely.\n', 'Check bounds.'), 1, 10),
    decisionCount: gen.int(0, 15),
    forged: gen.bool(),
  });
  await forAll(sourceGen, ({ body, decisionCount, forged }) => {
    const text = body.join(' ');
    const quotes = decisionQuotes(text);
    const sources = [{ seq: 1, text, quotes }];
    const decisions = Array.from({ length: decisionCount }, (_, i) => ({
      text: `Decision ${i}`,
      seq: 1,
      ...(forged ? { quote: 'FORGED_NEVER_IN_SOURCE_XYZ' } : { quoteIndex: i % quotes.length }),
    }));
    const payload = { summary: 'Valid summary', documents: [{ title: 'Doc', text: 'Body' }], decisions };
    if (decisionCount > 12 || (decisionCount > 0 && forged)) {
      assert.throws(() => validatePrepared(payload, sources));
    } else {
      const out = validatePrepared(payload, sources);
      assert.equal(out.summary, 'Valid summary');
      assert.equal(out.decisions?.length ?? 0, decisionCount);
      for (const d of out.decisions ?? []) assert.ok(text.includes(d.quote));
    }
  }, { runs: 80, label: 'validatePrepared soundness' });
});

test('PBT-P6b: preparationStop never splits an unmatched tool-call/tool-result pair', async () => {
  const seqGen = gen.array(gen.oneOf('user', 'tool_pair', 'open_tool'), 1, 20);
  await forAll(seqGen, actions => {
    const session = new FixtureSession('pbt-stop');
    let id = 0;
    for (const act of actions) {
      if (act === 'user') user(session, `msg ${++id}`);
      else if (act === 'tool_pair') {
        const cid = `c${++id}`;
        session.append('assistant/message', { message: { id: `a${id}`, role: 'assistant', content: [{ type: 'tool-call', id: cid, name: 'read', arguments: '{}' }] } }, { surfaceOp: 'append' });
        session.append('tool/result', { message: { id: `t${id}`, role: 'tool', toolCallId: cid, content: [{ type: 'text', text: 'ok' }] } }, { surfaceOp: 'append' });
      } else {
        const cid = `open${++id}`;
        session.append('assistant/message', { message: { id: `a${id}`, role: 'assistant', content: [{ type: 'tool-call', id: cid, name: 'read', arguments: '{}' }] } }, { surfaceOp: 'append' });
      }
    }
    const stop = preparationStop(session, { keepTailEvents: 2 });
    const pending = new Set();
    for (let i = 0; i < stop; i++) {
      const msg = session.deriveEventMessage(session.eventAt(session.surface.nodes[i]));
      if (msg?.role === 'tool') pending.delete(msg.toolCallId);
      for (const b of msg?.content || []) {
        if (b.type === 'tool-call') pending.add(b.id);
        else if (b.type === 'tool-result') pending.delete(b.toolCallId);
      }
    }
    assert.equal(pending.size, 0, 'preparationStop must leave zero pending unmatched tool calls in prefix');
  }, { runs: 60, label: 'preparationStop tool-call balance' });
});
