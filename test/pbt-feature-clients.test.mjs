import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { RecommendedPluginManager } from '../src/recommended-plugins.mjs';
import { applyFeatureClients } from '../src/client/recommended-plugins.mjs';
import { forAll, gen } from './helpers/pbt.mjs';

const bundled = ['a', 'b'].map(id => ({ id, moduleName: 'omd/' + id, bundled: true }));
const catalog = [...bundled, { id: 'c', packageName: 'standalone' }];
const snapshot = mask => ({ plugins: bundled.map(({ id }, i) => ({ id, active: !!(mask & (1 << i)) })) });

// Project only the activation state used by the two client contributions.
// A group, duplicate row or retired fiber cannot confer ownership.
test('the fast client view matches the full native catalog across loader generations', async () => {
  await forAll(gen.array(gen.record({
    name: gen.oneOf('omd/a', 'omd/b', 'unrelated'), group: gen.bool(), state: gen.oneOf(undefined, gen.int(0, 5)),
  }), 0, 25), async rows => {
    const entries = rows.map(({ name, group, state }) => ({ options: { name, group }, fiber: state === undefined ? undefined : { state } }));
    let inventory = 0;
    const manager = {
      listBundles: () => { inventory++; return []; },
      listPlugins: () => { inventory++; return rows.filter(row => !row.group).map(row =>
        ({ moduleName: row.name, fiberPhase: row.state === 2 ? 'active' : 'pending' })); },
    };
    const service = new RecommendedPluginManager({ manager, catalog, getConfig: () => ({}) });
    const fast = await service.features({ entries: () => entries.values() });
    assert.equal(inventory, 0);
    const full = await service.status();
    const expected = { plugins: full.plugins.filter(item => item.bundled).map(({ id, active }) => ({ id, active })) };
    assert.deepEqual(fast, expected);
    for (const missing of [null, {}, { entries() { throw Error('loader unavailable'); } }]) {
      assert.deepEqual(await service.features(missing), expected);
    }
  });
});

function controller(t, start) {
  const previous = globalThis.window;
  globalThis.window = new EventTarget();
  const active = new Set(), calls = [], errors = [], old = Promise.withResolvers();
  t.mock.method(console, 'error', (...message) => errors.push(message.at(-1)));
  const requests = t.mock.method(globalThis, 'fetch', () => old.promise);
  let release;
  applyFeatureClients({ effect: setup => { release = setup(); }, plugin: config => {
    const id = config.name.slice(-1);
    assert(!active.has(id)); calls.push('+' + id); active.add(id);
    const fiber = start?.(id) ?? Promise.resolve();
    fiber.dispose = async () => { await tick(); calls.push('-' + id); assert(active.delete(id)); };
    return fiber;
  } }, { a() {}, b: { inject: ['slots'], apply() {} } });
  t.after(async () => {
    try { await release(); }
    finally { if (previous) globalThis.window = previous; else delete globalThis.window; }
  });
  const emit = mask => window.dispatchEvent(new CustomEvent('omd:features-state', { detail: snapshot(mask) }));
  return { active, calls, errors, emit, release, respond: mask => old.resolve(Response.json(snapshot(mask))), requests };
}

// 45f878c1 6084315a. One pending or rejected activation cannot hold up
// another contribution or retain an obsolete result during disposal.
test('every feature can activate, stop and reload while its peer is pending or failed', async t => {
  for (const first of ['a', 'b']) for (const pending of [true, false]) await t.test(first + ' pending=' + pending, async t => {
    const slow = Promise.withResolvers();
    let failed = false;
    const f = controller(t, id => {
      if (id !== first || failed) return;
      failed = true;
      return pending ? slow.promise : Promise.reject(Error('optional failure'));
    });
    f.emit(3); await tick(); await tick();
    const second = first === 'a' ? 'b' : 'a';
    assert(f.active.has(second));
    f.emit(0); await tick(); await tick();
    assert.equal(f.active.size, 0);
    f.emit(3); await tick(); await tick();
    assert.equal(f.active.size, 2);
    slow.reject(Error('retired'));
    if (!pending) await slow.promise.catch(() => {});
    await tick(); assert.equal(f.active.size, 2);
    await f.release();
    assert.equal(f.errors.length, Number(!pending));
    assert.equal(f.active.size, 0);
    for (const id of [first, second])
      assert.equal(f.calls.filter(row => row === '+' + id).length, f.calls.filter(row => row === '-' + id).length);
  });
});

test('an older background refresh never rolls back a more recent management receipt', async t => {
  for (const mask of [0, 1, 2, 3]) await t.test('mask=' + mask, async t => {
    const f = controller(t);
    f.emit(mask); await tick();
    f.respond(3 - mask); await tick(); await tick();
    assert.deepEqual([...f.active], snapshot(mask).plugins.filter(p => p.active).map(p => p.id));
    assert.match(f.requests.mock.calls[0].arguments[0], /scope=features/);
    await f.release();
    f.emit(3); await tick();
    assert.equal(f.active.size, 0);
  });
});
