import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { prepareHostInputs } from '../scripts/host-inputs.mjs';
import { finishHostFactory } from '../scripts/host-factory-imports.mjs';
import { forAll, gen } from './helpers/pbt.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
const file = 'ui-chat/lib/client.js', other = 'jobs/src/index.ts';
const materialize = project => prepareHostInputs(project, { workflow: false });
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'omd-snapshot-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function snapshot(root, name, content) {
  const project = join(root, String(name)), source = join(project, 'vendor/dsh');
  const originals = { [file]: content, [other]: 'export {}', 'ui-chat.json': JSON.stringify({ files: { 'lib/client.js': sha(content) } }) };
  const files = {};
  for (const [path, bytes] of Object.entries(originals)) {
    mkdirSync(dirname(join(source, path)), { recursive: true });
    writeFileSync(join(source, path), bytes);
    files[path] = sha(bytes);
  }
  writeFileSync(source + '.json', JSON.stringify({ files }));
  return { project, source, files };
}

test('host reconstruction is byte exact and idempotent, rejects any divergent cache or partial source', async t => {
  const root = fixture(t);
  await forAll(gen.record({ content: gen.unicodeString(0, 128), suffix: gen.unicodeString(1, 8) }), ({ content, suffix }, i) => {
    const { project, source } = snapshot(root, i, content);
    const cache = materialize(project), output = join(cache, file), original = join(source, file);
    const published = statSync(output);
    assert.equal(readFileSync(output, 'utf8'), content);
    assert.equal(materialize(project), cache);
    assert.equal(statSync(output).ino, published.ino);
    rmSync(original);
    assert.throws(() => materialize(project), /Incomplete DSH source/);
    rmSync(join(source, other));
    assert.equal(materialize(project), cache);
    writeFileSync(output, content + suffix);
    assert.throws(() => materialize(project), /checksum mismatch/);
    assert.equal(readFileSync(output, 'utf8'), content + suffix);
    rmSync(output);
    assert.throws(() => materialize(project), /Missing host input/);
  }, { runs: 16 });
});

test('foreign files and linked outputs cannot be adopted or overwritten during cache publication', t => {
  const root = fixture(t), { project, source } = snapshot(root, 'linked', 'original');
  const unknown = join(source, 'private');
  writeFileSync(unknown, 'foreign');
  assert.throws(() => materialize(project), /Unexpected host input/);
  rmSync(unknown);
  mkdirSync(join(project, '.cache'));
  symlinkSync(source, join(project, '.cache/dsh-inputs'), 'junction');
  assert.throws(() => materialize(project), /Unexpected host input link/);
  assert.equal(readFileSync(join(source, file), 'utf8'), 'original');
});

test('competing builders converge on one complete verified tree', async t => {
  const root = fixture(t), { project } = snapshot(root, 'race', 'abc'.repeat(40000));
  const build = `import { prepareHostInputs } from './scripts/host-inputs.mjs';
    console.log(prepareHostInputs(process.argv[1], { workflow: false }));`;
  const results = await Promise.all(Array.from({ length: 4 }, () =>
    promisify(execFile)(process.execPath, ['--input-type=module', '--eval', build, project], { cwd: new URL('../', import.meta.url) })));
  assert.deepEqual(new Set(results.map(r => r.stdout.trim())), new Set([materialize(project)]));
});

test('rewrite only dynamic import expressions and source comments, including nested imports', async t => {
  const path = join(fixture(t), 'factory.mjs');
  await forAll(gen.unicodeString(), async text => {
    const literal = JSON.stringify(text + '// .cache/dsh-inputs/a import("x")');
    const before = '// .cache/dsh-inputs/jobs/src/index.ts\nexport const x = () => import(import(' + literal + '));';
    const after = '// vendor/dsh/jobs/src/index.ts\nexport const x = () => importHostModule(importHostModule(' + literal + '));';
    writeFileSync(path, before);
    assert.deepEqual(await finishHostFactory({ metafile: { outputs: {} } }, path), []);
    assert.equal(readFileSync(path, 'utf8'), after);
  }, { runs: 32 });
});
