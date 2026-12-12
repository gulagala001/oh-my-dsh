import test from 'node:test';
import assert from 'node:assert/strict';
import { act } from 'react';
import { forAll, gen } from './helpers/pbt.mjs';
import { fixture } from './helpers/file-context.mjs';

// 668f6bc8, iui#aaa173d3. IUI must receive the actual assistant renderer,
// including its child slots, whether the host routes nodes directly or via flow.
for (const direct of [true, false]) test('file routing keeps the native renderer intact, direct=' + direct, async t => {
  const f = await fixture(t, { direct });
  assert.equal(f.entry.component, f.original);
  await forAll(gen.record({ visible: gen.int(0, 4), at: gen.int(1, 9), file: gen.asciiString(1, 12) }),
    async ({ visible, at, file }) => {
      const path = '文档-' + file, state = { workingDirectory: '/new', omdOverview: {
        directories: [{ seq: -1, cwd: '/old' }, { seq: at, cwd: '/new' }],
      } };
      await act(() => { f.projections.set(state); f.composers.set(visible); });
      const expected = (at <= 5 ? '/new/' : '/old/') + path;
      await act(() => f.markdown.openFile(path));
      assert.equal(f.calls.pop().path, expected);
      assert.equal(f.node.resolveFilePath(path), expected);
      assert.equal(f.node.resolveFilePath('/root/a'), '/root/a');
      f.controller.openReference('reference', { appearance: 'file', ref: '@"' + path + '"' });
      assert.equal(f.refs.pop().ref, '@"' + (visible ? '/new/' : '') + path + '"');
      assert.equal(f.controller.openReference === f.originalReference, !visible);
      assert.equal(f.identity.getSnapshot().byId.one.cwd, '/chat');
    }, { runs: 24 });
});
