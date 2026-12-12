// Reproduce the pinned TypeScript sources and unminified client bundles from
// the already-installed SDK. The SDK is read-only, including its Git index.
import { prepareVendorInputs } from './vendor-inputs.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
export const packages = {
  'session-persistence-jsonl': 'session/session-persistence-jsonl', jobs: 'jobs/jobs', 'jobs-local': 'jobs/jobs-local', 'tool-jobs': 'jobs/tool-jobs',
  shell: 'shell/shell', 'tool-bash': 'shell/tool-bash', 'tool-pwsh': 'shell/tool-pwsh', 'bash-local': 'shell/bash-local', 'pwsh-local': 'shell/pwsh-local',
  'bash-sandbox': 'shell/bash-sandbox', 'pwsh-sandbox': 'shell/pwsh-sandbox', tools: 'core/tools', 'ui-conversation': 'client/ui-conversation',
  workflow: 'workflow/workflow', 'workflow-ptc': 'workflow/workflow-ptc', 'tool-workflow': 'workflow/tool-workflow',
};
const modules = { ...packages, 'ui-chat': 'client/ui-chat', llm: 'llm/llm' };
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const config = new Set(['build/tsdown.client.ts', 'ui-chat/build/tsdown.client.ts']);
export const derived = path => config.has(path) || path.includes('/src/') || /^ui-(chat|conversation)\/lib\/client\.js$/.test(path);

function prepareSdkCopy(sdk, dir, source) {
  const copy = path => cpSync(join(sdk, path), join(dir, path), {
    recursive: true, mode: constants.COPYFILE_FICLONE,
    filter: path => !path.endsWith(sep + 'node_modules'),
  });
  // These client build inputs are read alongside the patched components.
  const workspace = new Set(['scripts', 'vendor/cosmokit', 'vendor/schemastery',
    ...[...Object.values(modules), 'client/modules', 'client/web', 'util/workspace-path', 'util/brand', 'util/values',
      'util/crypto', 'core/session', 'context/file-reference', 'llm/token-meter', 'api/workspace-controller'].map(p => 'packages/' + p)]);
  for (const path of workspace) copy(path);
  for (const file of readdirSync(sdk)) if (/^tsconfig.*\.json$/.test(file)) copy(file);
  copy('package.json');
  copy('packages/client/tsdown.client.ts');
  const env = { ...process.env, GIT_CEILING_DIRECTORIES: dirname(dir) };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[key];
  const apply = (...args) => execFileSync('git', ['apply', '--whitespace=nowarn', ...args], { cwd: dir, env });
  apply(join(source, 'changes.patch'));
  apply('--exclude=packages/client/tsdown.client.ts', join(source, 'ui-chat/changes.patch'));

  // Keep workspace imports local so tsdown uses the same source-vs-lib
  // resolution in isolated builds. Third-party dependencies stay shared.
  for (const owner of ['', ...workspace]) {
    const from = join(sdk, owner, 'node_modules');
    if (!existsSync(from)) continue;
    const dest = join(dir, owner, 'node_modules');
    mkdirSync(dest, { recursive: true });
    for (const item of readdirSync(from)) {
      if (item.startsWith('.')) continue;
      if (item === '@deepseek-ai') {
        mkdirSync(join(dest, item));
        for (const name of readdirSync(join(from, item))) {
          const actual = realpathSync(join(from, item, name)), local = relative(sdk, actual);
          symlinkSync(workspace.has(local.split(sep).join('/')) ? join(dir, local) : actual, join(dest, item, name), 'junction');
        }
      } else symlinkSync(realpathSync(join(from, item)), join(dest, item), 'junction');
    }
  }
  for (const name of ['ui-chat', 'ui-conversation']) {
    const cwd = join(dir, 'packages/client', name);
    execFileSync(process.execPath, [join(sdk, 'node_modules/tsdown/dist/run.mjs')], {
      cwd, env: { ...process.env, NODE_ENV: 'production' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const output = join(cwd, 'lib/client.js');
    let text = readFileSync(output, 'utf8')
      .replace(/^([ \t]*\/\/#region \\0dsh-css:)[^\r\n]*?\/(packages\/[^\r\n]+)$/gm, '$1$2')
      .replace(/^\/\/#region .+?\/node_modules\/\.pnpm\//gm, '//#region ../../../node_modules/.pnpm/');
    if (name === 'ui-conversation') text = text.replace(/^\/\/# sourceMappingURL=.*\n?/gm, '');
    writeFileSync(output, text);
  }
}

// The two stores implement one manifest. Neither unknown files nor partial
// source checkouts are accepted. A new, complete sync can also seed the cache.
function checkTree(dir, expected, optional = new Set()) {
  const found = new Set();
  function visit(base, prefix) {
    if (realpathSync(base) !== base || !lstatSync(base).isDirectory()) throw Error('Unexpected host input link: ' + base);
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      const path = prefix + entry.name, file = join(base, entry.name);
      if (entry.isDirectory()) visit(file, path + '/');
      else {
        if (!entry.isFile() || !Object.hasOwn(expected, path)) throw Error('Unexpected host input: ' + path);
        if (digest(readFileSync(file)) !== expected[path]) throw Error('DSH snapshot checksum mismatch: ' + path);
        found.add(path);
      }
    }
  }
  visit(dir, '');
  for (const path of Object.keys(expected)) {
    if (!found.has(path) && !optional.has(path)) throw Error('Missing host input: ' + path);
  }
  return found;
}

function materialize(project, target, expected, verify, build) {
  for (const path of Object.keys(expected)) {
    if (/\\|:/.test(path) || path.split('/').some(part => !part || part === '..' || part === '.')) throw Error('Invalid host input: ' + path);
  }
  mkdirSync(dirname(target), { recursive: true });
  if (realpathSync(dirname(target)) !== dirname(target)) throw Error('Refusing a linked build output');
  const cached = lstatSync(target, { throwIfNoEntry: false });
  if (cached) {
    checkTree(target, expected);
    if (!verify) return target;
  }
  const scratch = join(project, '../.local/host-inputs-' + new Date().toISOString().slice(0, 10).replaceAll('-', ''));
  mkdirSync(scratch, { recursive: true });
  const work = mkdtempSync(join(scratch, 'build-'));
  try {
    const read = build(work), output = join(work, 'verified');
    for (const [path, hash] of Object.entries(expected)) {
      const bytes = read(path);
      if (digest(bytes) !== hash) throw Error('Rebuilt host input differs from snapshot: ' + path);
      mkdirSync(dirname(join(output, path)), { recursive: true });
      writeFileSync(join(output, path), bytes);
    }
    if (!cached) {
      try { renameSync(output, target); }
      catch (error) {
        // Another local build may have published the same verified bytes.
        if (!existsSync(target)) throw error;
        checkTree(target, expected);
      }
    }
    return target;
  } finally { rmSync(work, { recursive: true, force: true }); }
}

function dshInputs(project, source, manifest, target, verify) {
  const paths = Object.keys(manifest.files).filter(derived);
  if (!paths.length || paths.some(path => !config.has(path) && !Object.hasOwn(modules, path.split('/')[0]))) throw Error('Invalid DSH source list');
  const expected = Object.fromEntries(paths.map(path => [path, manifest.files[path]]));
  const found = checkTree(source, manifest.files, new Set(paths));
  const local = paths.every(path => found.has(path));
  if (!local && paths.some(path => found.has(path))) throw Error('Incomplete DSH source snapshot');
  const chat = JSON.parse(readFileSync(join(source, 'ui-chat.json')));
  const listed = Object.entries(manifest.files).filter(([path]) => path.startsWith('ui-chat/'));
  if (listed.length !== Object.keys(chat.files).length || listed.some(([path, value]) => chat.files[path.slice(8)] !== value))
    throw Error('Inconsistent public Chat snapshot');
  return materialize(project, target, expected, verify, work => {
    if (local && !verify) return path => readFileSync(join(source, path));
    if (!/^[0-9a-f]{40}$/.test(manifest.commit)) throw Error('Invalid SDK pin');
    const sdk = realpathSync(join(project, '../.local/dsh-sdk-' + manifest.commit.slice(0, 8)));
    const git = (...args) => execFileSync('git', args, { cwd: sdk, encoding: 'utf8' }).trim();
    if (git('rev-parse', 'HEAD') !== manifest.commit || git('status', '--porcelain', '--untracked-files=no'))
      throw Error('Expected the clean matching SDK. Run node scripts/prepare-host-sdk.mjs first.');
    prepareSdkCopy(sdk, work, source);
    return path => {
      if (config.has(path)) return readFileSync(join(work, 'packages/client/tsdown.client.ts'));
      const [name, ...rest] = path.split('/');
      return readFileSync(join(work, 'packages', modules[name], ...rest));
    };
  });
}

// Rebuild only in a disposable tree. Keep divergent tool sources in Workflow,
// and reuse a common file only when both independent manifests agree.
function workflowFactories(project, inputs, manifest, verify) {
  const source = join(project, 'vendor/workflow');
  const { files, factories } = JSON.parse(readFileSync(join(project, 'vendor/workflow.json')));
  const shared = new Set(Object.keys(files).filter(key => key.startsWith('vendor/dsh/') && derived(key.slice(11)) && manifest.files[key.slice(11)] === files[key]));
  const local = checkTree(source, files, shared);
  const names = ['workflow-ptc', 'workflow-spawn', 'tool-workflow'];
  if (Object.keys(factories ?? {}).length !== names.length) throw Error('Invalid Workflow factory inventory');
  for (const name of names) {
    const path = name + '.factory.mjs';
    if (!factories?.[path] || files['lib/host/' + path] !== digest(`export { createModule } from '../../../../lib/workflow/${path}';\n`))
      throw Error('Missing Workflow factory mapping: ' + path);
  }
  return materialize(project, join(project, 'lib/workflow'), factories, verify, work => {
    const dir = join(work, 'workflow');
    for (const [path, hash] of Object.entries(files)) {
      if (path.startsWith('lib/host/')) continue;
      const bytes = readFileSync(local.has(path) ? join(source, path) : join(inputs, path.slice(11)));
      if (digest(bytes) !== hash) throw Error('Changed Workflow build input: ' + path);
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), bytes);
    }
    symlinkSync(realpathSync(join(project, 'node_modules')), join(work, 'node_modules'), 'junction');
    execFileSync(process.execPath, ['scripts/build-host.mjs'], { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'] });
    const read = name => readFileSync(join(dir, 'lib/host', name));
    if (digest(read('dependencies.json')) !== files['lib/host/dependencies.json']) throw Error('Changed Workflow dependencies');
    return read;
  });
}

export function prepareHostInputs(project = root, { verify = false, workflow = true } = {}) {
  project = realpathSync(project);
  if (existsSync(join(project, 'vendor/opencu.json'))) prepareVendorInputs(project);
  const manifest = JSON.parse(readFileSync(join(project, 'vendor/dsh.json')));
  const inputs = dshInputs(project, join(project, 'vendor/dsh'), manifest, join(project, '.cache/dsh-inputs'), verify);
  if (workflow) workflowFactories(project, inputs, manifest, verify);
  return inputs;
}

export function verifyNextSnapshot(project, source, manifest, target) {
  return dshInputs(project, source, manifest, target, true);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  console.log(prepareHostInputs(root, { verify: process.argv.includes('--verify') }));
