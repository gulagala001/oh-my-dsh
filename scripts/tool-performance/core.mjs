// Compare complete projections against another source tree with the same SDK.
// Run in a fresh process for each tree, with --out inside .local.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { cpus } from 'node:os';

const { values } = parseArgs({ options: Object.fromEntries(['root', 'out', 'baseline', 'size', 'repeats'].map(key => [key, { type: 'string' }])) });
const root = resolve(values.root ?? fileURLToPath(new URL('../../', import.meta.url)));
const out = resolve(values.out || '');
assert(values.out && out.split(/[\\/]/).includes('.local'), 'Supply --out inside a .local directory');
const size = Number(values.size ?? 20000), repeats = Number(values.repeats ?? 15);
assert(Number.isSafeInteger(size) && size >= 1000 && size <= 100000);
assert(Number.isSafeInteger(repeats) && repeats >= 3 && repeats <= 50 && (repeats + 1) * 20 < size);
const load = path => import(pathToFileURL(join(root, 'src', path)));
const { MonitorLedger, monitorQuery } = await load('monitor-ledger.mjs');
const { measureRequest, ESTIMATOR_VERSION } = await load('metering/estimate.mjs');
mkdirSync(dirname(out), { recursive: true });
const dir = mkdtempSync(join(dirname(out), 'ledger-'));
const now = Date.UTC(2026, 9, 25, 12), ledger = new MonitorLedger(dir, { now: () => now });
const hash = data => createHash('sha256').update(data).digest('hex');
const tasks = Math.min(3000, Math.floor(size / 5)), schemas = Math.min(5000, Math.floor(size / 5));
const workload = { size, repeats, tasks, schemas, consoleRows: 100, preparationEvents: 128, now, node: process.version, cpu: cpus()[0].model, tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  harness: hash(readFileSync(fileURLToPath(import.meta.url))) };
const report = { workload, estimatorVersion: ESTIMATOR_VERSION, cases: {} };
const before = values.baseline && JSON.parse(readFileSync(values.baseline));
if (before) assert.deepEqual(before.workload, workload);

function run(name, read) {
  const times = [], digest = createHash('sha256');
  let prev;
  for (let i = 0; i <= repeats; i++) {
    const t = performance.now();
    const result = read(i, prev);
    times.push(performance.now() - t);
    // The input fingerprint changes when metering code changes. Verify it per build.
    if (name === 'request-growth') assert.equal(result.estimatorVersion, ESTIMATOR_VERSION);
    digest.update(JSON.stringify(result, (key, value) => {
      if (name === 'request-growth' && key === 'estimatorVersion') return undefined;
      return !value || Array.isArray(value) || typeof value !== 'object' ? value
        : Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]]));
    }));
    prev = result;
  }
  const cold = times.shift();
  const sorted = [...times].sort((a, b) => a - b);
  const record = { cold, p50: sorted[Math.ceil(repeats * .5) - 1], p95: sorted[Math.ceil(repeats * .95) - 1], times, sha256: digest.digest('hex') };
  if (before) {
    assert.equal(record.sha256, before.cases[name]?.sha256, 'Result mismatch for ' + name);
    record.warmSpeedup = before.cases[name].p50 / record.p50;
  }
  report.cases[name] = record;
  console.log(name, 'cold', cold.toFixed(3), 'warm p50', record.p50.toFixed(3), 'p95', record.p95.toFixed(3), 'ms', record.warmSpeedup?.toFixed(2) ?? '');
}

try {
  assert(ledger.db, ledger.error);
  ledger.db.exec('BEGIN');
  for (let i = 0; i < size; i++) {
    const at = now - i * 15000, kind = ['main', 'prepare', 'dream', 'subagent'][i % 4];
    const usage = { inputTokens: i % 8192, outputTokens: i % 101, cacheReadTokens: i % 256, cacheWriteTokens: i % 5 ? 0 : undefined };
    assert(ledger.append({ id: 'r' + i, sessionId: 's' + (i % 31), at, kind, model: 'm' + (i % 9), provider: 'p' + (i % 3),
      source: 'native', usage, status: i % 13 === 0 ? 'error' : 'success', durationMs: i % 2000, firstTokenMs: i % 20 }), ledger.error);
    assert(ledger.appendEvent({ id: 'e' + i, sessionId: 'shared', at, kind: 'toolOptimization',
      data: { at, status: 'success', estimatedSavedTokens: i % 100, rules: [{ rule: 'text', saved: i % 100 }] } }), ledger.error);
  }
  ledger.db.exec('COMMIT');
  const read = (opts, cursor) => ledger.query([], new Set(), monitorQuery({ range: 'all', limit: 20, cursor }, now), undefined, opts);
  run('calls-pages', (i, prev) => { if (i) assert(prev.nextCursor); return read({ callsOnly: true }, prev?.nextCursor); });
  run('usage', () => read({ usageOnly: true }));
  run('overview', () => read({}));
  run('optimization', () => ledger.optimizationSnapshot('shared'));
  // Each request adds a fresh user message to an immutable conversation prefix.
  const messages = Array.from({ length: 128 }, (_, i) => Object.freeze({ role: i % 2 ? 'assistant' : 'user',
    content: Object.freeze([Object.freeze({ type: 'text', text: '第' + i + '条记录 ' + 'data 0123456789 日志内容。'.repeat(160) })]) }));
  run('request-growth', i => measureRequest({ system: 'session', messages: [...messages, { role: 'user', content: [{ type: 'text', text: 'question ' + i }] }] }));
  const ui = await load('client/console/model.mjs');
  const rows = Array.from({ length: workload.consoleRows }, (_, i) => ({
    at: now - i * 360521, usage: { inputTokens: 900 + i, outputTokens: i, cacheReadTokens: 250, cacheWriteTokens: 0 },
    cost: { amount: i / 1300, currency: 'USD' },
  }));
  run('console-format', () => rows.map(({ at, usage, cost }) =>
    [ui.clock(at), ui.date(at), ui.money(cost), ui.tokenAmount(usage), ui.cacheRatio(usage)]));
  const { currentTasks } = await load('tasks.mjs');
  const { createTodoStore } = await load('todolist.mjs');
  const excerpts = Array.from({ length: tasks }, (_, i) => Object.freeze({ id: 'E' + (i + 1), text: 'Task ' + i, msg: i + 1 }));
  const ledgerTasks = excerpts.map(({ id, text }, i) => Object.freeze({ id: 'T' + (i + 1), title: text, done: i % 3 === 0,
    anchor: Object.freeze({ excerpt: id, start: 0, end: text.length }), links: Object.freeze([]) }));
  const events = Object.freeze([Object.freeze({ type: 'todo/write', seq: 0,
    data: Object.freeze({ excerpts: Object.freeze(excerpts), tasks: Object.freeze(ledgerTasks) }) })]);
  const session = { id: 'tasks', snapshotEvents: () => events }, todos = createTodoStore();
  run('task-projection', () => currentTasks(session));
  run('task-tree', () => todos.execTaskMap(session, { op: 'view' }));
  const { selectCatalog } = await load('result-reduction/catalog.mjs');
  const agent = { session }, hub = { optimization: { enabled: () => true } };
  const available = [{ name: 'tool_find' }, ...Array.from({ length: schemas }, (_, i) => ({ name: (i % 2 ? 'mcp__demo__' : 'native_') + i }))];
  // Discovery copy can change independently of which declarations each
  // agent sees. Check both complete ordered lists and report the copy cost.
  run('catalog-selection', () => {
    const { tools, hidden, notice } = selectCatalog({}, hub, agent, available);
    assert(notice.includes('tool_find') && notice.includes(String(hidden.length)));
    report.discoveryNotice = { characters: notice.length, sha256: hash(notice) };
    return { tools, hidden };
  });
  const { prepareCandidate } = await load('context/core.mjs');
  const { FixtureSession } = await import(pathToFileURL(join(root, 'test/context-fixture.mjs')));
  const history = new FixtureSession('prepare');
  for (let i = 0; i < workload.preparationEvents; i++) {
    history.append('assistant/message', { message: { id: String(i), role: 'assistant', source: { kind: 'model' },
      content: [{ type: 'text', text: 'Work item ' + i + ' 已验收。' }] } }, { surfaceOp: 'append' });
  }
  const state = { records: [] }, pairing = { before: () => true, after: () => true };
  const cfg = { keepTailEvents: 8, digestWindow: 16, preprocessBoundaries: true };
  run('preparation-window', i => {
    const minimumEvents = 96 + i % 8;
    const candidate = prepareCandidate(history, state, cfg, pairing, { minimumEvents });
    assert.equal(candidate.length, minimumEvents);
    return candidate;
  });
  const { ResultReduction } = await load('result-reduction/service.mjs');
  const preview = '验证 a text preview bounded by the current session input budget. '.repeat(1000);
  const receiver = { hub: { context: { adapter: { catalogBudget: () => 6000 } } } };
  run('preview-fit', () => ResultReduction.prototype.limit.call(receiver, session, 48000, preview));
  writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
} finally { ledger.close(); rmSync(dir, { recursive: true, force: true }); }
