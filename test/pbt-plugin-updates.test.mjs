import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { RecommendedPluginManager } from '../src/recommended-plugins.mjs';
import { VersionUpdater } from '../src/version-update.mjs';
import { prepareReviewedPackage } from '../src/recommended-plugin-package.mjs';
import { forAll, gen } from './helpers/pbt.mjs';

const target = '2.0.0', currentVersion = '1.0.0';
const gate = Symbol.for('omd.plugin-preflight.transaction.v1');
const candidate = { id: 'extra', packageName: 'extra', review: { version: target, sha256: 'a'.repeat(64) } };
function fixture(kind, change, enabled = true) {
  const name = kind === 'self' ? 'oh-my-dsh' : 'extra', calls = [];
  const state = { bundle: { name, installed: true, version: currentVersion, enabled, source: 'original' },
    release: { currentVersion, latestVersion: target, status: 'update', releases: [{ version: target, unpublished: false }] },
    running: false, automatic: true };
  const manager = {
    // Returning the same row also exercises adapters with mutable views.
    listBundles: async () => [state.bundle],
    async [gate](_, options, perform) { await change(state, options); return perform(); },
    async removeBundle() { calls.push('remove'); return { application: 'applied' }; },
    async installBundle(_spec, options) {
      calls.push(['install', options.enabled]);
      state.bundle = { ...state.bundle, version: target, enabled: options.enabled };
      return { application: 'restart-required', bundle: name };
    },
  };
  const isRunning = () => state.running;
  const updater = kind === 'self' ? new VersionUpdater({ isRunning, getManager: () => manager,
    versions: { check: async () => state.release, snapshot: () => state.release } })
    : new RecommendedPluginManager({ isRunning, manager, catalog: [candidate],
      getConfig: () => ({ recommendedPluginsAutoUpdate: state.automatic }), preparePackage: async () => 'file:/isolated/addon.tgz' });
  const start = () => kind === 'self' ? updater.start(target) : updater.start('extra', 'update', kind === 'auto');
  return { updater, start, state, calls };
}

// ce5da65d c67109f3 5f502099. A candidate cannot replace a different
// installation between the native probe and its retained continuation.
for (const kind of ['self', 'auto', 'manual']) test(kind + ' updater rechecks every changed package state after admission', async () => {
  for (let mask = 0; mask < 128; mask++) {
    const f = fixture(kind, state => {
      if (mask & 1) state.bundle.source = 'replacement';
      if (mask & 2) state.bundle.version = '1.1.0';
      if (mask & 4) state.bundle.enabled = !state.bundle.enabled;
      if (mask & 8) state.bundle.readOnlyReason = 'managed';
      if (mask & 16) state.bundle.installed = false;
      if (mask & 32) state.running = true;
      if (mask & 64) { state.automatic = false; state.release.releases[0].unpublished = true; }
    });
    await f.start();
    const admitted = mask === 0 || kind === 'manual' && !(mask & 31);
    assert.deepEqual(f.calls, admitted ? [...kind === 'self' ? [] : ['remove'], ['install', true]] : [], kind + ' mask=' + mask);
    if (kind === 'self' && admitted) {
      await f.start();
      assert.equal(f.calls.length, 1);
      assert.equal(f.updater.snapshot().phase, 'restart-required');
    }
    f.updater.close();
  }
});

test('a source change during package preparation does not retire the replacement, even at the same version', async () => {
  for (const enabled of [false, true]) for (const source of [undefined, '', 'different']) {
    const f = fixture('manual', () => {}, enabled);
    f.updater.preparePackage = async () => { f.state.bundle.source = source; return 'file:/local/fixture'; };
    await f.start(); assert.deepEqual(f.calls, []);
    assert(f.updater.records.get('extra').error);
    f.updater.close();
  }
});

// 4cd959a2 2fe2d71a. Arbitrary chunk boundaries must preserve the exact
// reviewed bytes. A corrupted local copy never satisfies a later read.
test('only the verified archive survives receipt loss, replays, and cache corruption', async t => {
  const root = await mkdtemp(join(tmpdir(), 'omd-packages-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  let response, reads = 0;
  t.mock.method(globalThis, 'fetch', async () => { reads++; return response(); });
  await forAll(gen.record({ text: gen.unicodeString(1, 48), width: gen.int(1, 9), damage: gen.nat(1024) }),
    async ({ text, width, damage }, i) => {
      const bytes = Buffer.from(text), dir = join(root, String(i));
      const digest = createHash('sha256').update(bytes).digest('hex');
      const load = () => prepareReviewedPackage('https://example.invalid/reviewed', digest, dir, new AbortController().signal);
      const corrupted = Buffer.from(bytes);
      corrupted[damage % bytes.length] ^= 1;
      response = () => new Response(corrupted);
      await assert.rejects(load(), /SHA-256/);
      response = () => new Response(new ReadableStream({ start(control) {
        for (let p = 0; p < bytes.length; p += width) control.enqueue(bytes.subarray(p, p + width));
        control.close();
      } }));
      const before = reads, spec = await load(), file = spec.slice(5);
      assert.equal(await load(), spec);
      assert.equal(reads, before + 1);
      await writeFile(file, corrupted);
      assert.equal(await load(), spec); assert.equal(reads, before + 2);
      assert.deepEqual(await readFile(file), bytes);
      assert.deepEqual(await readdir(dir), [digest + '.tgz']);
    }, { runs: 18 });
});
