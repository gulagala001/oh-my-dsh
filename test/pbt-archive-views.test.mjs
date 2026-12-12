import test from 'node:test';
import assert from 'node:assert/strict';
import { forAll, gen } from './helpers/pbt.mjs';
import { estimateText, textPrefixLength } from '../src/metering/estimate.mjs';
import { EvidenceStore } from '../src/result-reduction/evidence.mjs';
import { dataView, repeatedLines } from '../src/result-reduction/reducers.mjs';
import { matchPage, registerContextViews } from '../src/result-reduction/views.mjs';

// These properties exercise the same paging functions as the disk-backed
// lifecycle tests. Deterministic records let us vary every character boundary.
const session = { id: 's', snapshotEvents: () => [] };
function pages(texts) {
  const records = texts.map((text, i) => ({ text, ref: 'r' + i, sourceHash: 'h' + i, tool: 'read', terms: [], complete: true, committed: true }));
  return Object.assign(Object.create(EvidenceStore.prototype), {
    list: async () => records, meta: async ref => records.find(r => r.ref === ref),
    access: () => true, text: async record => record.text,
  });
}

test('5c550297 — token-limited previews fit the longest complete Unicode prefix', () =>
  forAll(gen.record({ text: gen.unicodeString(0, 250), limit: gen.nat(250), tokens: gen.nat(200) }), ({ text, limit, tokens }) => {
    for (const budget of [tokens, Infinity]) {
      const n = textPrefixLength(text, limit, budget);
      const shown = text.slice(0, n), next = text.slice(0, n + (text.codePointAt(n) > 0xffff ? 2 : 1));
      assert.ok(shown.isWellFormed() && n <= limit && estimateText(shown) <= budget);
      assert.ok(n === text.length || next.length > limit || estimateText(next) > budget);
    }
  }, { runs: 600 }));

test('head and range cursors recover exact source without gaps, duplicated code units or empty pages', () =>
  forAll(gen.record({ body: gen.unicodeString(1, 1400), line: gen.int(1, 15), maxLines: gen.int(1, 8), maxChars: gen.int(256, 405) }),
    async ({ body, line, maxLines, maxChars }) => {
      const store = pages([body]);
      for (const mode of ['head', 'range']) {
        const startLine = mode === 'range' ? line : 1;
        const args = { rawRef: 'r0', mode, startLine, maxLines, maxChars };
        const expected = body.split('\n').slice(startLine - 1).join('\n');
        let text = '', cursor, end = body.length - expected.length;
        do {
          const page = await store.read(session, { ...args, cursor });
          assert.ok(page.text.isWellFormed() && page.text.length <= maxChars);
          assert.equal(page.startCharacter, end);
          assert.equal(page.startLine, body.slice(0, end).split('\n').length);
          assert.equal(page.endCharacter, end + page.text.length);
          assert.equal(page.hasMore, Boolean(page.nextCursor));
          if (page.hasMore) assert.ok(page.endCharacter > end);
          end = page.endCharacter;
          cursor = page.nextCursor;
          text += page.text;
        } while (cursor);
        assert.equal(text, expected);
      }
    }));

test('literal query reserves enough characters and lines for any fitting multiline hit', () =>
  forAll(gen.record({ left: gen.unicodeString(0, 320), needle: gen.unicodeString(15, 105), lines: gen.nat(6), extra: gen.nat(4) }),
    async ({ left, needle, lines, extra }) => {
      const query = 'Ω' + needle + '\n'.repeat(lines) + '🪴end';
      const prefix = left + '🚀' + 'x'.repeat(239);
      const store = pages([prefix + query + 'tail']);
      const maxLines = query.split('\n').length + extra;
      const page = await store.read(session, { rawRef: 'r0', query, mode: 'query', maxChars: 256, maxLines });
      assert.ok(page.text.isWellFormed() && page.text.includes(query));
      assert.ok(page.text.length <= 256);
    }));

test('search returns stable ordered pages, matching counts and intact UTF-16 snippets', () =>
  forAll(gen.record({ flags: gen.array(gen.bool(), 1, 24), limit: gen.int(1, 8) }), async ({ flags, limit }) => {
    const texts = flags.map((hit, i) => hit ? '\n'.repeat(i) + '😀' + 'x'.repeat(119) + 'hit' + 'y'.repeat(476) + '😀' : 'miss');
    const store = pages(texts), expected = flags.flatMap((hit, i) => hit ? ['r' + i] : []);
    let cursor;
    const ids = [];
    do {
      const page = await store.search(session, { query: 'HiT', cursor, limit });
      for (const hit of page.results) {
        assert.ok(hit.snippet.isWellFormed() && hit.snippet.includes('hit'));
        assert.equal(hit.startLine, Number(hit.rawRef.slice(1)) + 1);
        ids.push(hit.rawRef);
      }
      assert.equal(page.matchedRecords, expected.length);
      assert.ok(page.results.length <= limit && (!page.nextCursor || page.results.length === limit));
      cursor = page.nextCursor;
      if (cursor) await assert.rejects(store.search(session, { query: 'other', cursor, limit }), /游标/);
    } while (cursor);
    assert.deepEqual(ids, expected);
  }));

test('malformed or non-object cursors never silently restart a read or a search', () =>
  forAll(gen.oneOf('', '!', 'null', '0', 'false', '[]', '{}', gen.unicodeString(0, 40)), async value => {
    const cursor = Buffer.from(value).toString('base64url');
    const store = pages(['text']);
    await assert.rejects(store.read(session, { rawRef: 'r0', cursor }), /游标/);
    await assert.rejects(store.search(session, { query: 'text', cursor }), /游标/);
  }));

test('eb8eeade — invalid sources, missing query terms and impossible budgets trigger no native reads', () => {
  const tools = new Map(), calls = [];
  registerContextViews({ tools: { register: tool => tools.set(tool.name, tool), get: name => calls.push(name) } }, {
    optimization: { enabled: () => true, limit: () => 12000, settled: () => calls.push('evidence') },
  });
  const exec = { agent: { session }, signal: new AbortController().signal };
  return forAll(gen.record({ blank: gen.oneOf('', ' ', '\t\n', '　'), size: gen.oneOf(gen.int(-5, 255), gen.int(48001, 90000)) }),
    async ({ blank, size }) => {
      for (const args of [{ file: blank }, { url: blank }, { rawRef: blank }, { files: ['a', blank] }, { file: 'a', url: 'x' },
        { file: 'a', maxChars: size }, { url: 'x', view: 'query', query: blank }]) {
        await assert.rejects(tools.get('context_view').execute({ view: 'raw', ...args }, exec), /空|选择|需要|范围|至少/);
      }
      await assert.rejects(tools.get('code_search').execute({ paths: ['f'], language: 'javascript', pattern: blank }, exec), /无效|invalid/);
      assert.deepEqual(calls, []);
    });
});

test('AST pages keep as many complete JSON members as the request budget admits', () =>
  forAll(gen.record({ texts: gen.array(gen.unicodeString(0, 180), 1, 32), tokens: gen.nat(1600), limit: gen.int(1, 32), offset: gen.nat(10) }),
    ({ texts, tokens, limit, offset }) => {
      const all = texts.map((text, i) => Object.freeze({ file: String(i), text }));
      const page = matchPage(all, offset, limit, text => textPrefixLength(text, 12000, tokens));
      const ref = all.slice(offset, offset + limit);
      while (ref.length > 1 && estimateText(JSON.stringify(ref)) > tokens) ref.pop();
      assert.equal(page.length, ref.length);
      if (page.length !== 1 || !page[0].partial) assert.deepEqual(page, ref);
      else {
        assert.ok(page[0].text.isWellFormed() && ref[0].text.startsWith(page[0].text));
        assert.ok(estimateText(page[0].text) <= tokens);
      }
    }));

test('exact-line runs match an independent grouped reference, even with CRLF and a final empty line', async () => {
  const runs = gen.array(gen.record({ line: gen.oneOf('x'.repeat(25), 'x'.repeat(26), '', 'same', gen.asciiString(24, 36)), count: gen.int(1, 9) }), 1, 35);
  await forAll(gen.record({ runs, cr: gen.bool() }), ({ runs, cr }) => {
    const text = runs.flatMap(({ line, count }) => Array(count).fill(line)).join(cr ? '\r\n' : '\n');
    const groups = [];
    text.split('\n').forEach((line, i) => {
      if (groups.at(-1)?.repeatExactLine === line) groups.at(-1).count++;
      else groups.push({ repeatExactLine: line, count: 1, firstLine: i + 1 });
    });
    const ref = groups.flatMap(g => g.count >= 4 && g.repeatExactLine.length > 24 ? [JSON.stringify(g)] : Array(g.count).fill(g.repeatExactLine)).join('\n');
    assert.equal(repeatedLines(text).text, ref);
  });
  const short = 'x\n'.repeat(250000);
  assert.equal(repeatedLines(short).text, short);
  const deep = '[0,0,' + '['.repeat(15000) + 'null' + ']'.repeat(15000) + ']';
  assert.equal(dataView(deep).text, deep);
});
