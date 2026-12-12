import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { checkOpenCUInventory, sharedInputs } from './vendor-inputs.mjs';
import { unpackReport } from './npm-pack.mjs';
import { copyFile, mkdir, readFile, writeFile, rename, mkdtemp, stat, readdir, lstat, realpath, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join, dirname } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = resolve(process.argv[2] || join(root, '../opencu'));
const local = join(root, '../.local');
await mkdir(local, { recursive: true });
const staging = await mkdtemp(join(local, 'opencu-bundle-'));
// Direct source fixes retain host-specific output. --client synchronizes only
// rebuilt frontend/extension bytes; version/build-input changes use the package path.
if (['--files', '--client', '--client-archive', '--mac-helper'].includes(process.argv[3])) {
  const fromArchive = process.argv[3] === '--client-archive';
  const clientOnly = fromArchive || process.argv[3] === '--client', macHelper = process.argv[3] === '--mac-helper', target = join(root, 'vendor/opencu');
  let selected = [...new Set(process.argv.slice(4))];
  const manifestPath = join(root, 'vendor/opencu.json'), originalManifest = await readFile(manifestPath);
  const manifest = JSON.parse(originalManifest);
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  // Fixed host builds produce an archive, not a clean Git checkout. Read
  // only known members, never execute code or unpack paths from that input.
  const archive = fromArchive && await readFile(source);
  const members = fromArchive && (await import('./check-opencu-delivery.mjs')).packageFiles(archive);
  const read = name => {
    if (!members) return readFile(join(source, name));
    const member = members.get('package/' + name);
    if (!member) throw Error('Missing OpenCU archive member: ' + name);
    return member.bytes;
  };
  const pkg = JSON.parse(await read('package.json'));
  if (pkg.name !== manifest.name || pkg.version !== manifest.version || pkg.opencu?.host !== manifest.hostVersion) throw new Error('Source-only sync requires the same package and host version');
  const commit = !fromArchive && execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' }).trim();
  const runtimeFile = /^lib\/rea-assets\/opencu-(?:client|chunk)-[A-Z0-9]{8}\.js$/;
  const removed = new Set();
  let verifyHelper;
  if (macHelper) {
    if (process.platform !== 'darwin' || selected.length) throw new Error('--mac-helper requires macOS and takes no file arguments');
    ({checkMacHelperDistribution:verifyHelper} = await import('./check-opencu-native.mjs'));
    await verifyHelper(source);
    const member = name => name.startsWith('native/macos/') || /^native\/bin\/darwin-(arm64|x64)\//.test(name);
    selected = Object.keys(manifest.files).filter(member).sort();
    const input = execFileSync('git', ['ls-tree', '-rz', '--name-only', commit, '--', 'native/macos', 'native/bin'], {cwd:source,encoding:'utf8'}).split('\0').filter(member).sort();
    if (JSON.stringify(input) !== JSON.stringify(selected)) throw new Error('Mac helper membership changed. Synchronize the complete package.');
  }
  if (clientOnly) {
    if (selected.length) throw new Error('--client takes no file arguments');
    if (!fromArchive && execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], { cwd: source, encoding: 'utf8' }).trim()) throw new Error('Commit the OpenCU source and generated extension before synchronizing its client');
    if (!fromArchive) execFileSync(process.execPath, ['scripts/check-extension-distribution.mjs'], { cwd: source, stdio: 'inherit' });
    if (!(await read('lib/page-cursor.js')).equals(await read('extension/page-cursor.js'))) throw new Error('Extension cursor differs from the rebuilt client');
    const resources = JSON.parse(await read('lib/rea-assets/manifest.json'));
    const runtime = resources.filter(record => record.source === 'opencu-client-build');
    if (!runtime.length) throw new Error('Missing built OpenCU client resources');
    const next = runtime.map(record => `lib/rea-assets/${record.file}`);
    for (const record of runtime) {
      const name = `lib/rea-assets/${record.file}`;
      if (!runtimeFile.test(name) || createHash('sha256').update(await read(name)).digest('hex') !== record.sha256) throw new Error(`Invalid built client resource: ${name}`);
    }
    const distribution = JSON.parse(await read('src/extension/distribution.json'));
    const extensionFiles = Object.keys(distribution.files).map(name => `extension/${name}`);
    const previousExtension = Object.keys(manifest.files).filter(name => name.startsWith('extension/'));
    if (extensionFiles.length !== previousExtension.length || extensionFiles.some(name => !previousExtension.includes(name)))
      throw new Error('Extension membership changed; synchronize the complete OpenCU package');
    if (fromArchive) {
      // The client-only update cannot silently combine a different backend,
      // native binary, static Office asset set or extension with this client.
      for (const [name, expected] of Object.entries(manifest.files)) {
        if (!/^(?:lib|src|native|extension|host)\//.test(name) || runtimeFile.test(name)
          || /^(?:lib\/(?:browser-surface|client|presentation|page-annotations)\.js|lib\/rea-assets\/manifest\.json)$/.test(name)) continue;
        if (hash(read(name)) !== expected) throw Error('Fixed OpenCU archive differs from the bundled distribution: ' + name);
      }
      const { checkClientGraph } = await import('./check-opencu-client-graph.mjs');
      checkClientGraph(read('lib/client.js'), file => read('lib/rea-assets/' + file));
    }
    const previous = Object.keys(manifest.files).filter(name => runtimeFile.test(name));
    previous.filter(name => !next.includes(name)).forEach(name => removed.add(name));
    selected = [...new Set(['lib/client.js', 'lib/browser-surface.js', 'lib/presentation.js', 'lib/page-cursor.js',
      'lib/page-annotations.js', 'lib/extension.zip', 'lib/rea-assets/manifest.json',
      ...extensionFiles, 'src/extension/distribution.json', ...previous, ...next])];
  }
  if (!selected.length) throw new Error('Select existing distributed source files');
  const updates = [];
  for (const name of selected) {
    const exists = Object.hasOwn(manifest.files, name);
    if (name.includes('\\') || name.split('/').includes('..') || (!clientOnly && !macHelper && (!exists ||
      !/^(?:src\/(?!client\/)|host\/(?!build-inputs\/)|docs\/|DEVELOPMENT\.md$)/.test(name) || !/\.(?:mjs|js|ts|json|md|css|ya?ml)$/.test(name))) ||
      (clientOnly && !exists && !runtimeFile.test(name))) throw new Error(`Not a distributed OpenCU file: ${name}`);
    const from = join(source, name), destination = join(target, name);
    if (!exists) {
      try { await lstat(destination); throw new Error(`Refusing an untracked destination: ${name}`); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if ((!fromArchive && !removed.has(name) && await realpath(from) !== from) || (exists && await realpath(destination) !== destination) ||
      (!exists && await realpath(dirname(destination)) !== dirname(destination))) throw new Error(`Refusing a non-owned source file: ${name}`);
    const bytes = removed.has(name) ? null : await read(name), previous = exists ? await readFile(destination) : null;
    if (!fromArchive && bytes && (!clientOnly || !name.startsWith('lib/'))) {
      const committed = execFileSync('git', ['show', `${commit}:${name}`], { cwd: source, maxBuffer: 8 * 1024 * 1024 });
      if (!bytes.equals(committed)) throw new Error(`Commit the source file before synchronizing: ${name}`);
    }
    if (previous && createHash('sha256').update(previous).digest('hex') !== manifest.files[name]) throw new Error(`Bundled source differs from its manifest: ${name}`);
    if (bytes && previous && bytes.equals(previous)) continue;
    const staged = bytes ? join(staging, 'next', name) : null;
    if (staged) {
      await mkdir(dirname(staged), { recursive: true }); await writeFile(staged, bytes, { mode: exists ? (await stat(destination)).mode & 0o777 : 0o644 });
    }
    updates.push({ name, destination, previous, staged });
    if (bytes) manifest.files[name] = createHash('sha256').update(bytes).digest('hex');
    else delete manifest.files[name];
  }
  if (fromArchive) {
    manifest.clientArchiveSha256 = hash(archive);
    delete manifest.clientSourceCommit;
  } else {
    manifest.source = '../opencu'; manifest.sourceCommit = commit;
    if (clientOnly) { manifest.clientSourceCommit = commit; delete manifest.clientArchiveSha256; }
  }
  if (manifest.adaptations) {
    manifest.adaptations = manifest.adaptations.filter(({ file }) => !selected.includes(file));
    if (!manifest.adaptations.length) delete manifest.adaptations;
  }
  delete manifest.archiveSha256; // No new archive was built for this mixed source/output snapshot.
  if (sharedInputs(manifest.files).size) checkOpenCUInventory(manifest.files);
  const applied = [];
  try {
    for (const update of updates) {
      if (update.staged) await rename(update.staged, update.destination); else await rm(update.destination);
      applied.push(update);
    }
    if (macHelper) await verifyHelper(target);
    await writeFile(join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    await rename(join(staging, 'manifest.json'), manifestPath);
  } catch (error) {
    const rollback = await Promise.allSettled([...applied.map(update => update.previous ? writeFile(update.destination, update.previous) : rm(update.destination, { force: true })), writeFile(manifestPath, originalManifest)]);
    throw new AggregateError([error, ...rollback.filter(result => result.status === 'rejected').map(result => result.reason)], 'OpenCU source sync failed');
  }
  execFileSync(process.execPath, [fileURLToPath(new URL('./build-credits.mjs', import.meta.url)), '--write'], { stdio: 'inherit' });
  await rm(staging, { recursive: true, force: true });
  console.log(`Synced ${updates.length} OpenCU ${clientOnly ? 'client output' : 'committed source'} files from ${commit || manifest.clientArchiveSha256}`);
  process.exit(0);
}
let archive;
if ((await stat(source)).isDirectory()) {
  if (!process.env.OMD_NPM_ENTRY) throw new Error('Supply the build-owned OMD_NPM_ENTRY or an already built OpenCU tgz');
  const packed = unpackReport(execFileSync(process.execPath, [process.env.OMD_NPM_ENTRY, 'pack', '--json', '--ignore-scripts', '--pack-destination', staging], { cwd: source, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }));
  archive = join(staging, packed.filename);
} else {
  archive = join(staging, 'opencu.tgz');
  await copyFile(source, archive);
}
const { nativePackageModes } = await import('./native-package-modes.mjs');
await nativePackageModes(archive);
const members = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }).trim().split('\n');
if (!members.length || members.some(name => !name.startsWith('package/') || name.includes('\\') || name.split('/').includes('..'))) throw new Error('Expected a package-only OpenCU archive');
execFileSync('tar', ['-xzf', archive, '-C', staging]);
const unpacked = join(staging, 'package'), files = {};
async function inspect(directory, prefix = '') {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = prefix + entry.name, path = join(directory, entry.name);
    if (await realpath(path) !== path || !(await lstat(path)).isDirectory() && !entry.isFile()) throw new Error(`OpenCU contains a non-owned file: ${name}`);
    if (entry.isDirectory()) await inspect(path, name + '/');
    else files[name] = createHash('sha256').update(await readFile(path)).digest('hex');
  }
}
await inspect(unpacked);
checkOpenCUInventory(files);
if (process.platform === 'darwin') {
  const { checkMacHelperDistribution } = await import(new URL('./check-opencu-native.mjs', import.meta.url));
  await checkMacHelperDistribution(unpacked);
}
const manifest = JSON.parse(await readFile(join(unpacked, 'package.json'), 'utf8'));
if (manifest.name !== 'opencu' || manifest.exports?.['./integration'] !== './src/dsh/index.mjs' ) throw new Error('Expected the rewritten OpenCU distribution');
const host = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
for (const [name, version] of Object.entries(manifest.peerDependencies)) {
  if ((host.devDependencies?.[name] ?? host.peerDependencies?.[name]) !== version) throw new Error(`Bundled OpenCU requires matching ${name} ${version}`);
}
if (manifest.opencu?.host !== host.devDependencies['@deepseek-ai/dsh']) throw new Error('OpenCU build target does not match OMD');
const target = join(root, 'vendor/opencu');
try {
  if (!(await lstat(target)).isDirectory() || await realpath(target) !== target) throw new Error('Refusing a non-owned OpenCU destination');
  await rename(target, join(staging, 'previous'));
} catch (error) { if (error.code !== 'ENOENT') throw error; }
try { await rename(unpacked, target); }
catch (error) { await rename(join(staging, 'previous'), target); throw error; }
await writeFile(join(root, 'vendor/opencu.json'), JSON.stringify({ name: manifest.name, version: manifest.version,
  source: source.endsWith('.tgz') ? `${manifest.name}@${manifest.version}` : '../opencu', policy: 'rewritten-plugin', hostVersion: manifest.opencu.host,
  archiveSha256: createHash('sha256').update(await readFile(archive)).digest('hex'), files }, null, 2) + '\n');
execFileSync(process.execPath, [fileURLToPath(new URL('./build-credits.mjs', import.meta.url)), '--write'], { stdio: 'inherit' });
console.log(`Bundled OpenCU ${manifest.version}; previous source preserved outside the package at ${staging}/previous`);
