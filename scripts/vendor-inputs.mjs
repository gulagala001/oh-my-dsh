// Complete the vendored distribution during development. Installed plugins
// always receive the actual files and never need Git, this script or a sibling.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
// The inventory pins the sorted [path, digest] pairs. A changed source
// must be reproducible from the new revision before it can be omitted.
const openCU = {
  label: 'OpenCU', folder: 'opencu', repo: 'opencu',
  commit: '9378695f2a29f6c63dc4480038c44d6cf6e833ef',
  inventory: '23820304baf28e1c2d37983515806b538f489ec3f039407156b57ac297755797',
  select: sharedInputs,
};
const python = {
  label: 'Unharnessed', folder: 'unharnessed', repo: 'dsh-unharnessed',
  commit: '00a1013c15d5daf29a4f9ee287c297919525ed3e',
  inventory: '448508597c8c8105c3879f52e7f9718b3a4e769fd277661a9324aa8d06d201c1',
  select(files) {
    const inputs = new Map();
    for (const [name, digest] of Object.entries(files)) {
      if (!/^vendor\/(dill|rlm)\//.test(name)) continue;
      validate(name, digest, this.label);
      inputs.set(name, { digest, paths: [name] });
    }
    return inputs;
  },
};
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const sources = 'vendor/build-inputs/rea/';
const asset = 'lib/rea-assets/';
const retained = /^(?:manifest\.json|opencu-(?:chunk|client)-[A-Z0-9]{8}\.js)$/;

function validate(name, digest, label) {
  if (/[\\:\0\r\n]/.test(name) || name.split('/').some(part => !part || part === '.' || part === '..' || part === '.git')
      || typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw Error('Invalid ' + label + ' input: ' + name);
}

export function sharedInputs(files) {
  const inputs = new Map();
  for (const [name, digest] of Object.entries(files)) {
    const staticAsset = name.startsWith(asset) && !retained.test(name.slice(asset.length));
    if (!staticAsset && !/^(?:host\/(?!build-inputs\/)|native\/(?:linux|macos|windows)\/)/.test(name)) continue;
    if (name === 'native/macos/signing-identity.json') continue;
    validate(name, digest, openCU.label);
    const file = name.slice(asset.length);
    inputs.set(name, { digest, paths: staticAsset ? [sources + 'assets/' + file, sources + digest + '-' + file] : [name] });
  }
  return inputs;
}

function git(cwd, args, input) {
  return execFileSync('git', args, { cwd, input, maxBuffer: 96 * 1024 * 1024, timeout: 240000, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_NO_LAZY_FETCH: '1' } });
}

function readPinned(dir, missing, download, { repo, commit, label }) {
  const origin = 'https://github.com/gulagala001/' + repo + '.git';
  const fetch = ['fetch', '--quiet', '--no-tags', '--filter=blob:none'];
  if (download) {
    mkdirSync(dir);
    git(dir, ['init', '--quiet', '--bare']);
    git(dir, ['remote', 'add', 'origin', origin]);
    git(dir, ['config', 'remote.origin.promisor', 'true']);
    git(dir, ['config', 'remote.origin.partialclonefilter', 'blob:none']);
    git(dir, [...fetch, '--depth=1', 'origin', commit]);
  }
  const tree = new Map();
  for (const line of git(dir, ['ls-tree', '-r', '-z', commit]).toString().split('\0')) {
    const row = /^100(?:644|755) blob ([a-f0-9]{40})\t(.+)$/.exec(line);
    if (row) tree.set(row[2], row[1]);
  }
  const blobs = new Map();
  for (const [name, { paths }] of missing) {
    const path = paths.find(candidate => tree.has(candidate));
    if (!path) throw Error(label + ' source is missing ' + name);
    const id = tree.get(path);
    if (!blobs.has(id)) blobs.set(id, []);
    blobs.get(id).push(name);
  }
  const ids = [...blobs.keys()].join('\n') + '\n';
  if (download) git(dir, [...fetch, '--no-write-fetch-head', '--stdin', 'origin'], ids);
  const batch = git(dir, ['cat-file', '--batch'], ids), bytes = new Map();
  let offset = 0;
  for (const [id, names] of blobs) {
    const end = batch.indexOf(10, offset), header = batch.toString('ascii', offset, end);
    const size = Number(header.split(' ')[2]), next = end + 1 + size;
    if (!Number.isSafeInteger(size) || size < 0 || header !== id + ' blob ' + size || batch[next] !== 10) throw Error('Incomplete ' + label + ' blob ' + id);
    const data = batch.subarray(end + 1, next), digest = sha(data);
    for (const name of names) {
      if (digest !== missing.get(name).digest) throw Error(label + ' hash mismatch: ' + name);
      bytes.set(name, data);
    }
    offset = next + 1;
  }
  if (offset !== batch.length) throw Error('Unexpected ' + label + ' batch output');
  return bytes;
}

export function existingInput(folder, name, expected, label = openCU.label) {
  // Do not follow a local redirect or overwrite an edited file.
  let path = folder, stat;
  for (const part of name.split('/')) {
    path = join(path, part);
    stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return false;
    if (stat.isSymbolicLink()) throw Error('Linked ' + label + ' input: ' + name);
  }
  if (!stat.isFile() || sha(readFileSync(path)) !== expected) throw Error('Edited ' + label + ' input: ' + name);
  return true;
}

function checkInventory(spec, files) {
  const inputs = spec.select(files);
  const digest = sha(JSON.stringify([...inputs.keys()].sort().map(name => [name, files[name]])));
  if (digest !== spec.inventory) throw Error(spec.label + ' shared inputs changed. Update the reviewed Git revision and inventory together and run npm run vendor:check. Observed ' + digest);
  return inputs;
}
export const checkOpenCUInventory = files => checkInventory(openCU, files);
export const checkUnharnessedInventory = files => checkInventory(python, files);

function materialize(spec, project, { verify = false, offline = process.env.npm_config_offline === 'true' } = {}) {
  project = realpathSync(project);
  const folder = join(project, 'vendor', spec.folder), { label } = spec;
  const manifest = JSON.parse(readFileSync(folder + '.json'));
  // The RC1 browser distribution intentionally omits the native helper
  // sources. Pin its complete subset independently, not a partial match.
  const browserOnly = spec === openCU && manifest.policy === 'dsh-browser-enhancement';
  const inputs = checkInventory(browserOnly ? { ...spec,
    inventory: '83630aa9ca8b97b08218130b0ae5e2a8baa26c3b827e5fd2328f27c34896deb4',
  } : spec, manifest.files);
  if (realpathSync(folder) !== folder) throw Error('Linked ' + label + ' distribution');
  const exists = name => existingInput(folder, name, inputs.get(name).digest, label);
  const missing = new Map([...inputs].filter(([name]) => !exists(name) || verify));
  if (!missing.size) return 0;
  const temp = resolve(project, '../.local/vendor-inputs-' + new Date().toISOString().slice(0, 10).replaceAll('-', ''));
  mkdirSync(temp, { recursive: true });
  const work = mkdtempSync(join(temp, 'stage-'));
  try {
    let bytes;
    const sibling = resolve(project, '..', spec.repo);
    if (existsSync(join(sibling, '.git'))) {
      try { bytes = readPinned(sibling, missing, false, spec); }
      catch (error) { if (offline) throw error; }
    }
    if (!bytes && offline) throw Error('Missing ' + label + ' inputs. Restore the prepared distribution or the pinned sibling Git objects.');
    bytes ??= readPinned(join(work, 'objects'), missing, true, spec);
    // Validate the entire batch before exposing the first file. Publish by
    // exclusive link so concurrent builders cannot replace local changes.
    let index = 0;
    for (const [name, data] of bytes) {
      const path = join(folder, name), stage = join(work, String(index++));
      if (exists(name)) continue;
      mkdirSync(dirname(path), { recursive: true });
      if (realpathSync(dirname(path)) !== dirname(path)) throw Error('Linked ' + label + ' directory: ' + name);
      writeFileSync(stage, data, { mode: 0o644 });
      try {
        try { linkSync(stage, path); }
        catch (error) {
          if (!['EPERM', 'ENOTSUP', 'EXDEV', 'ENOSYS'].includes(error.code)) throw error;
          copyFileSync(stage, path, constants.COPYFILE_EXCL);
        }
      } catch (error) {
        if (error.code !== 'EEXIST' || !exists(name)) throw error;
      }
    }
    return index;
  } finally { rmSync(work, { force: true, recursive: true }); }
}

export const prepareOpenCU = (project = root, options) => materialize(openCU, project, options);
export const prepareUnharnessed = (project = root, options) => materialize(python, project, options);
export function prepareVendorInputs(project = root, options) {
  return prepareOpenCU(project, options) + prepareUnharnessed(project, options);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = { offline: process.argv.includes('--offline') || process.env.npm_config_offline === 'true',
    verify: process.argv.includes('--verify') };
  for (const spec of process.argv.includes('--opencu') ? [openCU] : [openCU, python])
    console.log(spec.label, 'restored', materialize(spec, root, options));
}
