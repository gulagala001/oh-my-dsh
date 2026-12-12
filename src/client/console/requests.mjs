import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../api.mjs';
import { createPoller } from '../polling.mjs';

/** Visible-gated polling with stale-delivery protection. */
// The console's refresh button bumps this; every poll re-reads in place.
export const ConsoleRefresh = createContext(0);
export function usePoll(read, key, { enabled = true, interval = 3000 } = {}) {
  const [state, setState] = useState({ key: null, data: null, error: '' });
  const refreshTick = useContext(ConsoleRefresh), ref = useRef(null);
  const options = useRef({ read, interval, refreshTick });
  // Effect cleanup clears the old owner before this runs on a key change.
  // A faster interval and an explicit refresh in one commit issue one read.
  useLayoutEffect(() => {
    const previous = options.current;
    options.current = { read, interval, refreshTick };
    if (interval < previous.interval || refreshTick !== previous.refreshTick) void ref.current?.refresh();
  });
  useLayoutEffect(() => {
    if (!enabled) return;
    const poller = createPoller({ interval: () => options.current.interval, read: signal => options.current.read(signal),
      onData: data => setState({ key, data, error: '' }),
      onError: error => setState(old => ({ key, data: old.key === key ? old.data : null, error: error?.message ?? String(error) })) });
    ref.current = poller; poller.start();
    return () => { poller.stop(); ref.current = null; };
  }, [key, enabled]);
  const refresh = useCallback(() => ref.current?.refresh(), []);
  return { data: state.key === key ? state.data : null, error: state.key === key ? state.error : '', refresh };
}

/** One drawer read; closing, replacing or changing session cancels stale delivery. */
export function useReader(key) {
  const [state, setState] = useState({ key, value: null, error: '' });
  const pending = useRef(null);
  const cancel = () => { pending.current?.abort(); pending.current = null; };
  useLayoutEffect(() => { setState({ key, value: null, error: '' }); return cancel; }, [key]);
  const close = (value = null) => { cancel(); setState({ key, value, error: '' }); };
  const read = async (path, loading = { loading: true }, project = value => value) => {
    cancel();
    const controller = new AbortController(); pending.current = controller;
    setState({ key, value: loading, error: '' });
    try {
      const value = await api(path, undefined, controller.signal);
      if (!controller.signal.aborted) setState({ key, value: project(value), error: '' });
    } catch (error) {
      if (!controller.signal.aborted) setState({ key, value: null, error: error?.message ?? String(error) });
    } finally { if (pending.current === controller) pending.current = null; }
  };
  return { value: state.key === key ? state.value : null, error: state.key === key ? state.error : '', read, close };
}

export function useAction(onDone, key) {
  const [state, setState] = useState({ key, busy: null, error: '', notice: '' });
  const current = useRef(null);
  useLayoutEffect(() => {
    const owner = { key }; current.current = owner;
    setState({ key, busy: null, error: '', notice: '' });
    return () => { if (current.current === owner) current.current = null; };
  }, [key]);
  const run = useCallback(async (id, task, success) => {
    const owner = current.current;
    if (!owner || owner.key !== key) return;
    const ticket = owner.latest = {};
    setState({ key, busy: id, error: '', notice: '' });
    try {
      const result = await task();
      if (current.current !== owner) return;
      if (ticket === owner.latest) setState({ key, busy: null, error: '', notice: typeof success === 'function' ? success(result) : success || '' });
      onDone?.();
      return result;
    } catch (error) {
      if (current.current === owner && owner.latest === ticket) setState({ key, busy: null, error: error?.message ?? String(error), notice: '' });
    }
  }, [onDone, key]);
  return { ...(state.key === key ? state : { busy: null, error: '', notice: '' }), run,
    clear: () => {
      if (!current.current || current.current.key !== key) return;
      current.current.latest = null;
      setState({ key, busy: null, error: '', notice: '' });
    } };
}
