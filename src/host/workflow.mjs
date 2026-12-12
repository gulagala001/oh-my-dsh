const providerName = 'dsh-workflow';

// Use the same native providers as a DSH preset inside the caller's group.
export function omaaWorkflowComposition() {
  return [
    { id: 'workflow-ptc', name: '@deepseek-ai/dsh-workflow-ptc', config: { provider: 'spawn' } },
    { id: 'tool-workflow', name: '@deepseek-ai/dsh-tool-workflow' },
  ];
}

function resumableWorkflow() {
  return [
    { id: 'workflow-ptc', name: 'oh-my-dsh/host/workflow-ptc' },
    { id: 'tool-workflow', name: 'oh-my-dsh/host/tool-workflow' },
  ];
}

// The preset may be composed before the OMD hub becomes visible. Lease the
// shared provider in the active subagent scope for each independent owner.
async function acquireProvider(scope) {
  const provider = await import('../../vendor/workflow/src/spawn.mjs');
  scope.fiber.assertActive();
  const owner = scope.plugin(provider);
  try { await owner; }
  catch (error) { await owner.dispose(); throw error; }
}

export function installWorkflowProvider(ctx, hub) {
  if (typeof ctx.tools.setRoot === 'function') {
    hub.omaaWorkflowComposition = omaaWorkflowComposition;
    return;
  }
  hub.omaaWorkflowProvider = providerName;
  hub.omaaWorkflowComposition = resumableWorkflow;
  ctx.inject(['loader', 'dshWorkflow', 'subagents'], async scope => {
    try { await acquireProvider(scope); }
    catch (error) { scope.logger.warn('Continuable workflow provider unavailable: %s', error); }
  });
}

export const name = 'omd-workflow-selection';
export const inject = ['loader', 'tools', 'subagents', 'ptcRuntime', 'sandboxPolicy'];

async function mount(scope, tree, rows) {
  for (const row of rows) {
    const component = await tree.import(row.name);
    scope.fiber.assertActive();
    await scope.plugin(component.default ?? component, row.config ?? {});
    scope.fiber.assertActive();
    if (row.id === 'workflow-ptc' && !scope.get('workflowEngine')) throw Error('Workflow engine did not become available');
  }
}

// Only OMD preset scopes can select this branch. The default preset and
// registry hosts keep their own engine even when OMD is installed.
export async function apply(ctx) {
  const tree = ctx.fiber.entry.parent.tree;
  let owner;
  try {
    if (typeof ctx.tools.setRoot !== 'function' && ctx.get('dshWorkflow')
        && typeof ctx.subagents.getProvider('spawn')?.prepareContinuable === 'function') {
      owner = ctx.plugin({ name: 'omd-workflow-resume', inject: ['subagents'], async apply(scope) {
        await acquireProvider(scope);
        const provider = scope.subagents.getProvider(providerName);
        if (typeof provider?.prepareContinuable !== 'function') throw Error('Workflow provider did not become available');
        await mount(scope, tree, resumableWorkflow());
        if (scope.subagents.getProvider(providerName) !== provider) throw Error('Workflow provider changed during startup');
      } });
      await owner;
      return;
    }
  } catch (error) {
    await owner?.dispose();
    ctx.fiber.assertActive();
    ctx.logger.warn('Falling back to native workflow: %s', error);
  }
  await mount(ctx, tree, omaaWorkflowComposition());
}
