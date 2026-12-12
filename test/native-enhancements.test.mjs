import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate } from 'node:timers/promises';
import { Context } from '@deepseek-ai/cordis';
import { applyPersonality } from '../plugins/persona/src/shared/prompt.mjs';
import { ownerRejection } from '../src/owner-request.mjs';
import { computerDocumentation, browserDescription } from '../vendor/opencu/src/dsh/computer-docs.mjs';
import { apply as applyComputer } from '../vendor/opencu/src/dsh/index.mjs';
import { bindComputerUse } from '../src/client/computer-use.mjs';
import { acquireComputer } from '../src/opencu.mjs';

async function until(condition) {
  for (let i = 0; i < 100; i++) { if (condition()) return; await setImmediate(); }
  assert.ok(condition(), 'lifecycle did not settle');
}

test('bundle leaves DSH providers, policies and the selected default alone', async () => {
  const patch = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8');
  assert.deepEqual([...patch.matchAll(/^- (\S+)/gm)].map(m => m[1]), ['insert:']);
  const presets = await readFile(new URL('../presets/cordis.patch.yml', import.meta.url), 'utf8');
  for (const name of ['tool-bash', 'tool-pwsh', 'tool-jobs', 'workflow-ptc', 'tool-workflow']) {
    assert.equal(presets.split("'@deepseek-ai/dsh-" + name + "'").length, 3);
  }
  assert.doesNotMatch(presets, /oh-my-dsh\/host\//);
});

test('owner-only HTTP routes preserve both host admission contracts', () => {
  assert.equal(ownerRejection(undefined, {}), 503);
  assert.equal(ownerRejection({ requestRejection: () => 401 }, {}), 401);
  assert.equal(ownerRejection({ requestRejection: () => undefined }, {}), undefined);
  const owner = { principal: { kind: 'owner' }, signal: AbortSignal.timeout(5000) };
  assert.equal(ownerRejection({}, {}, owner), undefined);
  for (const peer of [null, {}, { ...owner, signal: AbortSignal.abort() }, { ...owner, principal: { kind: 'viewer' } }])
    assert.equal(ownerRejection({}, {}, peer), 403);
});

function switchValue() {
  let value = false;
  const listeners = new Set();
  return {
    get: () => value,
    getSnapshot: () => ({ value: { omdEnabled: value } }),
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async set(key, enabled) {
      assert.equal(key, 'omdEnabled');
      value = enabled;
      await Promise.all([...listeners].map(fn => fn()));
      return true;
    },
  };
}

test('browser enhancement follows native CU and drains without touching the native registration', async t => {
  const root = new Context(), config = switchValue(), tools = new Map([['cua_run_code', {}]]);
  const native = tools.get('cua_run_code');
  t.after(() => root.fiber.dispose());
  root.provide('tools', {
    schemas: () => [...tools.keys()].map(name => ({ name })),
    register(tool) {
      assert.equal(tools.has(tool.name), false);
      tools.set(tool.name, tool);
      return () => tools.delete(tool.name);
    },
  });
  root.provide('attachments', {});
  root.provide('computerUse', { register: () => assert.fail('DSH owns native CU') });
  const consumer = acquireComputer();
  const plugin = root.plugin({ name: 'test-omd-opencu', apply(ctx) {
    return applyComputer(ctx, { omdEnabled: config, nativeEnabled: true, extensionEnabled: false, browserEnabled: false }, 'omd-opencu');
  } });
  await plugin;
  assert.deepEqual(await consumer.installTools(root), []);
  assert.equal(root.get('opencu'), undefined);
  const stopNative = root.provide('cuaAccess', {});
  await setImmediate();
  assert.equal(root.get('opencu'), undefined);
  await config.set('omdEnabled', true);
  await until(() => tools.has('computer_use'));
  assert.equal(tools.get('cua_run_code'), native);
  assert.equal(tools.has('opencu_permissions'), false);
  assert.doesNotMatch(tools.get('computer_use').description, /getApp/);
  const toolsAfter = await consumer.installTools(root);
  assert.deepEqual(toolsAfter, ['computer_use', 'computer_use_reset']);
  const result = await tools.get('computer_use').execute({ code: 'typeof cua.getApp', title: 'browser scope' }, { agent: {session:{id:'test'}}, signal: new AbortController().signal });
  assert.match(JSON.stringify(result.outputs), /undefined/);
  await config.set('omdEnabled', false);
  await until(() => !root.get('opencu'));
  assert.deepEqual([...tools.keys()], ['cua_run_code']);
  assert.ok(root.get('cuaAccess'));
  await config.set('omdEnabled', true);
  await until(() => tools.has('computer_use'));
  await stopNative();
  await until(() => !root.get('opencu'));
  root.provide('cuaAccess', {});
  await until(() => tools.has('computer_use'));
  await plugin.dispose();
  await until(() => !root.get('opencu'));
  assert.equal(tools.get('cua_run_code'), native);
});

test('CU client waits for the native service, mounts once and restores the resource presenter', async t => {
  const ctx = new Context(), form = switchValue();
  t.after(() => ctx.fiber.dispose());
  ctx.provide('configForms', { get: () => form });
  let active = 0, mounted = 0, presenters = 0;
  const errors = [];
  const cu = bindComputerUse(ctx, () => ({
    OverviewSlot() {},
    apply(scope) { active++; mounted++; scope.effect(() => () => { active--; }); },
  }), (_, error) => errors.push(error));
  cu.overview(() => { presenters++; return () => { presenters--; }; });
  await until(() => !cu.getSnapshot().pending);
  await assert.rejects(cu.setEnabled(true), /DSH/);
  const stop = ctx.provide('remote.cuaAccess', {});
  await until(() => cu.getSnapshot().native);
  assert.equal(mounted, 0);
  await cu.setEnabled(true);
  await until(() => presenters === 1);
  await cu.setEnabled(true);
  assert.equal(mounted, 1);
  await stop();
  await until(() => active === 0 && presenters === 0);
  assert.equal(cu.getSnapshot().enabled, true);
  assert.deepEqual(errors, []);
});

test('browser-only documentation advertises the registered entry points', () => {
  const core = computerDocumentation('core', true);
  assert.doesNotMatch(browserDescription + core, /getApp|listApps|selecting a tab\/app/);
  assert.match(core, /listBrowsers/);
  assert.throws(() => computerDocumentation('native', true), /DSH CUA/);
  assert.match(computerDocumentation('native'), /getApp/);
});

test('personalities add a serializable section without changing the host order', () => {
  const existing = { name: 'host', text: 'base', order: -10 };
  const ctx = { agent: { session: { header: {} } } };
  const service = { forSession: () => ({ modules: { identity: 'Test personality' } }) };
  const result = applyPersonality({ sections: [existing] }, ctx, service);
  assert.equal(result.sections[0], existing);
  assert.equal(result.sections[1].name, 'dsh-persona:personality');
  assert.ok(Number.isFinite(result.sections[1].order));
  assert.equal(applyPersonality(result, ctx, service), result);
});
