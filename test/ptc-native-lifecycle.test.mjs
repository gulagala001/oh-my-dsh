import { pathToFileURL } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { realpathSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { installPtcLifecycle, currentPtcBudget } from '../src/ptc-lifecycle.mjs';

const anchor = createRequire(realpathSync(process.env.OMD_PTC_TEST_HOST
  ?? createRequire(import.meta.url).resolve('@deepseek-ai/dsh/package.json')));
const load = name => import(pathToFileURL(anchor.resolve('@deepseek-ai/dsh-' + name)));
const { Context, symbols } = await import(pathToFileURL(anchor.resolve('@deepseek-ai/cordis')));
const [{ ToolRuntime }, { NodePtcRuntime }, { LocalSubprocessRuntime }] = await Promise.all([
  load('tools'), load('ptc-runtime-node'), load('subprocess-local'),
]);

async function fixture(t, executionMode = 'per-call', adaptive = false) {
  const directory = await mkdtemp(join(tmpdir(), 'ptc-native-')), ctx = new Context(), gates = [];
  const session = { id: 'native-ptc', append() {} }, agent = { ctx, session };
  ctx.reflect.provide('systemPrompt', { tools() {}, section() {}, getSectionOrder() { return 0; } });
  ctx.reflect.provide('fs', { processPathFromHostPath: path => path });
  ctx.reflect.provide('workingDirectory', { ensure: async () => directory });
  ctx.reflect.provide('sessions', { get: id => id === session.id ? session : undefined });
  ctx.reflect.provide('sandbox', { confine() { throw Error('Unexpected sandbox route'); } });
  ctx.reflect.provide('sandboxPolicy', { defaultMode: 'danger-full-access', resolve: () => ({ mode: 'danger-full-access', workspaceRoot: directory, sessionId: session.id }) });
  await ctx.plugin(LocalSubprocessRuntime);
  await ctx.plugin(NodePtcRuntime, { executionMode, timeoutMs: 500, maxTimeoutMs: 1500, graceMs: 25 });
  await ctx.plugin(ToolRuntime);
  await ctx.plugin(await load('tool-executor-ptc'));
  // The adaptive tests immediately reuse the retained worker. Allow its
  // cooperative stop receipt to arrive under load. Stall tests keep 50 ms.
  if (process.env.OMD_PTC_BASELINE !== '1') installPtcLifecycle(ctx, { cleanupMs: adaptive ? 500 : 50, adaptiveBudgets: () => adaptive });
  await new Promise(resolve => setImmediate(resolve));
  let sequence = 0, probes = 0;
  ctx.tools.register({ name: 'probe', description: 'Native PTC round trip', parameters: { type: 'object', properties: {} },
    output: { schema: { type: 'number' }, render: (_args, value) => [{ type: 'text', text: String(value) }] },
    execute: () => ++probes, isConcurrencySafe: () => true });
  const call = (code, extras = {}) => ctx.tools.execute({ calls: [{ type: 'tool-call', name: 'run_code', arguments: JSON.stringify({ code, description: 'Native regression', ...extras.arguments }), id: `native-${++sequence}` }],
    agent, signal: extras.signal ?? new AbortController().signal }).then(batch => batch.results[0].result);
  t.after(async () => { for (const gate of gates) gate.resolve(); await ctx.fiber.dispose(); await rm(directory, { recursive: true, force: true }); });
  return { ctx, agent, directory, call, probes: () => probes, gates };
}

test('real Node PTC preserves results, failures, timeout, cancellation and recovery', async t => {
  const f = await fixture(t);
  const parallel = await f.call('return await Promise.all([tools.probe({}), tools.probe({})]);');
  assert.equal(parallel.isError, false); assert.deepEqual(parallel.value.result, [1, 2]);
  const failed = await f.call('console.log("kept output"); throw Error("real program failure");');
  assert.equal(failed.isError, true); assert.match(failed.error.message, /real program failure/); assert.match(failed.error.message, /kept output/);
  const timeout = await f.call('while (true) {}', { arguments: { timeoutMs: 150 } });
  assert.equal(timeout.isError, true); assert.match(timeout.error.message, /timed out|deadline/);
  const stop = new AbortController(), pending = f.call('await new Promise(() => {});', { signal: stop.signal });
  setTimeout(() => stop.abort({ kind: 'user' }), 100);
  const cancelled = await pending;
  assert.equal(cancelled.isError, true); assert.match(cancelled.error.message, /cancelled by user/);
  const recovered = await f.call('return await tools.probe({});');
  assert.equal(recovered.isError, false); assert.equal(recovered.value.result, 3);
  assert.equal((f.ctx.subprocess[symbols.original] ?? f.ctx.subprocess).live.size, 0);
});

test('a real exited process with a stalled exit receipt cannot silence the parent result', async t => {
  const f = await fixture(t), gate = Promise.withResolvers(); f.gates.push(gate);
  // Allow cold process startup under load. The observed stall must begin
  // after real exit, with the same bound on time beyond the outer budget.
  const timeoutMs = 1500;
  let exited = false;
  const subprocess = f.ctx.subprocess[symbols.original] ?? f.ctx.subprocess, spawn = subprocess.spawn;
  subprocess.spawn = function (spec) {
    const handle = spawn.call(this, spec), wait = handle.waitForExit;
    handle.waitForExit = async (...args) => { const result = await wait(...args); exited = true; await gate.promise; return result; };
    return handle;
  };
  const pending = f.call('const fs = await import("node:fs/promises"); await fs.writeFile("pid.txt", String(process.pid)); return await tools.probe({});', { arguments: { timeoutMs } });
  const result = await Promise.race([pending, delay(timeoutMs + 700).then(() => 'hung')]);
  // Restore/settle even in the negative control so teardown remains real.
  subprocess.spawn = spawn; gate.resolve();
  assert.notEqual(result, 'hung', 'the worker already exited, but its native cleanup suppressed the terminal result');
  assert.equal(result.isError, true); assert.equal(result.error.info.code, 'OMD_PTC_TIMEOUT');
  assert.equal(exited, true, 'worker must have exited before the parent timed out');
  const pid = Number(await readFile(join(f.directory, 'pid.txt'), 'utf8'));
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  await delay(25);
  assert.equal((await f.call('return await tools.probe({});')).value.result, 2);
});

test('retained PTC variables survive ordinary calls and clear on timeout as in the native runtime', async t => {
  const f = await fixture(t, 'persistent-in-memory');
  assert.equal((await f.call('let kept = 40; console.log(kept);')).isError, false);
  assert.match((await f.call('console.log(kept + 2);')).content[0].text, /42/);
  const result = await f.call('await new Promise(() => {});', { arguments: { timeoutMs: 100 } });
  assert.equal(result.isError, true);
  const processOwner = f.ctx.subprocess[symbols.original] ?? f.ctx.subprocess;
  if (result.error.info?.cleanupPending) {
    const blocked = await f.call('console.log(kept);');
    assert.equal(blocked.error.info.code, 'OMD_PTC_CLEANUP_PENDING');
  }
  // The native interrupt grace is distinct from pipe drain grace. Observe
  // actual retirement before asking the runtime for a fresh environment.
  const deadline = performance.now() + 8000;
  while (processOwner.live.size && performance.now() < deadline) await delay(20);
  assert.equal(processOwner.live.size, 0);
  assert.match((await f.call('console.log(typeof kept);')).content[0].text, /undefined/);
});

for (const mode of ['per-call', 'persistent-in-memory']) test(`adaptive default budgets share native cancellation and explicit limits (${mode})`, async t => {
  const f = await fixture(t, mode, true);
  let arrived;
  f.ctx.tools.register({ name: 'slow', description: 'Synthetic delayed operation with a declared millisecond budget',
    parameters: { type: 'object', properties: { timeoutMs: { type: 'number' }, delayMs: { type: 'number' } }, required: ['timeoutMs', 'delayMs'] },
    output: { schema: { type: 'number' }, render: (_args, value) => [{ type: 'text', text: String(value) }] },
    async execute(args, exec) { arrived?.resolve(); await delay(args.delayMs, null, { signal: exec.signal }); return args.delayMs; } });
  f.ctx.tools.register({ name: 'budget', description: 'Current real execution budget', parameters: { type: 'object', properties: {} },
    output: { schema: { type: 'object' }, render: (_args,value)=>[{type:'text',text:JSON.stringify(value)}] }, execute: currentPtcBudget });
  const output = mode === 'per-call' ? 'return await tools.budget({});' : 'console.log(JSON.stringify(await tools.budget({})));';
  const extended = await f.call('await tools.slow({timeoutMs:900,delayMs:650});'+output);
  assert.equal(extended.isError,false,JSON.stringify(extended.content));
  const budget = mode === 'per-call' ? extended.value.result : JSON.parse(extended.value.logs[0]);
  assert.equal(budget.explicit,false);assert.equal(budget.adaptive,true);assert.ok(budget.budgetMs>500 && budget.budgetMs<=1500);
  assert.equal(budget.defaultMs,500);assert.equal(budget.maximumMs,1500);
  const explicit = await f.call('await tools.slow({timeoutMs:900,delayMs:650});', {arguments:{timeoutMs:150}});
  assert.equal(explicit.isError,true);assert.match(JSON.stringify(explicit),/explicit|150ms|150\)/);
  const capped = await f.call('await tools.slow({timeoutMs:5000,delayMs:2000});');
  assert.equal(capped.isError,true);assert.match(JSON.stringify(capped),/1500/);
  const stop = new AbortController(), retained = mode === 'persistent-in-memory';
  arrived = Promise.withResolvers();
  const cancelled = f.call((retained ? 'let beforeStop = 41; ' : '') + 'await tools.slow({timeoutMs:900,delayMs:650});', { signal: stop.signal });
  await Promise.race([arrived.promise, cancelled.then(() => assert.fail('program stopped before nested dispatch'))]);
  stop.abort({ kind: 'user' });
  const result = await cancelled;
  assert.equal(result.isError, true);
  const processOwner = f.ctx.subprocess[symbols.original] ?? f.ctx.subprocess;
  if (retained) {
    assert.match(JSON.stringify(result.content), /retained variables were preserved/);
    assert.equal(processOwner.live.size, 1);
    assert.match((await f.call('console.log(beforeStop + 1);')).content[0].text, /42/);
    await f.ctx.ptcRuntime.release(f.agent);
  }
  assert.equal(processOwner.live.size, 0);
});
