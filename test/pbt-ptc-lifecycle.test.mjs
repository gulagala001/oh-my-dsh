import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { installPtcLifecycle } from '../src/ptc-lifecycle.mjs';
import { fixture, deadline } from './fixtures/ptc-lifecycle.mjs';

const orders = [[0,1,2], [0,2,1], [1,0,2], [1,2,0], [2,0,1], [2,1,0]];
async function mount(f) {
  const next = f.install();
  await next;
  await tick();
  return next;
}

// e7efc005 38fe3a6a. Reload can overlap removal of any prior scope.
for (const order of orders) test('PTC keeps one provider and original descriptor through disposal ' + order, async t => {
  const f = await fixture(t), guarded = f.runtime.run;
  const owners = [f.owner, await mount(f), await mount(f)];
  assert.notEqual(guarded, f.descriptor.value);
  let started = 0;
  f.register('counted', () => String(++started));
  for (const index of order) {
    assert.equal(f.runtime.run, guarded);
    const result = await deadline(f.call('counted'));
    assert.equal(result.value.result, String(f.events.filter(e => e.type === 'tool/ptc-dispatch').length));
    await owners[index].dispose();
  }
  assert.equal(started, order.length);
  assert.deepEqual(Object.getOwnPropertyDescriptor(f.runtime, 'run'), f.descriptor);
});

test('PTC releases only its active provider when another plugin replaces run', async t => {
  const f = await fixture(t), foreign = async () => ({ logs: [], value: 'from replacement' });
  Object.defineProperty(f.runtime, 'run', { ...f.descriptor, value: foreign, enumerable: false });
  const descriptor = Object.getOwnPropertyDescriptor(f.runtime, 'run');
  const replacement = await mount(f);
  await f.owner.dispose();
  assert.equal((await f.call('ok')).value.result, 'from replacement');
  await replacement.dispose();
  assert.deepEqual(Object.getOwnPropertyDescriptor(f.runtime, 'run'), descriptor);
});

test('only the last real settlement releases a session, including overlapping scopes', async () => {
  for (const order of orders) {
    const hooks = {}, disposed = [], waiting = order.map(() => Promise.withResolvers());
    const runtime = { timeout: { defaultMs: 30000, maxMs: 45000 }, run() {} };
    const control = {}, tools = { guard(fn) { this.admit = fn; }, get: name => name === 'job_kill' ? control : undefined };
    const ctx = { tools, ptcRuntime: runtime, get: () => runtime, on(name, fn) { hooks[name] = fn; },
      effect(fn) { disposed.push(fn()); }, inject(_services, fn) { fn(ctx); } };
    installPtcLifecycle(ctx, { cleanupMs: 0 });
    const agent = id => ({ session: { id } });
    const calls = waitFor => ({ name: 'run_code', token: Symbol(), agent: agent(waitFor), signal: new AbortController().signal });
    const owners = ['same', 'other', 'same'];
    const pending = owners.map((id, index) => hooks['tools/execute'](calls(id), () => waiting[index].promise));
    await tick();
    for (const release of disposed.splice(0).reverse()) release();
    installPtcLifecycle(ctx, { cleanupMs: 0 });
    try {
      const live = new Set(order);
      for (const index of order) {
        for (const id of ['same', 'other', 'independent']) {
          const blocked = owners.some((owner, i) => owner === id && live.has(i));
          assert.equal(Boolean(tools.admit(calls(id))), blocked);
          assert.equal(tools.admit({ ...calls(id), name: 'job_kill' }), undefined);
          assert.equal(Boolean(tools.admit({ ...calls(id), name: 'job_kill', parent: Symbol() })), blocked);
        }
        if (index === 1) waiting[index].reject(Error('late failure'));
        else waiting[index].resolve({ isError: false });
        live.delete(index);
        await tick();
      }
      assert((await Promise.all(pending)).every(result => result.isError));
      for (const id of owners) assert.equal(tools.admit(calls(id)), undefined);
    } finally {
      for (const task of waiting) task.resolve();
      for (const release of disposed.reverse()) release();
    }
  }
});
