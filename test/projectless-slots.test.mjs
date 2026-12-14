import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

test('projectless UI binds already mounted and replaced native conversation slots', async t => {
  const require = createRequire(import.meta.url);
  const host = createRequire(require.resolve('@deepseek-ai/dsh/package.json'));
  const { SlotCore } = await import(pathToFileURL(host.resolve('@deepseek-ai/dsh-client-ui-slots')));
  const compiled = await build({ entryPoints: [fileURLToPath(new URL('../src/client/projectless-workspaces.jsx', import.meta.url))],
    bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external', loader: { '.css': 'text' } });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(
    name => name === '@deepseek-ai/dsh-client-ui-primitives' ? {} : require(name), module, module.exports);
  const dom = new JSDOM(), slots = new SlotCore(), cleanups = [];
  globalThis.document = dom.window.document;
  t.after(() => { dom.window.close(); delete globalThis.document; });
  const names = ['conversation.hero.workspace', 'conversation.composer.bar'];
  const original = () => null;
  slots.register({ name: 'root', children: Object.fromEntries(names.map(name => [name, { kind: 'single', scope: 'root' }])) }, original);
  const register = name => slots.register({ name }, original);
  const remove = names.map(register);
  module.exports.applyProjectlessWorkspaces({ slots, uiWorkspace: {}, inject() {}, effect(fn) { cleanups.push(fn()); } });
  for (const [i, name] of names.entries()) {
    assert.notEqual(slots.entries(name)[0].component, original);
    remove[i]();
    register(name);
    await new Promise(resolve => setImmediate(resolve));
    assert.notEqual(slots.entries(name)[0].component, original);
  }
  for (const cleanup of cleanups.reverse()) cleanup();
  for (const name of names) assert.equal(slots.entries(name)[0].component, original);
});
