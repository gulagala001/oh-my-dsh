import { buildVersion, checkBuildPeers, hostTarget, hostTargets } from '../scripts/host-targets.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { forAll, gen } from './helpers/pbt.mjs';
import { unpackReport } from '../scripts/npm-pack.mjs';

test('a72f0fa3, faa7266a — each npm report shape preserves exactly one archive and its file inventory', async () => {
  await forAll(gen.record({ name: gen.oneOf('omd', '@scope/plugin', 'files', 'filename', '__proto__'),
    id: gen.nat(), files: gen.array(gen.unicodeString(1, 12), 1, 9) }), ({ name, id, files }) => {
    const entry = { name, filename: `plugin-${id}.tgz`, files: files.map(path => ({ path })) };
    for (const shape of [[entry], { [name]: entry }, entry]) assert.deepEqual(unpackReport(JSON.stringify(shape)), entry);
    for (const shape of [[], {}, null, [entry, entry], { a: entry, b: entry }, [{ ...entry, files: null }],
      { ...entry, filename: '../wrong.tgz' }, { ...entry, filename: 'wrong\\path.tgz' }])
      assert.throws(() => unpackReport(JSON.stringify(shape)), /exactly one/);
  });
});

test('replay uses the same generated cases and shrinking preserves the generator domain and falsy exceptions', async () => {
  const sample = gen.record({ value: gen.oneOf(undefined, Infinity, gen.int(-20, -3)), text: gen.unicodeString(1, 16) });
  const replay = async seed => {
    const values = [];
    await forAll(sample, v => { values.push(v); }, { seed });
    return values;
  };
  assert.deepEqual(await replay(42), await replay(42));
  assert.notDeepEqual(await replay(0), await replay(1));
  for (const reason of [0, false, '', null, undefined]) {
    const tried = [];
    await assert.rejects(forAll(sample, v => { tried.push(v); throw reason; }, { seed: 7, label: 'replay' }), error =>
      error.cause === reason && error.seed === 7 && error.iteration === 0 && error.message.includes('OMD_PBT_SEED=7'));
    assert.ok(tried.every(({ value, text }) => (value === undefined || value === Infinity || value >= -20 && value <= -3)
      && text.isWellFormed() && Array.from(text).length >= 1));
  }
  await assert.rejects(forAll(gen.bool(), () => true, { runs: 0 }), RangeError);
  await assert.rejects(forAll(gen.bool(), () => true, { seed: NaN }), RangeError);
});

test('history inventory preserves every subject and links only unambiguous local or qualified property references', async () => {
  const { parseHistory, linkProperties } = await import('../scripts/history-properties.mjs');
  await forAll(gen.record({ prefix: gen.int(0, 0xfffffff), chinese: gen.bool() }), ({ prefix, chinese }) => {
    const common = prefix.toString(16).padStart(7, '0'), a = common + 'a'.repeat(33), b = common + 'b'.repeat(33);
    const subject = chinese ? '修复 中文路径' : 'fix: preserve paths';
    const entries = parseHistory('\0' + a + '\0' + subject + '\n\ntest/filename with spaces.test.mjs\nsrc/a.mjs\n\0' + b + '\0docs: example\nREADME.md\n');
    assert.deepEqual(entries.map(row => [row.id, row.subject, row.candidate]), [[a, subject, true], [b, 'docs: example', false]]);
    assert.deepEqual(entries[0].tests, ['test/filename with spaces.test.mjs']);
    linkProperties(entries, [['local', '// ' + common + '\n// ' + a.slice(0, 8) + '\nconst sample = "' + b + '";']], 'rewind');
    linkProperties(entries, [['shared', '// workflow#' + a + ' ' + a + '\n// rewind#' + b + ' rewind#' + b]], 'rewind', true);
    assert.deepEqual(entries.map(row => row.properties), [['local:2'], ['shared:2']]);
  });
});

// workflow#8fc3dc1. Running peers are choices. Only an exact, consistent
// source pin can select the SDK that rebuilds a snapshot.
test('standalone and embedded manifests retain one exact build pin across runtime ranges', () => {
  for (const sdk of [...Object.keys(hostTargets), '1.0.0', '1.10.0-dev.42']) {
    const other = sdk === '1.0.0' ? '2.0.0' : '1.0.0';
    const dependencies = { '@deepseek-ai/dsh-session': sdk, '@deepseek-ai/cordis': '4.1.0' };
    for (const version of ['0.1.0-dsh.' + sdk, sdk + '.omaa.1.2.3', sdk + '-iui.1.0.0', sdk + '.omd.0.1.0']) {
      for (const dsh of ['*', sdk, sdk + ' || ' + other]) {
        const manifest = { version, engines: { dsh } };
        assert.equal(buildVersion(manifest), sdk);
        assert.equal(buildVersion({ ...manifest, devDependencies: dependencies }), sdk);
        assert.equal(buildVersion({ ...manifest, opencu: { host: other } }), undefined);
        assert.equal(buildVersion({ ...manifest, devDependencies: { ...dependencies, '@deepseek-ai/dsh': other } }), undefined);
      }
    }
    for (const peer of Object.keys(dependencies)) {
      const expected = dependencies[peer];
      const check = (value, optional = false) => checkBuildPeers({
        peerDependencies: { [peer]: value }, peerDependenciesMeta: { [peer]: { optional } },
      }, { devDependencies: dependencies });
      for (const value of [expected, expected + ' || ' + other, other + '||' + expected]) check(value);
      check('*', true);
      for (const value of ['*', expected + '0', '1' + expected, '']) assert.throws(() => check(value), /matching/);
    }
  }
  for (const dsh of ['*', '', 'latest', '^0.2.2', '0.2.1 || 0.2.2']) assert.equal(buildVersion({ engines: { dsh } }), undefined);
  for (const key of Object.getOwnPropertyNames(Object.prototype)) assert.throws(() => hostTarget(key), /Unsupported/);
});