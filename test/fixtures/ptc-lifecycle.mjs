import { pathToFileURL } from 'node:url';
import { installTools, executeTool } from './alpha-tools.mjs';
import { createRequire } from 'node:module';
import { realpathSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { installPtcLifecycle } from '../../src/ptc-lifecycle.mjs';

const anchor = createRequire(realpathSync(process.env.OMD_PTC_TEST_HOST
  ?? createRequire(import.meta.url).resolve('@deepseek-ai/dsh/package.json')));
const { Context } = await import(pathToFileURL(anchor.resolve('@deepseek-ai/cordis')));
export const { createScope } = await import(pathToFileURL(anchor.resolve('@deepseek-ai/dsh-scope')));
const baseline = process.env.OMD_PTC_BASELINE === '1';
export const deadline = promise => Promise.race([promise, delay(350).then(() => 'hung')]);

export async function fixture(t, { runtime, cleanupMs = 15 } = {}) {
  const ctx = new Context(), releases = [], events = [];
  const gate = () => { const value = Promise.withResolvers(); releases.push(() => value.resolve('late')); return value; };
  const defaultRuntime = {
    language: 'typescript', timeout: { defaultMs: 35, maxMs: 500 },
    resolve: spec => spec, release: async () => {},
    async run(spec) {
      // The real transport, including its ordered nested dispatch and drain,
      // consumes this provider. Only the program evaluator is controlled.
      const tool = spec.bindings[0].functions[spec.program];
      let abort;
      const stopped = new Promise(resolve => {
        abort = () => resolve({ logs: [], error: { kind: 'abort', message: 'provider stopped' } });
        spec.signal.addEventListener('abort', abort, { once: true });
        if (spec.signal.aborted) abort();
      });
      const timer = setTimeout(abort, 35);
      try {
        return await Promise.race([Promise.resolve().then(() => tool({})).then(value => ({ logs: [], value }),
          error => ({ logs: [], error: { kind: 'exception', message: error.message } })), stopped]);
      } finally { clearTimeout(timer); spec.signal.removeEventListener('abort', abort); }
    },
    ...runtime,
  };
  ctx.reflect.provide('systemPrompt', { tools() {}, section() {}, getSectionOrder() { return 0; } });
  ctx.reflect.provide('workingDirectory', { ensure: async () => process.cwd() });
  ctx.reflect.provide('ptcRuntime', defaultRuntime);
  await installTools(ctx, 'ptc');
  const install = () => ctx.plugin({ inject: ['tools'], apply(scope) { installPtcLifecycle(scope, { cleanupMs }); } });
  const descriptor = Object.getOwnPropertyDescriptor(defaultRuntime, 'run');
  const owner = baseline ? undefined : install();
  await owner;
  await new Promise(resolve => setImmediate(resolve));
  const agent = { ctx, session: { id: 'ptc-lifecycle', append: (type, data) => events.push({ type, data }) } };
  const register = (name, execute) => ctx.tools.register({ name, description: name,
    parameters: { type: 'object', properties: {} }, output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] }, execute });
  register('ok', () => 'OK');
  let sequence = 0;
  const call = (code, signal = new AbortController().signal) => executeTool(ctx, {
    name: 'run_code', callId: `ptc-${++sequence}`, arguments: { code, description: 'PTC regression' }, agent, signal,
  });
  t.after(async () => { for (const release of releases) release(); await delay(25); await ctx.fiber.dispose(); });
  return { ctx, agent, events, call, gate, register, runtime: defaultRuntime, descriptor, owner, install };
}
