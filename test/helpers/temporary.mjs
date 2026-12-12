import { pathToFileURL } from 'node:url';
import { mkdir, mkdtemp, rm, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { TemporaryChats } from '../../src/temporary-chat.mjs';

const host = createRequire(createRequire(import.meta.url).resolve('@deepseek-ai/dsh/package.json'));
const native = name => import(pathToFileURL(host.resolve('@deepseek-ai/dsh-' + name)));
const { Context } = await import(pathToFileURL(host.resolve('@deepseek-ai/cordis')));
const { createUserMessage, LlmAdapter } = await native('llm');
export async function fixture(t, options = {}) {
  await mkdir(resolve('../.local/temporary-native-tests'), { recursive: true });
  const base = await realpath(resolve('../.local/temporary-native-tests'));
  const directory = await mkdtemp(join(base, 'test-')), ctx = new Context(), requests = [], started = Promise.withResolvers();
  let service;
  t.after(async () => { await service?.dispose(); await ctx.fiber.dispose(); await rm(directory, { recursive: true, force: true }); });
  ctx.provide('profileContext', { home: directory, dir: directory });
  for (const name of ['session', 'session-projection', 'agent', 'llm', 'system-prompt', 'tools', 'tool-executor-native', 'fs-local', 'working-directory', 'agent-loop']) {
    const module = await native(name); await ctx.plugin(module.default ?? module);
  }
  await ctx.plugin(await native('session-persistence-jsonl'), { root: join(directory, 'ordinary'), compression: 'none' });
  class Adapter extends LlmAdapter {
    async *stream(request, options) {
      requests.push(request);
      if (request.model === 'wait') {
        started.resolve();
        const signal = options?.signal ?? request.signal;
        if (signal) await new Promise(resolve => { if (signal.aborted) resolve(); else signal.addEventListener('abort', resolve, { once: true }); });
      }
      yield { type: 'block-start', index: 0, blockType: 'text' };
      yield { type: 'text-delta', index: 0, text: 'native reply' };
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'native reply' } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    }
  }
  ctx.llm.registerAdapter(['fixture'], new Adapter());
  ctx.tools.register({ name: 'native_fixture', description: 'Synthetic tool', parameters: { type: 'object', properties: {} },
    output: { schema: { type: 'string' }, render: () => [] }, execute: () => 'ok' });
  const parent = await ctx.agents.create({ sessionId: 'ordinary-parent', agentOptions: { provider: 'fixture', model: 'local' }, meta: { cwd: directory } });
  service = new TemporaryChats(ctx, { directory: join(directory, 'temporary'), ...options });
  return { ctx, parent, service, directory, requests, started };
}
export const send = (agent, text) => agent.followup(createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text }] }));
