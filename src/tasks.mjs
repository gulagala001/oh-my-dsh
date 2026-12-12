import { executeNativeTool } from "./host/native-tool-call.mjs";
import { checkedTool } from './tool-contract.mjs';
import { promptText } from './cc-adaptation/texts.mjs';
import { z } from 'zod';
import { todoContract, verificationContract } from './task-contracts.mjs';
import { toolView } from './host/tool-view.mjs';
import { beforeToolResolution, presentationTools } from './host/prompt-provider.mjs';
import { randomUUID } from 'node:crypto';
import { createTodoStore } from './todolist.mjs';
import { normalizeTaskSnapshot, readTaskSnapshot, taskSnapshotFromEvents, todosOf, taskStatus } from './task-ledger.mjs';
import { isDeepStrictEqual } from 'node:util';
import { currentDirectory } from './working-directory.mjs';
import { scopeOf } from '@deepseek-ai/dsh-scope';
import { taskVerificationEnabled, withoutTaskVerification } from './task-verification.mjs';

export const TASK_DESCRIPTION = promptText('tools/todo-write.md');
export const TASK_PARAMETERS = todoContract.parameters;
export const VERIFICATION_DESCRIPTION = promptText('tools/verify-link.md');
export const VERIFICATION_PARAMETERS = verificationContract.parameters;

export function currentTaskSnapshot(session, cached, events) {
  // Native history is authoritative even when empty. Only an archive without
  // a readable native Session may use the retired OMD sidecar snapshot.
  return session ? readTaskSnapshot(session).record : events ? taskSnapshotFromEvents(events).record : normalizeTaskSnapshot(cached);
}
export function currentTasks(session, cached, events) {
  const record = currentTaskSnapshot(session, cached, events);
  const excerpts = new Map(record.excerpts.map(excerpt => [excerpt.id, excerpt]));
  return record.tasks.map(t => {
    const excerpt = excerpts.get(t.anchor?.excerpt);
    return { ...t, content: t.title, status: taskStatus(t),
      source: excerpt ? excerpt.text.slice(t.anchor.start, t.anchor.end) : t.legacySource || '',
      sourceMessage: excerpt?.msg, sourceExcerpt: excerpt?.id,
      verification: t.legacyVerification,
    };
  });
}

export function createVerificationRunner(ctx, exec, workdir = currentDirectory(ctx, exec.agent.session)) {
  const invoke = async (name, args, signal = exec.signal, callId = randomUUID()) => {
    const result = await executeNativeTool(ctx, { name, arguments: args, agent: exec.agent, signal,
      callId, rootCallId: exec.rootCallId ?? exec.callId, parent: exec.token, toolSet: exec.toolSet });
    for (const context of result.additionalContexts || []) exec.deferContext?.(context);
    return result;
  };
  return async (command, timeoutMs) => {
    if (exec.signal?.aborted) return { ok: false, aborted: true, timedOut: false, out: '' };
    const windows = process.platform === 'win32';
    const tool = windows ? 'pwsh' : 'bash', callId = randomUUID();
    const args = {
      command: windows ? `$ErrorActionPreference = 'Stop'\n& {\n${command}\n}\nif ($LASTEXITCODE -ne $null) { exit $LASTEXITCODE }` : command,
      description: 'Run the linked task verification command', workdir,
      timeoutMs, run_in_background: false,
    };
    const result = await invoke(tool, args, exec.signal, callId);
    const aborted = exec.signal?.aborted || ['ABORTED', 'ABORTED_BEFORE_DISPATCH'].includes(result.error?.info?.code);
    if (result.isError) {
      if (aborted) return { ok: false, aborted: true, timedOut: false, out: '' };
      throw new Error(result.error.message);
    }
    const value = result.value;
    if (value?.kind !== 'foreground') {
      // OMD configures foreground execution. A changed host configuration must
      // not leave an unexpected job running or mistake its launch for a pass.
      if (value?.jobId) {
        const stopped = await invoke('job_kill', { job_id: value.jobId, reason: 'Verification requires a completed foreground result.' }, AbortSignal.timeout(10000));
        if (stopped.isError) throw new Error(`Verification job ${value.jobId} could not be stopped: ${stopped.error.message}`);
      }
      if (aborted) return { ok: false, aborted: true, timedOut: false, out: '' };
      throw new Error('Native shell returned no completed foreground result; previous verification results are unchanged.');
    }
    if (aborted) return { ok: false, aborted: true, timedOut: false, out: '' };
    if (value.sandbox?.denied || value.sandbox?.runnerFailed)
      throw new Error('Native sandbox blocked verification or could not start; previous verification results are unchanged.');
    return { ok: value.exitCode === 0 && !value.signal && !value.timedOut && !value.aborted,
      code: value.exitCode, aborted: value.aborted, timedOut: value.timedOut, timeoutMs: value.timeoutMs,
      execution: { tool, callId, rootCallId: exec.rootCallId ?? exec.callId,
        command: args.command, workdir: value.cwd ?? workdir, exitCode: value.exitCode ?? null,
        signal: value.signal ?? null, timeoutMs: value.timeoutMs ?? timeoutMs },
      out: `${value.stdout?.text ?? ''}${value.stderr?.text ?? ''}`.trim() };
  };
}

export function registerTasks(ctx, store) {
  const hub = ctx.omd, verificationEnabled = session => taskVerificationEnabled(hub, session);
  store ??= createTodoStore({ verificationEnabled });
  // Shared root-realm key: match DSH's todos@2 fold, including its turn reset.
  // The full X ledger remains in todo/write data and is restored independently.
  const schema = z.array(z.object({ content: z.string(), status: z.enum(['pending', 'in_progress', 'completed']) })).nullable();
  ctx.sessionProjections.register({
    key: 'todos', stateSchema: schema, init: () => null,
    apply: (state, event) => event.type === 'todo/write' ? event.data.todos : event.type === 'turn/start' ? null : state,
    wire: { viewSchema: schema, view: state => state }, stateVersion: 2,
  });
  const pending = new Map();
  const definitions = [
    {
      name: 'todo_write', description: TASK_DESCRIPTION, contract: todoContract, title: '任务',
      run: (args, session) => args.op === 'check' ? store.execCheck(session, args.updates) : store.execTaskMap(session, args),
    },
    {
      name: 'verify_link', description: VERIFICATION_DESCRIPTION, contract: verificationContract, title: '验证',
      run: (args, session, exec) => {
        const workdir = currentDirectory(ctx, session);
        return store.execVerifyLink(session, args, workdir, exec.signal, createVerificationRunner(ctx, exec, workdir));
      },
    },
  ];
  const tools = definitions.map(({ name, description, contract, title, run }) => checkedTool({
    name, description, parameters: contract.parameters,
    output: { schema: { type: 'string' }, render: (_args, text) => [{ type: 'text', text }] },
    execute(args, exec) {
      const { agent, signal } = exec, session = agent.session;
      const execute = async () => {
        signal?.throwIfAborted();
        if (name === 'verify_link' && !verificationEnabled(session)) throw Error('Task verification is disabled for this conversation.');
        const result = await run(args, session, exec);
        if (result.isError) throw new Error(result.text);
        return result.text;
      };
      // A read observes the last committed snapshot, including while a verification is running.
      if (name === 'todo_write' && args.op === 'view') return execute();
      const job = (pending.get(session.id) || Promise.resolve()).catch(() => {}).then(execute);
      pending.set(session.id, job);
      return job.finally(() => { if (pending.get(session.id) === job) pending.delete(session.id); });
    },
    presentCall: args => ({ card: 'generic', title: title + ' · ' + args.op, kind: 'other', rawInput: args }),
  }, contract.schemaFor));
  const releases = new Map(tools.map(tool => [tool.name, ctx.tools.register(tool)]));
  if (hub) installTaskVerification(ctx, store, tools, releases);
  return store;
}

// Use the host's scope restrictions, so native calls, SDK discovery, and nested
// dispatch agree. Each conversation owns its own restriction and Todo wording.
function installTaskVerification(ctx, store, [todo, verify], releases) {
  const hub = ctx.omd, agents = new Map(), owner = scopeOf(ctx);
  const plainTodo = { ...todo, description: withoutTaskVerification(todo.description) };
  const refresh = agent => {
    if (!agent?.session || !agent.ctx?.tools) return;
    let state = agents.get(agent);
    if (!state) {
      if (ctx.tools.get('verify_link', agent) !== verify) return;
      state = { mode: undefined, dispose: [] }; agents.set(agent, state);
      agent.ctx.effect(() => () => { state.dispose.splice(0).forEach(dispose => dispose()); agents.delete(agent); });
    }
    const mode = hub.taskReminders(agent.session).verificationMode;
    if (state.mode === mode) return;
    state.dispose.splice(0).forEach(dispose => dispose());
    if (owner === agent) {
      for (const release of releases.values()) release();
      releases.clear();
      releases.set('todo_write', ctx.tools.register(mode === 'off' ? plainTodo : todo));
      if (mode !== 'off') releases.set('verify_link', ctx.tools.register(verify));
    } else if (mode === 'off') {
      state.dispose.push(agent.ctx.tools.restrict({ deny: ['verify_link'] }));
      if (ctx.tools.get('todo_write', agent) === todo) state.dispose.push(agent.ctx.tools.register(plainTodo));
    }
    state.mode = mode;
    store.resetTurnControl(agent.session);
    if (mode !== 'on') {
      hub.taskReviews.delete(agent.session.id);
      store.retireVerificationReminders(agent.session);
    }
    restoreTaskProjection(ctx, agent.session);
  };
  const refreshAll = () => { for (const agent of agents.keys()) refresh(agent); };
  hub.taskVerificationControllers ??= new Set();
  ctx.effect(() => {
    hub.taskVerificationControllers.add(refreshAll);
    return () => { hub.taskVerificationControllers.delete(refreshAll); for (const state of agents.values()) state.dispose.splice(0).forEach(dispose => dispose()); agents.clear(); };
  });
  ctx.on('app-boot/config-reload', refreshAll, { global: true });
  if (typeof ctx.tools.resolve === 'function') beforeToolResolution(ctx, refresh);
  ctx.on('agent/pre-step', ({ agent }, next) => { refresh(agent); return next(); }, { prepend: true });
  ctx.on('system-prompt/assemble', async (_initial, context, next) => {
    const agent = context?.agent ?? context?.scope;
    refresh(agent);
    const assembly = await next();
    if (!agent?.session || taskVerificationEnabled(hub, agent.session)) return assembly;
    // Public prompt probes collect providers before their waterfall. Retire
    // their pre-refresh catalog too, including SDKs of non-OMD prompt styles.
    const hasVerificationSdk = assembly.sections.some(section => section.name === 'tools:sdk' && /\bverify_link\b/.test(section.text));
    const renderer = hasVerificationSdk && (typeof ctx.tools.setRoot === 'function'
      ? await import('@deepseek-ai/dsh-tool-registry-ptc') : await import('@deepseek-ai/dsh-tool-executor-ptc'));
    const sections = assembly.sections.flatMap(section => {
      if (section.name === 'tool:verify_link') return [];
      if (section.name === 'tool:todo_write') return [{ ...section, text: withoutTaskVerification(section.text) }];
      if (section.name !== 'tools:sdk' || !/\bverify_link\b/.test(section.text)) return [section];
      const runtime = ctx.get('ptcRuntime');
      const { schemas, definition } = toolView(ctx, agent, context.toolStep ?? context.toolSet, true);
      const sdk = schemas.filter(tool => tool.name !== 'run_code' && tool.name !== 'verify_link')
        .map(tool => ({ ...tool, output: definition(tool.name)?.output?.schema }));
      const text = runtime?.language === 'typescript' ? renderer.renderToolsSdk(sdk, runtime.programFormat)
        : runtime?.language === 'python' ? renderer.renderToolsSdkPy(sdk) : null;
      if (text === null) throw Error('Cannot update task verification in an unsupported PTC runtime.');
      return [{ ...section, text }];
    });
    return { ...assembly, sections, tools: presentationTools(ctx, context).filter(tool => tool.name !== 'verify_link').map(tool => tool.name === 'todo_write'
      ? { ...tool, description: withoutTaskVerification(tool.description) } : tool) };
  }, { prepend: true });
  const denied = exec => exec.name === 'verify_link' && !taskVerificationEnabled(hub, exec.agent?.session)
    ? 'Task verification is disabled for this conversation.' : undefined;
  ctx.on('tools/pre-execute', (exec, next) => {
    const reason = denied(exec);
    return reason ? { kind: 'deny', reason, info: { code: 'UNKNOWN_TOOL' } } : next();
  }, { prepend: true });
  ctx.tools.guard(denied);
}

export function restoreTaskProjection(ctx, session) {
  const { event, record } = readTaskSnapshot(session);
  if (!Array.isArray(event?.data.tasks)) return;
  const todos = todosOf(record.tasks, taskVerificationEnabled(ctx.omd, session));
  const current = ctx.sessionProjections.stateOf(session, 'todos');
  if (!todos.length && current === null || isDeepStrictEqual(current, todos)) return;
  // Restore X's persistent task dock after the shared projection's turn reset.
  // A quiet snapshot changes neither the ledger revision nor model context.
  session.append('todo/write', { ...record, todos, quiet: true });
}
