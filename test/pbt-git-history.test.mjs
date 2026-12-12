import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { auditHistory } from '../scripts/git-history.mjs';

async function history(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'omd-git-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const git = (args, input) => execFileSync('git', args, { cwd, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  git(['init', '--quiet', '-b', 'main']);
  const identity = 'Fixture <fixture@example.invalid> 1700000000 +0000';
  const commit = (name, mark, parents, changes) => [
    'commit refs/heads/' + name, 'mark :' + mark, 'committer ' + identity, 'data 1', 'x',
    ...parents.map((p, i) => (i ? 'merge :' : 'from :') + p), ...changes, '',
  ];
  git(['fast-import', '--quiet'], [
    'blob', 'mark :1', 'data 4', 'a\0b\n',
    'blob', 'mark :2', 'data 1', 'q',
    ...commit('main', 3, [], ['M 100644 :1 a', 'M 100644 :2 b']),
    ...commit('main', 4, [3], ['M 100644 :1 "hidden\\nname"', 'M 100755 :2 script']),
    ...commit('side', 5, [3], ['M 100644 :1 旧 目录/备份', 'D b']),
    ...commit('main', 6, [4, 5], ['D "hidden\\nname"', 'M 100644 :2 merged only', 'M 100644 :1 旧 目录/备份']),
    ...commit('main', 7, [6], ['D merged only', 'M 100755 :1 script']),
    'tag baseline', 'from :4', 'tagger ' + identity, 'data 4', 'note', 'done', '',
  ].join('\n'));
  const revisions = git(['rev-list', '--all']).trim().split('\n');
  return { git, cwd, revisions };
}

// Checking only HEAD or one
// path per blob loses temporary names, merged additions and identical files.
test('batch history retains every path, file and commit across traversal orders', async t => {
  const { cwd, git, revisions } = await history(t);
  const names = new Set(), blobs = new Set();
  for (const id of revisions) {
    for (const item of git(['ls-tree', '-r', '-z', id]).split('\0').filter(Boolean)) {
      const tab = item.indexOf('\t');
      names.add(item.slice(tab + 1)); blobs.add(item.slice(0, tab).split(' ')[2]);
    }
  }
  assert(names.has('hidden\nname') && names.has('merged only') && names.has('旧 目录/备份'));
  for (const order of [revisions, revisions.toReversed(), [...revisions.slice(2), ...revisions.slice(0, 2)]]) {
    const seen = new Set(), bytes = [], commits = new Set(), tags = [], objects = new Map();
    auditHistory(cwd, order, objects, path => seen.add(path), (data, label) => {
      if (label.startsWith('Commit ')) commits.add(label.slice(7));
      else if (label.startsWith('Tag ')) tags.push(data.toString());
      else bytes.push(data.toString());
    });
    assert.deepEqual(seen, names);
    assert.deepEqual(new Set(objects.keys()), blobs);
    assert.deepEqual(commits, new Set(revisions));
    assert.deepEqual(bytes.sort(), ['a\0b\n', 'q']);
    assert.equal(tags.length, 1); assert.match(tags[0], /note/);
  }
  for (const refused of ['hidden\nname', 'merged only', '旧 目录/备份']) {
    assert.throws(() => auditHistory(cwd, revisions, new Map(), path => {
      if (path === refused) throw Error('refused');
    }, () => {}), /refused/);
  }
  git(['tag', 'not-a-commit', 'main:a']);
  assert.throws(() => auditHistory(cwd, revisions, new Map(), () => {}, () => {}), /Only commit tags/);
});
