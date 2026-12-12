import { reportedUsage, usageFields, usageReceipt, measureRowUsage, USAGE_FIELDS } from './metering/usage.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { monitorActivityFingerprint } from './monitor-activity.mjs';
import { emptyOptimization, addOptimization } from './result-reduction/accounting.mjs';

const fields = USAGE_FIELDS;
const measurements = ['durationMs', 'inputTotalTokens', 'knownInputTokens', 'knownTotalTokens', 'cacheMeasuredInputTokens', 'cacheMeasuredReadTokens', ...fields];
const additive = ['calls', 'errors', 'cancelled', 'unmetered', 'usageUnreported', 'totalUnreported', 'outputUnreported', 'cacheMeasuredCalls',
  'inputUnreported', 'inputBucketUnreported', 'cacheUnreported', 'cacheWriteUnreported', 'durationUnreported', ...measurements];
const number = value => Number.isFinite(value) && value >= 0 ? value : null;
const text = (value, limit = 256) => typeof value === 'string' ? value.slice(0, limit) : null;
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
// All projections fold the same rows. Nullable fields distinguish absent
// measurements from reported zero. The empty range has zero for every field.
function createMetricAcc() {
  return {
    calls: 0, errors: 0, cancelled: 0, unmetered: 0, usageUnreported: 0, totalUnreported: 0, outputUnreported: 0,
    cacheMeasuredCalls: 0, cacheMeasuredInputTokens: null, cacheMeasuredReadTokens: null,
    inputBucketUnreported: 0, cacheUnreported: 0, cacheWriteUnreported: 0, durationUnreported: 0, inputUnreported: 0,
    durationMs: null, correction: 0, inputTotalTokens: null, knownInputTokens: null, knownTotalTokens: null,
    inputTokens: null, outputTokens: null, cacheReadTokens: null, cacheWriteTokens: null, reasoningTokens: null,
    totalTokens: null, peakContext: null,
  };
}
function addMetricRow(acc, status, durationMs, input, output, read, write, reasoning, total, m) {
  acc.calls++;
  if (status === 'error') acc.errors++;
  else if (status === 'cancelled') acc.cancelled++;
  if (m.cacheMeasured) {
    acc.cacheMeasuredCalls++;
    acc.cacheMeasuredInputTokens += m.inputTotal;
    acc.cacheMeasuredReadTokens += read;
  }
  if (!m.valid || total === null || output === null || m.inputTotal === null) acc.unmetered++;
  if (m.knownTotal === null) acc.usageUnreported++;
  if (total === null || !m.valid) acc.totalUnreported++;
  if (output === null || !m.valid) acc.outputUnreported++;
  if (input === null || !m.valid) acc.inputBucketUnreported++;
  if (read === null || !m.valid) acc.cacheUnreported++;
  if (write === null || !m.valid) acc.cacheWriteUnreported++;
  if (durationMs === null) acc.durationUnreported++;
  else {
    // Neumaier summation preserves fractional durations alongside large ones.
    const sum = acc.durationMs ?? 0, next = sum + durationMs;
    acc.correction += sum >= durationMs ? (sum - next) + durationMs : (durationMs - next) + sum;
    acc.durationMs = next;
  }
  if (m.inputTotal === null) acc.inputUnreported++;
  else {
    acc.inputTotalTokens += m.inputTotal;
    acc.peakContext = Math.max(acc.peakContext ?? 0, m.inputTotal);
  }
  if (m.knownInput !== null) acc.knownInputTokens += m.knownInput;
  if (m.knownTotal !== null) acc.knownTotalTokens += m.knownTotal;
  if (!m.valid) return;
  if (input !== null) acc.inputTokens += input;
  if (output !== null) acc.outputTokens += output;
  if (read !== null) acc.cacheReadTokens += read;
  if (write !== null) acc.cacheWriteTokens += write;
  if (reasoning !== null) acc.reasoningTokens += reasoning;
  if (total !== null) acc.totalTokens += total;
}
function finalizeMetric(acc, extra) {
  const { correction, ...row } = acc;
  if (row.durationMs !== null) row.durationMs += correction;
  return Object.assign(Object.create(null), extra, row.calls ? row : emptyMonitorMetric());
}
const sortByKnownDesc = (a, b) => (b.knownTotalTokens ?? -1) - (a.knownTotalTokens ?? -1);
function bucket(map, key) {
  let acc = map.get(key);
  if (!acc) map.set(key, acc = createMetricAcc());
  return acc;
}

function aggregate(db, where, args, view) {
  const full = view === 'group', legacy = view === 'legacy', usage = view === 'usage';
  const columns = full ? ',sessionId,provider,model' : legacy ? ',sessionId' : '';
  const order = usage ? ' ORDER BY kind' : legacy ? ' ORDER BY sessionId,kind' : '';
  const stmt = db.prepare(`SELECT kind key,status,durationMs,${fields.join(',')}${columns} FROM calls WHERE ${where}${order}`);
  const positional = typeof stmt.setReturnArrays === 'function';
  if (positional) stmt.setReturnArrays(true);
  const totals = createMetricAcc(), components = new Map(), sessions = new Map(), providers = new Map(), models = new Map();
  const scratch = {};
  for (const raw of stmt.iterate(...args)) {
    const [kind, status, ms, input, output, read, write, reasoning, total, session, provider, model] = positional ? raw
      : [raw.key, raw.status, raw.durationMs, ...fields.map(key => raw[key]), raw.sessionId, raw.provider, raw.model];
    const m = measureRowUsage(input, output, read, write, reasoning, total, scratch);
    if (full || view === 'calls') addMetricRow(totals, status, ms, input, output, read, write, reasoning, total, m);
    if (view === 'calls') continue;
    const key = legacy ? JSON.stringify([session, kind]) : kind;
    addMetricRow(bucket(components, key), status, ms, input, output, read, write, reasoning, total, m);
    if (!full) continue;
    addMetricRow(bucket(sessions, session), status, ms, input, output, read, write, reasoning, total, m);
    addMetricRow(bucket(providers, provider), status, ms, input, output, read, write, reasoning, total, m);
    let byModel = models.get(provider);
    if (!byModel) models.set(provider, byModel = new Map());
    addMetricRow(bucket(byModel, model), status, ms, input, output, read, write, reasoning, total, m);
  }
  if (view === 'calls') return [finalizeMetric(totals)];
  if (legacy) return [...components].map(([key, acc]) => {
    const [sessionId, kind] = JSON.parse(key);
    return finalizeMetric(acc, { sessionId, kind });
  });
  const rows = map => [...map].map(([key, acc]) => finalizeMetric(acc, { key })).sort(sortByKnownDesc);
  if (usage) return rows(components);
  const modelRows = [];
  for (const [provider, byModel] of models) for (const [model, acc] of byModel) {
    modelRows.push({ key: JSON.stringify([provider, model]), provider, model, ...finalizeMetric(acc) });
  }
  return { totals: finalizeMetric(totals), components: rows(components), models: modelRows.sort(sortByKnownDesc),
    providers: rows(providers), sessions: rows(sessions) };
}

// Public aggregate contract: durationMs: null | number; durationUnreported: number.
// Empty ranges and measured zero stay 0; calls without readings stay null.
// Mixed readings retain a known subtotal and count uncovered calls separately.
export const emptyMonitorMetric = () => Object.fromEntries([...additive, 'peakContext'].map(key => [key, 0]));
export function addMonitorMetric(target, value) {
  const calls = target.calls || 0, nextCalls = value?.calls || 0;
  const durationUnreported = number(target.durationUnreported) ?? (number(target.durationMs) === null ? calls : 0);
  for (const key of additive) {
    if (measurements.includes(key)) {
      const before = calls ? number(target[key]) : null, next = nextCalls ? number(value[key]) : null;
      target[key] = before === null && next === null ? (!calls && !nextCalls ? 0 : null) : (before || 0) + (next || 0);
    } else if (key === 'durationUnreported') {
      target[key] = durationUnreported + (number(value?.[key]) ?? (number(value?.durationMs) === null ? nextCalls : 0));
    } else target[key] = (target[key] || 0) + (number(value?.[key]) || 0);
  }
  const before = calls ? number(target.peakContext) : null, next = nextCalls ? number(value.peakContext) : null;
  target.peakContext = before === null && next === null ? (!calls && !nextCalls ? 0 : null) : Math.max(before || 0, next || 0);
  return target;
}

// Missing optional buckets stay missing. In particular a missing cache reading
// is not evidence of a cache miss, and reasoning is a subset of output.
export const reportedMonitorUsage = reportedUsage;
export const monitorUsage = usageFields;
export function monitorQuery(params, now = Date.now()) {
  const get = key => params instanceof URLSearchParams ? params.get(key) : params?.[key];
  const range = get('range') || 'session', period = get('period') || 'all', status = get('status') || 'all';
  if (!['session', 'all'].includes(range) || !['all', 'today', '7d', '30d'].includes(period) || !['all', 'error', 'cancelled', 'local', 'recovered'].includes(status)) throw Error('监控筛选无效');
  const limit = get('limit') == null ? 50 : Number(get('limit'));
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw Error('监控分页大小无效');
  const filter = Object.fromEntries(['provider', 'model', 'kind', 'query'].map(key => {
    const value = get(key) || '';
    if (typeof value !== 'string' || value.length > (key === 'query' ? 200 : 256)) throw Error('监控筛选过长');
    return [key, value === 'all' && key !== 'query' ? '' : value];
  }));
  const date = new Date(now); date.setHours(0, 0, 0, 0);
  if (period === '7d' || period === '30d') date.setDate(date.getDate() - (period === '7d' ? 6 : 29));
  const from = period === 'all' ? 0 : date.getTime();
  return { range, period, status, limit, from, to: now, session: text(get('session')), cursor: get('cursor') || '', ...filter };
}

export function monitorEventQuery(params, now = Date.now()) {
  const get = key => params instanceof URLSearchParams ? params.get(key) : params?.[key];
  const base = monitorQuery({ range: get('range'), period: get('period'), limit: get('limit') ?? 20, session: get('session') }, now);
  const status = get('status') || 'all', kind = get('kind') || '', query = get('query') || '', offset = Number(get('offset') || 0);
  if (!['all', 'success', 'error', 'skip', 'stale', 'running', 'info', 'local', 'recovered'].includes(status)) throw Error('事件筛选无效');
  if (kind.length > 64 || query.length > 200) throw Error('事件筛选过长');
  if (!Number.isInteger(offset) || offset < 0 || offset > 1e6) throw Error('事件分页无效');
  return { ...base, status, kind: kind === 'all' ? '' : kind, query, offset };
}

/** Derived metadata only; no messages, credentials or tool arguments are stored. */
export class MonitorLedger {
  constructor(directory, { now = Date.now } = {}) {
    this.now = now; this.error = null; this.imported = new Map(); this.closed = false; this.eventChanges = 0;
    this.callsCache = this.filtersCache = this.sessionIdsCache = this.groupCache = this.usageCache = null; this.legacyCache = null; this.legacyCountCache = null; this.overviewCache = null; this.costCache = null;
    try {
      mkdirSync(join(directory, 'monitor-v1'), { recursive: true, mode: 0o700 });
      this.db = new DatabaseSync(join(directory, 'monitor-v1', 'usage.sqlite'));
      // SQLite's localtime uses the C runtime time zone. On Windows that
      // can differ from Node's IANA time zone, including after a TZ change.
      this.db.function('omd_bucket', (at, grain) => bucketLabel(new Date(at), grain));
      // Monitoring must not delay execution behind another process's database lock.
      this.db.exec(`PRAGMA busy_timeout=50; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
        CREATE TABLE IF NOT EXISTS calls(id TEXT PRIMARY KEY,sessionId TEXT,kind TEXT NOT NULL,
          at REAL NOT NULL,provider TEXT,model TEXT,status TEXT NOT NULL,source TEXT NOT NULL,
          turn INTEGER,step INTEGER,eventSeq INTEGER,startedAt REAL,durationMs REAL,effort TEXT,error TEXT,
          inputTokens REAL,outputTokens REAL,cacheReadTokens REAL,cacheWriteTokens REAL,reasoningTokens REAL,totalTokens REAL);
        CREATE INDEX IF NOT EXISTS monitor_session_time ON calls(sessionId,at DESC,id);
        CREATE INDEX IF NOT EXISTS monitor_time ON calls(at DESC,id);
        CREATE INDEX IF NOT EXISTS monitor_filter_options ON calls(+provider,+model,+kind);
        CREATE TABLE IF NOT EXISTS call_timings(id TEXT PRIMARY KEY,firstTokenMs REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,sessionId TEXT,kind TEXT NOT NULL,at REAL NOT NULL,
          status TEXT NOT NULL,title TEXT,detail TEXT,count REAL,savedTokens REAL,inputTokens REAL,outputTokens REAL,data TEXT);
        CREATE INDEX IF NOT EXISTS events_session_time ON events(sessionId,at DESC,id);
        CREATE INDEX IF NOT EXISTS events_time ON events(at DESC,id);`);
      this.db.prepare('INSERT INTO metadata(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING').run('schema', '1');
      this.db.prepare('INSERT OR IGNORE INTO metadata(key,value) VALUES(?,?)').run('startedAt', String(now()));
      this.startedAt = Number(this.db.prepare('SELECT value FROM metadata WHERE key=?').get('startedAt').value);
      this.db.prepare('INSERT OR IGNORE INTO metadata(key,value) VALUES(?,?)').run('unharnessedLiveSince', String(now()));
      this.historyBefore = Number(this.db.prepare('SELECT value FROM metadata WHERE key=?').get('unharnessedLiveSince').value);
      const columns=['sessionId','kind','at','provider','model','status','source','turn','step','eventSeq','startedAt','durationMs','effort','error',...fields];
      const callFields = ['id', ...columns].join(',');
      const eventFields = 'id,sessionId,kind,at,status,title,detail,count,savedTokens,inputTokens,outputTokens,data';
      this.insert = this.db.prepare('INSERT OR IGNORE INTO calls(' + callFields + ') VALUES(' + Array(21).fill('?').join(',') + ')');
      this.replace=this.db.prepare('INSERT INTO calls(' + callFields + ') VALUES('+Array(21).fill('?').join(',')+') ON CONFLICT(id) DO UPDATE SET '+columns.map(key=>key+'=excluded.'+key).join(',')+' WHERE calls.sessionId IS excluded.sessionId AND calls.kind=excluded.kind AND calls.source=excluded.source AND ((excluded.eventSeq IS NOT NULL AND (calls.eventSeq IS NULL OR excluded.eventSeq>=calls.eventSeq)) OR (excluded.eventSeq IS NULL AND excluded.at>=calls.at))');
      this.insertTiming = this.db.prepare('INSERT OR IGNORE INTO call_timings(id,firstTokenMs) VALUES(?,?)');
      this.insertEvent = this.db.prepare('INSERT OR IGNORE INTO events(' + eventFields + ') VALUES(' + Array(12).fill('?').join(',') + ')');
      this.replaceEvent = this.db.prepare('INSERT INTO events(' + eventFields + ') VALUES(' + Array(12).fill('?').join(',') + ') ON CONFLICT(id) DO UPDATE SET status=excluded.status,title=excluded.title,detail=excluded.detail,data=excluded.data WHERE events.sessionId IS excluded.sessionId AND events.kind=excluded.kind');
    } catch (error) {
      this.error = String(error.message); try { this.db?.close(); } catch {} this.db = null;
    }
  }
  append(entry) {
    if (!this.db || this.closed) return false;
    try {
      const u = monitorUsage(reportedMonitorUsage(entry.usage, entry.hasOutput)), id = text(entry.id, 512) || randomUUID();
      if (entry.source === 'native' && !entry.hasOutput && !Object.values(u).some(value => value > 0)
        && this.db.prepare("SELECT 1 FROM events WHERE id=? AND sessionId=? AND kind='imagePreparation' AND json_extract(data,'$.providerRequestSent')=0").get('image-preflight:' + id, entry.sessionId)) {
        // Verified local preparation belongs to events, including on legacy
        // import. Retain any contradictory positive provider receipt.
        const removed = this.db.prepare(`DELETE FROM calls WHERE id=? AND sessionId=? AND source='native' AND ${fields.map(key=>`COALESCE(${key},0)=0`).join(' AND ')}`).run(id, entry.sessionId);
        if (removed.changes) this.db.prepare('DELETE FROM call_timings WHERE id=?').run(id);
        return true;
      }
      if(usageReceipt(entry.usage).inconsistent)this.appendEvent({id:'usage:'+id,sessionId:entry.sessionId,kind:'usage',status:'error',title:'用量回执不一致',detail:'原始计数互相矛盾，未计作精确用量。',data:{callId:id,usage:entry.usage}});
      const status = ['success', 'error', 'cancelled'].includes(entry.status) ? entry.status : entry.error ? 'error' : 'success';
      const sessId = text(entry.sessionId), kind = text(entry.kind) || 'unknown', source = text(entry.source) || 'background';
      const written = (entry.replace?this.replace:this.insert).run(id, sessId, kind, number(entry.at) ?? this.now(),
        text(entry.provider), text(entry.model), status, source,
        number(entry.turn), number(entry.step), number(entry.eventSeq), number(entry.startedAt), number(entry.durationMs),
        text(entry.effort), text(entry.error, 2000), ...fields.map(key => u[key]));
      if (number(entry.firstTokenMs) !== null && (written.changes > 0
        || (!entry.replace && (sessId === null || this.db.prepare('SELECT 1 FROM calls WHERE id=? AND (sessionId IS NULL OR sessionId=?)').get(id, sessId))))) {
        this.insertTiming.run(id, entry.firstTokenMs);
      }
      return true;
    } catch (error) { this.error = String(error.message); return false; }
  }
  // Background mechanism history (preparation, hub decisions, replacements,
  // compaction, adaptive checks, Dream jobs). Derived summaries only.
  appendEvent(entry) {
    if (!this.db || this.closed || !this.insertEvent) return false;
    try {
      let data = null;
      if (entry.data && typeof entry.data === 'object') { data = JSON.stringify(entry.data); if (data.length > 8000) data = null; }
      const result = (entry.replace ? this.replaceEvent : this.insertEvent).run(text(entry.id, 512) || randomUUID(), text(entry.sessionId), text(entry.kind) || 'unknown', number(entry.at) ?? this.now(),
        text(entry.status, 32) || 'success', text(entry.title, 400), text(entry.detail, 2000),
        number(entry.count), Number.isFinite(entry.savedTokens) ? entry.savedTokens : null, number(entry.inputTokens), number(entry.outputTokens), data);
      // These direct writes cannot affect receipt metrics. Like total_changes(),
      // this counter includes rolled-back writes; ignored inserts contribute zero.
      // Trigger side effects and writes through other paths still invalidate reads.
      this.eventChanges += Number(result.changes);
      return true;
    } catch (error) { this.error = String(error.message); return false; }
  }
  events(ids, query) {
    if (!this.db || this.closed) throw Error(this.error || '监控账本不可用');
    const clauses = ['at>=?', 'at<=?'], args = [query.from, query.to];
    if (query.range !== 'all') { clauses.push('sessionId IN (SELECT value FROM json_each(?))'); args.push(JSON.stringify([...ids])); }
    const scoped = clauses.join(' AND '), scopedArgs = [...args];
    if (query.kind) { clauses.push('kind=?'); args.push(query.kind); }
    if (query.status !== 'all') { clauses.push('status=?'); args.push(query.status); }
    if (query.query) { clauses.push("instr(lower(kind||' '||COALESCE(title,'')||' '||COALESCE(detail,'')),lower(?))>0"); args.push(query.query); }
    const where = clauses.join(' AND ');
    const total = this.db.prepare(`SELECT COUNT(*) n FROM events WHERE ${where}`).get(...args).n;
    const items = this.db.prepare(`SELECT * FROM events WHERE ${where} ORDER BY at DESC,id DESC LIMIT ? OFFSET ?`).all(...args, query.limit, query.offset)
      .map(row => { let data = null; try { data = row.data ? JSON.parse(row.data) : null; } catch {} return { ...row, data }; });
    const kinds = this.db.prepare(`SELECT kind key,COUNT(*) events,COALESCE(SUM(status='error'),0) errors,
      COALESCE(SUM(CASE WHEN savedTokens>0 THEN savedTokens END),0) savedTokens,COALESCE(SUM(count),0) count,MAX(at) lastAt
      FROM events WHERE ${scoped} GROUP BY kind`).all(...scopedArgs);
    const statuses = this.db.prepare(`SELECT status key,COUNT(*) events FROM events WHERE ${scoped} GROUP BY status`).all(...scopedArgs);
    return { generatedAt: this.now(), total, items, kinds, statuses, offset: query.offset, limit: query.limit };
  }
  hasSession(id) {
    return Boolean(this.db && !this.closed && this.db.prepare('SELECT 1 FROM calls WHERE sessionId=? LIMIT 1').get(id));
  }
  optimizationSnapshot(sessionId) {
    if (!this.db || this.closed) throw Error(this.error || '监控账本不可用');
    this.optimizationCache ??= new Map();
    // COUNT / MAX(rowid) cannot detect in-place settlements. SQLite tracks
    // local writes and commits by other connections separately. A caller's
    // open transaction may roll back, so never publish its derived readings.
    const transactional = this.db.isTransaction;
    const revision = transactional ? null : this.db.prepare('SELECT total_changes() n,(SELECT data_version FROM pragma_data_version) version').get();
    const key = revision && `${revision.n}:${revision.version}`;
    const cached = this.optimizationCache.get(sessionId);
    if (key && cached?.key === key) return structuredClone(cached.value);
    const value = emptyOptimization();
    for (const entry of this.db.prepare('SELECT data FROM events WHERE sessionId=? AND kind=? ORDER BY at,id').iterate(sessionId, 'toolOptimization')) {
      if (entry.data) addOptimization(value, JSON.parse(entry.data));
    }
    if (key) {
      this.optimizationCache.set(sessionId, { key, value: structuredClone(value) });
      if (this.optimizationCache.size > 128) this.optimizationCache.delete(this.optimizationCache.keys().next().value);
    }
    return value;
  }
  import(states) {
    if (!this.db || this.closed) return;
    const pending = states.map(state => [state, monitorActivityFingerprint(state.activity || [])]).filter(([state, signature]) => this.imported.get(state.id) !== signature);
    if (!pending.length) return;
    const imported = []; let opened = false;
    try {
      this.db.exec('SAVEPOINT monitor_import'); opened = true;
      // Reopening archives usually finds receipts already in the ledger. Resolve
      // identities once, then check them in this same write snapshot before doing
      // usage normalization or INSERT OR IGNORE for every historical entry.
      const batches = pending.map(([state, signature]) => {
        const duplicates = new Map(), entries = [];
        for (const entry of state.activity || []) {
          if (number(entry.at) === null) continue; // Undated totals cannot enter the timeline.
          let id = entry.id;
          if (!id) {
            const key = hash([state.id, entry]), ordinal = duplicates.get(key) || 0;
            duplicates.set(key, ordinal + 1); id = `legacy:${key}:${ordinal}`;
          }
          entries.push({ entry, id });
        }
        return { state, signature, entries };
      });
      // INSERT OR IGNORE used to acquire a writer reservation before any read.
      // Keep that protection: a competing writer must not invalidate the lookup
      // snapshot before a missing receipt or timing can be inserted. No rows change.
      if (batches.some(({ entries }) => entries.length)) this.db.exec('UPDATE calls SET id=id WHERE 0');
      const ids = batches.flatMap(({ entries }) => entries.map(({ id }) => text(id, 512))).filter(Boolean);
      const existing = new Map(this.db.prepare(`SELECT id,EXISTS(SELECT 1 FROM call_timings WHERE call_timings.id=calls.id) timed
        FROM calls WHERE id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)).map(row => [row.id, row.timed]));
      // The old ring is intentionally not promoted to complete historical data.
      for (const { state, signature, entries } of batches) {
        let complete = true;
        for (const { entry, id } of entries) {
          const key = text(id, 512);
          if (existing.has(key) && (number(entry.firstTokenMs) === null || existing.get(key))) continue;
          if (!this.append({ ...entry, id, sessionId: state.id, source: entry.source || 'legacy' })) complete = false;
        }
        if (complete) imported.push([state.id, signature]);
      }
      this.db.exec('RELEASE monitor_import');
      for (const [id, signature] of imported) this.imported.set(id, signature);
    } catch (error) {
      if (opened) try { this.db.exec('ROLLBACK TO monitor_import; RELEASE monitor_import'); } catch {}
      this.error = String(error.message);
    }
  }
  metricCacheKey(query, args, upperIndex) {
    // Read versions inside the transaction so external writers cannot race a cache hit.
    const version = this.db.prepare('SELECT total_changes() changes,(SELECT data_version FROM pragma_data_version) version,(SELECT MAX(at) FROM calls) lastAt').get();
    const effective = [...args];
    if (upperIndex !== undefined) effective[upperIndex] = Math.min(effective[upperIndex], version.lastAt ?? effective[upperIndex]);
    return hash([version.changes - this.eventChanges, version.version, query, effective]);
  }
  metricRows(cacheName, sql, args, upperIndex, view) {
    const key = this.metricCacheKey(sql, args, upperIndex);
    let rows = this[cacheName]?.key === key ? this[cacheName].value : null;
    if (!rows) {
      this[cacheName] = null;
      rows = view ? aggregate(this.db, sql, args, view) : this.db.prepare(sql).all(...args);
      // One result per read family, with the same bound as grouped metrics.
      // Never retain receipt bodies, errors or caller-owned mutable counters.
      if (Buffer.byteLength(JSON.stringify(rows)) <= 512 * 1024) this[cacheName] = { key, value: rows };
    }
    return rows.map(row => Object.assign(Object.create(Object.getPrototypeOf(row)), row));
  }
  metricGroups(where, args, upperIndex) {
    const key = this.metricCacheKey(where, args, upperIndex);
    let value = this.groupCache?.key === key ? this.groupCache.value : null;
    if (!value) {
      this.groupCache = null;
      value = aggregate(this.db, where, args, 'group');
      if (Buffer.byteLength(JSON.stringify(value)) <= 512 * 1024) this.groupCache = { key, value };
    }
    const copy = row => Object.assign(Object.create(Object.getPrototypeOf(row)), row);
    return Object.fromEntries(Object.entries(value).map(([group, rows]) => [group, Array.isArray(rows) ? rows.map(copy) : copy(rows)]));
  }
  overviewMetrics(where, args, upperIndex, grain) {
    // Only derived readings are retained. Pricing, live spans and empty time
    // buckets still follow the current request, not the cached read snapshot.
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const key = this.metricCacheKey([where, grain, zone, process.env.TZ], args, upperIndex);
    let value = this.overviewCache?.key === key ? this.overviewCache.value : null;
    if (!value) {
      this.overviewCache = null;
      const whereJoin = where.replace(/\b(sessionId|at|provider|model|kind|status|error)\b/g, 'c.$1');
      const stmt = this.db.prepare(`SELECT c.at,c.startedAt,c.durationMs,c.sessionId,c.kind,c.model,c.status,${fields.map(f => 'c.' + f).join(',')},t.firstTokenMs FROM calls c LEFT JOIN call_timings t ON t.id=c.id WHERE ${whereJoin}`);
      const positional = typeof stmt.setReturnArrays === 'function';
      if (positional) stmt.setReturnArrays(true);
      const labelOf = createBucketFormatter(grain);
      let firstTokenSum = 0, firstTokenCalls = 0, decodeTokens = 0, decodeMs = 0, tpsCalls = 0;
      const spanMap = new Map(), bucketMap = new Map(), modelBucketMap = new Map();
      const scratch = {};
      for (const raw of stmt.iterate(...args)) {
        const at = positional ? raw[0] : raw.at;
        const startedAt = positional ? raw[1] : raw.startedAt;
        const durationMs = positional ? raw[2] : raw.durationMs;
        const sessionId = positional ? raw[3] : raw.sessionId;
        const kind = positional ? raw[4] : raw.kind;
        const model = positional ? raw[5] : raw.model;
        const status = positional ? raw[6] : raw.status;
        const f0 = positional ? raw[7] : raw.inputTokens;
        const f1 = positional ? raw[8] : raw.outputTokens;
        const f2 = positional ? raw[9] : raw.cacheReadTokens;
        const f3 = positional ? raw[10] : raw.cacheWriteTokens;
        const f4 = positional ? raw[11] : raw.reasoningTokens;
        const f5 = positional ? raw[12] : raw.totalTokens;
        const firstTokenMs = positional ? raw[13] : raw.firstTokenMs;
        if (firstTokenMs !== null && firstTokenMs !== undefined) {
          firstTokenSum += firstTokenMs; firstTokenCalls++;
          if (f1 !== null && f1 >= 0 && durationMs !== null && durationMs > firstTokenMs) {
            decodeTokens += f1; decodeMs += durationMs - firstTokenMs; tpsCalls++;
          }
        }
        const rowStart = startedAt !== null && startedAt <= at ? startedAt : durationMs !== null && durationMs <= at ? at - durationMs : at;
        const untimed = (startedAt !== null && startedAt <= at) || (durationMs !== null && durationMs <= at) ? 0 : 1;
        let span = spanMap.get(sessionId);
        if (!span) { span = Object.assign(Object.create(null), { sessionId, startedAt: rowStart, endedAt: at, calls: 0, untimedCalls: 0 }); spanMap.set(sessionId, span); }
        if (rowStart < span.startedAt) span.startedAt = rowStart;
        if (at > span.endedAt) span.endedAt = at;
        span.calls++; span.untimedCalls += untimed;
        const m = measureRowUsage(f0, f1, f2, f3, f4, f5, scratch);
        const label = labelOf(at);
        let b = bucketMap.get(label);
        if (!b) { b = { label, at, acc: createMetricAcc(), main: 0, background: 0 }; bucketMap.set(label, b); }
        if (at < b.at) b.at = at;
        addMetricRow(b.acc, status, durationMs, f0, f1, f2, f3, f4, f5, m);
        if (m.knownTotal !== null) {
          if (kind === 'main' || kind === 'subagent') b.main += m.knownTotal; else b.background += m.knownTotal;
        }
        const normModel = model === '' ? null : model;
        let mbByLabel = modelBucketMap.get(label);
        if (!mbByLabel) { mbByLabel = new Map(); modelBucketMap.set(label, mbByLabel); }
        let mb = mbByLabel.get(normModel);
        if (!mb) { mb = Object.assign(Object.create(null), { label, model: normModel, tokens: 0 }); mbByLabel.set(normModel, mb); }
        if (m.knownTotal !== null) mb.tokens += m.knownTotal;
      }
      const performance = Object.assign(Object.create(null), {
        avgFirstTokenMs: firstTokenCalls ? firstTokenSum / firstTokenCalls : null,
        firstTokenCalls, decodeTokens, decodeMs, tpsCalls,
      });
      const sessionSpans = [...spanMap.values()];
      const buckets = [...bucketMap.values()].sort((a, b) => a.label < b.label ? -1 : a.label > b.label ? 1 : 0)
        .map(b => finalizeMetric(b.acc, { label: b.label, at: b.at, main: b.main, background: b.background }));
      const modelBuckets = [];
      for (const mbByLabel of modelBucketMap.values()) for (const mb of mbByLabel.values()) modelBuckets.push(mb);
      value = { performance, sessionSpans, buckets, modelBuckets };
      // One overview, at most 512 KiB serialized; large histories still use
      // the same uncached queries. Never retain receipts or caller mutations.
      if (Buffer.byteLength(JSON.stringify(value)) <= 512 * 1024) this.overviewCache = { key, value };
    }
    const copy = row => Object.assign(Object.create(Object.getPrototypeOf(row)), row);
    return { performance: copy(value.performance), sessionSpans: value.sessionSpans.map(copy),
      buckets: value.buckets.map(copy), modelBuckets: value.modelBuckets.map(copy) };
  }
  receiptCosts(where, args, upperIndex, grain, costOf, pricing) {
    // Only known immutable pricing catalogs opt in; arbitrary callbacks stay live.
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const key = pricing ? this.metricCacheKey([where, grain, zone, process.env.TZ], args, upperIndex) : null;
    let value = pricing && this.costCache?.key === key && this.costCache.catalog === pricing.catalog
      && this.costCache.custom === pricing.custom ? this.costCache.value : null;
    if (!value) {
      this.costCache = null;
      const summary = { totals: [], unpricedCalls: 0, partialCalls: 0 }, buckets = new Map(), totals = new Map();
      // Preserve receipt order, per-call tiers, missing usage and floating-point sums.
      const receipts = this.db.prepare(`SELECT at label,provider,model,${fields.join(',')} FROM calls WHERE ${where}`);
      const labelOf = createBucketFormatter(grain);
      // Stream positional rows directly into the callback contract. Avoid a
      // named SQLite object plus filter/map entry arrays for every receipt.
      const positional = typeof receipts.setReturnArrays === 'function';
      if (positional) receipts.setReturnArrays(true);
      for (const entry of receipts.iterate(...args)) {
        // Some non-LTS Node releases lack the array API; keep them readable.
        const row = positional ? entry : [entry.label, entry.provider, entry.model, ...fields.map(key => entry[key])];
        const label = labelOf(row[0]), usage = {};
        for (let i = 0; i < fields.length; i++) if (row[i + 3] !== null) usage[fields[i]] = row[i + 3];
        let bucket = buckets.get(label);
        if (!bucket) { bucket = { label, costs: {}, unpricedCalls: 0 }; buckets.set(label, bucket); }
        const cost = costOf({ provider: row[1], model: row[2], usage });
        if (!cost) { summary.unpricedCalls++; bucket.unpricedCalls++; continue; }
        const total = totals.get(cost.currency) || { currency: cost.currency, amount: 0, calls: 0 };
        total.amount += cost.amount; total.calls++; totals.set(cost.currency, total);
        if (cost.partial) summary.partialCalls++;
        bucket.costs[cost.currency] = (bucket.costs[cost.currency] || 0) + cost.amount;
      }
      summary.totals = [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency));
      value = { summary, buckets: [...buckets.values()] };
      // One selection, at most 512 KiB including custom rates; never retain receipts.
      if (pricing && Buffer.byteLength(JSON.stringify(value)) + Buffer.byteLength(pricing.custom) <= 512 * 1024) {
        this.costCache = { key, catalog: pricing.catalog, custom: pricing.custom, value };
      }
    }
    return { summary: { ...value.summary, totals: value.summary.totals.map(row => ({ ...row })) },
      buckets: new Map(value.buckets.map(row => [row.label, { ...row, costs: { ...row.costs } }])) };
  }
  query(states, ids, query, costOf, { callsOnly = false, usageOnly = false, costCacheKey } = {}) {
    if (!this.db || this.closed) throw Error(this.error || '监控账本不可用');
    this.import(states);
    const scope = query.range === 'all' ? '1=1' : 'sessionId IN (SELECT value FROM json_each(?))';
    const scopeArgs = query.range === 'all' ? [] : [JSON.stringify([...ids])];
    const fingerprint = hash({ range: query.range, period: query.period, status: query.status, limit: query.limit,
      provider: query.provider, model: query.model, kind: query.kind, query: query.query,
      ids: query.range === 'all' ? [] : [...ids].sort(), session: query.range === 'all' ? null : query.session });
    let cursor = null, from = query.from, until = query.to;
    if (query.cursor) {
      if (typeof query.cursor !== 'string' || query.cursor.length > 4600 || !/^[\w-]+$/.test(query.cursor)) throw Error('监控分页标记无效');
      try { cursor = JSON.parse(Buffer.from(query.cursor, 'base64url')); } catch { throw Error('监控分页标记无效'); }
      if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)
        || typeof cursor.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(cursor.fingerprint)) throw Error('监控分页标记无效');
      if (cursor.fingerprint !== fingerprint) throw Error('筛选已变化，请重新读取调用记录');
      if (number(cursor.from) === null || number(cursor.until) === null || number(cursor.at) === null
        || cursor.from > cursor.until || cursor.until > query.to || cursor.at < cursor.from || cursor.at > cursor.until
        || typeof cursor.id !== 'string' || !cursor.id.length || cursor.id.length > 512
        || cursor.from !== monitorQuery({ period: query.period }, cursor.until).from) throw Error('监控分页标记无效');
      // Relative periods are evaluated once; midnight must not change a page's
      // lower bound or look like an intentional filter change.
      from = cursor.from; until = cursor.until;
    }
    const clauses = [scope, 'at>=?', 'at<=?'], args = [...scopeArgs, from, until];
    for (const key of ['provider', 'model', 'kind']) if (query[key]) { clauses.push(`${key}=?`); args.push(query[key]); }
    if (query.status !== 'all') { clauses.push('status=?'); args.push(query.status); }
    if (query.query) {
      clauses.push("(instr(lower(COALESCE(provider,'')||' '||COALESCE(model,'')||' '||kind||' '||COALESCE(error,'')),lower(?))>0)"); args.push(query.query);
    }
    const where = clauses.join(' AND ');
    // One synchronous read transaction keeps all widgets on the same snapshot.
    this.db.exec('BEGIN');
    try {
      const { totals, ...groups } = usageOnly
        ? { totals: emptyMonitorMetric(), components: this.metricRows('usageCache', where, args, scopeArgs.length + 1, 'usage') }
        : callsOnly ? { totals: this.metricRows('callsCache', where, args, scopeArgs.length + 1, 'calls')[0], components: [] }
        : this.metricGroups(where, args, scopeArgs.length + 1);
      // Legacy counters have no corresponding rows in activity.
      const count = totals.calls;
      let performance, overview, first, grain;
      if (!callsOnly && !usageOnly) {
        first = this.db.prepare(`SELECT MIN(at) at FROM calls WHERE ${where}`).get(...args).at;
        grain = query.period === 'today' ? '%Y-%m-%d %H:00' : first != null && until - first > 90 * 86400000 ? '%Y-%m' : '%Y-%m-%d';
        overview = this.overviewMetrics(where, args, scopeArgs.length + 1, grain);
        performance = overview.performance;
        performance.avgTps = performance.decodeMs > 0 ? performance.decodeTokens / (performance.decodeMs / 1000) : null;
        performance.sessionSpans = overview.sessionSpans;
      }
      const metrics = Object.fromEntries(groups.components.map(({ key, ...value }) => [key, value]));
      const legacy = this.legacy(states, scope, scopeArgs);
      const includeLegacy = query.period === 'all' && !query.provider && !query.model && !query.query && query.status === 'all';
      let legacyCalls = 0;
      for (const [kind, value] of Object.entries(legacy)) {
        legacyCalls += value.calls;
        if (includeLegacy && (!query.kind || query.kind === kind)) {
          addMonitorMetric(totals, value);
          if (!Object.hasOwn(metrics, kind)) Object.defineProperty(metrics, kind, { value: emptyMonitorMetric(), enumerable: true, writable: true, configurable: true });
          addMonitorMetric(metrics[kind], value);
        }
      }
      if (usageOnly) {
        this.db.exec('COMMIT');
        return { generatedAt: this.now(), range: query.range, period: query.period, selection: { ...query, cursor: undefined, from, to: until }, metrics };
      }
      if (includeLegacy && !callsOnly) {
        groups.components = Object.entries(metrics).map(([key, value]) => ({ key, ...value }));
        const rest = Object.entries(legacy).filter(([kind]) => !query.kind || query.kind === kind).reduce((m, [, value]) => addMonitorMetric(m, value), emptyMonitorMetric());
        if (rest.calls) for (const name of ['models', 'providers', 'sessions']) groups[name].push({ key: 'legacy-unattributed', label: '历史累计（未归因）', ...rest });
      }
      let series, seriesSplit, costSummary;
      if (!callsOnly) {
        const { buckets, modelBuckets } = overview;
        series = buckets.map(({ main, background, ...row }) => row);
        const split = buckets.map(({ label, main, background, errors, calls }) => ({ label, main, background, errors, calls }));
        seriesSplit = fillBuckets(split, grain, query.period === 'all' ? first : from, Math.min(until, this.now()), { main: 0, background: 0, errors: 0, calls: 0 });
        const byLabel = new Map(seriesSplit.map(row => [row.label, row]));
        for (const row of seriesSplit) row.models = {};
        for (const row of modelBuckets) byLabel.get(row.label).models[JSON.stringify(row.model)] = row.tokens;
        costSummary = { totals: [], unpricedCalls: 0, partialCalls: 0 };
        if (costOf) {
          const costs = this.receiptCosts(where, args, scopeArgs.length + 1, grain, costOf, costCacheKey);
          costSummary = costs.summary;
          for (const row of seriesSplit) {
            const bucket = costs.buckets.get(row.label);
            row.costs = bucket?.costs || {}; row.unpricedCalls = bucket?.unpricedCalls || 0;
          }
          if (includeLegacy) costSummary.unpricedCalls += Object.entries(legacy).filter(([kind]) => !query.kind || query.kind === kind).reduce((n, [, value]) => n + value.calls, 0);
        }
      }
      const pageClause = cursor ? ' AND (at,id)<(?,?)' : '';
      const items = this.db.prepare(`SELECT *,(SELECT firstTokenMs FROM call_timings WHERE call_timings.id=calls.id) firstTokenMs FROM calls WHERE ${where}${pageClause} ORDER BY at DESC,id DESC LIMIT ?`).all(...args, ...(cursor ? [cursor.at, cursor.id] : []), query.limit + 1);
      const more = items.length > query.limit; items.length = Math.min(items.length, query.limit);
      const activity = items.map(row => {
        const usage = Object.fromEntries(fields.filter(key => row[key] !== null).map(key => [key, row[key]]));
        const value = Object.fromEntries(Object.entries(row).filter(([key]) => !fields.includes(key)));
        return { ...value, usage: Object.keys(usage).length ? usage : null };
      });
      const tail = items.at(-1), nextCursor = more ? Buffer.from(JSON.stringify({ fingerprint, from, until, at: tail.at, id: tail.id })).toString('base64url') : null;
      // Unary + keeps the values and sort order, but isolates this index from
      // receipt queries: changing their scan order can change floating-point costs.
      // Scoped reads already use the session index; keep their original query.
      const columns = query.range === 'all' ? '+provider provider,+model model,+kind kind' : 'provider,model,kind';
      const order = query.range === 'all' ? '+provider,+model,+kind' : 'provider,model,kind';
      const available = this.metricRows('filtersCache', `SELECT DISTINCT ${columns} FROM calls WHERE ${scope} ORDER BY ${order}`, scopeArgs);
      const sessionIds = callsOnly ? [] : this.metricRows('sessionIdsCache', `SELECT DISTINCT sessionId FROM calls WHERE ${scope} AND sessionId IS NOT NULL`, scopeArgs).map(row => row.sessionId);
      const messages = [];
      if (legacyCalls) messages.push(`${legacyCalls} 次较早调用仅保留累计统计，无法按日期或模型归因；趋势和明细只含有记录的调用。`);
      if (totals.usageUnreported) messages.push(`${totals.usageUnreported} 次调用未返回可用用量。`);
      if (totals.unmetered > totals.usageUnreported) messages.push(`${totals.unmetered - totals.usageUnreported} 次调用仅返回部分用量；已知值保留，≥ 表示已知下界，不是完整消耗。`);
      if (totals.cacheUnreported) messages.push(`${totals.cacheUnreported} 次调用未单独披露缓存读取。`);
      if (totals.cacheWriteUnreported) messages.push(`${totals.cacheWriteUnreported} 次调用未单独披露缓存写入；未知不按零计。`);
      if (totals.durationUnreported) messages.push(`${totals.durationUnreported} 次调用未记录耗时；未知不按零计${totals.durationMs === null ? '。' : '，已知耗时仅为下界。'}`);
      if (this.error) messages.push('部分监控记录写入失败；原生执行不受影响。');
      this.db.exec('COMMIT');
      return { generatedAt: this.now(), range: query.range, period: query.period, selection: { ...query, cursor: undefined, from, to: until },
        ...(callsOnly ? {} : { sessionCount: new Set([...states.map(state => state.id), ...sessionIds]).size,
          metrics, groups, series, seriesSplit, costSummary, performance }),
        totals, activity, activityTotal: count, nextCursor,
        filters: { providers: [...new Set(available.map(row => row.provider).filter(Boolean))], models: [...new Map(available.filter(row => row.model).map(row => [JSON.stringify([row.provider, row.model]), { provider: row.provider, model: row.model }])).values()], kinds: [...new Set(available.map(row => row.kind))] },
        coverage: { partial: Boolean(legacyCalls || this.error), legacyCalls, unmetered: totals.unmetered,
          usageUnreported: totals.usageUnreported, cacheUnreported: totals.cacheUnreported, cacheWriteUnreported: totals.cacheWriteUnreported,
          durationUnreported: totals.durationUnreported, startedAt: this.startedAt,
          message: messages.join(' '), scope: 'OMD 主会话、其真实子代理及已记录后台调用；不包含未接入的原生预设或侧问。' } };
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  legacy(states, scope, args) {
    if (!states.some(state => Object.values(state.metrics || {}).some(metric => metric.calls > 0))) return {};
    // Most old counters are already covered by receipts. Only reconcile token
    // and timing subtotals for groups that still have unrecorded calls. Both
    // reads stay in query()'s transaction; live saved counters are never cached.
    const counts = this.metricRows('legacyCountCache', `SELECT sessionId,kind,COUNT(*) calls FROM calls WHERE ${scope} AND source!='dream' GROUP BY sessionId,kind`, args);
    const callsById = new Map(counts.map(row => [JSON.stringify([row.sessionId, row.kind]), row.calls]));
    const needed = [];
    for (const state of states) for (const [kind, saved] of Object.entries(state.metrics || {})) {
      if ((saved.calls || 0) > (callsById.get(JSON.stringify([state.id, kind])) || 0)) needed.push({ state, kind, saved });
    }
    if (!needed.length) return {};
    const seen = this.metricRows('legacyCache', `${scope} AND source!='dream'
      AND (sessionId,kind) IN (SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?))`,
    [...args, JSON.stringify(needed.map(({ state, kind }) => [state.id, kind]))], undefined, 'legacy');
    const byId = new Map(seen.map(row => [JSON.stringify([row.sessionId, row.kind]), row])), result = Object.create(null);
    for (const { state, kind, saved } of needed) {
      const known = byId.get(JSON.stringify([state.id, kind])) || emptyMonitorMetric(), calls = Math.max(0, (saved.calls || 0) - known.calls);
      if (!calls) continue;
      const value = emptyMonitorMetric();
      for (const key of additive) value[key] = Math.max(0, (number(saved[key]) || 0) - (known[key] || 0));
      // The old counter treated interrupted calls as errors; the new ledger
      // separates cancellation. Subtract both before carrying the remainder.
      value.errors = Math.max(0, (saved.errors || 0) - known.errors - known.cancelled);
      const entirelyUnmetered = value.unmetered >= calls;
      value.calls = calls; value.unmetered = calls;
      value.cacheUnreported = calls; value.cacheWriteUnreported = calls;
      // Historical counters have no per-field receipt coverage, even when the
      // old unmetered counter is absent. Keep positive remainders as lower
      // bounds; missing fields and inherited initializer zeros prove nothing.
      value.inputBucketUnreported = calls; value.outputUnreported = calls;
      value.totalUnreported = calls; value.inputUnreported = calls;
      value.peakContext = number(saved.peakContext) > 0 ? saved.peakContext : null;
      for (const key of [...fields, 'durationMs']) {
        if (number(saved[key]) === null || value[key] === 0) value[key] = null;
      }
      value.durationUnreported = calls;
      const knownSum = keys => keys.some(key => value[key] !== null)
        ? keys.reduce((sum, key) => sum + (value[key] || 0), 0) : null;
      value.inputTotalTokens = entirelyUnmetered ? null : knownSum(['inputTokens', 'cacheReadTokens', 'cacheWriteTokens']);
      if (saved.totalTokens == null) value.totalTokens = entirelyUnmetered ? null : knownSum(['inputTotalTokens', 'outputTokens']);
      value.knownInputTokens = value.inputTotalTokens ?? knownSum(['inputTokens', 'cacheReadTokens', 'cacheWriteTokens']);
      value.knownTotalTokens = value.totalTokens ?? knownSum(['knownInputTokens', 'outputTokens']);
      value.usageUnreported = value.knownTotalTokens === null ? calls : 0;
      addMonitorMetric(result[kind] ||= emptyMonitorMetric(), value);
    }
    return result;
  }
  close() {
    this.closed = true;
    this.optimizationCache?.clear(); this.imported.clear();
    this.callsCache = this.filtersCache = this.sessionIdsCache = this.groupCache = this.usageCache = this.legacyCache = this.legacyCountCache = this.overviewCache = this.costCache = null;
    try { this.db?.close(); this.db = null; } catch (error) { this.error = String(error.message); }
  }
}

const p2 = number => String(number).padStart(2, '0');
function bucketLabel(date, grain) {
  const month = `${date.getFullYear()}-${p2(date.getMonth() + 1)}`;
  if (grain === '%Y-%m') return month;
  const day = `${month}-${p2(date.getDate())}`;
  return grain === '%Y-%m-%d' ? day : `${day} ${p2(date.getHours())}:00`;
}
function createBucketFormatter(grain) {
  let lo = Infinity, hi = -Infinity, cached = '';
  const hour = grain.includes('%H'), month = grain === '%Y-%m';
  return at => {
    if (at >= lo && at < hi) return cached;
    const d = new Date(at);
    cached = bucketLabel(d, grain);
    d.setMinutes(0, 0, 0);
    if (!hour) d.setHours(0, 0, 0, 0);
    if (month) d.setDate(1);
    const start = d.getTime();
    if (hour) d.setHours(d.getHours() + 1, 0, 0, 0);
    else if (month) { d.setMonth(d.getMonth() + 1, 1); d.setHours(0, 0, 0, 0); }
    else { d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); }
    const end = d.getTime();
    // Self-certifying boundary check: only cache [start, end) when both endpoints
    // are strictly verified against bucketLabel (handles midnight DST gaps safely).
    if (at >= start && at < end && bucketLabel(new Date(start), grain) === cached
      && bucketLabel(new Date(end - 1), grain) === cached && bucketLabel(new Date(end), grain) !== cached) {
      lo = start; hi = end;
    } else {
      lo = Infinity; hi = -Infinity;
    }
    return cached;
  };
}

// Empty buckets use the same local calendar as receipt grouping and filtering.
function fillBuckets(rows, grain, start, end, blank) {
  if (!rows.length || number(start) === null) return rows;
  const hour = grain.includes('%H'), month = grain === '%Y-%m';
  const d = new Date(start); d.setMinutes(0, 0, 0); if (!hour) d.setHours(0); if (month) d.setDate(1);
  const byLabel = new Map(rows.map(row => [row.label, row])), out = [];
  while (d.getTime() <= end && out.length < 400) {
    const key = bucketLabel(d, grain); out.push(byLabel.get(key) ?? { label: key, ...blank }); byLabel.delete(key);
    if (hour) d.setHours(d.getHours() + 1); else if (month) d.setMonth(d.getMonth() + 1); else d.setDate(d.getDate() + 1);
  }
  return [...out, ...byLabel.values()].sort((a, b) => a.label < b.label ? -1 : a.label > b.label ? 1 : 0);
}
