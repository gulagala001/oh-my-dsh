import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { beforeToolResolution, usePromptContext } from '../src/host/prompt-provider.mjs';

const key = Symbol.for('dsh.plugins.prompt-provider-context.alpha2');
const hook = Symbol.for('dsh.plugins.before-tool-resolution.alpha2');
function fixture(inherit) {
  const prompt = { async assemble(context) { return context; } }, tools = { async resolve(context) { return context; } };
  const systemPrompt = inherit ? Object.create(prompt) : { ...prompt }, registry = inherit ? Object.create(tools) : { ...tools };
  const owner = () => {
    const effects = [];
    return { systemPrompt, tools: registry, effect(init) { effects.push(init()); }, release() { for (const fn of effects) fn(); } };
  };
  return { owner, systemPrompt, registry, prompt, tools };
}

test('repeated owners share one preparation until the last lifetime retires, even after repeated releases', async () => {
  for (const inherited of [false, true]) for (const order of [[0,1,2],[1,2,0],[2,1,0],[2,0,1]]) {
    const f = fixture(inherited), owners = Array.from({ length: 3 }, f.owner);
    const calls = [], prepare = agent => calls.push(agent);
    const stores = owners.map(owner => { beforeToolResolution(owner, prepare); return usePromptContext(owner); });
    assert.equal(new Set(stores).size, 1);
    for (const [index, id] of order.entries()) {
      const context = { agent: id };
      assert.equal(await f.registry.resolve(context), context);
      assert.deepEqual(calls.splice(0), [id]);
      owners[id].release();
      owners[id].release();
      assert.equal(f.systemPrompt.assemble === f.prompt.assemble, index === 2);
    }
    for (const [service, method, original, symbol] of [[f.systemPrompt,'assemble',f.prompt,key], [f.registry,'resolve',f.tools,hook]]) {
      assert.equal(service[method], original[method]);
      assert.equal(Object.hasOwn(service, method), !inherited);
      assert(!Object.hasOwn(service, symbol));
    }
  }
});

test('failed admission, legacy shared state and independent replacements retain the host owner', async () => {
  for (const inherited of [false, true]) {
    const f = fixture(inherited), stopped = { ...f.owner(), effect() { throw Error('retired'); } };
    assert.throws(() => usePromptContext(stopped), /retired/);
    assert.throws(() => beforeToolResolution(stopped, () => {}), /retired/);
    assert.equal(f.systemPrompt.assemble, f.prompt.assemble);
    assert.equal(f.registry.resolve, f.tools.resolve);
    const original = f.systemPrompt.assemble;
    f.systemPrompt[key] = { storage: new AsyncLocalStorage(), original, wrapped: f.systemPrompt.assemble = async () => {}, users: 0 };
    const legacy = f.owner();
    usePromptContext(legacy);
    legacy.release();
    assert.equal(f.systemPrompt.assemble, original);
    const live = f.owner(), next = async () => 'successor', marker = {};
    usePromptContext(live);
    beforeToolResolution(live, () => {});
    f.systemPrompt.assemble = f.registry.resolve = next;
    f.systemPrompt[key] = f.registry[hook] = marker;
    live.release();
    assert.equal(f.systemPrompt.assemble, next);
    assert.equal(f.registry.resolve, next);
    assert.equal(f.systemPrompt[key], marker);
    assert.equal(f.registry[hook], marker);
  }
});
