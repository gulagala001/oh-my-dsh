import test from 'node:test';
import assert from 'node:assert/strict';
import { installPromptAdapter, transformAssembly } from '../src/cc-adaptation/adapter.mjs';
import { scopeSectionHeadings } from '../src/cc-adaptation/capabilities.mjs';
import * as graph from '../src/codegraph-agent.mjs';

const context = { agent: { session: { header: {} } } };
const persona = { name: 'oh-my-dsh:persona', order: 0, text: 'placeholder' };
const tool = (name, fields = []) => ({ name, description: 'live ' + name,
  parameters: { type: 'object', properties: Object.fromEntries(fields.map(key => [key, { type: 'string' }])) } });

// 96c22662, 260b2806. Unrecognized names belong to the provider, even
// when JavaScript's Object prototype has a property of the same name.
test('foreign names preserve their exact descriptions, fields and section text', () => {
  const names = [...Object.getOwnPropertyNames(Object.prototype), 'foreign', 'workspace:description'];
  for (const name of names) {
    const original = tool(name), section = { name, text: 'raw tool text' };
    const { assembly } = transformAssembly({ tools: [original], sections: [persona, section] }, context);
    assert.deepEqual(assembly.tools, [original]);
    assert.deepEqual(scopeSectionHeadings([section]), [section]);
  }
});

// aa8de410, 3f7595c1, bbc32862. Capability projection only edits owned
// instructions. A quoted sentence in a user persona is still user text.
test('prompt projection does not alter literal user preferences in any presentation mode', () => {
  const identityPrompt = 'Use the available computer-use tools for tasks involving browsers and desktop applications. My identity.';
  const style = 'Independent tool calls can run in parallel in one response.\n - Reference code as `file_path:line_number`.';
  for (const toolMode of ['native', 'both', 'ptc']) for (const links of [true, false]) {
    const sections = links ? [persona, { name: 'ui:deliverable-file-references', text: 'host links' }] : [persona];
    const { assembly } = transformAssembly({ tools: [], sections }, context, { identityPrompt, toolMode, personalityModules: { style } });
    assert(assembly.sections[0].text.startsWith(identityPrompt));
    assert(assembly.sections[0].text.includes(style));
  }
});

test('read, edit and job helpers reference companions only if present', () => {
  const names = ['read_image', 'interrupt_agent', 'list_agents', 'job_output', 'job_kill', 'grep', 'context_view'];
  for (let mask = 0; mask < (1 << names.length); mask++) {
    const present = names.filter((_, i) => mask & (1 << i));
    const tools = [tool('job_list'), tool('read', ['file_path', 'offset', 'limit']), tool('write', ['file_path','content']),
      tool('glob', ['pattern', 'path']), ...present.map(name => tool(name, name === 'job_kill' ? ['job_id'] : []))];
    const original = structuredClone(tools);
    const { assembly } = transformAssembly({ tools, sections: [persona] }, context);
    const text = assembly.tools.filter(t => ['job_list','read','write','glob','job_kill'].includes(t.name)).map(t => t.description).join('\n');
    for (const name of names) if (!present.includes(name)) assert(!text.includes(name), name + ' absent, mask ' + mask);
    assert.deepEqual(tools, original);
    assert(assembly.tools.every((item, i) => item.parameters === tools[i].parameters));
  }
});

// c62f2c63. Indexed text can guide exploration. Only a current file
// observation satisfies the requirements for a preserving rewrite.
test('CodeGraph does not offer the indexed file as edit authorization', () => {
  const advisory = 'Use INSTEAD of the Read tool. Same bytes as Read, safe to Edit from.';
  const properties = ['symbol', 'includeCode', 'file', 'symbolsOnly', 'line', 'offset', 'limit'];
  for (let bits = 0; bits < 32; bits++) {
    const fields = ['file', 'symbol', ...properties.filter((k, i) => !['file','symbol'].includes(k) && (bits & 1 << (i % 5)))];
    const item = { name: 'codegraph_node', description: advisory, inputSchema: tool('node', fields).parameters };
    const text = graph.codegraphDescription(item);
    assert(!text.includes('INSTEAD') && !text.includes('safe to Edit'));
    assert.match(text, /current file|current-file/);
    for (const key of ['includeCode','symbolsOnly']) assert.equal(text.includes(key), fields.includes(key));
    assert.equal(graph.codegraphDescription({ ...item, name: 'foreign' }), advisory);
  }
});

test('provider descriptions quoted in SDK declarations survive normalization and missing optional bindings', () => {
  const quote = "await tools.bash({ command: 'pwd' })";
  const directory = tool('working_directory');
  const origin = 'Original text about `edit`, `read_image` and `job_output`.';
  const readExample = "for example, `inspect(await tools.read({ file_path: 'README.md' }))` prints its line-numbered content.";
  for (const mode of ['omd', 'dsh']) for (const name of ['read', 'write', 'job_list']) {
    const custom = { ...tool(name), description: origin };
    const { assembly } = transformAssembly({ tools: [custom], sections: [persona] }, context, { promptStyle: mode, bindings: {} });
    assert.equal(assembly.tools[0].description, origin);
  }
  for (const read of [null, tool('read', ['path']), tool('read', ['file_path'])]) {
    const schemas = [directory, { ...tool('custom'), description: quote }, ...(read ? [read] : [])];
    const { assembly } = transformAssembly({ tools: [tool('run_code')], sections: [persona, { name: 'tools:sdk', text: 'active' }] }, context, {
      schemas, definition: () => ({ output: { schema: { type: 'string' } } }),
      renderSdk: sdk => ['## Writing code for run_code', '- Inspecting a tool result directly shows the text that tool call returns; ' + readExample,
        '', 'Program-only SDK bindings:', ...sdk.map(t => t.description)].join('\n'),
    });
    const sdk = assembly.sections.find(s => s.name === 'tools:sdk').text;
    assert(sdk.includes(quote), 'quoted code belongs to the provider');
    assert.equal(sdk.includes(readExample), !!read?.parameters.properties.file_path);
  }
});

test('only PTC-only delegation uses program bindings and only available names', () => {
  const guidance = 'Start independent delegations with `subagent` or `subagent_fork` together in one assistant message and continue useful work while they run. The concurrency limit of all the subagents is 8.';
  for (const mask of [0,1,2,3]) for (const sdk of [false,true]) {
    const names = ['subagent','subagent_fork'].filter((_, i) => mask & 1 << i);
    const tools = names.map(name => tool(name));
    const sections = [{ name: 'tool:subagent', text: guidance }, ...(sdk ? [{ name: 'tools:ptc-only', text: 'program only' }] : [])];
    const { assembly } = transformAssembly({ sections, tools }, context);
    const text = assembly.sections[0].text;
    assert.equal(text.includes('`subagent`'), !!(mask & 1));
    assert.equal(text.includes('`subagent_fork`'), !!(mask & 2));
    assert.equal(text.includes('`run_code`'), !!mask && sdk);
    assert(text.includes('is 8.'));
    if (mask) assert.match(text, /authoriz/);
  }
});

test('warm SDK projections equal fresh renders across nested mutations, policy, registration and language changes', async () => {
  const runtime = { language: 'typescript', programFormat: 'function-body' };
  const sessions = [0, 1].map(() => ({ session: { header: {}, id: 'reused-id' } }));
  const members = [tool('run_code'), tool('bash', ['command','workdir','timeoutMs','sandbox_permissions']),
    tool('tool_find', ['query']), { ...tool('mcp__local__nested'), description: 'large contract '.repeat(120) }];
  const outputs = { schema: { type: 'object', properties: { flag: { type: 'boolean' } } } };
  let hide = false, reduce = true;
  function install() {
    let hook;
    const ctx = { systemPrompt: {}, on(_, fn) { hook = fn; }, get: name => name === 'ptcRuntime' ? runtime
      : name === 'approval' ? { config: { policy: hide ? 'never' : 'ask' } } : undefined,
      omd: { config: () => ({}), optimization: { enabled: () => reduce } },
      tools: { schemas: () => members, get: name => ({ name, output: outputs }) } };
    installPromptAdapter(ctx);
    return agent => hook(null, { agent }, async () => ({ sections: [persona, { name: 'tools:sdk', text: 'live' }] }));
  }
  const warm = install();
  for (let i = 0; i < 48; i++) {
    if (i % 6 === 0) hide = !hide;
    if (i % 5 === 0) runtime.programFormat = runtime.programFormat === 'repl' ? 'function-body' : 'repl';
    if (i % 4 === 0) runtime.language = runtime.language === 'typescript' ? 'python' : 'typescript';
    if (i % 3 === 0) reduce = !reduce;
    if (i % 2) outputs.schema.properties.flag.type = i % 4 === 1 ? 'string' : 'boolean';
    else members[1].parameters.properties.command.description = 'label-' + i;
    if (i === 7 || i === 31) members.push(tool('registered_' + i));
    if (i === 8 || i === 42) members.pop();
    const agent = sessions[Math.floor(i / 8) % 2], fresh = await install()(agent);
    assert.deepEqual(await warm(agent), fresh, 'step ' + i);
    assert.deepEqual(await warm(agent), fresh, 'hit ' + i);
  }
});
