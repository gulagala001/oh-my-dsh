// Property-based tests covering historical metering, usage receipts, MonitorLedger, and MonitorPricing bug fixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { forAll, gen } from './helpers/pbt.mjs';
import { estimateText, textUpperBound, inputBudget } from '../src/metering/estimate.mjs';
import { usageReceipt, usageContribution, measureRowUsage, USAGE_FIELDS } from '../src/metering/usage.mjs';
import { validUsageSQL, inputSQL, knownInputSQL, knownTotalSQL, cacheMeasuredSQL } from '../src/metering/usage-sql.mjs';
import { MonitorLedger, monitorQuery } from '../src/monitor-ledger.mjs';
import { monitorCallPrice, monitorPriceCatalog, monitorCostCacheKey } from '../src/monitor-pricing.mjs';

function refEstimateText(value) {
  const text = String(value ?? '');
  let ascii = 0, other = 0;
  for (const ch of text) {
    if (ch.codePointAt(0) < 128) ascii++;
    else other += /[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/u.test(ch) ? 1 : Buffer.byteLength(ch) / 2;
  }
  return Math.ceil(ascii / 4 + other);
}

test('PBT-P7: estimateText matches reference bit-for-bit, is integer, bounded, and subadditive', async () => {
  await forAll(gen.record({ a: gen.unicodeString(0, 60), b: gen.unicodeString(0, 60) }), ({ a, b }) => {
    const ea = estimateText(a), eb = estimateText(b), eab = estimateText(a + b);
    assert.equal(ea, refEstimateText(a));
    assert.equal(eb, refEstimateText(b));
    assert.equal(eab, refEstimateText(a + b));
    assert.ok(Number.isSafeInteger(ea) && ea >= 0);
    assert.ok(ea <= textUpperBound(a));
    assert.ok(eab <= ea + eb + 1, 'subadditive up to ceil rounding');
  }, { runs: 150, label: 'estimateText exact equivalence & bounds' });
});

test('PBT-P8: measureRowUsage matches SQLite usage-sql.mjs 100% bit-for-bit across valid/partial/inconsistent rows', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE t(${USAGE_FIELDS.map(f => `${f} REAL`).join(',')})`);
  const insert = db.prepare(`INSERT INTO t VALUES(?,?,?,?,?,?)`);
  const query = db.prepare(`SELECT (${validUsageSQL}) v, (${inputSQL}) it, (${knownInputSQL}) ki, (${knownTotalSQL}) kt, (${cacheMeasuredSQL}) cm FROM t`);
  const clear = db.prepare('DELETE FROM t');
  const valGen = gen.oneOf(null, 0, 1, 5, 10, 25, 100, -1, 1.5, Number.MAX_SAFE_INTEGER);
  const rowGen = gen.record({
    inputTokens: valGen, outputTokens: valGen, cacheReadTokens: valGen,
    cacheWriteTokens: valGen, reasoningTokens: valGen, totalTokens: valGen,
  });
  try {
    await forAll(rowGen, r => {
      clear.run();
      insert.run(r.inputTokens, r.outputTokens, r.cacheReadTokens, r.cacheWriteTokens, r.reasoningTokens, r.totalTokens);
      const sqlRow = query.get();
      const jsRow = measureRowUsage(r.inputTokens, r.outputTokens, r.cacheReadTokens, r.cacheWriteTokens, r.reasoningTokens, r.totalTokens);
      assert.equal(jsRow.valid, Boolean(sqlRow.v), `valid mismatch for ${JSON.stringify(r)}`);
      assert.equal(jsRow.inputTotal, sqlRow.it, `inputTotal mismatch for ${JSON.stringify(r)}`);
      assert.equal(jsRow.knownInput, sqlRow.ki, `knownInput mismatch for ${JSON.stringify(r)}`);
      assert.equal(jsRow.knownTotal, sqlRow.kt, `knownTotal mismatch for ${JSON.stringify(r)}`);
      assert.equal(jsRow.cacheMeasured, Boolean(sqlRow.cm), `cacheMeasured mismatch for ${JSON.stringify(r)}`);

      // Also check usageReceipt & usageContribution safety invariants
      const rec = usageReceipt(r);
      if (rec.inconsistent) {
        assert.equal(rec.inputTotalTokens, null);
        assert.equal(rec.totalTokens, null);
        assert.equal(rec.knownTotalTokens, null);
      }
      const contrib = usageContribution(r);
      assert.equal(contrib.calls, 1);
      if (contrib.cacheMeasuredCalls === 1) {
        assert.ok(contrib.cacheMeasuredInputTokens > 0 && contrib.cacheMeasuredReadTokens <= contrib.cacheMeasuredInputTokens);
      }
    }, { runs: 250, label: 'measureRowUsage === usage-sql.mjs' });
  } finally { db.close(); }
});

test('PBT-P9/P10: MonitorLedger group conservation, cache coherence, and cursor pagination completeness', async () => {
  const callGen = gen.record({
    sessionId: gen.oneOf('s1', 's2', 's3'),
    kind: gen.oneOf('main', 'subagent', 'compaction', 'dream'),
    provider: gen.oneOf('openai', 'anthropic', 'deepseek'),
    model: gen.oneOf('gpt-4o', 'claude-sonnet-4', 'deepseek-chat'),
    status: gen.oneOf('ok', 'error', 'cancelled'),
    offsetMs: gen.int(0, 86400 * 3 * 1000),
    durationMs: gen.oneOf(null, 0, 50, 400),
    inputTokens: gen.oneOf(null, 0, 100, 500),
    outputTokens: gen.oneOf(null, 0, 20, 150),
    cacheReadTokens: gen.oneOf(null, 0, 50),
    cacheWriteTokens: gen.oneOf(null, 0, 30),
  });
  const batchGen = gen.record({
    calls: gen.array(callGen, 1, 25),
    limit: gen.int(1, 7),
  });
  const now = Date.UTC(2026, 9, 25, 12, 0, 0);
  await forAll(batchGen, ({ calls, limit }) => {
    const dir = mkdtempSync(join(tmpdir(), 'omd-pbt-ledger-'));
    const ledger = new MonitorLedger(dir, { now: () => now });
    try {
      ledger.db.exec('BEGIN');
      calls.forEach((c, idx) => {
        const usage = {
          ...(c.inputTokens !== null ? { inputTokens: c.inputTokens } : {}),
          ...(c.outputTokens !== null ? { outputTokens: c.outputTokens } : {}),
          ...(c.cacheReadTokens !== null ? { cacheReadTokens: c.cacheReadTokens } : {}),
          ...(c.cacheWriteTokens !== null ? { cacheWriteTokens: c.cacheWriteTokens } : {}),
        };
        ledger.append({
          id: `c-${idx}`, sessionId: c.sessionId, kind: c.kind, at: now - c.offsetMs,
          provider: c.provider, model: c.model, status: c.status, source: 'native',
          durationMs: c.durationMs, hasOutput: c.outputTokens > 0, usage,
        });
      });
      ledger.db.exec('COMMIT');

      const q = monitorQuery({ range: 'all', period: 'all', limit }, now + 1000);
      const costKey = monitorCostCacheKey([]);
      const costOf = call => {
        const p = monitorCallPrice(call, []);
        return p ? { currency: p.currency, amount: 0.01 } : null;
      };
      const cold = ledger.query([], new Set(), q, costOf, { costCacheKey: costKey });
      const warm = ledger.query([], new Set(), q, costOf, { costCacheKey: costKey });
      assert.deepEqual(warm, cold, 'warm cached query must equal cold query');

      // Conservation of call counts across EVERY grouping dimension
      assert.equal(cold.totals.calls, calls.length);
      for (const dim of ['components', 'models', 'providers', 'sessions']) {
        const sumCalls = cold.groups[dim].reduce((n, row) => n + row.calls, 0);
        assert.equal(sumCalls, cold.totals.calls, `group ${dim} call conservation`);
      }
      const seriesCalls = cold.series.reduce((n, row) => n + row.calls, 0);
      assert.equal(seriesCalls, cold.totals.calls, 'time-series call conservation');

      // Cursor pagination visits every call in exact (at DESC, id DESC) order
      const seen = new Set();
      let cursor = '';
      let prevAt = Infinity, prevId = '\uffff';
      for (let p = 0; p < 50; p++) {
        const page = ledger.query([], new Set(), monitorQuery({ range: 'all', period: 'all', limit, cursor }, now + 1000), costOf, { costCacheKey: costKey });
        for (const row of page.activity) {
          assert.ok(!seen.has(row.id), `duplicate activity row ${row.id}`);
          seen.add(row.id);
          assert.ok(row.at < prevAt || (row.at === prevAt && row.id < prevId), 'strict (at DESC, id DESC) order');
          prevAt = row.at; prevId = row.id;
        }
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      assert.equal(seen.size, calls.length, 'pagination must cover all calls');
    } finally {
      ledger.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, { runs: 25, label: 'MonitorLedger conservation & pagination' });
});

test('PBT-P11: MonitorPricing custom override isolation, determinism, and catalog pagination bounds', async () => {
  const priceGen = gen.record({
    provider: gen.oneOf('openai', 'anthropic', 'google', 'deepseek', 'custom-x'),
    model: gen.oneOf('gpt-4o', 'claude-sonnet-4', 'gemini-2.5-pro', 'deepseek-chat', 'nonexistent-model-xyz'),
    inputTokens: gen.nat(500000),
    customRate: gen.float(0.01, 100),
  });
  await forAll(priceGen, ({ provider, model, inputTokens, customRate }) => {
    const call = { provider, model, usage: { inputTokens, outputTokens: 100 } };
    const base1 = monitorCallPrice(call, []);
    const base2 = monitorCallPrice(call, []);
    assert.deepEqual(base1, base2, 'deterministic catalog pricing');

    const override = [{ provider, model, currency: 'CNY', inputTokens: customRate, outputTokens: customRate * 2 }];
    const custom = monitorCallPrice(call, override);
    assert.ok(custom);
    assert.equal(custom.source, 'custom');
    assert.equal(custom.currency, 'CNY');
    assert.equal(custom.inputTokens, customRate);
    // Catalog remains unpolluted after custom override
    assert.deepEqual(monitorCallPrice(call, []), base1);
  }, { runs: 80, label: 'MonitorPricing determinism & custom isolation' });

  await forAll(gen.record({ query: gen.oneOf('', 'claude', 'gpt', 'deepseek', 'zzz_no_match'), offset: gen.int(0, 50), limit: gen.int(1, 30) }), ({ query, offset, limit }) => {
    const a = monitorPriceCatalog({ query, offset, limit });
    const b = monitorPriceCatalog({ query, offset, limit });
    assert.deepEqual(a, b);
    assert.ok(a.items.length <= limit);
    assert.equal(a.items.length, Math.max(0, Math.min(limit, a.total - offset)));
  }, { runs: 40, label: 'monitorPriceCatalog bounds & cache equivalence' });
});

test('PBT-P11b: inputBudget is always non-negative and respects both inputLimit and window headroom', async () => {
  await forAll(gen.record({
    inputLimit: gen.oneOf(Infinity, gen.nat(200000)),
    contextWindow: gen.oneOf(undefined, gen.nat(200000)),
    maxTokens: gen.nat(50000),
    headroom: gen.nat(20000),
  }), cfg => {
    const b = inputBudget(cfg);
    assert.ok(b >= 0);
    assert.ok(b <= cfg.inputLimit);
    if (cfg.contextWindow !== undefined) assert.ok(b <= Math.max(0, cfg.contextWindow - cfg.maxTokens - cfg.headroom));
  }, { runs: 100, label: 'inputBudget bounds' });
});
