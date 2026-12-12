import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { installPromptAdapter } from '../src/cc-adaptation/adapter.mjs';
import { installCatalog } from '../src/result-reduction/catalog.mjs';
import { forAll, gen } from './helpers/pbt.mjs';

const definition = (name, description = name) => ({ name, description,
  parameters: { type: 'object', properties: {} }, output: { schema: { type: 'string' } } });
const schema = ({ name, description, parameters }) => structuredClone({ name, description, parameters });

// Like the registry host, collect schemas before the section waterfall and
// attach them after it returns. The waterfall cannot directly replace tools.
function fixture() {
  const cleanup = [], registered = [], sessions = new Set();
  const omd = { config: () => ({}), optimization: { enabled: session => sessions.has(session) } };
  let hook;
  const service = Object.create({ async assemble(context) {
    const tools = context.toolStep.declarations.map(schema).reverse();
    if (context.replace) tools[0] = schema(definition(tools[0].name, 'other registration'));
    const foreign = schema(definition('provider_only'));
    const result = await hook(null, context, async () => {
      await tick();
      return { sections: [{ name: 'oh-my-dsh:persona', text: 'placeholder', order: 0 }] };
    });
    if (context.complete) result.sections = [{ name: 'exclusive', text: 'fixed' }];
    return Object.freeze({ ...result, tools: Object.freeze([foreign, ...tools]) });
  } });
  const ctx = { omd, systemPrompt: service, effect(fn) { cleanup.push(fn()); },
    on(_name, callback) { hook = callback; }, get() {}, tools: {
      setRoot() {}, getAll: agent => agent.definitions,
      get: (name, agent) => agent.definitions.find(d => d.name === name),
      register: tool => registered.push(tool),
    } };
  installCatalog(ctx, omd);
  const original = service.assemble;
  installPromptAdapter(ctx);
  const agent = (id, extras) => {
    const session = { id, header: { origin: 'user' } };
    sessions.add(session);
    return { session, definitions: [...registered, ...extras] };
  };
  const assemble = (agent, extra) => service.assemble({ agent, scope: agent,
    toolStep: { agent, declarations: agent.definitions.slice() }, ...extra });
  return { agent, assemble, service, original, sessions, find: registered[0],
    close() { for (const fn of cleanup.splice(0).reverse()) fn(); } };
}

// 3f7595c1 116fd965 549452ee. Section and provider views agree even when
// concurrent sessions present the same names and one of them has discovered a tool.
test('native registry discovery changes only the next request of its owning agent', async t => {
  const f = fixture();
  t.after(f.close);
  await forAll(gen.int(1, 8), async count => {
    const extras = Array.from({ length: count }, (_, i) => definition('mcp__demo__entry' + i, 'optional contract '.repeat(145)));
    const a = f.agent('a', extras), b = f.agent('b', extras);
    const names = result => result.tools.map(tool => tool.name);
    const full = ['provider_only', ...a.definitions.map(x => x.name).reverse()];
    const compact = ['provider_only', 'tool_find'];
    const before = await f.assemble(a);
    assert.deepEqual(names(before), compact);
    assert(before.sections.some(s => s.name === 'omd:tool-discovery' && s.text.includes(extras[0].name)));
    await f.find.execute({ query: 'entry0' }, { agent: a });
    const [left, right] = await Promise.all([f.assemble(a), f.assemble(b)]);
    assert.deepEqual(names(left), ['provider_only', extras[0].name, 'tool_find']);
    assert.deepEqual(names(right), compact);
    assert.deepEqual(names(before), compact);
    a.definitions[1] = { ...extras[0] };
    assert.deepEqual(names(await f.assemble(a)), compact, 'replaced definition needs fresh discovery');
    assert.deepEqual(names(await f.assemble(b, { complete: true })), full);
    const changed = await f.assemble(b, { replace: true });
    assert.equal(changed.tools[1].description, 'other registration');
    f.sessions.delete(b.session);
    assert.deepEqual(names(await f.assemble(b)), full);
  }, { runs: 12, label: 'scoped registry presentation' });
  f.close();
  assert.equal(f.service.assemble, f.original);
  assert.equal(Object.hasOwn(f.service, 'assemble'), false);
});
