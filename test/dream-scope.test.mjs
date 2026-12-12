import test from 'node:test';
import assert from 'node:assert/strict';
import { sep } from 'node:path';
import { folderOf, folderTree, isDriveRoot, isUnderPath, selectedProjects } from '../src/dream/scope.mjs';

test('folderOf respects segment boundaries, root exclusion, and non-absolute keys', () => {
  assert.equal(isUnderPath('/work/app-2/pkg', '/work/app'), false);
  assert.equal(isUnderPath('/work/app/pkg', '/work/app'), true);
  assert.equal(folderOf('/work/app-2/pkg', ['/work/app', '/']), '/work/app-2/pkg');
  assert.equal(folderOf('/work/app/pkg', ['/work/app', '/']), '/work/app');
  assert.equal(folderOf('/solo', ['/']), '/solo');
  assert.equal(folderOf('@unclassified', [process.cwd(), '/']), '@unclassified');
  assert.equal(isDriveRoot(sep), true);
});

test('folderTree missing probe treats false as missing, throws safely as present, and sorts missing last', () => {
  const groups = folderTree(
    ['/gone/p1', '/live/p2', '/err/p3'],
    ['/gone', '/live', '/err'],
    folder => {
      if (folder === '/err') throw new Error('stat failure');
      return folder !== '/gone';
    },
  );
  assert.deepEqual(groups.map(g => [g.folder, g.exists]), [
    ['/err', true],
    ['/live', true],
    ['/gone', false],
  ]);
});

test('selectedProjects treats empty or all-blank selection as unrestricted and isolates nested groups', () => {
  const projects = ['/ws/a', '/ws/b', '/ws/sub/c'];
  assert.deepEqual(selectedProjects(projects, ['   '], ['/ws']), projects);
  assert.deepEqual(selectedProjects(projects, ['/ws/sub'], ['/ws', '/ws/sub']), ['/ws/sub/c']);
});
