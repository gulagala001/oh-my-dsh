import test from 'node:test';
import assert from 'node:assert/strict';
import { Context } from '@deepseek-ai/cordis';
import { forAll, gen } from './helpers/pbt.mjs';

const components = [
  'vendor/workflow', 'vendor/rewind', 'vendor/btw', 'vendor/response-id-reuse',
  'plugins/dsh-extensions', 'plugins/deepseek-workbench',
];
const orders = [[0,1,2], [1,0,2], [0,2,1], [1,2,0], [2,0,1], [2,1,0]];
const cell = Symbol(), label = Symbol();
function fixture() {
  const started = [], live = new Set();
  const root = { extend: () => ({ plugin(component, config) {
    assert.equal(live.size, 0, 'new fiber before predecessor retirement');
    assert.equal(config.rev, component.runtimeRevision);
    const fiber = Promise.resolve();
    fiber.dispose = async () => { await Promise.resolve(); assert(live.delete(fiber)); };
    live.add(fiber); started.push(config.rev);
    return fiber;
  } }) };
  const owner = () => ({ root, [Context.isolate]: {}, fiber: {}, effects: [], effect(init) { this.effects.push(init()); } });
  return { owner, started, live, root };
}

// 366a06e4. The distribution and each independently shipped peer share the same cells.
// workflow#18e2cc88 rewind#10798d93 dsh-btw-plugin#d68cc32a dsh-response-id-reuse#db1d0169
// dsh-extensions#fd5fff48 deepseek-workbench#87ea906b
for (const path of components) {
  const { leaseComponent } = await import('../' + path + '/src/component-lease.mjs');
  const acquire = (ctx, rev) => leaseComponent(ctx, cell, label, { runtimeRevision: rev }, { rev });
  test(path + ' admits each owner once, ignores obsolete releases and never downgrades an occupied isolate', async () => {
    await forAll(gen.array(gen.int(0, 11), 1, 32), async actions => {
      const { owner, root, live, started } = fixture();
      const peers = [owner(), owner(), owner()];
      const joined = new Set(), old = [];
      let current;
      for (const action of actions) {
        const index = action % 3, ctx = peers[index];
        if (action < 9) {
          const revision = Math.floor(action / 3), count = ctx.effects.length;
          await acquire(ctx, revision);
          assert.equal(ctx.effects.length, count + Number(!joined.has(ctx)));
          current = joined.size ? Math.max(current, revision) : revision;
          joined.add(ctx);
        } else if (joined.delete(ctx)) {
          const release = ctx.effects.at(-1);
          await release(); old.push(release);
        }
        for (const retired of old) await retired();
        assert.equal(live.size, Number(Boolean(joined.size)));
        assert.equal(root[cell]?.get(label)?.owners.size ?? 0, joined.size);
        if (joined.size) assert.equal(started.at(-1), current);
      }
      await Promise.all([...joined].map(ctx => ctx.effects.at(-1)()));
      assert.equal(live.size, 0);
    }, { runs: 32 });
  });

  test(path + ' rejects a dead owner without installing its revision or retaining an empty cell', async () => {
    for (const occupied of [false, true]) {
      const { owner, root, started } = fixture();
      const a = owner(), dead = owner();
      if (occupied) await acquire(a, 1);
      dead.effect = () => { throw Error('inactive'); };
      assert.throws(() => acquire(dead, 99), /inactive/);
      assert.equal(root[cell]?.size ?? 0, Number(occupied));
      await acquire(a, 1);
      assert.deepEqual(started, [1]);
      await a.effects[0](); assert.equal(root[cell].size, 0);
    }
  });

  test(path + ' handles every overlapping revision and release order without duplicate setup', async () => {
    for (const enter of orders) for (const leave of orders) {
      const { owner, root, started } = fixture(), peers = [owner(), owner(), owner()];
      await Promise.all(enter.map(i => acquire(peers[i], i)));
      assert.deepEqual(started, [2]);
      await Promise.all(leave.flatMap(i => [peers[i].effects[0](), peers[i].effects[0]()]));
      assert.equal(root[cell].size, 0);
    }
  });
}

for (const path of components.slice(-2)) {
  const { acquireWindowOwner } = await import('../' + path + '/src/client/window-owner.mjs');
  test(path + ' hands off exactly one live contribution using each successor’s own mount', async () => {
    for (const enter of orders) for (const leave of orders) {
      const surface = {}, live = new Set(), owners = [];
      const peers = [0, 1, 2].map(index => ({ index, effect(init) { this.leave = init(); } }));
      for (const index of enter) {
        const peer = peers[index];
        await acquireWindowOwner(peer, surface, cell, (ctx, cleanup, signal) => {
          assert.equal(ctx, peer); assert.equal(live.size, 0); live.add(ctx);
          cleanup(() => { assert(signal.aborted); assert(live.delete(ctx)); });
        });
        owners.push(peer);
      }
      for (const i of leave) {
        owners.splice(owners.indexOf(peers[i]), 1);
        await peers[i].leave(); await peers[i].leave();
        assert.deepEqual([...live], owners.slice(0, 1));
      }
      assert(!Object.hasOwn(surface, cell));
    }
  });
  test(path + ' publishes only live owners and retries failed cleanups in reverse order', async () => {
    const surface = {};
    assert.throws(() => acquireWindowOwner({ effect() { throw Error('inactive'); } }, surface, cell, () => {}), /inactive/);
    assert(!Object.hasOwn(surface, cell));
    for (let failures = 0; failures < 16; failures++) {
      const called = [], first = { effect(init) { this.leave = init(); } }, next = { ...first };
      let mounted = false, retry = false;
      await acquireWindowOwner(first, surface, cell, (_ctx, own) => {
        for (let i = 0; i < 4; i++) own(() => {
          called.push(i);
          if (!retry && (failures & (1 << i))) throw Error('cleanup');
        });
      });
      await acquireWindowOwner(next, surface, cell, () => { mounted = true; });
      if (failures) {
        await assert.rejects(first.leave(), AggregateError);
        assert(!mounted);
        retry = true;
      }
      await first.leave();
      assert(mounted);
      assert.deepEqual(called, [3,2,1,0].concat([3,2,1,0].filter(i => failures & (1 << i))));
      await next.leave();
      assert(!Object.hasOwn(surface, cell));
    }
  });
}
