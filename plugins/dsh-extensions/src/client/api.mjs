export class ApiError extends Error {
  constructor(message, code = 'internal', params = {}) { super(message); this.code = code; this.params = params; }
}

/** Host routes are relative to the page, like every other DSH plugin endpoint. */
export async function api(path, input, signal) {
  let response;
  try {
    response = await fetch(`dsh-extensions/api${path}`, input === undefined ? { signal, cache: 'no-store' }
      : { signal, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new ApiError(error?.message ?? String(error), 'network', { message: error?.message ?? '' });
  }
  if (response.status === 404 && !response.headers.get('content-type')?.includes('json')) throw new ApiError('Extensions service is not loaded', 'service-missing');
  const data = await response.json().catch(() => null);
  signal?.throwIfAborted();
  if (!response.ok) throw new ApiError(data?.error || `HTTP ${response.status}`, data?.code, data?.params);
  if (!data || typeof data !== 'object' || Array.isArray(data) || input !== undefined && data.ok !== true
      || path === '/state' && (!Array.isArray(data.scopes) || data.scopes.some(item => typeof item?.id !== 'string')))
    throw new ApiError('Unexpected extension service response', 'invalid-response');
  return data;
}

// A resource belongs to one view of one path. Reads only start while the
// view is subscribed. A retiring read cannot publish to its successor.
export function resource(load) {
  const listeners = new Set();
  const initial = { data: null, error: null, loading: true };
  let state = initial, active;
  const publish = next => {
    state = next;
    for (const listener of listeners) listener();
  };
  async function reload({ quiet = false, idleOnly = false } = {}) {
    if (!listeners.size || idleOnly && active) return;
    const previous = active, mine = active = new AbortController();
    previous?.abort();
    if (mine !== active) return;
    if (!quiet) publish({ ...state, loading: true, error: null });
    try {
      if (mine !== active) return;
      const data = await load(mine.signal);
      if (mine !== active) return;
      publish({ data, error: null, loading: false });
      return data;
    } catch (error) {
      if (mine === active) publish({ data: quiet ? state.data : null, error, loading: false });
    } finally { if (mine === active) active = undefined; }
  }
  function subscribe(listener) {
    const notify = () => listener();
    listeners.add(notify);
    if (listeners.size === 1) void reload();
    return () => {
      if (!listeners.delete(notify) || listeners.size) return;
      const request = active;
      active = undefined;
      state = initial;
      request?.abort();
    };
  }
  return { subscribe, getSnapshot: () => state, reload };
}

export const query = (path, params) => {
  const search = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== null));
  return `${path}?${search}`;
};

const FILE_MANAGERS = ['finder', 'explorer', 'filemanager'];
const EDITORS = { vscode: 'VS Code', cursor: 'Cursor', zed: 'Zed', windsurf: 'Windsurf', sublimetext: 'Sublime Text', vscodeinsiders: 'VS Code Insiders', xcode: 'Xcode' };
let apps;
/** DSH's own open-in-app routes; they accept directories only. */
export function openers() {
  apps ??= fetch('open-in-app/apps', { cache: 'no-store' })
    .then(response => response.ok ? response.json() : null)
    .then(value => {
      if (!Array.isArray(value?.apps)) throw new Error('Missing application list');
      return value.apps;
    }).catch(() => { apps = undefined; return []; });
  return apps.then(list => {
    const editor = Object.keys(EDITORS).find(id => list.includes(id)) ?? null;
    return { files: FILE_MANAGERS.find(id => list.includes(id)) ?? null, editor, editorName: EDITORS[editor] ?? '' };
  });
}
export async function openIn(app, path) {
  const response = await fetch('open-in-app/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ app, path }) });
  if (!response.ok) { const data = await response.json().catch(() => ({})); throw new ApiError(data.message || `HTTP ${response.status}`, 'open-failed', { message: data.message ?? '' }); }
}
