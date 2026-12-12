import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { symbols } from '@deepseek-ai/cordis';
import { TemporaryChats } from '../src/temporary-chat.mjs';
import { TemporarySessionRegistry } from '../src/temporary-session-registry.mjs';
import { fixture } from './helpers/temporary.mjs';
import { forAll, gen } from './helpers/pbt.mjs';

const id = i => 'omd-sidebar-00000000-0000-4000-8000-' + String(i).padStart(12, '0');
const temporary = async t => {
  const root = await mkdtemp(join(tmpdir(), 'omd-temporary-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
};

// f9785e91. A matching path is not proof of ownership. A failed reservation
// must never make an existing directory eligible for crash recovery.
test('a failed exclusive reservation never adopts the other directory', async t => {
  const dir = await temporary(t);
  const registry = new TemporarySessionRegistry(join(dir, 'sessions'), async () => assert.fail('foreign cleanup'));
  try {
    for (const i of [1, 2, 99]) {
      const path = registry.path(id(i)), file = join(path, 'keep');
      await mkdir(path); await writeFile(file, 'other');
      assert.throws(() => registry.create(id(i)));
      assert(!registry.owns(id(i)));
      assert.equal(await readFile(file, 'utf8'), 'other');
    }
  } finally { registry.db.close(); }
});

test('a root or member ID has one owner and an ended root cannot accept late descendants', async t => {
  const dir = await temporary(t), registry = new TemporarySessionRegistry(join(dir, 'sessions'), async () => {});
  try {
    registry.create(id(1)); registry.create(id(2));
    assert.throws(() => registry.register(id(1), id(2)));
    registry.register(id(1), id(3));
    assert.throws(() => registry.create(id(3)));
    assert.throws(() => registry.register(id(2), id(3)));
    assert.throws(() => registry.register(id(4), 'orphan'));
    registry.finish(id(1));
    assert.throws(() => registry.register(id(1), 'late'));
    assert(!registry.owns('late') && !registry.owns('orphan'));
  } finally { registry.db.close(); }
});

test('every reload order preserves scoped sessions and restores the original services', { timeout: 30000 }, async t => {
  const f = await fixture(t);
  const root = f.parent.agent.id;
  await f.service.dispose();
  const methods = () => [f.ctx.agents, f.ctx.sessionPersistence].map(service => (service[symbols.original] ?? service).create);
  const native = methods();
  for (const sameDir of [false, true]) for (const order of [[0, 1], [1, 0]]) {
    const path = join(f.directory, 'reload-' + sameDir + order.join(''));
    const group = [0, 1].map(i => new TemporaryChats(f.ctx, { directory: sameDir ? path : path + '-' + i }));
    try {
      const sessions = await Promise.all(group.map(chat => chat.open(root)));
      await group[order[0]].dispose();
      const live = group[order[1]], remaining = sessions[order[1]].id;
      assert(await f.ctx.sessionPersistence.stat(remaining));
      const late = await live.open(root);
      assert(await f.ctx.sessionPersistence.stat(late.id));
      await live.close(late.id);
      assert(await f.ctx.sessionPersistence.stat(root));
    } finally { for (const chat of group) await chat.dispose(); }
    assert.deepEqual(methods(), native);
  }
});

// 640be22c. Repeated tab opens do not create model turns or transfer the
// permission root, even when the parent changes directories after each open.
test('closing an arbitrary subset retains only live routing state and durable ID fences', { timeout: 30000 }, async t => {
  const f = await fixture(t);
  const sessions = [], service = f.service;
  for (let i = 0; i < 4; i++) {
    const cwd = join(f.directory, '文 档 ' + i);
    await mkdir(cwd); await f.ctx.workingDirectory.set(f.parent.agent, cwd);
    const { id } = await service.open(f.parent.agent.id);
    sessions.push({ id, cwd });
  }
  for (const { id, cwd } of sessions) {
    const { session } = f.ctx.agents.get(id);
    assert.equal(session.header.cwd, f.directory); assert.equal(f.ctx.workingDirectory.get(session), cwd);
  }
  assert.deepEqual(f.requests, []);
  for (const { id } of [sessions[2], sessions[0], sessions[3], sessions[1]]) {
    await Promise.all([service.close(id), service.close(id)]); await service.close(id);
    assert(!service.storage.owners.has(id));
    assert.equal(service.storage.owners.size, service.chats.size);
    assert(service.storage.registry.owns(id));
    await assert.rejects(f.ctx.agents.create({ sessionId: 'late-' + id, meta: { parentSession: id } }), /已关闭/);
  }
  assert.deepEqual(await readdir(join(f.directory, 'temporary')), []);
});

test('heartbeat work includes running and pending activity on any member of the family', async () => {
  await forAll(gen.array(gen.int(0, 7), 0, 12), states => {
    const service = Object.create(TemporaryChats.prototype);
    service.ctx = {
      agents: { get: i => states[i] === 0 ? undefined : { id: i, status: states[i] === 1 ? 'running' : 'idle',
        inbox: { nextStep: states[i] === 2 ? [1] : [], nextTurn: states[i] === 3 ? [1] : [] } } },
      get: key => ({
        jobs: { list: i => [{ status: states[i] === 4 ? 'stopping' : states[i] === 5 ? 'running' : 'finished' }] },
        goals: { get: agent => ({ phase: states[agent.id] === 6 ? 'active' : 'done' }) },
        agentPresets: { serviceFor: () => ({ busy: agent => states[agent.id] === 7 }) },
      })[key],
    };
    assert.equal(service.hasWork({ ids: states.keys() }), states.some(Boolean));
  });
});

test('a replaced path is retained during normal and recovered cleanup until the original returns', async t => {
  const dir = await temporary(t), folder = join(dir, 'sessions'), retained = join(dir, 'owned');
  const a = new TemporarySessionRegistry(folder), cleaned = [];
  const root = a.create(id(1));
  await rename(root, retained); await mkdir(root); await writeFile(join(root, 'foreign'), 'keep');
  try {
    await assert.rejects(a.remove(id(1)), error => error.statusCode === 409);
    assert.equal(await readFile(join(root, 'foreign'), 'utf8'), 'keep');
    await assert.rejects(a.recover(id(1)), error => error.statusCode === 409);
    await assert.rejects(a.remove(id(2)), error => error.statusCode === 409);
    await rename(root, join(dir, 'foreign')); await rename(retained, root);
    a.cleanup = async ids => cleaned.push(...ids);
    await Promise.all([a.recover(id(1)), a.recover(id(1))]);
    assert.deepEqual(cleaned, [id(1)]);
    assert.deepEqual(await readdir(folder), []);
    assert.equal(await readFile(join(dir, 'foreign', 'foreign'), 'utf8'), 'keep');
  } finally { a.db.close(); }
});

test('late cleanup retries never repeat completed side effects', { timeout: 15000 }, async t => {
  let calls = 0;
  const { service, parent } = await fixture(t, { cleanup: async () => { calls++; } });
  const { id } = await service.open(parent.agent.id);
  const registry = service.storage.registry, finish = registry.finish.bind(registry);
  let failures = 2;
  registry.finish = key => { if (failures-- > 0) throw Error('receipt'); finish(key); };
  for (let i = 0; i < 2; i++) await assert.rejects(service.close(id), /receipt/);
  await service.close(id); await service.close(id);
  assert.equal(calls, 1);
  assert.equal(service.storage.owners.size, 0);
});

test('a synchronous abort observer joins the existing close without duplicate disposal', async t => {
  let calls = 0, nested;
  const f = await fixture(t, { cleanup: async () => { calls++; } });
  const { id } = await f.service.open(f.parent.agent.id);
  f.service.get(id).owner.abort.signal.addEventListener('abort', () => { nested = f.service.close(id); });
  await Promise.all([f.service.close(id), nested]);
  assert.equal(calls, 1);
});

test('one injected service disappearing cannot terminate the heartbeat or discard a live chat', async () => {
  for (const missing of ['jobs', 'goals', 'agentPresets']) {
    const service = Object.create(TemporaryChats.prototype), closing = [], warnings = [];
    const first = { id: 1, owner: { ids: [1] }, touched: 0 }, second = { id: 2, owner: { ids: [2] }, touched: 0 };
    let unavailable = true;
    service.ctx = {
      agents: { get: i => i === 1 ? { status: 'idle', inbox: { nextStep: [], nextTurn: [] } } : undefined },
      logger: { warn: text => warnings.push(text) },
      get: key => { if (key === missing && unavailable) { unavailable = false; throw Error(key); } },
    };
    service.chats = new Map([[1, first], [2, second]]); service.close = async id => { closing.push(id); };
    service.idleMs = 100;
    service.sweep(101);
    assert.deepEqual(closing, [2]); assert.equal(warnings.length, 1);
    service.chats.delete(2);
    service.sweep(202); assert.deepEqual(closing, [2, 1]);
  }
});
