import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
// Only source checkouts include the classic client. Published and offline
// packages already contain their complete, host-specific asset sets.
if (existsSync(join(root, 'vendor/opencu/lib/client.js'))) (await import('./vendor-inputs.mjs')).prepareVendorInputs(root);
const dshHome = resolve(process.env.DSH_HOME || join(root, 'data', 'dsh'));
const profile = 'oh-my-dsh';
const env = { ...process.env, DSH_HOME: dshHome };
const cli = resolve(process.env.OMD_DSH_CLI || join(root, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'));
const run = args => execFileSync(process.execPath, [cli, ...args], { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });
mkdirSync(dshHome, { recursive: true });

// Adopt the prototype's user-supplied route once; DSH owns subsequent edits.
const legacyFile = join(root, 'data', 'settings.json');
if (!existsSync(join(dshHome, 'settings.yaml')) && !existsSync(join(dshHome, 'settings.yaml.imported')) && existsSync(legacyFile)) {
  const legacy = JSON.parse(readFileSync(legacyFile, 'utf8'));
  const main = legacy.main;
  if (main?.model && main.baseUrl) {
    const route = (value, key) => ({ api: value.api, baseURL: value.baseUrl, apiKeyEnv: key,
      compat: value.compat || {}, models: [{ id: value.model, name: value.model, contextWindow: value.contextWindow || 128000, maxTokens: value.maxTokens || 16384, input: ['text'] }],
    });
    const providers = { 'oh-my-dsh-main': route(main, 'OMD_MAIN_KEY') };
    const refs = { OMD_MAIN_KEY: main.apiKey || 'local' };
    const settings = { 'llm-pi-ai': { providers }, 'agent-default-model': { provider: 'oh-my-dsh-main', model: main.model } };
    if (legacy.background) {
      providers['oh-my-dsh-background'] = route(legacy.background, 'OMD_BACKGROUND_KEY');
      refs.OMD_BACKGROUND_KEY = legacy.background.apiKey || 'local';
      settings['oh-my-dsh'] = { background: { provider: 'oh-my-dsh-background', model: legacy.background.model } };
    }
    writeFileSync(join(dshHome, 'settings.yaml'), JSON.stringify(settings, null, 2) + '\n', { mode: 0o600 });
    if (!existsSync(join(dshHome, '.credentials.yaml'))) writeFileSync(join(dshHome, '.credentials.yaml'), JSON.stringify({ version: 1, refs }, null, 2) + '\n', { mode: 0o600 });
  }
}
const memory = join(dshHome, 'oh-my-dsh', 'memory.json');
if (!existsSync(memory) && existsSync(join(root, 'data', 'memory.json'))) {
  mkdirSync(join(dshHome, 'oh-my-dsh'), { recursive: true });
  copyFileSync(join(root, 'data', 'memory.json'), memory);
}
const profileManifest = join(dshHome, 'profiles', profile, 'package.json');
if (!existsSync(profileManifest)) run(['--profile', profile, '--from-default-profile', 'web', '--dump-config']);
const installed = JSON.parse(readFileSync(profileManifest, 'utf8'));
const installedSpec = installed.dependencies?.['oh-my-dsh'];
let movedSource = false;
if (installedSpec?.startsWith('link:')) {
  // pnpm may store links relative to the profile. Follow filesystem aliases so
  // restarting through a symlink does not reinstall the same checkout.
  try { movedSource = realpathSync(resolve(dirname(profileManifest), installedSpec.slice(5))) !== realpathSync(root); }
  catch { movedSource = true; }
}
if (!installedSpec || movedSource) run(['plugin', '--profile', profile, 'add', `link:${root}`]);

const child = spawn(process.execPath, [cli, '--profile', profile, '--no-open', '--port', process.env.PORT || '3083'], { cwd: root, env, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', code => process.exit(code ?? 1));
