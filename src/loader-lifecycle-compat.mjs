import { symbols } from '@deepseek-ai/cordis';
import { isDeepStrictEqual } from 'node:util';
// Cordis 4.0.4 exports FiberState as a TypeScript const enum.
const UNLOADING = 5;
const untrace = value => value?.[symbols.original] || value;
const installed = Symbol.for('omd.loader-live-entries.alpha2');
const omdProvider = row => row?.name === 'oh-my-dsh' || row?.name?.startsWith('oh-my-dsh/host/')
  || row?.name === '@oh-my-dsh/ui-conversation';

function holdClientGraph(loader) {
  const modules = untrace(loader.ctx?.get?.('clientModules'));
  if (!modules || typeof modules.flush !== 'function') return () => {};
  const flush = modules.flush, descriptor = Object.getOwnPropertyDescriptor(modules, 'flush');
  let pending, active = true;
  const held = (...args) => { if (active) pending = args; else return flush.apply(modules, args); };
  Object.defineProperty(modules, 'flush', { value: held, configurable: true, writable: true });
  const owned = Object.getOwnPropertyDescriptor(modules, 'flush');
  return () => {
    if (!active) return;
    active = false;
    if (isDeepStrictEqual(Object.getOwnPropertyDescriptor(modules, 'flush'), owned)) {
      if (descriptor) Object.defineProperty(modules, 'flush', descriptor); else delete modules.flush;
    }
    // A later owner may retain our callback. Release its hold as well as the
    // current property so it cannot indefinitely suppress the native graph.
    if (pending) flush.apply(modules, pending);
  };
}

const parentEntry = entry => untrace(entry.parent?.ctx?.fiber?.entry ?? entry.parent?.tree?.ctx?.fiber?.entry);

export function entryIsRegistered(entry) {
  let current = untrace(entry), seen;
  if (!current) return false;
  for (;;) {
    if (untrace(current.parent?.tree?.store?.[current.options?.id]) !== current) return false;
    const parent = parentEntry(current);
    if (!parent) return true;
    seen ??= new Set();
    if (seen.has(current)) return false;
    seen.add(current);
    current = parent;
  }
}

// DSH's iterator snapshots Object.values before yielding. A concurrent teardown
// can remove a later row while an audit awaits a prior Fiber. Only live rows
// belong in the next iteration; genuine registered import failures stay visible.
export function bindLiveLoaderEntries(loader) {
  loader = untrace(loader);
  const original = loader.entries, descriptor = Object.getOwnPropertyDescriptor(loader, 'entries');
  const originalAwait = loader.await, awaitDescriptor = Object.getOwnPropertyDescriptor(loader, 'await');
  const removing = new WeakMap(), retiringEntries = new WeakMap(), groups = new WeakMap(), tasks = new Set();
  // A host-lived compatibility layer must not retain every disposed preset or
  // plugin group. Keep restoration available for live groups without owning
  // their lifetime; collection only removes the corresponding weak handle.
  const groupRefs = new Set(), collectedGroups = new FinalizationRegistry(ref => groupRefs.delete(ref));
  let active = true;
  function retire(entry) {
    if (!entry) return () => {};
    // Native entry-tree journals distinguish removal from self-disposal and
    // persist only the owning changes; leave that lifecycle to modern Loader.
    if (typeof entry.parent?.tree?.commit === 'function' && typeof loader.ctx?.fiber?.resolveConfig === 'function') return () => {};
    let state = retiringEntries.get(entry);
    if (!state) {
      const original = Object.getOwnPropertyDescriptor(entry, 'disabled');
      if (original?.configurable === false || !Object.isExtensible(entry)) return () => {};
      // Native Loader treats an active row's disposal as an unexpected unload
      // and saves the whole effective tree. An intentional removal must not
      // materialize bundle patches in the user's cordis.yml. Keep the original
      // options untouched, including group rows and failed-update rollback.
      // A concurrent write of true must also transfer ownership to its
      // writer, even though it equals the guard's temporary value.
      const guard = { enumerable: original?.enumerable ?? false, configurable: true, get: () => true,
        set(value) {
          Object.defineProperty(this, 'disabled', { value, writable: true, configurable: true, enumerable: guard.enumerable });
        } };
      Object.defineProperty(entry, 'disabled', guard);
      state = { original, guard, count: 0 }; retiringEntries.set(entry, state);
    }
    state.count++;
    return () => {
      if (--state.count) return;
      retiringEntries.delete(entry);
      // A separate owner may have changed the row during asynchronous teardown.
      // Restore only the descriptor still owned by this retirement guard.
      if (!isDeepStrictEqual(Object.getOwnPropertyDescriptor(entry, 'disabled'), state.guard)) return;
      if (state.original) Object.defineProperty(entry, 'disabled', state.original);
      else delete entry.disabled;
    };
  }
  function belongsTo(entry, ancestor) {
    const seen = new Set();
    for (let current = untrace(entry); current && !seen.has(current);) {
      if (current === ancestor) return true;
      seen.add(current);
      current = parentEntry(current);
    }
    return false;
  }
  function watch(group) {
    group = untrace(group);
    if (!active || !group || groups.has(group) || typeof group.remove !== 'function') return;
    const originalRemove = group.remove, own = Object.getOwnPropertyDescriptor(group, 'remove');
    function remove(id, ...args) {
      const entry = active && untrace(this.tree?.store?.[id]);
      // Cordis stores every group in a tree-wide ledger. A sibling can
      // see the id but cannot dispose the fiber owned by another group.
      if (!entry || untrace(entry.parent) !== untrace(this)) return originalRemove.call(this, id, ...args);
      const fiber = entry.fiber;
      // A known leaf has no descendants. Older loaders without these two
      // fields still need the ancestry scan before retiring a group.
      const retiring = [entry];
      if (entry.subgroup || entry.subtree || !('subgroup' in entry && 'subtree' in entry)) {
        for (const candidate of new Set([...original.call(loader)].map(untrace)))
          if (candidate !== entry && belongsTo(candidate, entry)) retiring.push(candidate);
      }
      const restores = retiring.map(retire);
      for (const value of retiring) removing.set(value, (removing.get(value) || 0) + 1);
      let task;
      const cleanup = () => {
        for (const restore of restores.reverse()) restore(); tasks.delete(task);
        for (const value of retiring) { const n = removing.get(value) - 1; if (n) removing.set(value, n); else removing.delete(value); }
      };
      const disposalStarted = () => fiber && (fiber.uid === null || fiber.state === UNLOADING);
      const finishDisposal = async () => {
        await fiber?.dispose?.();
        // Cordis may return before an already-started disposal finishes.
        // Keep retirement guards and loader.await() tied to its real work.
        while (fiber?.inertia) await fiber.inertia;
      };
      const track = promise => { task = promise; tasks.add(task); task.then(cleanup, cleanup); };
      try {
        track(Promise.resolve(originalRemove.call(this, id, ...args)).then(
          finishDisposal,
          async error => {
            // A foreign partial-dispose listener can reject after native Loader
            // has already started tearing down a group. Its children still need
            // protection until the existing disposal completes.
            if (disposalStarted()) await finishDisposal();
            throw error;
          },
        ));
      } catch (error) {
        if (disposalStarted()) track(Promise.resolve().then(finishDisposal));
        else cleanup();
        throw error;
      }
      return task;
    }
    Object.defineProperty(group, 'remove', { value: remove, configurable: true, writable: true });
    const removeOwned = Object.getOwnPropertyDescriptor(group, 'remove');
    const originalUpdate = group.update, updateOwn = Object.getOwnPropertyDescriptor(group, 'update');
    let tail = Promise.resolve();
    const serialized = untrace(group.tree?.root) === group && group.tree?.filename && typeof originalUpdate === 'function';
    function update(config, ...args) {
      if (!active) return originalUpdate.call(this, config, ...args);
      const task = tail.then(async () => {
        const oldConfig = [...group.data], before = new Map(oldConfig.map(row => [row.id, row]));
        const after = new Map(config.map(row => [row.id, row]));
        const affected = [...new Set([...before.keys(), ...after.keys()])].some(id =>
          (omdProvider(before.get(id)) || omdProvider(after.get(id))) && !isDeepStrictEqual(before.get(id), after.get(id)));
        if (!affected) return originalUpdate.call(group, config, ...args);
        // Publish one complete client graph per profile transaction. Per-row
        // intermediate graphs can retire a bundle URL while the browser is
        // still loading it, leaving a partially restored conversation.
        const publish = holdClientGraph(loader);
        try {
          const retiring = oldConfig.filter(row => omdProvider(row)
            && (!after.has(row.id) || after.get(row.id).name !== row.name));
          // Loader 1.0.4 starts incoming services before removing outgoing rows.
          // OMD replaces several exclusive host services: retire our removed
          // rows first so the original services can activate. Keep oldConfig
          // intact for Loader's existing rollback, including preparation failure.
          try {
            for (const row of retiring) await group.remove(row.id, true);
            // Service dependents may still be releasing exclusive registrations.
            // Drain their existing unloads before replacement providers activate.
            for (;;) {
              const pending = [...original.call(loader)].map(e => e.fiber).filter(f => f?.state === UNLOADING && f.inertia).map(f => f.inertia);
              if (!pending.length) break;
              await Promise.all(pending);
            }
          } catch (error) {
            try { await originalUpdate.call(group, oldConfig); }
            catch (rollbackError) { throw new AggregateError([error, rollbackError], 'OMD provider retirement rollback failed'); }
            throw error;
          }
          return await originalUpdate.call(group, config, ...args);
        } finally { publish(); }
      });
      tail = task.catch(() => {});
      tasks.add(task); task.then(() => tasks.delete(task), () => tasks.delete(task));
      return task;
    }
    if (serialized) Object.defineProperty(group, 'update', { value: update, configurable: true, writable: true });
    const updateOwned = Object.getOwnPropertyDescriptor(group, 'update');
    groups.set(group, () => {
      if (isDeepStrictEqual(Object.getOwnPropertyDescriptor(group, 'remove'), removeOwned)) { if (own) Object.defineProperty(group, 'remove', own); else delete group.remove; }
      if (serialized && isDeepStrictEqual(Object.getOwnPropertyDescriptor(group, 'update'), updateOwned)) { if (updateOwn) Object.defineProperty(group, 'update', updateOwn); else delete group.update; }
    });
    const ref = new WeakRef(group);
    groupRefs.add(ref); collectedGroups.register(group, ref, ref);
  }
  function* entries(...args) {
    for (const entry of original.apply(this, args)) {
      watch(entry.parent);
      if (!removing.has(untrace(entry)) && entryIsRegistered(entry)) yield entry;
    }
  }
  Object.defineProperty(loader, 'entries', { configurable: true, writable: true, value: entries });
  const entriesOwned = Object.getOwnPropertyDescriptor(loader, 'entries');
  // Discover groups before the first removal, not only during its audit.
  for (const entry of original.call(loader)) watch(entry.parent);
  async function settled(...args) {
    for (;;) {
      if (tasks.size) await Promise.all([...tasks]);
      const result = await originalAwait.apply(this, args);
      if (!tasks.size) return result;
    }
  }
  if (typeof originalAwait === 'function') Object.defineProperty(loader, 'await', { configurable: true, writable: true, value: settled });
  const awaitOwned = Object.getOwnPropertyDescriptor(loader, 'await');
  return () => {
    if (!active) return;
    active = false;
    for (const ref of [...groupRefs].reverse()) {
      const group = ref.deref();
      if (group) groups.get(group)?.();
      collectedGroups.unregister(ref);
    }
    groupRefs.clear();
    if (isDeepStrictEqual(Object.getOwnPropertyDescriptor(loader, 'entries'), entriesOwned)) { if (descriptor) Object.defineProperty(loader, 'entries', descriptor); else delete loader.entries; }
    if (typeof originalAwait === 'function' && isDeepStrictEqual(Object.getOwnPropertyDescriptor(loader, 'await'), awaitOwned)) { if (awaitDescriptor) Object.defineProperty(loader, 'await', awaitDescriptor); else delete loader.await; }
  };
}

export function installLoaderLifecycleCompatibility(ctx) {
  const root = (ctx[Symbol.for('cordis.root')] ?? ctx.root), loader = ctx.loader;
  if (root[installed]) return;
  // The compatibility belongs to the host lifetime: it must still protect the
  // audit which runs after this OMD instance has been unloaded.
  root.effect(() => {
    const dispose = bindLiveLoaderEntries(loader);
    root[installed] = dispose;
    return () => { dispose(); if (root[installed] === dispose) delete root[installed]; };
  }, 'OMD live loader iteration');
}
