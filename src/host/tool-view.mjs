import * as sdk from '@deepseek-ai/dsh-tools';
import { scopeOf, scopeChainOf } from '@deepseek-ai/dsh-scope';

// DSH 0.3 scopes declarations to a step. A PTC entry and its bindings
// have distinct views. Never turn program bindings into direct calls.
const programs = new WeakMap();
export function trackProgram(ctx, registry) {
  const key = scopeOf(ctx);
  programs.set(key, registry);
  ctx.effect(() => () => { if (programs.get(key) === registry) programs.delete(key); });
}
function programOf(scope) {
  if (!scope || !programs.has(scope) && !scope.ctx && !scope.session) return;
  for (const key of scopeChainOf(scope)) if (programs.has(key)) return programs.get(key);
}
// A view belongs to one prompt or discovery request. The next step must
// resolve its own bindings, including any intervening revocations.
function lookup(ctx, scope, step, bindings) {
  if (typeof ctx.tools.schemas === 'function') return name => ctx.tools.get?.(name, scope, step);
  const direct = name => ctx.tools.get?.(name, scope);
  if (!bindings) return direct;
  let index;
  return name => {
    if (!index) {
      index = new Map();
      // Bindings are in resolution order. The first declaration wins.
      for (const tool of bindings) if (!index.has(tool.name)) index.set(tool.name, tool);
    }
    return index.get(name) ?? direct(name);
  };
}

export function toolView(ctx, scope, step, includeBindings = false) {
  if (typeof ctx.tools.schemas === 'function') {
    return { schemas: ctx.tools.schemas(scope, step), definition: lookup(ctx, scope, step) };
  }
  const bindings = includeBindings ? programOf(scope)?.bindings(scope, step) : undefined;
  const definitions = bindings ?? (step?.agent === scope && step?.declarations ? step.declarations : ctx.tools.getAll(scope));
  return { schemas: definitions.map(tool => sdk.projectToolSchema(tool, false)), definition: lookup(ctx, scope, step, bindings) };
}

export function toolSchemas(ctx, scope, step, bindings = false) {
  return toolView(ctx, scope, step, bindings).schemas;
}

export function toolLookup(ctx, scope, step) {
  const bindings = typeof ctx.tools.schemas !== 'function' ? programOf(scope)?.bindings(scope, step) : undefined;
  return lookup(ctx, scope, step, bindings);
}

export function toolDefinition(ctx, name, scope, step) {
  return toolLookup(ctx, scope, step)(name);
}
