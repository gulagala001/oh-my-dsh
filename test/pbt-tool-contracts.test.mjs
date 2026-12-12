import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'acorn';
import { markAgentLoopRequest } from '@deepseek-ai/dsh-llm';
import { validateJsonSchemaValue } from '@deepseek-ai/dsh-tools';
import { toolExamples, toolGuide } from '../scripts/tool-examples.mjs';
import { todoContract, verificationContract } from '../src/task-contracts.mjs';
import { checkedTool } from '../src/tool-contract.mjs';
import { installCatalog, selectCatalog, projectCatalogAssembly, rememberCatalog } from '../src/result-reduction/catalog.mjs';
import { ResultReduction } from '../src/result-reduction/service.mjs';
import { measureRequest } from '../src/metering/estimate.mjs';
import { forAll, gen } from './helpers/pbt.mjs';

const schema = { type: 'string' };
const tool = name => ({ name, description: 'A registered tool', parameters: { type: 'object' }, output: { schema } });

// eb8eeade, 17e84846, 260b2806. A valid operation must not hide a missing
// operand from Native or either SDK. Validation must precede the first effect.
for (const [name, contract] of [['todo_write', todoContract], ['verify_link', verificationContract]]) {
  test(name + ' validates each operation and rejects a deleted operand before dispatch', async () => {
    const dispatched = [];
    const definition = checkedTool({ ...tool(name), parameters: contract.parameters, execute: args => dispatched.push(args) }, contract.schemaFor);
    const cases = toolExamples[name];
    assert.deepEqual(new Set(cases.map(example => example.op)), new Set(contract.parameters.properties.op.enum));
    for (const input of cases) {
      const op = contract.schemaFor(input);
      assert.deepEqual(validateJsonSchemaValue(contract.parameters, input), []);
      assert.deepEqual(validateJsonSchemaValue(op, input), []);
      await definition.execute(input, {});
      for (const key of op.required) {
        const invalid = structuredClone(input);
        delete invalid[key];
        await assert.rejects(definition.execute(invalid, {}), /invalid .* arguments/);
      }
      for (const key of Object.keys(input).filter(key => Array.isArray(input[key]))) {
        for (const item of op.properties[key].items.required ?? []) {
          const invalid = structuredClone(input);
          delete invalid[key][0][item];
          await assert.rejects(definition.execute(invalid, {}), /invalid .* arguments/);
        }
      }
    }
    await forAll(gen.unicodeString(0, 32), async op => {
      if (!contract.parameters.properties.op.enum.includes(op)) await assert.rejects(definition.execute({ op }, {}), /invalid .* arguments/);
    }, { label: 'unregistered-operation' });
    assert.deepEqual(dispatched, cases);
  });
}

const examples = Object.keys(toolExamples).flatMap(name => toolGuide(tool(name)).examples);
test('each TypeScript guide call has exactly the Native name and argument object', () => {
  for (const { native, typescript } of examples) {
    const [statement] = parse(typescript, { ecmaVersion: 'latest', sourceType: 'module' }).body;
    assert.equal(statement.expression.type, 'AwaitExpression');
    const { callee, arguments: args } = statement.expression.argument;
    assert.equal(callee.object.name, 'tools');
    assert.equal(callee.property.name, native.name);
    assert.equal(args.length, 1);
    assert.deepEqual(JSON.parse(typescript.slice(args[0].start, args[0].end)), native.arguments);
  }
});

test('Python guide calls parse to the same names, booleans and arguments without execution', t => {
  const program = [
    'import ast, json, sys',
    'for example in json.load(sys.stdin):',
    '    node = ast.parse(example["python"], mode="eval").body',
    '    assert isinstance(node, ast.Await) and isinstance(node.value, ast.Call)',
    '    call = node.value',
    '    assert call.func.value.id == "tools" and call.func.attr == example["native"]["name"]',
    '    assert not call.keywords and len(call.args) == 1',
    '    assert ast.literal_eval(call.args[0]) == example["native"]["arguments"]',
  ].join('\n');
  const result = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-I', '-c', program],
    { encoding: 'utf8', input: JSON.stringify(examples), timeout: 10000 });
  if (result.error?.code === 'ENOENT') return t.skip('Python unavailable');
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
});

// 3f7595c1, 116fd965. All discoverable tools must be reachable even if the
// discovery notice is shorter than the registered names.
test('discovery pages partition matches, expose exact schemas and cannot survive revocation or agent changes', async () => {
  await forAll(gen.record({ size: gen.int(1, 104), limit: gen.int(1, 8), query: gen.oneOf('', 'text', 'demo odd', 'MCP__demo__', 'missing') }),
    async ({ size, limit, query }) => {
      const items = Array.from({ length: size }, (_, i) => ({
        ...tool('mcp__demo__lookup_' + i), description: i % 2 ? 'Odd text' : 'Even', output: { schema: { type: i % 2 ? 'number' : 'string' } },
      }));
      const visible = new Map(items.map(row => [row.name, row]));
      const agent = { session: {} }, hub = { optimization: { enabled: () => true } };
      const ctx = { tools: { get: name => visible.get(name), register: value => visible.set(value.name, value),
        schemas: () => Array.from(visible.values(), ({ name, description, parameters }) => ({ name, description, parameters })) } };
      installCatalog(ctx, hub);
      const select = owner => selectCatalog(ctx, hub, owner, ctx.tools.schemas());
      const expected = items.filter(item => query.toLowerCase().split(' ').every(term => (item.name + ' ' + item.description.toLowerCase()).includes(term)));
      const all = [], find = visible.get('tool_find');
      let offset = 0;
      do {
        const page = JSON.parse(await find.execute({ query, limit, offset }, { agent }));
        assert.equal(page.matched, expected.length);
        assert.equal(page.available, size);
        assert(page.tools.length <= limit);
        all.push(...page.tools);
        if (page.nextOffset !== undefined) assert.equal(page.nextOffset, offset + limit);
        offset = page.nextOffset;
      } while (offset !== undefined && offset <= size + limit);
      assert.deepEqual(all, expected.map(item => ({ ...item, output: item.output.schema })));
      assert.deepEqual(select(agent).tools.map(row => row.name), [...expected.map(row => row.name), 'tool_find']);
      const fresh = select({ session: agent.session });
      assert.equal(fresh.hidden.length, size);
      assert(fresh.notice.length <= 1550);
      if (size > 80) assert.match(fresh.notice, /nextOffset/);
      for (const item of items) visible.set(item.name, { ...item });
      assert.equal(select(agent).hidden.length, size);
      visible.delete('tool_find');
      assert.equal(select(agent).hidden.length, 0);
    }, { runs: 36, label: 'tool-discovery' });
});

test('catalog projection preserves small contracts, enabled context guidance and unrelated service instructions', async () => {
  await forAll(gen.record({ allowed: gen.bool(), count: gen.int(1, 35), length: gen.int(1, 500), read: gen.bool() }), ({ allowed, count, length, read }) => {
    const optional = Array.from({ length: count }, (_, i) => ({ ...tool('mcp__demo__sub__' + i), description: 'x'.repeat(length) }));
    const tools = [tool('tool_find'), tool('recall'), ...optional, ...(read ? [tool('read')] : [])];
    const sections = ['mcp:demo', 'mcp:demo__sub', 'mcp:unrelated', 'tool:' + optional[0].name, 'native'].map(name => ({ name, text: name }));
    const assembly = { tools, sections }, copy = structuredClone(assembly);
    const result = projectCatalogAssembly(assembly, { enabled: allowed, schemas: tools,
      select: full => selectCatalog({}, { optimization: { enabled: () => true } }, { session: {} }, full) });
    assert.deepEqual(assembly, copy);
    if (!allowed) return assert.equal(result, assembly);
    const byName = new Map(result.sections.map(section => [section.name, section.text]));
    const reduced = byName.has('omd:tool-discovery');
    for (const name of ['mcp:demo', 'mcp:demo__sub', 'tool:' + optional[0].name]) assert.equal(byName.has(name), !reduced);
    assert(byName.has('native') && byName.has('mcp:unrelated'));
    assert.match(byName.get('omd:context-tools'), /recall/);
    assert.equal(byName.get('omd:context-tools').includes('read for'), read);
    if (reduced) {
      const after = measureRequest({ tools: result.tools, system: byName.get('omd:tool-discovery') });
      assert(after.tokens < measureRequest(assembly).tokens);
    }
  }, { label: 'catalog-budget' });
});

test('SDK accounting restores dollar sequences literally, stays session-local and releases exact owners', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'omd-catalog-'));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const ctx = { sessions: { get: id => ({ id }) } }, hub = { store: { dir }, config: () => ({}) };
  const service = hub.optimization = new ResultReduction(ctx, hub, () => true);
  await service.settled();
  t.after(() => service.release());
  await forAll(gen.record({ prefix: gen.unicodeString(1, 10), repeats: gen.int(1, 39) }), ({ prefix, repeats }, i) => {
    const owner = 'same:' + i, other = owner + ':child', sdk = 'small-SDK-' + i, notice = 'find-' + i;
    const fullSdk = (prefix + "$$ $& $' $` $1").repeat(repeats);
    rememberCatalog(hub, { sdk, notice, fullSdk }, owner);
    for (const sessionId of [other, owner]) {
      const request = markAgentLoopRequest({ sessionId, messages: [], system: 'header ' + sdk + ' tail ' + notice });
      const projected = service.project(request), actual = service.requestViews.get(projected);
      const system = owner === sessionId ? 'header ' + fullSdk + ' tail ' : request.system;
      assert.equal(actual.beforeTokens, measureRequest({ ...request, system }).tokens);
      assert.equal(actual.rules.length, owner === sessionId ? 1 : 0);
      assert.equal(service.project(projected), projected);
    }
    service.release(other);
    assert.equal(service.catalogPlans.size, 1);
    service.release(owner);
    assert.equal(service.catalogPlans.size, 0);
  }, { label: 'catalog-owner' });
});

test('discovery teaches an executable query in the current transport and a separate next step', () => {
  const tools = [tool('tool_find'), {...tool('workflow'), description: 'large schema '.repeat(240)}];
  const renderSdk = values => values.map(t => t.description).join('\n');
  for (const sdk of [false, true]) {
    const assembly = { tools: sdk ? [tool('run_code')] : tools, sections: sdk ? [{ name: 'tools:sdk', text: renderSdk(tools) }] : [] };
    const result = projectCatalogAssembly(assembly, { enabled: true, renderSdk, schemas: tools,
      select: (all, program) => selectCatalog({}, { optimization: { enabled: () => true } }, { session: {} }, all, undefined, program) });
    const notice = result.sections.find(s => s.name === 'omd:tool-discovery').text;
    assert(!notice.includes('tool_find(query)'));
    assert.equal(notice.includes('await tools.tool_find('), sdk);
    assert.equal(notice.includes('`run_code`'), sdk);
    assert.match(notice, /next step/);
    assert.deepEqual(JSON.parse(notice.match(/\{"query":"[^"]*"\}/)[0]), { query: '' });
  }
});

test('attributed SDK receipts compare only active sections, including retirement and a switch back to an earlier set', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'omd-catalog-'));
  t.after(() => rm(dir, { force: true, recursive: true }));
  const ctx = { sessions: { get: id => ({ id }) } }, hub = { store: { dir }, config: () => ({}) };
  const service = hub.optimization = new ResultReduction(ctx, hub, () => true);
  await service.settled();
  t.after(() => service.release());
  const sdk = 'base'.repeat(100), fullSdk = 'full'.repeat(400);
  const section = (name, text, reset = false) => ({ role: 'system', content: [{ type: 'text', text }],
    source: { kind: 'system-prompt', reset, sections: [{ name, state: 'active', contentIndex: 0 }] } });
  const notices = ['one', 'two', 'three'].map((name, i) => ({
    notice: 'discover ' + name, sdk, fullSdk, extension: name.repeat(30 * i) || undefined,
  }));
  for (const plan of notices) rememberCatalog(hub, plan, 'owner');
  for (const order of [[0,1,2], [2,1,0], [1,2,1]]) {
    const messages = [section('tools:sdk', sdk)];
    for (const i of order) {
      const plan = notices[i];
      messages.push(section('omd:tool-discovery', '## Tool discovery\n' + plan.notice), section('omd:optional-sdk', plan.extension ?? ''));
    }
    for (const change of ['active', 'reset', 'retire', 'mismatch', 'new-base', 'other']) {
      const sessionId = change === 'other' ? 'peer' : 'owner';
      const extra = change === 'reset' ? section('different', 'new', true) : change === 'retire' ? section('omd:tool-discovery', '')
        : change === 'mismatch' ? section('omd:optional-sdk', 'unrecognized') : change === 'new-base' ? section('tools:sdk', 'other SDK') : null;
      const request = markAgentLoopRequest({ sessionId, messages: extra ? [...messages, extra] : messages });
      const before = structuredClone(request);
      const projected = service.project(request), view = service.requestViews.get(projected);
      const expected = structuredClone(before);
      if (change === 'active') {
        expected.messages[0].content[0].text = fullSdk;
        for (const m of expected.messages.slice(-2)) m.content[0].text = '';
      }
      assert.equal(view.beforeTokens, measureRequest(expected).tokens, order + ' ' + change);
      assert.equal(view.afterTokens, measureRequest(before).tokens);
      assert.equal(view.rules.length, change === 'active' ? 1 : 0);
      assert.deepEqual(structuredClone(request), before);
    }
  }
});
