import { TemporarySessionRegistry } from './temporary-session-registry.mjs';
import { Context, symbols } from '@deepseek-ai/cordis';
import * as Jsonl from '@deepseek-ai/dsh-session-persistence-jsonl';

const originalOf = service => service?.[symbols.original] ?? service;
const closedError = () => Object.assign(Error('侧栏聊天已关闭，请重新打开。'), { statusCode: 410 });

const track = (owner, operation) => {
  const pending = Promise.resolve().then(operation);
  owner.pending.add(pending);
  void pending.then(() => owner.pending.delete(pending), () => owner.pending.delete(pending));
  return pending;
};

// A reloaded plugin may overlap its predecessor. Install one dispatcher on
// the canonical service and remove only our own methods when its last user
// leaves. An opaque wrapper retaining a retired dispatcher sees no ledgers.
const layer = Symbol.for('omd.temporary-session-router.v1');
function attach(service, storage, install) {
  let group = service.create[layer];
  if (!group || group.service !== service || !group.members.size) {
    const members = new Set(), undo = [];
    group = { service, members, undo };
    function wrap(name, factory) {
      const descriptor = Object.getOwnPropertyDescriptor(service, name), wrapped = factory(service[name]);
      if (name === 'create') Object.defineProperty(wrapped, layer, { value: group });
      service[name] = wrapped;
      undo.push(() => {
        if (service[name] !== wrapped) return;
        if (descriptor) Object.defineProperty(service, name, descriptor);
        else delete service[name];
      });
    }
    try {
      install({ wrap,
        ownerOf(id) {
          for (const entry of members) if (entry.owners.has(id)) return entry.owners.get(id);
        },
        owns(id) {
          for (const entry of members) if (entry.registry.owns(id)) return true;
          return false;
        },
        active: () => [...members].flatMap(entry => [...entry.active]),
      });
    } catch (error) { for (const off of undo.reverse()) off(); throw error; }
  }
  group.members.add(storage);
  return () => {
    if (group.members.delete(storage) && !group.members.size) for (const off of group.undo.reverse()) off();
  };
}

/** Route explicitly owned sessions through the native backend in a disposable
 * directory. Ordinary sessions never move, and all storage semantics stay native. */
export class TemporarySessionStorage {
  constructor(ctx, directory, cleanup) {
    this.ctx = ctx; this.directory = directory; this.cleanup = cleanup; this.owners = new Map(); this.active = new Set(); this.restores = [];
    this.registry = new TemporarySessionRegistry(directory, cleanup);
    this.listeners = [];
    try { this.attach(ctx); }
    catch (error) { this.detach(); throw error; }
    this.recovering = this.registry.recoverAll(error => ctx.logger?.warn?.(error.message)).catch(error => ctx.logger?.warn?.(error.message));
  }
  attach(ctx) {
    const storage = originalOf(ctx.sessionPersistence), agents = originalOf(ctx.agents);
    this.restores.push(attach(storage, this, ({ ownerOf, owns, active, wrap }) => {
      wrap('create', original => function(header, options) {
        const owner = ownerOf(header.id) ?? ownerOf(header.parentSession);
        if (!owner) return owns(header.parentSession) || owns(header.id)
          ? Promise.reject(closedError()) : original.call(this, header, options);
        if (owner.closing) return Promise.reject(closedError());
        // Registered before awaiting the backend: descendants cannot escape on a race.
        owner.register(header.id);
        return track(owner, () => owner.ready.then(() => owner.backend.sessionPersistence.create(header, options)));
      });
      for (const method of ['open', 'stat']) wrap(method, original => function(id, ...args) {
        const owner = ownerOf(id);
        if (!owner) return original.call(this, id, ...args);
        if (owner.closing) return method === 'stat' ? Promise.resolve(undefined) : Promise.reject(closedError());
        return track(owner, () => owner.ready.then(() => owner.backend.sessionPersistence[method](id, ...args)));
      });
      wrap('list', original => async function(...args) {
        const lists = await Promise.all([original.apply(this, args), ...active().filter(owner => !owner.closing)
          .map(owner => track(owner, () => owner.ready.then(() => owner.backend.sessionPersistence.list(...args))))]);
        return lists.flat();
      });
      wrap('flush', original => async function(...args) {
        const results = await Promise.allSettled([original.apply(this, args), ...active().filter(owner => !owner.closing)
          .map(owner => track(owner, () => owner.ready.then(() => owner.backend.sessionPersistence.flush(...args))))]);
        const errors = results.filter(row => row.status === 'rejected').map(row => row.reason);
        if (errors.length) throw new AggregateError(errors, '临时会话写入失败');
      });
    }));
    this.restores.push(attach(agents, this, ({ ownerOf, owns, wrap }) => {
      // Native descendants and resumed agents finish before their records go.
      for (const method of ['create', 'resume']) wrap(method, original => function(options) {
        const id = method === 'create' ? options.sessionId : options.resumeSessionId;
        const owner = ownerOf(id) ?? ownerOf(options.meta?.parentSession);
        if (!owner) return owns(id) || owns(options.meta?.parentSession)
          ? Promise.reject(closedError()) : original.call(this, options);
        if (owner.closing) return Promise.reject(closedError());
        owner.register(id);
        return track(owner, async () => {
          const signal = AbortSignal.any([owner.abort.signal, ...(options.signal ? [options.signal] : [])]);
          const handle = await original.call(this, { ...options, signal });
          owner.handles.add(handle); return handle;
        });
      });
    }));
    // The independent native backend outlives the agents during plugin unload.
    // Forward only its own sessions through the backend's public event contract.
    this.listeners.push(ctx.on('session/event', (session, event) => this.owners.get(session.id)?.backend.emit('session/event', session, event), { global: true }));
    this.listeners.push(ctx.on('session/flush', session => this.owners.get(session.id)?.backend.parallel('session/flush', session), { global: true }));
    this.listeners.push(ctx.on('session/disposed', session => this.owners.get(session.id)?.backend.emit('session/disposed', session), { global: true }));
  }
  create(id) {
    const path = this.registry.create(id);
    const owner = { backend: new Context(), abort: new AbortController(), ids: new Set([id]), handles: new Set(), pending: new Set(), closing: false, closed: false };
    owner.root = id; owner.path = path;
    owner.register = member => {
      if (!member || this.owners.get(member) === owner) return;
      this.registry.register(id, member); owner.ids.add(member); this.owners.set(member, owner);
    };
    owner.register(id); this.active.add(owner);
    owner.ready = Promise.resolve().then(() => owner.backend.plugin(Jsonl, { root: owner.path, compression: 'none' }));
    return owner;
  }
  async close(owner) {
    if (owner.closed) return;
    if (owner.cleanup) return owner.cleanup;
    owner.closing = true;
    owner.cleanup = Promise.resolve().then(async () => {
      await owner.ready.catch(() => {});
      while (owner.pending.size) await Promise.allSettled([...owner.pending]);
      for (const handle of [...owner.handles].reverse()) { await handle.dispose(); owner.handles.delete(handle); }
      this.registry.checkedPath(owner.root);
      if (!owner.cleaned) { await this.cleanup?.([...owner.ids]); owner.cleaned = true; }
      await owner.backend.fiber.dispose();
      await this.registry.remove(owner.root);
      owner.closed = true; this.active.delete(owner);
      // SQLite retains ID-only fences. No closed backend or handle lives in
      // the dispatch map once all cleanup receipts have been confirmed.
      for (const id of owner.ids) if (this.owners.get(id) === owner) this.owners.delete(id);
    });
    owner.abort.abort(closedError());
    try { await owner.cleanup; } finally { owner.cleanup = null; }
  }
  dispose() {
    return this.disposing ??= this.drain().catch(error => { this.disposing = null; throw error; });
  }
  async drain() {
    await this.recovering;
    await Promise.all([...this.registry.recoveries.values()]);
    const results = await Promise.allSettled([...this.active].map(owner => this.close(owner)));
    const errors = results.filter(row => row.status === 'rejected').map(row => row.reason);
    if (errors.length) throw new AggregateError(errors, '侧栏会话退出清理失败');
    this.detach();
  }
  detach() {
    while (this.listeners.length) { this.listeners.at(-1)(); this.listeners.pop(); }
    while (this.restores.length) { this.restores.at(-1)(); this.restores.pop(); }
    this.owners.clear(); this.registry.db.close();
  }
}
