import test from 'node:test';
import assert from 'node:assert/strict';
import { deepFreeze } from '@deepseek-ai/dsh-util-values';
import { forAll, gen } from './helpers/pbt.mjs';
import { FixtureSession } from './context-fixture.mjs';
import { readTaskSnapshot, taskSnapshotFromEvents } from '../src/task-ledger.mjs';
import { currentTasks } from '../src/tasks.mjs';
import { createTodoStore } from '../src/todolist.mjs';
import { searchOriginal, clearOriginalSearchCache } from '../src/context/original-search.mjs';
import { frozenJsonValue } from '../src/frozen-json.mjs';
import { foldOverview } from '../src/session-overview-projection.mjs';
import { collectAgents, childAddress, projection } from '../src/client/session-overview.mjs';

const event = (seq, text) => deepFreeze({ seq, type: 'user/message', timestamp: seq, surfaceOp: 'append',
  data: { id: String(seq), role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } } });
const task = title => ({ seq: 0, type: 'todo/write', data: { todos: [{ content: title, status: 'pending' }] } });
const overview = () => ({ inheritedEventCount: 0, calls: {}, sources: [], outputs: [], workflows: [] });
const names = gen.oneOf('__proto__', 'toString', 'constructor', 'task:a', '🚀', gen.asciiString(1, 16));

test('7c0a6042 / 200a386b — concurrent immutable history branches match independent scans in either order', () =>
  forAll(gen.record({ prefix: gen.nat(9), count: gen.int(1, 10), reverse: gen.bool(), limit: gen.int(1, 6) }),
    async ({ prefix, count, reverse, limit }) => {
      clearOriginalSearchCache();
      let snapshot = Object.freeze(Array.from({ length: prefix }, (_, i) => event(i, 'shared history')));
      const owner = { id: 'history', snapshotEvents: () => snapshot };
      const args = { query: 'match', limit };
      await searchOriginal(owner, args);
      const branches = ['match', 'other'].map(text => Object.freeze([...snapshot,
        ...Array.from({ length: count }, (_, i) => event(i + prefix, text + ' ' + i))]));
      if (reverse) branches.reverse();
      const results = await Promise.all(branches.map(branch => { snapshot = branch; return searchOriginal(owner, args); }));
      for (const [i, branch] of branches.entries()) {
        const expected = await searchOriginal({ id: owner.id, snapshotEvents: () => [...branch] }, args);
        assert.deepEqual(results[i], expected);
        snapshot = branch;
        assert.deepEqual(await searchOriginal(owner, args), expected);
      }
    }, { runs: 45 }));

test('a frozen accessor is never an immutable cache key and cyclic snapshots stay uncacheable', () =>
  forAll(gen.unicodeString(1, 40), async text => {
    const cycle = {}; cycle.back = cycle;
    assert.equal(frozenJsonValue(Object.freeze(cycle)), false);
    const shared = Object.freeze({ text });
    assert.equal(frozenJsonValue(Object.freeze([shared, shared])), true);
    let payload = event(0, 'match'), reads = 0;
    const slots = Object.freeze(Object.defineProperty([], '0', { get() { reads++; return payload; } }));
    assert.equal(frozenJsonValue(slots), false);
    assert.equal(reads, 0);
    let snapshot = Object.freeze([payload]);
    const owner = { id: 'accessor', snapshotEvents: () => snapshot };
    for (const expected of [1, 1, 0]) {
      assert.equal((await searchOriginal(owner, { query: 'match' })).totalMatches, expected);
      if (snapshot === slots) payload = event(0, 'different');
      snapshot = slots;
    }
  }, { runs: 24 }));

test('0d27ef26 / e353588c — native task rewinds and in-place legacy updates supersede the cache even with the same tail', () =>
  forAll(gen.record({ value: names, size: gen.nat(20) }), ({ value, size }) => {
    const tail = Array.from({ length: size }, (_, i) => Object.freeze({ type: 'turn/start', seq: i + 1 }));
    let events = [task('before'), ...tail];
    const session = { snapshotEvents: () => events };
    const verify = () => {
      const snapshot = readTaskSnapshot(session);
      assert.deepEqual(snapshot.record, taskSnapshotFromEvents(events).record);
      assert.equal(snapshot.record, readTaskSnapshot(session).record);
    };
    verify();
    events[0].data.todos[0].content = value; verify();
    events = Object.freeze([deepFreeze(task('alternate')), ...tail]); verify();
    events = Object.freeze([deepFreeze(task('rewound')), ...tail]); verify();
    events = [...tail]; verify();
    assert.deepEqual(currentTasks(session, task('stale').data), []);
  }));

test('b79bdede / 17e84846 — exact anchors, evidence and atomic task edits survive generated command sequences', () =>
  forAll(gen.record({ n: gen.int(1, 25), selection: gen.array(gen.nat(24), 1, 12) }), ({ n, selection }) => {
    const s = new FixtureSession(), store = createTodoStore();
    const excerpts = Array.from({ length: n }, (_, i) => ({ id: 'E' + (i + 1), msg: i + 1, text: '原话🪴' + i }));
    const tasks = excerpts.map(({ id, text }, i) => ({ id: 'T' + (i + 1), title: 'Task ' + i, done: true,
      anchor: { excerpt: id, start: 0, end: text.length }, links: [{ id: 'L' + (i + 1), kind: 'test', lastRun: { pass: true } }] }));
    s.append('todo/write', { excerpts, tasks });
    assert.deepEqual(currentTasks(s).map(row => row.source), excerpts.map(e => e.text));
    const ids = [...new Set(selection.map(i => tasks[i % n].id))];
    const before = s.seq;
    const pending = ids.map(id => ({ id, title: 'new ' + id }));
    assert.ok(store.execTaskMap(s, { op: 'edit', tasks: [...pending, { id: 'missing', title: 'bad' }] }).isError);
    assert.equal(s.seq, before);
    assert.ok(!store.execTaskMap(s, { op: 'edit', tasks: pending }).isError);
    for (const row of currentTasks(s)) {
      assert.equal(row.done, !ids.includes(row.id));
      assert.equal(row.links.length, Number(row.done));
    }
    assert.ok(!store.execTaskMap(s, { op: 'remove', ids }).isError);
    assert.deepEqual(currentTasks(s).map(t => t.id), tasks.map(t => t.id).filter(id => !ids.includes(id)));
  }, { runs: 36 }));

test('23b1d064 / 201314f6 — successful files keep call-time directories, latest occurrence wins, failed writes stay absent', () =>
  forAll(gen.array(gen.record({ id: names, file: gen.int(1, 7), dir: gen.int(1, 4), failed: gen.bool(), legacy: gen.bool() }), 3, 32),
    calls => {
      let state = overview(), seq = 0;
      const expected = new Map();
      const apply = (type, data) => {
        const previous = deepFreeze(state);
        state = foldOverview(previous, { type, data, seq: seq++, time: seq, surfaceOp: 'append' });
      };
      for (const { id, file, dir, failed, legacy } of calls) {
        const cwd = '/root' + dir, path = cwd + '/' + file;
        apply('working-directory/change', { cwd });
        apply('tool/call', { callId: id, name: 'write', arguments: JSON.stringify({ file_path: String(file), content: '' }) });
        apply('working-directory/change', { cwd: '/somewhere-else' });
        apply('tool/result', { message: { isError: failed, ...(legacy ? { source: { callId: id } } : { toolCallId: id }) } });
        if (!failed) { expected.delete(path); expected.set(path, seq); }
        assert.deepEqual(state.outputs.map(row => [row.path, row.observedAt]), [...expected]);
        assert.deepEqual(state.calls, {});
      }
    }));

test('9576f4d3 / 695b4cbe — a turn boundary cannot settle another owner’s background workflow or conflate phase names', () =>
  forAll(gen.record({ id: names, ending: gen.oneOf('completed', 'forked', 'error', 'interrupted', 'aborted'), labels: gen.array(names, 1, 10) }),
    ({ id, ending, labels }) => {
      let state = overview(), seq = 0;
      const apply = (type, data) => { state = foldOverview(deepFreeze(state), { type, data, seq: seq++ }); };
      apply('tool-workflow/run-start', { runId: id, name: 'flow' });
      const phases = [null, '', 'missing', ...labels];
      phases.forEach((phase, i) => apply('tool-workflow/agent-start', { runId: id, phase, seq: i, childId: 'c' + i }));
      apply('turn/end', { reason: { kind: ending } });
      assert.equal(state.workflows[0].data.status, 'running');
      assert.deepEqual(state.workflows[0].data.phases.map(item => item.phase), [...new Set(phases)]);
      apply('tool-workflow/agent-end', { runId: id, seq: 1, outcome: 'failed' });
      const all = state.workflows[0].data.phases.flatMap(p => p.members);
      assert.deepEqual(all.filter(m => m.status !== 'running').map(m => m.seq), [1]);
      apply('tool-workflow/run-end', { runId: id, failures: ['failed'], stopReason: 'completed' });
      assert.equal(state.workflows[0].data.status, 'failed');
    }));

test('1c68f917 — complete projections replace stale summaries, including empty catalogs and external leaves', () =>
  forAll(gen.record({ id: names, run: names, mode: gen.oneOf('continuable', 'external') }), ({ id, run, mode }) => {
    const owner = 'root-' + id, left = 'a-' + id, right = 'b-' + id;
    const ready = values => ({ state: 'ready', values: { omdOverview: overview(), ...values } });
    const branch = name => ready({ subagent: { mode }, subagentCatalog: [{ id: 'nested-' + name }, { id: owner }],
      omdOverview: { workflows: [{ id: run, data: { phases: [{ members: [{ childId: 'nested-' + name }] }] } }] } });
    const state = { byId: { [owner]: { projectionValues: { subagentCatalog: [{ id: 'stale' }] } } },
      projectionsBySession: { [owner]: ready({ subagentCatalog: [{ id: left }, { id: right }] }), [left]: branch(left), [right]: branch(right) } };
    const tree = collectAgents(owner, state);
    assert.equal(tree.rows.length, mode === 'external' ? 2 : 4);
    assert.equal(new Set(tree.rows.map(r => r.id)).size, tree.rows.length);
    assert.equal(new Set(tree.workflows.map(w => w.groupId)).size, mode === 'external' ? 0 : 2);
    for (const row of tree.rows) {
      const address = childAddress(row);
      if (row.mode === 'external') assert.equal(address, null);
      else assert.equal(new URL(address).searchParams.get('parent'), row.parentId);
    }
    state.projectionsBySession[owner] = ready({});
    assert.equal(projection(state, owner).subagentCatalog, undefined);
    assert.deepEqual(collectAgents(owner, state).rows, []);
  }));

test('deep session catalogs terminate in depth-first order, including a back edge', () => {
  const n = 12000, byId = {};
  for (let i = 0; i < n; i++) byId['c' + i] = { projectionValues: { subagentCatalog: [{ id: 'c' + ((i + 1) % n) }] } };
  const tree = collectAgents('c0', { byId });
  assert.equal(tree.rows.length, n - 1);
  assert.equal(tree.rows.at(-1).depth, n - 2);
});
