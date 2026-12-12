// Canonical source: OMAA src/client/themes/coordinator.mjs. OMD carries the same
// small protocol module so either plugin can run without importing the other.
const KEY = Symbol.for('omd.omaa.appearance.v1');

export function appearanceCoordinator(surface = document) {
  // The shared owner arbitrates both renderers, including newer implementations.
  if (surface[KEY]) return surface[KEY];
  const providers = new Map(), listeners = new Set(), observers = new Set();
  const empty = Object.freeze({ sessionId: null, mode: null });
  let foreground = empty, newest, active, busy = false, pending = false, rosterChanged = false;
  let snapshot = Object.freeze({ foreground, owner: null, key: null, error: null, phase: 'idle', revision: 0 });
  const publish = failure => {
    const owner = active?.entry.id ?? null, key = active?.key ?? null;
    const phase = active?.retiring ? 'cleanup-failed' : active ? 'active' : 'idle';
    const error = failure?.message ?? null;
    // Provider availability also controls settings and branding. Notify those
    // subscribers once, even if the foreground renderer did not change.
    if (!rosterChanged && snapshot.foreground === foreground && snapshot.owner === owner
        && Object.is(snapshot.key, key) && snapshot.phase === phase && snapshot.error === error) return;
    rosterChanged = false;
    snapshot = Object.freeze({ foreground, owner, key, phase, error, revision: snapshot.revision + 1 });
    for (const listener of [...listeners]) {
      try { listener(); } catch (error) { console.warn('Appearance observer failed', error); }
    }
  };
  const reconcile = () => {
    if (busy) { pending = true; return; }
    busy = true;
    try {
      do {
        pending = false;
        let next, failure;
        for (const entry of [...providers.values()].sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id))) {
          try {
            const selection = entry.select(foreground);
            if (selection) { next = { entry, selection, key: selection.key }; break; }
          } catch (error) { failure = error; }
        }
        if (!active?.retiring && active?.entry === next?.entry && Object.is(active?.key, next?.key)) {
          publish(failure); continue;
        }
        if (active) {
          active.retiring = true;
          try { active.dispose(); active = undefined; }
          catch (error) { publish(error); break; }
        }
        // A disposer can change the roster synchronously. Select again before mounting.
        if (pending) continue;
        if (next && providers.get(next.entry.id) === next.entry) {
          let rollback;
          try {
            const dispose = next.entry.mount(next.selection, foreground, own => { rollback = own; });
            if (typeof dispose !== 'function') throw new Error('Appearance renderer must return a disposer');
            active = { ...next, dispose };
          } catch (error) {
            failure = error;
            if (rollback) {
              active = { ...next, dispose: rollback, retiring: true };
              try { rollback(); active = undefined; }
              catch (cleanup) { publish(new AggregateError([error, cleanup], error.message + '；' + cleanup.message)); break; }
            }
          }
        }
        publish(failure);
      } while (pending);
    } finally { busy = false; }
  };
  const updateForeground = () => {
    const next = newest?.selection ?? empty;
    if (next.sessionId === foreground.sessionId && next.mode === foreground.mode) return;
    foreground = next; reconcile();
  };
  const coordinator = {
    version: 1,
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    hasProvider: id => providers.has(id),
    register({ id, priority = 0, select, mount }) {
      if (providers.has(id)) throw new Error(`Appearance provider already registered: ${id}`);
      if (typeof id !== 'string' || !id || typeof select !== 'function' || typeof mount !== 'function' || !Number.isFinite(priority)) throw new TypeError('Invalid appearance provider');
      const entry = { id, priority, select, mount };
      providers.set(id, entry); rosterChanged = true; reconcile();
      return () => {
        if (providers.get(id) === entry) { providers.delete(id); rosterChanged = true; }
        else if (active?.entry !== entry) return;
        reconcile();
      };
    },
    invalidate() { reconcile(); },
    observeForeground() {
      const entry = { selection: foreground };
      observers.add(entry); newest = entry;
      return {
        set(selection) {
          if (!observers.has(entry)) return;
          if (selection.sessionId !== null && typeof selection.sessionId !== 'string') throw new TypeError('Invalid foreground session identity');
          if (selection.mode !== null && typeof selection.mode !== 'string') throw new TypeError('Invalid foreground mode');
          entry.selection = Object.freeze({ sessionId: selection.sessionId, mode: selection.mode });
          if (newest === entry) updateForeground();
        },
        dispose() {
          if (!observers.delete(entry) || newest !== entry) return;
          newest = [...observers].at(-1); updateForeground();
        },
      };
    },
  };
  Object.defineProperty(surface, KEY, { value: coordinator });
  return coordinator;
}
