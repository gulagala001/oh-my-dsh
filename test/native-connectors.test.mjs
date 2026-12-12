import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';
import { createRequire } from 'node:module';

const { code } = await transform(await readFile(new URL('../src/client/native-connectors.jsx', import.meta.url), 'utf8'), { loader: 'jsx', format: 'cjs' });
const mod = { exports: {} }, require = createRequire(import.meta.url);
new Function('module', 'exports', 'require', code)(mod, mod.exports, key => key === 'react' ? require(key) : {});

test('MCP stays reachable with a missing manager, connector reload and owner disposal', () => {
  let mount, withdraw, custom = false, notify;
  const rows = new Set();
  const slots = {
    register({ id }) {
      assert.ok(!rows.has(id)); rows.add(id);
      return () => assert.ok(rows.delete(id));
    },
    subscribe(key, fn) { assert.equal(key, 'connectors.custom'); notify = fn; return () => { notify = null; }; },
    entriesOfSlot: () => custom ? [{}] : [],
    inject(key, fn) {
      assert.equal(key, 'connectors.actions');
      mount = () => { withdraw = fn(); };
      return () => withdraw?.();
    },
  };
  const dispose = mod.exports.bindMcpPage(slots, { id: 'dsh-extensions.mcp' }, () => null, key => key);
  assert.deepEqual([...rows], ['dsh-extensions.mcp']);
  mount();
  assert.deepEqual([...rows], ['dsh-extensions.mcp']);
  custom = true; notify(); notify();
  assert.deepEqual([...rows], ['omd-mcp-file']);
  custom = false; notify();
  assert.deepEqual([...rows], ['dsh-extensions.mcp']);
  custom = true; notify(); withdraw();
  assert.deepEqual([...rows], ['dsh-extensions.mcp']);
  mount(); dispose();
  assert.equal(rows.size, 0);
  assert.equal(notify, null);
});
