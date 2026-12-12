import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { assertEmbeddedPackages } from '../scripts/package-policy.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const folders = ['vendor/dsh', 'vendor/btw', 'vendor/response-id-reuse', 'vendor/rewind',
  'vendor/unharnessed', 'vendor/workflow', 'plugins/deepseek-workbench', 'plugins/dsh-extensions'];

function archive() {
  const all = new Map();
  for (const folder of folders) {
    const files = {}, metadata = { files };
    for (const file of ['index.js', 'lib/client.js']) {
      const path = folder + '/' + file;
      all.set(path, path);
      files[file] = digest(path);
    }
    if (folder === 'vendor/dsh') files['jobs/src/example.ts'] = digest('shared');
    if (folder === 'vendor/workflow') {
      files['vendor/dsh/jobs/src/example.ts'] = digest('shared');
      metadata.factories = {};
      for (const name of ['workflow-ptc', 'workflow-spawn', 'tool-workflow']) {
        const file = name + '.factory.mjs';
        metadata.factories[file] = digest(file);
        all.set('lib/workflow/' + file, file);
      }
    }
    all.set(folder + '.json', JSON.stringify(metadata));
  }
  return all;
}
const check = (files, built) => assertEmbeddedPackages([...files.keys()].reverse(), path => files.get(path), built);

// Replacing any client or factory with stale output must fail just as a
// missing file does. Intentional shared sources must agree byte-for-byte.
test('each embedded package enforces its manifest, sources, generated clients and factory hashes', () => {
  const all = archive();
  check(all);
  for (const [path, content] of all) {
    const copy = new Map(all);
    copy.delete(path);
    assert.throws(() => check(copy), /Missing embedded/);
    if (!path.endsWith('.json')) {
      copy.set(path, content + '\n');
      assert.throws(() => check(copy), /differs from snapshot/);
    }
    if (path.startsWith('plugins/') && path.endsWith('/lib/client.js')) {
      copy.delete(path);
      check(copy, false);
    }
  }
  for (const folder of folders) {
    assert.throws(() => check(new Map(all).set(folder + '/other', 'unused')), /Unexpected embedded/);
  }
  const key = 'vendor/workflow.json', metadata = JSON.parse(all.get(key));
  metadata.files['vendor/dsh/jobs/src/example.ts'] = digest('changed');
  all.set(key, JSON.stringify(metadata));
  assert.throws(() => check(all), /Missing embedded/);
  check(all.set('vendor/workflow/vendor/dsh/jobs/src/example.ts', 'changed'));
});
