import assert from 'node:assert/strict';
import test from 'node:test';
import { compareVersions, createVersionService, parseVersion, releaseHostVersion, validateManifest, versionStatus } from '../src/version.mjs';
import { reconcile } from '../scripts/sync-release-feed.mjs';
import { forAll, gen } from './helpers/pbt.mjs';

const row = version => ({ version, title: version, notes: ['saved'], severity: 'normal' });
const feed = releases => ({ versionPolicy: 'dsh-aligned', schema: 1, releases });
const aligned = (rc, feature) => '0.2.2-rc.' + rc + '.omd.' + feature;
const revision = gen.record({ major: gen.nat(8), minor: gen.nat(35), patch: gen.nat(10000) });
const feature = value => [value.major, value.minor, value.patch].join('.');

// 445cd498 49d62516 084a855c cfef59c2. Historical patch numbers cannot
// interpose themselves between two product releases ranked by feature.
test('product order, exact host tie-break and status agree when mixed with old numbering', async () => {
  await forAll(gen.record({ left: revision, right: revision, hidden: gen.bool() }), ({ left, right, hidden }) => {
    const installed = aligned(5, '0.0.0'), candidates = [feature(left), feature(right), '0.0.0'];
    const versions = new Set([installed, aligned(1, candidates[0]), aligned(5, candidates[1]), aligned(1, candidates[1]),
      '0.2.2-rc.3.omd.99', '0.1.7-rc.2.5', '1.3.0-alpha.5']);
    const rows = [...versions].map(row);
    rows.push({ ...row(aligned(9, '20.0.0')), unpublished: hidden, severity: 'required' });
    const features = hidden ? candidates : [...candidates, '20.0.0'];
    const best = features.sort((x, y) => compareVersions(y, x))[0];
    const expected = [5, 1, 9].map(rc => aligned(rc, best)).find(v => rows.some(r => r.version === v && !r.unpublished));
    for (const values of [rows, [...rows].reverse()]) {
      const status = versionStatus(installed, validateManifest(feed(values)), { hostVersion: '0.2.2-rc.5' });
      assert.equal(status.latestVersion, expected);
      assert.equal(status.status, expected === installed ? 'current' : 'update');
      if (status.status === 'update') assert.equal(status.releases[0].version, expected);
      assert.equal(status.severity === 'required', !hidden);
    }
  }, { runs: 34 });
});

test('semantic version precedence is transitive and returned digits cannot change future comparisons', async () => {
  const version = gen.oneOf('0.1.7-rc.2.1', '1.0.0', '1.0.0-alpha.2', '1.0.0-alpha.10', 'v1.0.0+build',
    '1.0.0-rc.11', '1.0.0-rc.11.0', '3.20.40-omd.10.0.1', '1092345678901234567890.0.1');
  await forAll(gen.record({ a: version, b: version, c: version }), ({ a, b, c }) => {
    const ab = compareVersions(a, b), bc = compareVersions(b, c);
    assert.equal(ab + compareVersions(b, a), 0);
    if (ab <= 0 && bc <= 0) assert(compareVersions(a, c) <= 0);
    const parsed = parseVersion(a);
    parsed.pre.push('bad'); parsed.core[0] = 99999n;
    assert.equal(compareVersions(a, b), ab);
    assert.notDeepEqual(parseVersion(a), parsed);
  }, { runs: 160 });
});

// 0d27ef26 f4968008. Returned status is a snapshot. A local candidate
// needs an explicit public marker and cannot be promoted by a failed read.
test('a client cannot mutate the cached authority for a later updater request', async () => {
  for (const published of [true, false]) {
    const current = aligned(3, '1.0.0'), candidate = aligned(3, '2.0.0');
    const bundled = feed([row(current), { ...row(candidate), unpublished: true }]);
    let offline = false, now = 1, requests = 0;
    const service = createVersionService({ currentVersion: current, bundledManifest: bundled, now: () => now,
      fetchImpl: async () => {
        requests++;
        if (offline) throw Error('offline');
        return Response.json(feed([row(current), { ...row(candidate), ...(published ? { unpublished: false } : {}) }]));
      } });
    const [a, b] = await Promise.all([service.check(), service.check(true)]);
    assert.equal(requests, 1);
    assert.deepEqual(a, b);
    assert.equal(a.status, published ? 'update' : 'current');
    a.currentRelease.notes[0] = 'changed';
    if (published) a.releases[0].version = '3.4.5';
    offline = true; now += 60000;
    const next = await service.check(true);
    assert.equal(next.stale, true);
    assert.equal(next.currentRelease.notes[0], 'saved');
    if (published) assert.equal(next.releases[0].version, candidate);
    service.dispose();
  }
});

const hash = 'a'.repeat(64);
function assetSet(version) {
  const tag_name = 'v' + version, name = 'oh-my-dsh-' + version + '.tgz';
  const base = 'https://github.com/gulagala001/oh-my-dsh/releases/download/' + tag_name + '/';
  return { tag_name, assets: [name, 'SHA256SUMS', 'metadata.json'].map(file =>
    ({ name: file, state: 'uploaded', browser_download_url: base + file, digest: 'sha256:' + hash })) };
}
const read = async url => {
  const version = url.split('/').at(-2).slice(1), file = 'oh-my-dsh-' + version + '.tgz';
  return url.endsWith('SHA256SUMS') ? hash + '  ' + file + '\n' :
    JSON.stringify({ version, schema: 1, name: 'oh-my-dsh', file, filename: file, sha256: hash, sourceCommit: 'b'.repeat(40) });
};

// 849e8d4a 1b379545 cfef59c2. The three existing migration routes and
// the latest archive of each host remain reachable after feed trimming.
test('stable and preview host artifacts survive exact UTF-8 feed limits, without ambiguous assets', async () => {
  const bridges = [3, 4, 5].map(rc => aligned(rc, '1.9.0'));
  for (const [count, width] of [[1, 175], [93, 175], [500, 70], [560, 175], [598, 128]]) {
    const stable = '1.0.0-omd.2.0.0';
    const versions = [stable, ...bridges, ...Array.from({ length: count }, (_, i) => aligned(5, '1.10.' + i))];
    const entries = versions.map(v => ({ ...row(v), notes: ['中文🌱'.repeat(width)] }));
    const actual = await reconcile(feed(entries), versions.map(assetSet).reverse(), read);
    assert(actual.releases.length + actual.nativeReleases.length <= 500);
    assert(Buffer.byteLength(JSON.stringify(actual, null, 2) + '\n') <= 256 * 1024);
    assert.equal(releaseHostVersion(stable), '1.0.0');
    for (const v of [...bridges, versions.at(-1)]) assert(actual.releases.some(r => r.version === v && !r.unpublished));
    assert.equal(actual.releases[0].version, versions.at(-1));
    assert(!actual.releases.some(r => r.version === stable));
    assert.deepEqual(actual.nativeReleases.map(r => [r.version, Boolean(r.unpublished)]), [[stable, false]]);
    assert.deepEqual(await reconcile(actual, versions.map(assetSet), read), actual);
  }
  const duplicate = assetSet(aligned(5, '1.9.5'));
  duplicate.assets.push(duplicate.assets[0]);
  const issues = [];
  const result = await reconcile(feed([]), [...bridges.map(assetSet), duplicate], read, '', reason => issues.push(reason));
  assert.equal(issues.length, 1);
  assert(!result.releases.some(r => r.version === duplicate.tag_name.slice(1) && !r.unpublished));
});
