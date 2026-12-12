import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { parse } from 'acorn';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { todoContract, verificationContract } from '../src/task-contracts.mjs';
import { toolExamples, printGuide } from './tool-examples.mjs';
import { assertSupportedJsonSchema, validateJsonSchemaValue } from '@deepseek-ai/dsh-tools';
import { renderToolsSdk, renderToolsSdkPy } from '@deepseek-ai/dsh-tool-executor-ptc';
import { installCatalog } from '../src/result-reduction/catalog.mjs';
import { registerContextViews } from '../src/result-reduction/views.mjs';
import { registerContextRecall } from '../src/context/recall.mjs';
import { registerRuntimeStatus } from '../src/runtime-state.mjs';
import { registerTasks } from '../src/tasks.mjs';

const definitions = [];
const ctx = { tools: { register: tool => { definitions.push(tool); return () => {}; } }, on() {}, sessionProjections: { register() {} } };
installCatalog(ctx, {}); registerContextViews(ctx, {}); registerContextRecall(ctx, {}); registerRuntimeStatus(ctx, {}); registerTasks(ctx, {});
export const ownedToolContracts = definitions;
const variants = { todo_write: todoContract, verify_link: verificationContract };
assert.deepEqual(definitions.map(tool => tool.name).sort(), Object.keys(toolExamples).sort(), 'Each owned tool needs checked examples');
for (const tool of definitions) {
  assert.equal(tool.parameters.type, 'object', `${tool.name}: Native parameter root`);
  assertSupportedJsonSchema(tool.parameters); assertSupportedJsonSchema(tool.output.schema);
  const examples = toolExamples[tool.name], operations = tool.parameters.properties.op?.enum;
  if (operations) assert.deepEqual(new Set(examples.map(item => item.op)), new Set(operations), tool.name);
  for (const example of examples) {
    const schema = variants[tool.name]?.schemaFor(example) ?? tool.parameters;
    assert.deepEqual(validateJsonSchemaValue(schema, example), [], tool.name + ' ' + JSON.stringify(example));
  }
}
const schemas = definitions.map(tool => ({ ...tool, output: tool.output.schema }));
for (const format of ['function-body', 'repl']) {
  const sdk = renderToolsSdk(schemas, format);
  for (const tool of definitions) assert.ok(!sdk.includes(`${tool.name}: unknown;`), `${tool.name}: missing SDK parameter contract`);
}
const python = renderToolsSdkPy(schemas);
for (const tool of definitions) assert.ok(!python.includes(`async def ${tool.name}(self, args: Any)`), `${tool.name}: missing Python SDK contract`);

// New owned literal registrations must use the shared assertion/validation.
// Imported provider definitions remain the responsibility of their native owner.
async function scan(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === 'client') continue;
    const file = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) { await scan(file); continue; }
    if (!entry.name.endsWith('.mjs')) continue;
    const ast = parse(await readFile(file, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
    const walk = node => {
      if (!node || typeof node !== 'object') return;
      if (node.type === 'CallExpression' && node.callee?.property?.name === 'register' && node.callee?.object?.property?.name === 'tools') {
        assert.notEqual(node.arguments[0]?.type, 'ObjectExpression', `${file.pathname}: owned tool must use checkedTool`);
      }
      if (node.type === 'CallExpression' && node.callee?.property?.name === 'append') {
        const type = node.arguments[0]?.value;
        assert.ok(typeof type !== 'string' || !type.startsWith('plugin:'), `${file.pathname}: plugin records must use appendPluginRecord`);
        assert.ok(!node.arguments[2]?.properties?.some(p => (p.key?.name ?? p.key?.value) === 'ignorable'),
          `${file.pathname}: Session.append does not accept ignorable`);
      }
      for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(walk); else if (value && typeof value === 'object') walk(value);
    };
    walk(ast);
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === '--guide') {
  printGuide(definitions, process.argv.slice(3));
} else {
  await scan(new URL('../src/', import.meta.url));
  console.log(`Checked Native, TypeScript and Python contracts for ${definitions.map(t => t.name).join(', ')}.`);
}
