import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { checkOpenCUInventory, checkUnharnessedInventory, existingInput, prepareOpenCU, prepareUnharnessed, sharedInputs } from '../scripts/vendor-inputs.mjs';
import { assertBundledOpenCU } from '../scripts/package-policy.mjs';
import { gen, forAll } from './helpers/pbt.mjs';

const { files } = JSON.parse(readFileSync(new URL('../vendor/opencu.json', import.meta.url)));
const hash = value => createHash('sha256').update(value).digest('hex');
const fixture = t => {
  const directory = mkdtempSync(join(tmpdir(), 'omd-open-inputs-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
};

// a9b6b540 05090086 6013afc3. A checkout can reconstruct only the
// reviewed input set. Client entrypoints and generated chunks stay host-owned.
test('OpenCU reconstruction is inventory-order independent and a single changed source requires a new pin', async () => {
  const inputs = checkOpenCUInventory(files), keys = [...inputs.keys()];
  assert(keys.length && keys.some(key => key.startsWith('lib/rea-assets/')));
  assert.deepEqual(checkOpenCUInventory(Object.fromEntries(Object.entries(files).reverse())), inputs);
  for (const file of ['lib/client.js', 'lib/rea-assets/manifest.json', 'lib/rea-assets/opencu-client-A7SXFJ23.js',
    'lib/rea-assets/opencu-chunk-A7SXFJ23.js', 'native/macos/signing-identity.json', 'host/build-inputs/host.json'])
    assert.equal(sharedInputs({ [file]: hash('current') }).size, 0);
  await forAll(gen.int(0, keys.length - 1), i => {
    const key = keys[i], replacement = { ...files, [key]: hash('changed ' + key) };
    assert.throws(() => checkOpenCUInventory(replacement), /shared inputs changed/);
    delete replacement[key];
    assert.throws(() => checkOpenCUInventory(replacement), /shared inputs changed/);
    for (const invalid of [[files[key]], null, '', '0'.repeat(63)]) assert.throws(() => sharedInputs({ [key]: invalid }), /Invalid/);
  }, { runs: 18 });
});

test('OpenCU assembly refuses an edited or redirected source before any offline rebuild', async t => {
  const directory = fixture(t), project = join(directory, 'owner'), root = join(project, 'vendor/opencu');
  mkdirSync(root, { recursive: true });
  writeFileSync(root + '.json', JSON.stringify({ files }));
  assert.throws(() => prepareOpenCU(project, { offline: true }), /Missing OpenCU inputs/);
  const inputs = checkOpenCUInventory(files);
  const name = [...inputs.keys()].find(name => name.startsWith('host/'));
  const file = join(root, name);
  mkdirSync(dirname(file), { recursive: true });
  await forAll(gen.unicodeString(0, 66), text => {
    writeFileSync(file, text);
    assert(existingInput(root, name, hash(text)));
    assert.throws(() => prepareOpenCU(project, { offline: true }), /Edited OpenCU input/);
    assert.equal(readFileSync(file, 'utf8'), text);
  }, { runs: 7 });
  const linked = join(root, 'lib'), external = join(directory, 'external');
  mkdirSync(external);
  symlinkSync(external, linked, 'junction');
  assert.throws(() => existingInput(root, 'lib/rea-assets/item.bin', hash('x')), /Linked OpenCU input/);
});

// c5f25a4e dc9be17a. Test the exact post-npm membership even before
// building an archive. No host-specific or rebuilt input may silently vanish.
test('OpenCU package inventory excludes the embedded client and detects every missing member', () => {
  const paths = Object.keys(files).filter(file => file !== 'lib/client.js').map(file => 'vendor/opencu/' + file);
  assertBundledOpenCU(['lib/client.js', ...paths].reverse(), files);
  for (const extra of ['lib/client.js', 'lib/client.factory.mjs', 'unknown', 'package.json'])
    assert.throws(() => assertBundledOpenCU([...paths, 'vendor/opencu/' + extra], files), /Unexpected/);
  for (const [index, path] of paths.entries()) {
    assert.throws(() => assertBundledOpenCU(paths.toSpliced(index, 1), files), error => error.message.endsWith(path.slice('vendor/opencu/'.length)));
  }
});

test('both Python libraries are reproduced exactly and never reconstructed over local edits', t => {
  const { files } = JSON.parse(readFileSync(new URL('../vendor/unharnessed.json', import.meta.url)));
  const inputs = checkUnharnessedInventory(files);
  assert.deepEqual(checkUnharnessedInventory(Object.fromEntries(Object.entries(files).reverse())), inputs);
  assert.deepEqual(new Set([...inputs.keys()].map(k => k.split('/')[1])), new Set(['dill', 'rlm']));
  const dir = fixture(t), project = join(dir, 'omd'), folder = join(project, 'vendor/unharnessed');
  mkdirSync(folder, { recursive: true });
  writeFileSync(folder + '.json', JSON.stringify({ files }));
  assert.throws(() => prepareUnharnessed(project, { offline: true }), /Missing Unharnessed inputs/);
  for (const [file, row] of inputs) {
    assert.deepEqual(row.paths, [file]);
    assert.equal(files[file], row.digest);
    const modified = { ...files, [file]: hash('local') };
    assert.throws(() => checkUnharnessedInventory(modified), /shared inputs changed/);
    delete modified[file];
    assert.throws(() => checkUnharnessedInventory(modified), /shared inputs changed/);
    const path = join(folder, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, 'local');
    assert.throws(() => prepareUnharnessed(project, { offline: true }), /Edited Unharnessed input/);
    assert.equal(readFileSync(path, 'utf8'), 'local');
    rmSync(path);
  }
});
