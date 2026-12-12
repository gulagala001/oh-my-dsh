import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { setImmediate as tick } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { CodegraphRuntime } from '../src/codegraph.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const runtime = options => new CodegraphRuntime({ resolveCommand: () => ({}), ...options });
const connection = (close = async () => {}) => ({ closed: false, client: {
  listTools: async () => ({ tools: [] }), getInstructions: () => '', close,
  callTool: async ({ name }) => name,
} });

// a08bfcd8. Stops must retire the previous producer, and only the latest
// enable request may publish a live generation after that barrier.
test('all overlapping enable histories settle at the last accepted state', async () => {
  for (let count = 1; count <= 5; count++) for (let mask = 0; mask < 2 ** count; mask++) {
    const r = runtime(), history = Array.from({ length: count }, (_, i) => !!(mask & (1 << i)));
    try {
      await Promise.all(history.map(on => r.setEnabled(on)));
      assert.equal(r.enabled, history.at(-1), String(history));
      assert.equal(r.controller.signal.aborted, !history.at(-1), String(history));
      await r.stop(); await r.setEnabled(true);
      assert(!r.controller.signal.aborted);
    } finally { await r.dispose(); }
  }
});

test('an aborted caller cannot launch auto-indexing after resolving its path', async () => {
  for (const disable of [false, true]) {
    const r = runtime(), abort = new AbortController();
    let builds = 0;
    r.buildIndex = async () => { builds++; };
    try {
      const result = r.call('search', {}, { cwd, signal: abort.signal }).catch(error => error);
      if (disable) { await r.setEnabled(false); await r.setEnabled(true); }
      else abort.abort(Error('cancelled'));
      assert.match((await result).message, /cancelled|已停止/);
      await tick(); await tick();
      await r.dispose();
      assert.equal(builds, 0);
    } finally { await r.dispose(); }
  }
});

// 267c9c45. Expiration during a slow handshake cannot close a connection
// joined by the next waiter. No failed call is replayed.
test('idle expiry never closes a shared connection after an owner rejoins', { timeout: 15000 }, async t => {
  const timers = [], native = setTimeout, idleMs = 123456;
  t.mock.method(globalThis, 'setTimeout', (callback, ms, ...rest) => {
    if (ms !== idleMs) return native(callback, ms, ...rest);
    timers.push(callback); return { unref() {} };
  });
  for (const waiters of [1, 2, 5]) {
    const r = runtime({ autoIndex: false, idleMs }), start = Promise.withResolvers(), query = Promise.withResolvers();
    const abort = new AbortController(), entered = Promise.withResolvers();
    let closed = 0, calls = 0, opened = 0;
    const conn = connection(async () => { closed++; });
    conn.client.callTool = async ({ name }) => { calls++; return query.promise.then(() => name); };
    r.connect = async () => { opened++; entered.resolve(); return start.promise; };
    const first = r.call('first', {}, { cwd, signal: abort.signal });
    await entered.promise; abort.abort(Error('cancelled')); await assert.rejects(first, /cancelled/);
    for (const callback of timers.splice(0)) callback();
    const work = Array.from({ length: waiters }, (_, i) => r.call(String(i), {}, { cwd }));
    try {
      while ([...r.connections.values()][0]?.busy !== waiters) await tick();
      start.resolve(conn);
      await tick();
      assert.equal(closed, 0);
      assert.equal(r.connections.size, 1);
      query.resolve();
      assert.deepEqual(await Promise.all(work), work.map((_, i) => String(i)));
      assert.equal(calls, waiters); assert.equal(opened, 1);
      for (const callback of timers.splice(0)) callback();
      await tick(); assert.equal(closed, 1); assert.equal(r.connections.size, 0);
    } finally { start.resolve(conn); query.resolve(); await Promise.allSettled(work); await r.dispose(); }
  }
});

test('catalog failures are shared only within a revision and retain their own cleanup', async () => {
  for (const mask of [0, 1, 2, 4, 7, 15]) {
    const r = runtime();
    let count = 0, active = 0;
    const paths = [];
    r.connect = async dir => {
      paths.push(dir); assert.equal(active++, 0);
      const turn = count++, c = connection(async () => { await tick(); active--; });
      c.client.listTools = async () => {
        if (mask & (1 << turn)) throw Error('catalog-' + turn);
        return { tools: [{ name: 'ok-' + turn }] };
      };
      return c;
    };
    try {
      const jobs = [];
      for (let i = 0; i < 4; i++) {
        if (i) r.retryCatalog();
        const job = r.catalog(); assert.equal(r.catalog(), job);
        jobs.push(job.catch(error => error));
      }
      const results = await Promise.all(jobs);
      assert.deepEqual(results.map(item => item.message ?? item.tools[0].name),
        results.map((_, i) => (mask & (1 << i) ? 'catalog-' : 'ok-') + i));
      assert.equal(r.catalogError, mask & 8 ? 'catalog-3' : null);
      assert.equal(count, 4); assert.equal(active, 0);
      for (const path of paths) await assert.rejects(access(path), { code: 'ENOENT' });
    } finally { await r.dispose(); }
  }
});

test('catalog retries and disposal retain unconfirmed process and directory ownership', async t => {
  for (const attempts of [1, 2, 3]) for (const action of ['retry', 'dispose']) {
    const r = runtime(), dirs = [];
    let closes = 0;
    r.connect = async directory => {
      const first = !dirs.length;
      if (!first) await assert.rejects(access(dirs[0]), { code: 'ENOENT' });
      dirs.push(directory);
      const c = connection(async () => { if (first && ++closes <= attempts) throw Error('not closed'); });
      c.catalog = true; c.directory = directory; r.processes.add(c);
      return c;
    };
    t.after(async () => { await r.dispose().catch(() => {}); });
    await assert.rejects(r.catalog(), /not closed/);
    if (action === 'retry') {
      for (let i = 1; i <= attempts; i++) {
        r.retryCatalog();
        if (i < attempts) await assert.rejects(r.catalog(), /not closed/);
        else await r.catalog();
      }
      assert.equal(dirs.length, 2);
    } else {
      for (let i = 1; i < attempts; i++) await assert.rejects(r.dispose(), /not closed/);
      assert.equal(dirs.length, 1);
    }
    await r.dispose();
    assert.equal(closes, attempts + 1);
    assert.equal(r.processes.size, 0);
    for (const path of dirs) await assert.rejects(access(path), { code: 'ENOENT' });
  }
});

test('competing automatic project requests share discovery and never publish into a retired runtime', async () => {
  for (const count of [2, 8, 64]) for (const retiring of [false, true]) {
    const { Components } = await import('../src/components.mjs');
    const pending = Promise.withResolvers();
    let discovered = 0;
    const codegraph = { enabled: true, projects: new Map(),
      ensureProject() { discovered++; return pending.promise; } };
    const service = new Components({ on() {} }, { config: () => ({}), codegraph });
    for (let i = 0; i < count; i++) service.project('cwd');
    if (retiring) await service.close();
    pending.resolve('root'); await tick();
    assert.equal(discovered, 1);
    assert.equal(service.roots.get('cwd'), retiring ? undefined : 'root');
    await service.close();
  }
});
