// Keep the preference in the profile and the renderer in the lifetime of
// remote.cuaAccess. A delayed import must never resurrect a stopped client.
export function bindComputerUse(ctx, create, report) {
  const subscribers = new Set();
  let state = { native: false, enabled: false, pending: true }, form, presenter, slot, release;
  const update = patch => {
    state = { ...state, ...patch };
    for (const listener of subscribers) listener();
  };
  const present = () => { release?.(); release = slot && presenter?.(slot); };
  ctx.inject(['configForms'], settings => {
    form = settings.configForms.get('omd-opencu');
    let owner, child, work = Promise.resolve();
    const sync = () => {
      const enabled = form?.getSnapshot().value?.omdEnabled === true;
      update({ enabled, native: !!owner });
      work = work.then(async () => {
        if (child && (!owner || !enabled || child.owner !== owner)) {
          const old = child;
          child = undefined;
          await old.fiber.dispose();
        }
        if (!owner || !enabled || child || !state.enabled) return;
        const plugin = create();
        const fiber = owner.plugin({ ...plugin, async apply(scope, config) {
          await (plugin.applyBrowser ?? plugin.apply)(scope, config);
          scope.fiber.assertActive();
          slot = plugin.getOverviewSlot?.(scope) ?? plugin.OverviewSlot;
          present();
          scope.effect(() => () => { slot = undefined; present(); });
        } });
        child = { owner, fiber };
        try { await fiber; update({ error: '' }); }
        catch (error) { child = undefined; await fiber.dispose(); throw error; }
      }).catch(error => { update({ error: error.message }); report('电脑操作增强', error); });
      return work;
    };
    settings.effect(() => form.subscribe(sync));
    settings.effect(() => () => { form = undefined; owner = undefined; return sync(); });
    settings.inject(['remote.cuaAccess'], native => {
      owner = native;
      native.effect(() => () => { if (owner === native) owner = undefined; return sync(); });
      return sync();
    });
    update({ pending: false });
    return sync();
  });
  return {
    subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); },
    getSnapshot: () => state,
    async setEnabled(enabled) {
      if (enabled && !state.native) throw Error('请先开启 DSH 自动电脑操作。');
      if (!form || state.pending) return;
      update({ pending: true, error: '' });
      try {
        if (!await form.set('omdEnabled', enabled)) throw Error('电脑操作增强设置未保存，请重试。');
      } finally { update({ pending: false }); }
    },
    overview(next) {
      presenter = next; present();
      return () => { if (presenter === next) { presenter = undefined; present(); } };
    },
  };
}
