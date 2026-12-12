import assert from 'node:assert/strict';
import test from 'node:test';
import { Context } from '@deepseek-ai/cordis';
import { createScope } from '@deepseek-ai/dsh-scope';
import { toolView, trackProgram } from '../src/host/tool-view.mjs';
import { gen, forAll } from './helpers/pbt.mjs';

const definition = (name, id) => ({ name, description: String(id), parameters: { type: 'object' }, output: { schema: { type: 'string' } } });

test('a prompt reads the binding registry once, preserves first match, and never leaks bindings to direct tools', async t => {
  const owner = { session: {} }, scope = createScope(new Context(), owner);
  t.after(() => scope.dispose());
  let active, declarations, reads;
  const direct = definition('direct', 0);
  const ctx = { tools: { get: name => name === direct.name ? direct : undefined, getAll: () => [direct] } };
  trackProgram(scope.ctx, { bindings(agent, step) {
    assert.equal(agent, owner);
    assert.equal(step, active);
    reads++;
    return declarations;
  } });
  await forAll(gen.array(gen.nat(80), 1, 140), values => {
    active = { agent: owner, declarations: [direct] };
    declarations = values.map((n, i) => definition('mcp__demo__' + n, i));
    reads = 0;
    const native = toolView(ctx, owner, active);
    assert.deepEqual(native.schemas.map(t => t.name), ['direct']);
    assert.equal(native.definition(declarations[0].name), undefined);
    assert.equal(reads, 0);
    const first = toolView(ctx, owner, active, true);
    assert.deepEqual(first.schemas.map(t => t.name), declarations.map(t => t.name));
    for (const { name } of declarations) assert.equal(first.definition(name), declarations.find(item => item.name === name));
    assert.equal(first.definition('direct'), direct);
    assert.equal(reads, 1);
    const prior = declarations[0];
    declarations = [definition(prior.name, 'replacement')];
    active = { ...active };
    const next = toolView(ctx, owner, active, true);
    assert.equal(next.definition(prior.name), declarations[0]);
    assert.equal(first.definition(prior.name), prior);
    assert.equal(reads, 2);
  }, { label: 'binding-scope' });
  await scope.dispose();
  assert.deepEqual(toolView(ctx, owner, undefined, true).schemas.map(t => t.name), ['direct']);
});

test('an older host retains its own scope, step and admission decisions', async () => {
  await forAll(gen.array(gen.bool(), 1, 30), decisions => {
    const owner = { session: {} }, step = {};
    const tools = decisions.map((_, i) => definition('t' + i, i));
    let reads = 0;
    const ctx = { tools: {
      schemas(scope, key) { assert.equal(scope, owner); assert.equal(key, step); reads++; return tools; },
      get(name, scope, key) {
        assert.equal(scope, owner); assert.equal(key, step);
        const i = Number(name.slice(1));
        return decisions[i] ? tools[i] : undefined;
      },
    } };
    const view = toolView(ctx, owner, step, true);
    assert.equal(view.schemas, tools);
    for (const [i, item] of tools.entries()) assert.equal(view.definition(item.name), decisions[i] ? item : undefined);
    assert.equal(reads, 1);
  }, { label: 'tool-admission' });
});
