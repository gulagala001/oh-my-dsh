import { createPoller } from './polling.mjs';

let nextRead = 0, published = 0;
export async function pluginApi(input, signal, featuresOnly = false) {
  const ticket = ++nextRead;
  const url = 'oh-my-dsh/recommended-plugins' + (featuresOnly ? '?scope=features' : '');
  const request = async signal => {
    const response = await fetch(url, input === undefined ? { signal } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal });
    if (response.status === 404) throw Error('插件管理尚未加载，请重启 DSH 后重试');
    const data = await response.json();
    if (!response.ok) throw Error(data.error || `HTTP ${response.status}`);
    signal?.throwIfAborted();
    if (!featuresOnly && ticket > published) {
      published = ticket;
      window.dispatchEvent(new CustomEvent('omd:features-state', { detail: data }));
    }
    return data;
  };
  if (input === undefined) return request(signal);
  const controller = new AbortController();
  let timeout;
  try {
    // Writes stop polling. Bound the HTTP acknowledgement, including its body,
    // so an accepted operation can still be observed after a lost response.
    return await Promise.race([request(controller.signal), new Promise((_, reject) => {
      timeout = setTimeout(() => {
        const error = Error('请求超时，正在重新读取插件状态，请确认当前状态后重试');
        reject(error); controller.abort(error);
      }, 10000);
    })]);
  } finally { clearTimeout(timeout); }
}

// Bundled client contributions follow the host's actual runtime entry. A
// standalone installation retains its own lease when OMD releases this one.
export function applyFeatureClients(ctx, clients) {
  ctx.effect(() => {
    let alive = true, revision = 0;
    const report = error => { if (alive) console.error('扩展功能界面加载失败', error); };
    // A pending plugin is cancellable. Wait for disposal before reusing its
    // slot, but never wait for a sibling's activation or cleanup.
    const owners = Object.entries(clients).map(([id, client]) => {
      let fiber, retiring, wanted;
      function set(active) {
        wanted = active;
        if (retiring) return retiring;
        if (!active && fiber) {
          retiring = Promise.resolve().then(() => fiber.dispose()).then(() => { fiber = undefined; })
            .finally(() => { retiring = undefined; if (!fiber && wanted) set(true); });
          return retiring;
        }
        if (active && !fiber) {
          try {
            const installed = ctx.plugin({ name: 'omd-feature-' + id, ...typeof client === 'function' ? { apply: client } : client });
            fiber = installed;
            Promise.resolve(installed).catch(error => {
              if (!alive || retiring || installed !== fiber) return;
              report(error); set(false)?.catch(report);
            });
          } catch (error) { report(error); }
        }
      }
      return { id, set };
    });
    const sync = data => {
      if (!alive) return;
      revision++;
      for (const owner of owners) {
        const entry = data.plugins?.find(row => row.id === owner.id);
        if (typeof entry?.active === 'boolean') owner.set(entry.active)?.catch(report);
      }
    };
    const changed = event => sync(event.detail);
    window.addEventListener('omd:features-state', changed);
    const poller = createPoller({
      read: async signal => ({ ticket: revision, data: await pluginApi(undefined, signal, true) }),
      onData: ({ ticket, data }) => { if (ticket === revision) sync(data); },
      interval: 10000,
    });
    poller.start();
    return () => {
      alive = false; poller.stop(); window.removeEventListener('omd:features-state', changed);
      return Promise.all(owners.map(owner => owner.set(false)));
    };
  });
}

export { recommendedPlugins } from '../recommended-plugin-catalog.mjs';
