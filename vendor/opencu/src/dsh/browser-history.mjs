import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const ranges = { lastHour: 3600000, lastDay: 86400000, lastWeek: 604800000, lastMonth: 2419200000, allTime: Infinity };

export function createBrowserHistory(getDirectory) {
  let tail = Promise.resolve(), cached, generation = 0;
  const path = () => join(getDirectory(), 'browser-history.json');
  const signature = info => `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
  async function read(file, useCache = true) {
    try {
      const expected = generation, info = useCache ? await stat(file, { bigint: true }) : null;
      const key = info && `${file}:${signature(info)}`;
      if (useCache && cached?.key === key) return cached.value;
      if (useCache) cached = undefined;
      const value = JSON.parse(await readFile(file, 'utf8'));
      if (!Array.isArray(value)) throw new Error('Invalid persisted browser history');
      if (useCache && info.size <= 4 * 1024 * 1024) {
        const current = await stat(file, { bigint: true }).catch(error => { if (error.code !== 'ENOENT') throw error; });
        if (expected === generation && current && signature(info) === signature(current)) cached = { key, value };
      }
      return value;
    } catch (error) { cached = undefined; if (error.code === 'ENOENT') return []; throw error; }
  }
  function change(update) {
    const file = path();
    const work = tail.then(async () => {
      generation++; cached = undefined;
      const rows = await read(file, false), result = update(rows);
      await mkdir(dirname(file), { recursive: true, mode: 0o700 });
      await writeFile(`${file}.pending`, JSON.stringify(rows) + '\n', { mode: 0o600 });
      await rename(`${file}.pending`, file);
      cached = undefined;
      return result;
    });
    tail = work.catch(() => undefined);
    return work;
  }
  function startTime(range) {
    if (!Object.hasOwn(ranges, range)) throw new Error('Unknown browsing history time range');
    return Date.now() - ranges[range];
  }
  return {
    async handle(method, args = {}) {
      if (method === 'record') {
        const url = new URL(args.url), { id, title, isActorVisit } = args;
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only visited web addresses belong in browser history');
        return change(rows => {
          const existing = rows.find(row => row.id === id);
          const entry = { id: existing?.id ?? randomUUID(), url: url.href, title: String(title || url.hostname),
            visitTime: existing?.visitTime ?? Date.now(), isActorVisit: isActorVisit === true };
          if (existing) Object.assign(existing, entry); else rows.unshift(entry);
          return entry;
        });
      }
      if (method === 'remove') {
        if (!Array.isArray(args.entries)) throw new Error('Expected history entries to remove');
        const days = new Map();
        for (const item of args.entries) {
          let selected = days.get(item.url);
          if (!selected) days.set(item.url, selected = new Set());
          selected.add(new Date(item.visitTime).toDateString());
        }
        if (!days.size) return { removed: true };
        return change(rows => {
          let retained = 0;
          for (const row of rows) if (!days.get(row.url)?.has(new Date(row.visitTime).toDateString())) rows[retained++] = row;
          rows.length = retained;
          return { removed: true };
        });
      }
      if (method === 'clear') {
        if (!Array.isArray(args.dataTypes) || args.dataTypes.some(type => type !== 'history')) throw new Error('This browser host cannot clear the requested storage categories; no browsing data was changed');
        const start = startTime(args.timeRange);
        if (!args.dataTypes.length) return { cleared: true };
        return change(rows => {
          let retained = 0;
          for (const row of rows) if (!(row.visitTime >= start)) rows[retained++] = row;
          rows.length = retained;
          return { cleared: true };
        });
      }
      const file = path();
      await tail;
      const rows = await read(file);
      if (method === 'search') {
        const query = String(args.text || '').toLowerCase();
        const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
        const count = Math.min(100, Math.max(1, Math.floor(Number(args.maxResults) || 100)));
        // Reuse one incrementally scanned query per verified file version.
        // Fetching the first page still stops at its last matching row.
        const start = args.startTime ?? 0, end = args.endTime ?? Infinity, source = args.visitSource;
        const cache = cached?.value === rows ? cached : {};
        let result = cache.search;
        if (!result || result.query !== query || result.start !== start || result.end !== end || result.source !== source) {
          result = cache.search = { query, start, end, source, cursor: 0, matches: [] };
        }
        while (result.cursor < rows.length && result.matches.length < offset + count) {
          const row = rows[result.cursor++];
          if (row.visitTime >= start && row.visitTime < end
            && (source === 'agent' ? row.isActorVisit : source === 'other' ? !row.isActorVisit : true)
            && (!query || `${row.title} ${row.url}`.toLowerCase().includes(query))) result.matches.push(row);
        }
        return structuredClone(result.matches.slice(offset, offset + count));
      }
      if (method === 'summary') {
        const start = startTime(args.timeRange), cache = cached?.value === rows ? cached : {};
        let summary = cache.summary;
        // Advancing the cutoff only changes the answer after the earliest
        // matching visit falls out. A backward clock change requires a rescan.
        if (!summary || start < summary.start || start > summary.earliest) {
          const sites = new Set();
          let earliest = Infinity;
          for (const row of rows) if (row.visitTime >= start) {
            sites.add(new URL(row.url).hostname);
            earliest = Math.min(earliest, row.visitTime);
          }
          summary = cache.summary = { start, earliest, siteCount: sites.size, firstSite: sites.values().next().value ?? '' };
        }
        return { history: { siteCount: summary.siteCount, firstSite: summary.firstSite } };
      }
      throw new Error(`Unknown browser history operation: ${method}`);
    },
    async close() { await tail; generation++; cached = undefined; },
  };
}
