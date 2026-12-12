// Prepare an unpublished native-host build from the workspace's built clients.
// Build inputs stay pinned to their original SDK. Runtime peers come from DSH.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { siblingRepos } from './workspace.mjs';
import { nativePackageModes } from './native-package-modes.mjs';
import { prepareVendorInputs } from './vendor-inputs.mjs';
import { unpackReport } from './npm-pack.mjs';
import { hostTarget } from './host-targets.mjs';
import { assertEmbeddedPackages, assertPackageEntrypoints, assertPackageScope, assertPackageDocumentation, assertBundledOpenCU } from './package-policy.mjs';
import { checkClientGraph } from './check-opencu-client-graph.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const workspace = resolve(root, '..');
const host = process.env.OMD_NATIVE_HOST ?? '0.3.0-rc.1';
if (!['0.3.0-alpha.1', '0.3.0-rc.1'].includes(host)) throw Error('Unsupported native package target: ' + host);
const pin = hostTarget(host);
const [destination, ...selection] = process.argv.slice(2);
if (!destination) throw Error('Usage: node scripts/pack-native.mjs <directory> [repository ...]');
const output = resolve(destination);
const repos = ['oh-my-dsh', ...siblingRepos];
if (selection.some(item => !repos.includes(item))) throw Error('Unknown workspace repository');
await mkdir(output, { recursive: true });
const json = value => JSON.stringify(value, null, 2) + '\n';
const pack = (cwd, ...args) => unpackReport(execFileSync('npm', ['pack', '--json', '--ignore-scripts', ...args], {
  cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
}));
const excluded = /(^|\/)(?:\.git|\.local|\.env(?:\..*)?|node_modules|__pycache__|AGENTS\.md|PLAN\.md|CLAUDE\.md|[^/]+\.(?:log|pyc|pyo|pem|key))($|\/)/i;
const legacyHost = /^lib\/host\/(?:ui-chat|ui-conversation|open-in-app|sidebar-native|token-meter|compaction|jobs-local|bash-sandbox|pwsh-sandbox|tool-bash|tool-pwsh|tool-jobs|tool-workflow|workflow-ptc|workflow-spawn)(?:\.factory)?\.mjs$/;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

for (const repo of selection.length ? selection : repos) {
  const omd = repo === 'oh-my-dsh';
  const source = await realpath(omd ? root : join(workspace, repo));
  const stage = await mkdtemp(join(output, '.native-'));
  try {
    const pkg = JSON.parse(await readFile(join(source, 'package.json')));
    if (omd) prepareVendorInputs(source);
    const input = pack(source, '--dry-run');
    if (input.name !== pkg.name || input.version !== pkg.version) throw Error('Unexpected package ' + repo);
    for (const { path } of input.files) {
      if (excluded.test(path) || path.includes('\\') || path.split('/').includes('..')) throw Error('Unexpected file ' + repo + '/' + path);
      // Keep desktop binaries with their native provider. OpenCU's standalone
      // programming library has a separate delivery contract from this bundle.
      if (omd && (legacyHost.test(path) || path.startsWith('vendor/opencu/native/'))) continue;
      const from = join(source, path), to = join(stage, path);
      if (!from.startsWith(source + sep) || await realpath(from) !== from) throw Error('Unexpected link ' + path);
      await mkdir(dirname(to), { recursive: true });
      await copyFile(from, to);
    }
    if (omd) {
      // A release tag also contains the development sources. Repacking that
      // tag must exclude the same legacy desktop helper as this staged build.
      pkg.files.push('!vendor/opencu/native/**');
      const file = join(stage, 'vendor/opencu.json');
      const inventory = JSON.parse(await readFile(file));
      inventory.policy = 'dsh-browser-enhancement';
      for (const [path, digest] of Object.entries(inventory.files)) {
        if (path.startsWith('native/') || path === 'lib/client.js') delete inventory.files[path];
        else if (sha(await readFile(join(stage, 'vendor/opencu', path))) !== digest) throw Error('Bundled OpenCU differs from its manifest: ' + path);
      }
      await writeFile(file, json(inventory));
      const assets = new Map();
      for (const path of Object.keys(inventory.files).filter(path => /^lib\/rea-assets\/(?:manifest.json|opencu-.*\.js)$/.test(path)))
        assets.set(path.slice('lib/rea-assets/'.length), await readFile(join(stage, 'vendor/opencu', path)));
      checkClientGraph(await readFile(join(stage, 'lib/client.js')), path => assets.get(path));
    }
    pkg.version = pkg.version.replace(/^\d+\.\d+\.\d+-[a-z]+\.\d+(?=\.(omd|omaa|iui)\.)/, host)
      .replace(/-dsh\.\d+\.\d+\.\d+-[a-z]+\.\d+$/, '-dsh.' + host);
    if (!pkg.version.includes(host)) throw Error('Unexpected version ' + pkg.version);
    for (const key of Object.keys(pkg.peerDependencies ?? {})) {
      if (key.startsWith('@deepseek-ai/dsh-tool-executor-')) {
        delete pkg.peerDependencies[key];
        delete pkg.peerDependenciesMeta?.[key];
      } else if (key.startsWith('@deepseek-ai/dsh')) pkg.peerDependencies[key] = host;
      else if (pin.framework[key]) pkg.peerDependencies[key] = pin.framework[key];
    }
    if (repo === 'opencu') {
      Object.assign(pkg.opencu, { host, sourceCommit: pin.commit });
      const file = join(stage, 'src/extension/distribution.json');
      const distribution = JSON.parse(await readFile(file));
      if (distribution.packageVersion !== input.version) throw Error('Stale OpenCU extension inventory');
      distribution.packageVersion = pkg.version;
      await writeFile(file, json(distribution));
    }
    if (repo === 'dsh-unharnessed') {
      const file = join(stage, 'cordis.patch.yml');
      const patch = (await readFile(file, 'utf8')).replace("@deepseek-ai/dsh-agent-tool-presentation'\n            config:\n              mode: native", "@deepseek-ai/dsh-tool-registry-native'");
      await writeFile(file, patch);
    }
    pkg.engines.dsh = '*';
    pkg.engines.node = '^24.22.3 || >=26.13.1';
    await writeFile(join(stage, 'package.json'), json(pkg));
    if (repo === 'dsh-theme-plugin') {
      const { buildThemeClient } = await import(pathToFileURL(join(source, 'scripts/build.mjs')));
      await buildThemeClient(stage);
      if (!(await readFile(join(stage, 'lib/client.js'), 'utf8')).includes(JSON.stringify(pkg.version)))
        throw Error('Theme client does not match the native package');
    }
    if (repo === 'opencu') {
      const { buildExtensionZip } = await import(pathToFileURL(join(stage, 'src/extension/distribution.mjs')));
      if (!(await readFile(join(stage, 'lib/extension.zip'))).equals(await buildExtensionZip(stage)))
        throw Error('OpenCU extension does not match the staged package');
    }
    const result = pack(stage, '--pack-destination', output);
    const files = result.files.map(item => item.path);
    if (files.some(path => excluded.test(path))) throw Error('Unexpected output in ' + repo);
    if (omd) {
      assertPackageScope(files);
      assertEmbeddedPackages(files, path => readFileSync(join(stage, path)));
      assertBundledOpenCU(files, JSON.parse(await readFile(join(stage, 'vendor/opencu.json'))).files);
      const docs = new Map();
      for (const path of files.filter(path => /\.md$/i.test(path) && !/^(vendor|plugins|src)\//.test(path))) docs.set(path, await readFile(join(stage, path)));
      assertPackageDocumentation(files, file => docs.get(file));
    }
    assertPackageEntrypoints(files, pkg, repo === 'opencu' ? { licenseFile: 'THIRD_PARTY_NOTICES.md' } : {});
    if (repo === 'opencu' && files.some(path => path.startsWith('native/bin/darwin-')))
      await nativePackageModes(join(output, result.filename));
    console.log(sha(await readFile(join(output, result.filename))) + '  ' + result.filename);
  } finally { await rm(stage, { recursive: true, force: true }); }
}
