import { join } from 'node:path';
import { acquireOpenCU, installTools } from './shared.mjs';
import { Config } from './config.mjs';

export const name = 'opencu';
export const inject = [];
export { Config, acquireOpenCU, installTools };
export { renderResult } from './tools.mjs';

// The desktop provider belongs to DSH. This plugin contributes browser
// operations only for the lifetime of that provider, including hot reloads.
export function apply(ctx, config = {}, namespace = ctx.fiber.entry?.options.id) {
  if (config.origin || config.token) throw new Error('External service origin/token are not supported');
  const embedded = namespace === 'omd-opencu';
  const read = option => typeof option?.get === 'function' ? option.get() : option;
  const enabled = () => !embedded || read(config.omdEnabled) === true;
  const options = {
    namespace: embedded ? 'omd-opencu' : 'opencu', browserOnly: true,
    getConfig: () => ({
      ...Object.fromEntries(['browserEnabled', 'extensionEnabled', 'managedHeadless', 'headless', 'cdpEndpoint', 'registerTools'].map(key => [key, read(config[key])])),
      dataDir: read(config.dataDir) || (process.env.DSH_HOME ? join(process.env.DSH_HOME, 'opencu') : undefined),
      nativeEnabled: false, browserOnly: true,
    }),
  };
  ctx.inject(['settings'], child => child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)));
  let tail = Promise.resolve();
  ctx.inject(['computerUse', 'cuaAccess', 'tools', 'attachments'], owner => {
    let active = true, child;
    const sync = () => {
      tail = tail.then(async () => {
        if (!active || !enabled()) {
          await child?.dispose();
          child = undefined;
          return;
        }
        if (child) return;
        const next = owner.plugin({ name: 'opencu-browser', async apply(scope) {
          const registration = read(config.registerTools) === false ? null : installTools(scope, options);
          const lease = registration?.lease ?? acquireOpenCU(scope, options);
          for (const key of ['browserEnabled', 'extensionEnabled', 'managedHeadless']) {
            if (typeof config[key]?.subscribe === 'function') scope.effect(() => config[key].subscribe(() => {
              void lease.request('reconfigure').catch(error => scope.logger.error(error));
            }));
          }
          await registration?.ready;
        } });
        try { await next; child = next; }
        catch (error) { await next.dispose(); throw error; }
      }).catch(error => ctx.logger.error(error));
      return tail;
    };
    owner.effect(() => {
      const unsubscribe = embedded && config.omdEnabled?.subscribe?.(sync);
      return () => { active = false; if (unsubscribe) unsubscribe(); return sync(); };
    });
    return sync();
  });
}

export default { name, inject, Config, apply };
