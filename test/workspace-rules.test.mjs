import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkLegacyIdentityText,
  checkCommentHygieneText,
  checkBulkProcessKillText,
  checkTrackedPaths,
  runWorkspaceRuleChecks,
} from '../scripts/check-workspace-rules.mjs';

test('legacy identity containment blocks hardcoded legacy literals outside src/legacy-identity.mjs', () => {
  assert.deepEqual(checkLegacyIdentityText('src/legacy-identity.mjs', "export const LEGACY_ID = 'trisoul-x';"), []);
  const hits = checkLegacyIdentityText('src/other.mjs', "const id = 'trisoul-x';\nconst pkg = 'trisoul_x';");
  assert.equal(hits.length, 2);
});

test('comment hygiene flags decorative dividers, TODO markers, and stale process comments', () => {
  const bad = [
    '// ---- Layout ------------------------------------------',
    '// TODO: fix this later',
    '/** 语义是拍板文案自带的 */',
    '// Valid invariant explanation that stays.',
  ].join('\n');
  assert.deepEqual(checkCommentHygieneText('src/linked.mjs', '// TODO(#123): follow the upstream event contract'), []);
  const hits = checkCommentHygieneText('src/sample.mjs', bad);
  assert.equal(hits.length, 3);
});

test('bulk process kill check rejects pkill/killall in executable code while ignoring comments', () => {
  assert.deepEqual(checkBulkProcessKillText('scripts/ok.mjs', '// never run pkill here\nprocess.kill(pid);'), []);
  const hits = checkBulkProcessKillText('scripts/bad.mjs', "execSync('pkill -f node');\nexecSync('killall chrome');");
  assert.equal(hits.length, 2);
});

test('tracked path check blocks retired docs, agent docs, and lib/ outputs on main', () => {
  const hits = checkTrackedPaths([
    'AGENTS.md',
    'plugins/persona/docs/releases.md',
    'docs/documentation.md',
    'lib/index.js',
    'src/index.mjs',
  ], { branch: 'main' });
  assert.equal(hits.length, 4);
});

test('current repository passes workspace governance checks', () => {
  const result = runWorkspaceRuleChecks(undefined, { siblings: false });
  assert.deepEqual(result.errors, []);
});
