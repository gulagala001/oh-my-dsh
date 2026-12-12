import { setHostStyle } from '../../../plugins/glyph-theme/src/shared/host-styles.mjs';
import { advancedDefaults, normalizeAdvanced, advancedTokens, advancedCss, prepareLogo, OMD_BRAND } from './advanced.mjs';
import { bundledSkins, bundledAssets } from './bundled.mjs';
import { validateSkin, compileSkinCss } from './format.mjs';
import { liveHostTokens, tokenCss, customTokenCss } from './mapping.mjs';
import { composePalette, paletteCatalog, paletteId } from './palette.mjs';
import { createBackgroundRuntime, backgroundDefaults } from './background.mjs';
import { appearanceCoordinator } from './coordinator.mjs';
import { createAttributeMarkers } from '../attribute-markers.mjs';
import { glyphOwnership } from '../../../plugins/glyph-theme/src/shared/ownership.mjs';
import conversationCss from './conversation.css';
import windowChromeCss from '../../../plugins/glyph-theme/src/shared/window-chrome.css';
export const STORAGE_KEY = 'omd.skins.v1';
// OMD and the standalone theme manager ship this file unchanged; product
// differences are options. assetUrl maps a bundled skin file to its route.
export function createSkinRuntime(ctx, adapterCss, layouts = {}, appearanceCss = '', observeSurfaces, layoutBaseCss = '', options = {}) {
  const { storageKey = STORAGE_KEY, defaultSkin = 'default', owner = { id: 'omd', priority: 0 }, tokenOwner = 'oh-my-dsh/skin',
    brand: ownBrand = OMD_BRAND, companionBrand, assetUrl = file => `oh-my-dsh/api/skins/${file}` } = options;
  const coordinator = appearanceCoordinator();
  let usesCompanion = false, brand = ownBrand, storedBrand, brandEdited = false;
  const defaults = () => advancedDefaults(brand);
  const recovery = new URLSearchParams(location.search).get('omd-skin') === 'default';
  let state = { active: false, skins: [], palettes: paletteCatalog([]), selected: 'default', palette: 'theme', reduceEffects: false, advanced: defaults(), background: { ...backgroundDefaults, name: '', url: '', loading: false, error: '' }, error: '' };
  let disposeTokens, releaseGlyph, style, tokens, customStyle, windowStyle, disposed = false, logoSequence = 0, owning = false;
  const effectsRoot = document.documentElement;
  const markers = new Map();
  function mark(name, value) {
    if (!markers.has(name)) markers.set(name, createAttributeMarkers('data-' + name));
    markers.get(name).update(value === undefined ? new Map() : new Map([[effectsRoot, value]]));
  }
  const effectsMarkers = createAttributeMarkers('data-omd-reduce-effects');
  const syncEffects = () => effectsMarkers.update(new Map(state.reduceEffects ? [[effectsRoot, '']] : []));
  const listeners = new Set();
  const prepare = value => {
    const skin = validateSkin(value, CSS.supports.bind(CSS));
    return { skin, css: compileSkinCss(skin.css, skin.id) };
  };
  const bundled = new Map(bundledSkins.map(value => {
    const asset = bundledAssets[value.id];
    const item = asset ? { skin: validateSkin(value, CSS.supports.bind(CSS)), css: null, asset } : prepare(value);
    item.skin = { ...item.skin, builtin: true }; return [item.skin.id, item];
  }));
  // Fonts and native CSS of large built-ins load on first use; their tokens
  // and layout apply at once, then the theme re-applies with the full body.
  const load = item => {
    if (item.css !== null || item.loading || item.failed) return;
    item.loading = Promise.resolve().then(async () => {
      const response = await fetch(assetUrl(item.asset));
      if (!response.ok) throw new Error('HTTP ' + response.status);
      item.css = compileSkinCss(await response.text(), item.skin.id);
    }).catch(() => { item.failed = true; }).finally(() => {
      item.loading = null;
      if (disposed || prepared.get(state.selected) !== item) return;
      if (item.failed) state = { ...state, error: `${item.skin.name} 的字体与样式未能加载，已先使用它的配色。重新选择该主题即可重试。` };
      else apply();
      emit();
    });
  };
  let prepared = new Map();
  const emit = () => { state = { ...state }; for (const fn of listeners) fn(); };
  const read = () => {
    usesCompanion = Boolean(companionBrand && coordinator.hasProvider(companionBrand.owner));
    brand = usesCompanion ? companionBrand.brand : ownBrand;
    const next = { ...state, skins: [], selected: 'default', palette: 'theme', reduceEffects: false, advanced: defaults(), error: '' };
    const ready = new Map(bundled), savedIds = new Set();
    let savedPalette;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
      if (saved.skins !== undefined && !Array.isArray(saved.skins)) throw new Error('皮肤列表损坏');
      for (const item of saved.skins || []) {
        try {
          const result = prepare(item);
          if (savedIds.has(result.skin.id)) throw new Error('重复皮肤 id');
          savedIds.add(result.skin.id); ready.set(result.skin.id, result);
        } catch { next.error = '部分皮肤数据无效，已跳过；可重新导入。'; }
      }
      if (ready.has(saved.selected)) next.selected = saved.selected;
      else if (saved.selected === undefined) next.selected = defaultSkin;
      savedPalette = saved.palette;
      next.reduceEffects = saved.reduceEffects === true;
      next.advanced = normalizeAdvanced(saved.advanced, brand);
      storedBrand = saved.advanced?.brand;
      brandEdited = saved.brandEdited === true;
      if (usesCompanion && !brandEdited) {
        const prior = JSON.parse(localStorage.getItem(companionBrand.storageKey) || '{}');
        const inherited = normalizeAdvanced(prior.advanced, brand).brand;
        // A theme choice and the global brand are independent. Older theme
        // snapshots wrote product defaults even when nobody edited the brand.
        if (!storedBrand?.logo || storedBrand.logo === 'theme') {
          Object.assign(next.advanced.brand, { logo: inherited.logo, name: inherited.name, image: inherited.image });
        }
        if (!storedBrand?.title || storedBrand.title === 'native' && storedBrand.logo === 'theme') {
          Object.assign(next.advanced.brand, { title: inherited.title, titleText: inherited.titleText });
        }
      }
    } catch { next.error = '无法读取皮肤记录，已使用默认外观。'; }
    if (recovery) { next.selected = 'default'; next.palette = 'theme'; next.advanced = defaults(); next.advanced.brand = { ...next.advanced.brand, logo: 'native', title: 'native' }; }
    next.skins = [...ready.values()].map(item => item.skin);
    next.palettes = paletteCatalog(next.skins);
    if (next.palettes.some(p => p.id === savedPalette)) next.palette = savedPalette;
    if (JSON.stringify(next.advanced.brand) !== JSON.stringify(state.advanced.brand)) ++logoSequence;
    state = next; prepared = ready;
  };
  const syncMode = snapshot => {
    const root = document.documentElement;
    if (state.active && (state.selected !== 'default' || state.palette !== 'theme' || state.advanced.enabled)
      && root.dataset.appearance !== snapshot.active.colorScheme) {
      mark('appearance', snapshot.active.colorScheme);
      // The native presenter may have run before this mode marker changed.
      // Set it first, so the nested notification cannot rebroadcast again.
      ctx.emit('theme/change', snapshot);
    }
    emit();
  };
  const background = createBackgroundRuntime(appearanceCss, value => { state = { ...state, background: value }; emit(); }, { recovery, enabled: false, observeSurfaces });
  // Layout, palette and personal overrides change independently. Keep the
  // host's cascade order and avoid reparsing layout and fonts on color edits.
  let painted, paintedCss, addedClass = false;
  const sheet = (name, before = null) => {
    const node = document.createElement('style');
    node.dataset[name] = '';
    document.head.insertBefore(node, before);
    return node;
  };
  const setSkin = (current, source, composed) => {
    if (current && !effectsRoot.classList.contains('omd')) { effectsRoot.classList.add('omd'); addedClass = true; }
    if (!current && addedClass) { effectsRoot.classList.remove('omd'); addedClass = false; }
    mark('omd-skin', current?.skin.id);
    mark('omd-layout', current?.skin.layout);
    mark('omd-colors', composed ? '' : undefined);
    mark('omd-palette', source?.id);
    if (!composed) {
      style?.remove(); tokens?.remove();
      style = tokens = painted = paintedCss = undefined;
      return;
    }
    tokens ??= sheet('omdPaletteStyle', customStyle);
    const css = tokenCss(composed, 'html[data-omd-colors]');
    if (tokens.textContent !== css) tokens.textContent = css;
    if (style && current === painted && current?.css === paintedCss) return;
    style ??= sheet('omdSkinStyle', customStyle);
    style.dataset.omdSkinStyle = current?.skin.id || 'default';
    setHostStyle(style, [current ? layoutBaseCss : '', adapterCss, conversationCss, current?.css, layouts[current?.skin.layout]].join('\n'));
    painted = current; paintedCss = current?.css;
  };
  const release = () => {
    if (!owning) return;
    background.setEnabled(false);
    setSkin();
    for (const marker of markers.values()) marker.dispose();
    markers.clear();
    customStyle?.remove(); customStyle = undefined;
    windowStyle?.remove(); windowStyle = undefined;
    disposeTokens?.(); disposeTokens = undefined;
    releaseGlyph?.(); releaseGlyph = undefined; owning = false;
  };
  const apply = () => {
    if (!disposed) syncEffects();
    if (!state.active || disposed) { release(); return; }
    const active = prepared.get(state.selected);
    owning = true;
    // Release a standalone Glyph owner BEFORE writing this owner's attributes
    // and tokens. Use the layout, since imported Glyph skins have their own ids.
    if (active?.skin.layout === 'glyph-motion' && !releaseGlyph) {
      releaseGlyph = () => {};
      releaseGlyph = glyphOwnership().claimOmd();
    } else if (active?.skin.layout !== 'glyph-motion' && releaseGlyph) {
      const off = releaseGlyph; releaseGlyph = undefined; off();
    }
    if (!windowStyle) {
      windowStyle = sheet('omdWindowChrome');
      setHostStyle(windowStyle, windowChromeCss);
    }
    if (active?.css === null) load(active);
    const source = state.palettes.find(p => p.id === state.palette);
    const composed = composePalette(active?.skin, source);
    background.setEnabled(active?.skin.layout !== 'glyph-motion');
    background.reduceEffects(state.reduceEffects);
    mark('appearance', composed || state.advanced.enabled ? ctx.theme.getTheme().active.colorScheme : undefined);
    setSkin(active, source, composed);
    mark('omd-custom', state.advanced.enabled ? '' : undefined);
    if (state.advanced.enabled) {
      customStyle ??= sheet('omdCustomStyle');
      setHostStyle(customStyle, customTokenCss(advancedTokens(state.advanced)) + '\n' + advancedCss(state.advanced));
    } else { customStyle?.remove(); customStyle = undefined; }
    if (!composed) { disposeTokens?.(); disposeTokens = undefined; }
    if (!composed && !state.advanced.enabled) return;
    if (composed && !disposeTokens) disposeTokens = ctx.theme.overrideTokens(tokenOwner, liveHostTokens());
    // Existing layers keep their order. The native presenter still needs to
    // refresh metadata from the body's newly computed CSS variable palette.
    else ctx.emit('theme/change', ctx.theme.getTheme());
  };
  const save = (next, editBrand = false) => {
    if (disposed) throw new Error('外观设置已关闭，请重新打开。');
    const nextBrand = editBrand ? next.advanced.brand : storedBrand;
    try { localStorage.setItem(storageKey, JSON.stringify({ skins: next.skins.filter(skin => !skin.builtin), selected: next.selected, palette: next.palette, reduceEffects: next.reduceEffects, advanced: { ...next.advanced, brand: nextBrand }, brandEdited: brandEdited || editBrand })); }
    catch { throw new Error('浏览器存储不可用或空间不足，未更改皮肤。请移除不用的皮肤后重试。'); }
    storedBrand = nextBrand; brandEdited ||= editBrand;
    state = { ...next, palettes: next.skins === state.skins ? state.palettes : paletteCatalog(next.skins), error: '' }; apply(); emit();
  };
  read();
  // This user preference also applies to the native theme and OMAA surfaces.
  // Appearance handoff must not silently restore movement in model controls.
  syncEffects();
  const offTheme = ctx.on('theme/change', syncMode);
  const unregisterAppearance = coordinator.register({ ...owner,
    select: () => ({ key: 'omd-global' }),
    mount: (_selection, _foreground, onCleanup) => {
      const stop = () => { state = { ...state, active: false }; release(); emit(); };
      onCleanup?.(stop);
      state = { ...state, active: true }; apply(); emit();
      return stop;
    },
  });
  const offCompanion = companionBrand && coordinator.subscribe(() => {
    if (usesCompanion !== coordinator.hasProvider(companionBrand.owner)) { read(); apply(); emit(); }
  });
  const onStorage = event => {
    if (event.key === storageKey || event.key === null || usesCompanion && event.key === companionBrand.storageKey) { read(); apply(); emit(); }
  };
  window.addEventListener('storage', onStorage);
  // The phone layout presents navigation as a full sheet. Use the host action
  // after its own row handler; never move React nodes or simulate button clicks.
  const hasNavigationSheet = () => state.active && ['ios-liquid', 'codex-desktop', 'claude-desktop', 'claude-cli-terminal'].includes(prepared.get(state.selected)?.skin.layout);
  const onNavigation = event => {
    if (!hasNavigationSheet() || !matchMedia('(max-width: 600px)').matches) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest('[data-omd-nav-part="row-actions"], [aria-haspopup="menu"], [aria-haspopup="true"]') || event.button !== 0) return;
    if (!target.closest('[data-row-key^="session:"], [data-omd-nav-part="search-result-row"], [data-omd-nav-part="create"], [data-omd-nav-part="panel"]')) return;
    const frame = target.closest('[data-omd-surface="frame"]');
    if (frame && frame.dataset.sidebarCollapsed !== 'true') queueMicrotask(() => {
      if (!disposed && frame.isConnected && frame.dataset.sidebarCollapsed !== 'true'
        && hasNavigationSheet()) ctx.layout.toggleSidebar();
    });
  };
  // Session rows stop bubbling; capture only schedules the host action after dispatch.
  document.addEventListener('click', onNavigation, true);
  return {
    getSnapshot: () => state,
    background,
    get brand() { return brand; },
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    getAppearance: () => ctx.theme.getTheme().preference,
    async setAppearance(value) {
      if (disposed) throw new Error('外观设置已关闭，请重新打开。');
      const form = ctx.configForms?.get?.('ui-theme');
      if (!form?.set || form.getSnapshot?.()?.mode === 'memory') return ctx.theme.setTheme(value);
      // rc.2 re-adopts the shared settings mirror during writes. Let the
      // native form commit before the theme adopts it, so an older snapshot
      // cannot flash the previous palette over an optimistic selection.
      if (!await form.set('preference', value)) throw new Error('明暗模式未保存，请重试。');
    },
    select(id) {
      if (id !== 'default' && !prepared.has(id)) throw new Error('皮肤不存在，请重新导入');
      if (prepared.get(id)?.failed) prepared.get(id).failed = false;
      save({ ...state, selected: id });
    },
    selectPalette(id) {
      if (id !== 'theme' && !state.palettes.some(p => p.id === id)) throw new Error('配色不存在，请重新选择');
      save({ ...state, palette: id });
    },
    import(value) {
      const item = prepare(value);
      const previous = prepared.get(item.skin.id);
      prepared.set(item.skin.id, item);
      try { save({ ...state, skins: [...state.skins.filter(s => s.id !== item.skin.id), item.skin], selected: item.skin.id }); }
      catch (error) { if (previous) prepared.set(item.skin.id, previous); else prepared.delete(item.skin.id); throw error; }
    },
    remove(id) {
      if (prepared.get(id)?.skin.builtin) return;
      const baseline = bundled.get(id);
      const previous = prepared.get(id);
      if (baseline) prepared.set(id, baseline); else prepared.delete(id);
      try { save({ ...state, skins: [...state.skins.filter(s => s.id !== id), ...(baseline ? [baseline.skin] : [])], selected: state.selected === id ? 'default' : state.selected, palette: state.palette === paletteId(id) && !baseline ? 'theme' : state.palette }); }
      catch (error) { if (previous) prepared.set(id, previous); throw error; }
    },
    setAdvanced(value) {
      const advanced = normalizeAdvanced(value, brand);
      const changed = JSON.stringify(advanced.brand) !== JSON.stringify(state.advanced.brand);
      if (changed) ++logoSequence;
      save({ ...state, advanced }, changed);
    },
    async uploadLogo(file) {
      const seq = ++logoSequence, image = await prepareLogo(file);
      if (!disposed && seq === logoSequence) save({ ...state, advanced: { ...state.advanced, brand: { ...state.advanced.brand, logo: 'custom', image } } }, true);
    },
    resetAdvanced() { ++logoSequence; save({ ...state, advanced: defaults() }, true); },
    reduceEffects: value => save({ ...state, reduceEffects: value }),
    reset() {
      if (disposed) return;
      const next = { ...state, selected: 'default' };
      try { save(next); }
      catch (error) { state = { ...next, error: '已恢复默认外观，但浏览器未能保存此选择。' }; apply(); emit(); }
    },
    dispose() {
      if (disposed) return; disposed = true; ++logoSequence;
      offCompanion?.(); unregisterAppearance();
      offTheme(); window.removeEventListener('storage', onStorage); document.removeEventListener('click', onNavigation, true);
      state = { ...state, selected: 'default', palette: 'theme', advanced: defaults() }; apply(); background.dispose(); listeners.clear();
      effectsMarkers.dispose();
    },
  };
}
