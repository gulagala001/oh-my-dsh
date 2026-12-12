import { toolSchemas } from './tool-view.mjs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { isDeepStrictEqual } from 'node:util';
import { symbols } from '@deepseek-ai/cordis';

const key = Symbol.for('dsh.plugins.prompt-provider-context.alpha2');
export const FULL_PRESENTED_TOOLS = Symbol('omd.full-presented-tools');
function releaseMethod(target, symbol, name, state) {
  if (target[name] === state.wrapped) {
    // Earlier peers recorded the original function without a descriptor.
    if (!('descriptor' in state)) target[name] = state.original;
    else if (state.descriptor) Object.defineProperty(target, name, state.descriptor);
    else delete target[name];
  }
  if (target[symbol] === state) delete target[symbol];
}

function sharedMethod(target, symbol, name, create) {
  if (target[symbol]) return target[symbol];
  const original = target[name], descriptor = Object.getOwnPropertyDescriptor(target, name);
  const state = { original, descriptor, ...create(original) };
  if (descriptor?.configurable === false) target[name] = state.wrapped;
  else Object.defineProperty(target, name, { value: state.wrapped, writable: true, configurable: true, enumerable: descriptor?.enumerable ?? false });
  try { target[symbol] = state; }
  catch (error) { releaseMethod(target, symbol, name, state); throw error; }
  return state;
}

// Assembly frames are per asynchronous request. Sibling plugins share the
// wrapper and can release it in either order, including after hot reload.
export function usePromptContext(ctx) {
  const service = ctx.systemPrompt[symbols.original] ?? ctx.systemPrompt;
  let state;
  ctx.effect(() => {
    state = sharedMethod(service, key, 'assemble', original => {
      const storage = new AsyncLocalStorage();
      const wrapped = async function(context = {}) {
        const frame = { context };
        const assembly = await storage.run(frame, () => original.call(this, context));
        return frame.present ? frame.present(assembly) : assembly;
      };
      return { storage, wrapped, users: 0 };
    });
    state.users++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (!--state.users) releaseMethod(service, key, 'assemble', state);
    };
  });
  return state.storage;
}

// Registry hosts collect schemas before the section waterfall and reattach
// them afterwards. Only present declarations captured by this exact assembly.
// Preserve host order, extra providers, complete prompts and replacement tools.
export function presentRegistryTools(assembly, source, projected, plan, remember) {
  if (!assembly.sections.some(s => s.name === 'omd:execution-contract')) return assembly;
  const before = new Map(source.map(tool => [tool.name, tool]));
  const after = new Map(projected.map(tool => [tool.name, tool]));
  const canHide = plan && assembly.sections.some(s => s.name === 'omd:tool-discovery' && s.text.includes(plan.notice))
    && assembly.tools.some(tool => tool.name === 'tool_find' && isDeepStrictEqual(tool, before.get(tool.name)));
  const tools = [], fullTools = [];
  for (const tool of assembly.tools) {
    const prior = before.get(tool.name), next = after.get(tool.name);
    if (!prior || !isDeepStrictEqual(tool, prior)) {
      tools.push(tool); fullTools.push(tool);
      continue;
    }
    if (!next) {
      if (!canHide) tools.push(tool);
      fullTools.push(tool);
      continue;
    }
    const visible = next === prior ? tool : { ...tool, description: next.description,
      parameters: next.parameters === prior.parameters ? tool.parameters : structuredClone(next.parameters) };
    tools.push(visible); fullTools.push(visible);
  }
  if (tools.length < fullTools.length) remember({ ...plan, tools, fullTools });
  return { ...assembly, tools };
}

export function setPresentedExecutor(ctx, delegate, project = value => value) {
  const storage = usePromptContext(ctx);
  const executor = {
    sections: delegate.sections,
    describe(definitions) {
      const state = storage.getStore();
      if (!state) throw Error('Tool declarations require a native prompt assembly context');
      const result = project(delegate.describe(definitions), definitions, state.context);
      // Assembly must see the same full presentation used for discovery, not
      // its already reduced Native catalog (which loses the hidden names).
      state.schemas = result[FULL_PRESENTED_TOOLS] ?? result.schemas;
      return result;
    },
    execute: input => delegate.execute(input),
  };
  ctx.tools.setExecutor(executor);
  return executor;
}
export function presentationTools(ctx, context) {
  const service = ctx.systemPrompt[symbols.original] ?? ctx.systemPrompt;
  return service[key]?.storage.getStore()?.schemas
    ?? toolSchemas(ctx, context?.scope ?? context?.agent, context?.toolStep ?? context?.toolSet);
}
export function beforeToolResolution(ctx, prepare) {
  if (typeof ctx.tools.resolve !== 'function') {
    return ctx.on('agent/pre-step', async ({ agent }, next) => { await prepare(agent); return next(); }, { prepend: true });
  }
  const tools = ctx.tools[symbols.original] ?? ctx.tools;
  const symbol = Symbol.for('dsh.plugins.before-tool-resolution.alpha2');
  ctx.effect(() => {
    const state = sharedMethod(tools, symbol, 'resolve', original => {
      const callbacks = new Set();
      const wrapped = async function(context) {
        for (const callback of [...callbacks]) if (callbacks.has(callback)) await callback(context.agent);
        return original.call(this, context);
      };
      return { callbacks, wrapped };
    });
    const counts = state.counts ??= new Map();
    counts.set(prepare, (counts.get(prepare) ?? Number(state.callbacks.has(prepare))) + 1);
    state.callbacks.add(prepare);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const remaining = counts.get(prepare) - 1;
      if (remaining) { counts.set(prepare, remaining); return; }
      counts.delete(prepare);
      state.callbacks.delete(prepare);
      if (!state.callbacks.size) releaseMethod(tools, symbol, 'resolve', state);
    };
  });
}
