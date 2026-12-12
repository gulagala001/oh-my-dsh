import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, installWorkflowProvider } from '../src/host/workflow.mjs';

function fixture(mask, failure) {
  const provider = { prepareContinuable() {} }, trace = [], warnings = [], active = new Set();
  let reads = 0, disposed = false;
  function phase(name) {
    if (failure === 'abort:' + name) disposed = true;
    if (failure === name) throw Error(name);
  }
  const tree = { async import(name) {
    const version = name.startsWith('@') ? 'native' : 'resume';
    const role = name.endsWith('tool-workflow') ? 'tool' : 'engine';
    phase(version + ':import:' + role);
    return { default: { version, role } };
  } };
  const ctx = {
    fiber: { entry: { parent: { tree } }, assertActive() { if (disposed) throw Error('retired'); } },
    tools: mask & 1 ? { setRoot() {} } : {},
    logger: { warn: (_message, error) => warnings.push(error.message) },
    get: name => name === 'dshWorkflow' ? (mask & 2) : active.has('engine'),
    subagents: { getProvider(name) {
      if (name === 'spawn') { phase('lookup'); return mask & 4 ? provider : {}; }
      assert.equal(name, 'dsh-workflow');
      return failure === 'absent' || (failure === 'replaced' && ++reads > 1) ? undefined : provider;
    } },
    plugin(component, config) {
      if (component.name === 'omd-workflow-resume') {
        phase('branch');
        return Object.assign(component.apply(ctx), { async dispose() {
          await Promise.resolve();
          active.clear(); trace.push('rollback');
        } });
      }
      if (component.name === 'dsh-workflow-spawn') {
        trace.push('lease');
        return Object.assign(Promise.resolve().then(() => phase('lease')), { async dispose() { trace.push('unlease'); } });
      }
      const { version, role } = component;
      if (role === 'engine' && version === 'native') assert.deepEqual(config, { provider: 'spawn' });
      assert(!active.has(role), 'overlapping ' + role);
      if (role === 'tool') assert(active.has('engine'));
      trace.push(version + ':' + role);
      if (role !== 'engine' || failure !== 'no-engine' || version === 'native') active.add(role);
      phase(version + ':' + role);
    },
  };
  return { ctx, trace, warnings, active };
}

// workflow#1dfa1d0. Every capability subset keeps the caller's own loader
// and exactly one tool. A failed optional branch must fully retire first.
test('workflow selection falls back on every optional startup failure', async () => {
  const failures = [null, 'lease', 'absent', 'no-engine', 'replaced', 'resume:import:engine',
    'resume:import:tool', 'resume:engine', 'resume:tool', 'lookup', 'branch'];
  for (let mask = 0; mask < 8; mask++) for (const failure of failures) {
    const { ctx, trace, warnings, active } = fixture(mask, failure);
    await apply(ctx);
    const resume = mask === 6 && !failure;
    assert.deepEqual([...active], ['engine', 'tool']);
    assert.deepEqual(trace.slice(-2), resume ? ['resume:engine', 'resume:tool'] : ['native:engine', 'native:tool']);
    assert.equal(warnings.length, Number((mask === 6 && !resume) || (mask === 2 && failure === 'lookup')));
    if (mask !== 6) assert.equal(trace.length, 2);
    if (trace.includes('lease') && failure) assert.equal(trace.at(-3), 'rollback');
    if (mask === 6 && failure === 'lease') assert.equal(trace[1], 'unlease');
  }
});

test('a retiring preset never starts another composition or reports successful activation', async () => {
  for (const mode of ['native', 'resume']) for (const stage of ['import:engine', 'engine', 'import:tool', 'tool']) {
    const { ctx, trace } = fixture(mode === 'resume' ? 6 : 0, 'abort:' + mode + ':' + stage);
    await assert.rejects(apply(ctx), /retired/);
    if (mode === 'resume') assert(!trace.some(row => row.startsWith('native:')));
  }
});

test('workflow composition and legacy provider injection are scoped and repeatable', () => {
  for (let mask = 0; mask < 8; mask++) {
    const { ctx } = fixture(mask), hub = {}, callbacks = [];
    ctx.inject = (names, activate) => callbacks.push({ names, activate });
    installWorkflowProvider(ctx, hub);
    const registry = Boolean(mask & 1);
    assert.equal(callbacks.length, Number(!registry));
    assert.equal(hub.omaaWorkflowProvider, registry ? undefined : 'dsh-workflow');
    const first = hub.omaaWorkflowComposition();
    first[0].name = 'other'; first[1].disabled = true;
    const [engine, tool] = hub.omaaWorkflowComposition();
    assert.equal(engine.name, registry ? '@deepseek-ai/dsh-workflow-ptc' : 'oh-my-dsh/host/workflow-ptc');
    assert.equal(tool.disabled, undefined);
  }
});
