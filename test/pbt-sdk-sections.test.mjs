import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { renderToolsSdk, renderToolsSdkPy } from '@deepseek-ai/dsh-tool-executor-ptc';
import { projectCatalogAssembly } from '../src/result-reduction/catalog.mjs';

const binding = name => ({ name, description: ('purpose of ' + name + '. ').repeat(12),
  parameters: { type: 'object', properties: { query: { type: 'string' } } },
  output: { type: 'object', properties: { ok: { type: 'boolean' }, name: { type: 'string', const: name } } } });
const core = ['tool_find','read','wait_agent'].map(binding);
const extras = ['workflow','ralph','mcp__demo__one','mcp__demo__with-hyphen','mcp__demo__Ω'].map(binding);
const section = (value, name) => value.sections.find(s => s.name === name)?.text;
const render = tools => renderToolsSdk(tools, 'repl');
function assembly(mask, renderSdk = render, incremental = true) {
  const tools = [...core,...extras], visible = extras.filter((_, i) => (1 << i) & mask);
  const hidden = extras.filter(t => !visible.includes(t));
  const input = { sections: [{ name: 'tools:sdk', text: renderSdk(tools), order: 88 }], tools: [binding('run_code')] };
  return projectCatalogAssembly(input, { enabled: true, incremental, schemas: tools, renderSdk,
    select: () => ({ tools: [...core,...visible], hidden, notice: hidden.length ? 'finder' : '' }) });
}

function declarations(...sections) {
  const source = sections.filter(Boolean).map(section => section.match(/```ts\n([\s\S]+)\n```/)[1]).join('\n');
  const file = ts.createSourceFile('contract.ts', source, ts.ScriptTarget.Latest);
  assert.deepEqual(file.parseDiagnostics, []);
  const output = [];
  for (const item of file.statements) {
    if (ts.isInterfaceDeclaration(item)) {
      for (const member of item.members) output.push(item.name.text + ':' + member.getFullText(file).trim());
    } else output.push(item.getText(file));
  }
  return output.sort();
}

// 3f7595c1, 116fd965. Registry hosts append a whole changed prompt section.
// The common SDK must remain byte-identical while optional bindings change.
test('all discovery subsets have the same merged TypeScript declarations, including output types and doc comments', () => {
  const base = section(assembly(0), 'tools:sdk');
  for (let mask = 0; mask < 1 << extras.length; mask++) {
    const result = assembly(mask);
    const visible = extras.filter((_, i) => (1 << i) & mask);
    assert.equal(section(result, 'tools:sdk'), base);
    assert.deepEqual(declarations(base, section(result, 'omd:optional-sdk')), declarations(render([...core, ...visible])));
    assert.deepEqual(result.tools, [binding('run_code')]);
    if (mask) assert.match(section(result, 'omd:optional-sdk'), /current|latest/);
  }
});

test('earlier hosts, unknown SDK shapes and Python retain a complete single SDK', () => {
  for (const [renderer, incremental] of [[render, false], [renderToolsSdkPy, true], [tools => tools.map(t => t.name.repeat(100)).join(' '), true]]) {
    for (const mask of [1, 19, 31]) {
      const result = assembly(mask, renderer, incremental);
      assert.equal(section(result, 'omd:optional-sdk'), undefined);
      assert.equal(section(result, 'tools:sdk'), renderer([...core,...extras.filter((_, i) => (1 << i) & mask)]));
    }
  }
});
