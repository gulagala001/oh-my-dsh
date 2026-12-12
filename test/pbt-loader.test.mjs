import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { bindLiveLoaderEntries, entryIsRegistered } from '../src/loader-lifecycle-compat.mjs';
import { nativeLoader } from './fixtures/loader-lifecycle-retention.mjs';

function fixture() {
  const tree = { store: Object.create(null), ctx: { fiber: {} } };
  const pending = [];
  let scans = 0;
  const group = entry => ({ tree, ctx: { fiber: { entry } }, remove(id) {
    if (tree.store[id]?.parent !== this) return;
    const gate = Promise.withResolvers();
    pending.push(gate);
    return gate.promise;
  } });
  const loader = { *entries() { scans++; yield* Object.values(tree.store); }, async await() { return 1; } };
  const add = (parent, id) => tree.store[id] = { options: Object.freeze({ name: id, id }), parent, subtree: undefined, subgroup: undefined };
  const root = group(), first = add(root, 'first'), children = first.subgroup = group(first);
  const leaf = add(children, 'leaf'), other = add(root, 'other');
  return { tree, root, first, children, leaf, other, pending, loader, add, scans: () => scans };
}

// 4ef4a302 9d062367. A suspended native enumeration can retain the old
// identities even when a row or its owning group has already been replaced.
test('only still-registered rows survive every removal or replacement between iterator steps', () => {
  for (let mask = 0; mask < 64; mask++) {
    const f = fixture(), unbind = bindLiveLoaderEntries(f.loader);
    try {
      const view = f.loader.entries();
      assert.equal(view.next().value, f.first);
      for (const [i, row] of [f.first, f.leaf, f.other].entries()) {
        if (mask & (1 << i)) delete f.tree.store[row.options.id];
        if (mask & (8 << i)) f.add(row.parent, row.options.id);
      }
      const expected = [];
      if (!(mask & 27)) expected.push(f.leaf);
      if (!(mask & 36)) expected.push(f.other);
      assert.deepEqual([...view].map(row => row.options.id), expected.map(row => row.options.id), String(mask));
      assert.equal(entryIsRegistered(f.leaf), expected.includes(f.leaf));
    } finally { unbind(); }
  }
  const f = fixture(); f.root.ctx.fiber.entry = f.leaf;
  assert(!entryIsRegistered(f.first));
  assert(!entryIsRegistered(null));
});

// 506eedec. Overlay guards cannot turn a transient retirement into an
// effective profile change, or erase an editor's later write of the same value.
test('all overlapping retirements settle once and restore only descriptors that they still own', async () => {
  for (const order of [[0, 1], [1, 0]]) for (let mask = 0; mask < 4; mask++)
    for (const edit of [undefined, true, false]) {
      const f = fixture(), original = { value: false, enumerable: true, writable: false, configurable: true };
      Object.defineProperty(f.leaf, 'disabled', original);
      const unbind = bindLiveLoaderEntries(f.loader);
      try {
        const errors = [Error('first'), Error('second')];
        const work = [f.root.remove('first'), f.children.remove('leaf')].map(p => p.catch(error => error));
        assert.equal(f.leaf.disabled, true);
        assert.deepEqual([...f.loader.entries()], [f.other]);
        if (edit !== undefined) f.leaf.disabled = edit;
        for (const index of order) {
          const reject = mask & (1 << index);
          if (reject) f.pending[index].reject(errors[index]); else f.pending[index].resolve();
          assert.equal(await work[index], reject ? errors[index] : undefined);
          if (index === order[0]) assert(![...f.loader.entries()].includes(f.leaf));
        }
        assert.equal(await f.loader.await(), 1);
        if (edit === undefined) assert.deepEqual(Object.getOwnPropertyDescriptor(f.leaf, 'disabled'), original);
        else assert.equal(f.leaf.disabled, edit);
        assert.deepEqual([...f.loader.entries()], [f.first, f.leaf, f.other]);
      } finally { unbind(); }
    }
});

// f23f84da. Calling remove on an unrelated group is a native no-op. The
// compatibility layer must not dispose the real owner's still-live fiber.
test('an ID shared by the tree never grants removal authority to a sibling group', async t => {
  const { ctx, loader } = await nativeLoader();
  t.after(() => ctx.fiber.dispose());
  for (let i = 0; i < 3; i++) await loader.create({ id: 'g' + i, name: 'cordis:group',
    config: [{ id: 'c' + i, name: 'cordis:probe' }] });
  await loader.await();
  const dispose = bindLiveLoaderEntries(loader);
  try {
    for (let owner = 0; owner < 3; owner++) for (let other = 0; other < 3; other++) {
      if (owner === other) continue;
      const entry = loader.resolve('c' + owner), fiber = entry.fiber;
      await loader.resolve('g' + other).subgroup.remove(entry.options.id);
      await loader.await();
      assert.equal(loader.resolve(entry.options.id), entry);
      assert.equal(entry.fiber, fiber); assert.equal(fiber.state, 2);
    }
  } finally { dispose(); }
});

test('removing known leaves does not enumerate unrelated entries or rearm a retired guard', async () => {
  const f = fixture(), unbind = bindLiveLoaderEntries(f.loader);
  const before = f.scans(), remove = f.children.remove.bind(f.children);
  const retired = remove('leaf'), waited = [];
  const barrier = f.loader.await().then(value => waited.push(value));
  await tick(); assert.deepEqual(waited, []);
  f.pending[0].resolve(); await retired; await barrier;
  assert.deepEqual(waited, [1]);
  unbind(); unbind();
  const later = remove('leaf');
  assert(!Object.hasOwn(f.leaf, 'disabled'));
  f.pending[1].resolve(); await later;
  assert.equal(f.scans(), before);
});
