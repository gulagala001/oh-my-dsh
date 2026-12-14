import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { launchFixtureBrowser } from './fixtures/browser.mjs';

const skins = new URL('../src/client/skins/', import.meta.url);
const bundle = build({
  stdin: { resolveDir: fileURLToPath(skins), contents: `
    import { createSkinRuntime } from './runtime.mjs';
    import adapter from './adapter.css';
    import base from './layout-base.css';
    import appearance from './appearance.css';
    import codex from './codex-desktop/layout.css';
    import ios from './ios-liquid-glass/layout.css';
    import claude from './claude-desktop/layout.css';
    import terminal from './claude-cli-terminal/layout.css';
    import material from './google-material-expressive/layout.css';
    import glyph from '../../../plugins/glyph-theme/src/theme/layout.css';
    const layouts = { 'codex-desktop': codex, 'ios-liquid': ios, 'claude-desktop': claude,
      'claude-cli-terminal': terminal, 'google-material-expressive': material, 'glyph-motion': glyph };
    import { mountGlyphRenderer } from '../../../plugins/glyph-theme/src/theme/renderer.mjs';
    window.mountGlyphRenderer = mountGlyphRenderer;
    window.testSkin = (id='omd', priority=0, setup) => {
      const theme = { active: { colorScheme: 'light' }, preference: 'system' };
      const ctx = { theme: { getTheme: () => theme, overrideTokens(name, tokens) {
        const el = document.createElement('style');
        el.textContent = 'body{' + Object.entries(tokens).map(([key, pair])=>key+':'+pair.light).join(';') + '}';
        document.head.append(el);
        return () => el.remove();
      } }, on: () => () => {}, emit() {} };
      setup?.(ctx);
      return createSkinRuntime(ctx, adapter, layouts, appearance, undefined, base, { storageKey:id, owner:{id, priority} });
    };
  ` },
  bundle: true, write: false, format: 'iife', loader: { '.css': 'text' },
});

const fixture = `<!doctype html><head><style data-plugin-css="@deepseek-ai/dsh-client-ui-chat/MessageItem.module.css">
  .rc3_attachmentRow {display:flex}
  .rc3_bubble, .primitive {background:var(--dsw-specific-bubble);color:var(--dsw-alias-label-primary)}
  * {transition: none !important}
</style></head><body>
  <div class="rc3_bubble"><span>legacy</span></div>
  <div class="primitive" data-message-bubble><span>native</span></div>
  <div class="tx-cu-user-bubble"><span>computer</span></div>
  <span id="other" class="tooltip_bubble">unrelated</span>
</body>`;
async function surface(t) {
  const browser = await launchFixtureBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('http://appearance.invalid/**', async route => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    if (!name) return route.fulfill({ contentType: 'text/html', body: fixture });
    if (!/^[\w.-]+\.css$/.test(name)) return route.abort();
    return route.fulfill({ contentType: 'text/css', body: await readFile(new URL('bundled/' + name, skins)) });
  });
  await page.goto('http://appearance.invalid/');
  await page.addScriptTag({ content: (await bundle).outputFiles[0].text });
  return page;
}

// 581cc6e5, 46453e46, 56788ab2. Check computed paint, including inherited
// text runs, after each native palette update and on both host generations.
test('palette changes keep user messages readable and retain the current owner and layout', async t => {
  const page = await surface(t);
  const result = await page.evaluate(() => {
    const runtime = testSkin(), problems = [];
    const canvas = document.createElement('canvas'), paint = canvas.getContext('2d', { willReadFrequently: true });
    const luminance = color => {
      paint.fillStyle = color; paint.fillRect(0, 0, 1, 1);
      const [r,g,b] = [...paint.getImageData(0, 0, 1, 1).data].map(c => c / 255).map(c => c < .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
      return .2126*r + .7152*g + .0722*b + .05;
    };
    let checks = 0, changed = 0;
    for (const id of ['codex-desktop', 'ios-liquid-glass']) {
      runtime.select(id);
      const sheet = document.querySelector('style[data-omd-skin-style]'), control = document.querySelector('style[data-omd-window-chrome]');
      for (const palette of ['theme', ...runtime.getSnapshot().palettes.map(p=>p.id)]) {
        runtime.selectPalette(palette);
        if (!sheet.isConnected || !control.isConnected) changed++;
        for (const mode of ['light','dark']) {
          document.documentElement.dataset.appearance = mode;
          for (const node of document.querySelectorAll('.rc3_bubble, [data-message-bubble], .tx-cu-user-bubble')) {
            const bg = getComputedStyle(node).backgroundColor, fg = getComputedStyle(node.firstElementChild).color;
            const a = luminance(bg), b = luminance(fg);
            if (bg === 'rgba(0, 0, 0, 0)' || Math.max(a,b)/Math.min(a,b) < 4.5) problems.push([id,palette,mode,node.className,bg,fg]);
            checks++;
          }
        }
      }
    }
    const tooltip = getComputedStyle(document.getElementById('other')).backgroundColor;
    runtime.dispose();
    return { problems, checks, changed, tooltip };
  });
  assert.ok(result.checks >= 360);
  assert.deepEqual(result.problems, []);
  assert.equal(result.tooltip, 'rgba(0, 0, 0, 0)');
  assert.equal(result.changed, 0, 'palette edits should not replace the layout, native interaction layer or owner');
});

// e87957d1. Exercise fetch, body and compile failures. Explicit reselection
// retries an active failure, superseded loads cannot edit the current state.
test('late built-in assets never override a newer selection or trigger an unbounded retry', async t => {
  const page = await surface(t);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const kind of ['request', 'body', 'compile', 'http']) for (const action of ['active', 'switch', 'dispose']) {
    const result = await page.evaluate(async ({ kind, action }) => {
      let resolve, calls = 0;
      const deferred = new Promise(done => resolve = done);
      const original = window.fetch;
      window.fetch = () => ++calls === 1 ? deferred : Promise.resolve({ ok:true, text:async () => '' });
      const runtime = testSkin(kind + '-' + action), id = 'claude-cli-terminal';
      runtime.select(id);
      if (action === 'switch') runtime.select('codex-desktop');
      if (action === 'dispose') runtime.dispose();
      if (kind === 'request') resolve(Promise.reject(Error('offline')));
      else if (kind === 'body') resolve({ ok:true, text: async () => { throw Error('missing'); } });
      else if (kind === 'http') resolve(new Response('',{status:503}));
      else resolve({ ok:true, text:async () => 'broken {' });
      const flush = () => new Promise(done => setTimeout(done));
      await flush();
      const state = runtime.getSnapshot();
      const result = { calls, selected:state.selected, error:!!state.error };
      if (action === 'active') {
        runtime.select(id); await flush();
        result.retry = [calls, runtime.getSnapshot().error];
      }
      runtime.dispose(); window.fetch = original;
      return result;
    }, { kind, action });
    assert.deepEqual(result, { calls:1, selected: ({active:'claude-cli-terminal',switch:'codex-desktop',dispose:'default'})[action],
      error:action === 'active', ...(action === 'active' ? { retry:[2, ''] } : {}) }, kind + '/' + action);
  }
  assert.deepEqual(errors, []);
});

test('theme handoffs restore prior markers, preserve independent edits and retire pending writes', async t => {
  const page = await surface(t);
  for (const edit of [false, true]) {
    const result = await page.evaluate(edit => {
      const root = document.documentElement;
      root.dataset.appearance = 'host'; root.dataset.omdLayout = 'previous'; root.classList.add('omd');
      const runtime = testSkin();
      runtime.select('codex-desktop');
      if (edit) root.dataset.omdLayout = 'external';
      const a = testSkin('alternate', 1);
      a.select('claude-desktop'); a.dispose();
      runtime.dispose();
      let rejected = false;
      try { runtime.select('ios-liquid-glass'); } catch { rejected = true; }
      const state = JSON.parse(localStorage.getItem('omd'));
      return { layout: root.dataset.omdLayout, appearance: root.dataset.appearance, className:root.classList.contains('omd'),
        refused: rejected && state.selected === 'codex-desktop', styles:document.querySelectorAll('[data-omd-skin-style],[data-omd-palette-style],[data-omd-window-chrome]').length };
    }, edit);
    assert.deepEqual(result, {layout:edit?'external':'previous',appearance:'host',className:true,refused:true,styles:0});
  }
});

test('imported component rules follow host markers and late desktop styles without matching unrelated classes', async t => {
  const page = await surface(t);
  const failures = await page.evaluate(async () => {
    const runtime = testSkin(), errors = [];
    document.body.insertAdjacentHTML('beforeend', `
      <main data-phase="active" id="conversation"><header id="header"><div data-conversation-header-leading></div>
        <div data-conversation-tabs><button id="tab" role="tab" aria-selected="true"></button></div></header>
        <div data-composer-card><button id="button-primary" class="new_primary"></button></div>
        <div data-step-process><button id="process-toggle" data-process-activity="tool"></button></div>
        <div id="message-user" data-message-bubble></div>
      </main>
      <div id="sidebar-row" data-row-key="session:1" aria-selected="true"></div>
      <div id="workbench" data-omd-surface="workbench-body"></div>
      <div id="settings-shell" data-shortcut-modal="settings"><nav id="settings-nav"><div>
        <button id="settings-nav-item" aria-current="true"></button></div></nav>
        <div id="settings-content" class="new_options"><div class="omd-settings">
          <button id="button-quiet" class="ui_button ui_ghost ui_sm"></button>
          <button id="icon-button" class="omc-icon-btn"></button>
          <div id="segments" class="omd-native-segments"><div id="settings-tabs" role="tablist">
            <button id="segment" role="tab"></button>
          </div></div>
        </div></div>
      </div>
      <button class="foreign_primary" id="unrelated"></button><button class="desk_primary" id="late"></button>`);
    const selected = ['tab', 'sidebar-row', 'settings-nav-item'];
    const targets = [...document.querySelectorAll('[id]')].filter(el => !['late', 'other', 'unrelated'].includes(el.id));
    const css = targets.map(({ id }, i) => `.omd [data-omd-part="${id}"]${selected.includes(id) ? '[data-omd-state="selected"]' : ''}{outline-offset:${i+1}px}`).join('\n');
    const { tokens } = runtime.getSnapshot().skins[0];
    runtime.import({ schemaVersion: 1, name: 'Desktop', id: 'desktop-test', version: '1', tokens, css });
    targets.forEach((el, i) => {
      if (getComputedStyle(el).outlineOffset !== (i + 1) + 'px') errors.push(el.id);
    });
    const sheet = document.createElement('style');
    sheet.dataset.pluginCss = '@deepseek-ai/dsh-client-ui-conversation/InputBar.module.css';
    sheet.textContent = '.desk_primary { display: flex }';
    document.head.append(sheet);
    await Promise.resolve();
    if (getComputedStyle(document.getElementById('late')).outlineOffset === '0px') errors.push('late primary');
    if (getComputedStyle(document.getElementById('unrelated')).outlineOffset !== '0px') errors.push('unrelated');
    runtime.setAdvanced({ enabled: true, light: { header: '#123456', selected: '#456789' } });
    if (getComputedStyle(document.getElementById('header')).backgroundColor !== 'rgb(18, 52, 86)') errors.push('advanced header');
    if (getComputedStyle(document.getElementById('sidebar-row')).backgroundColor !== 'rgb(69, 103, 137)') errors.push('advanced selection');
    runtime.dispose();
    return errors;
  });
  assert.deepEqual(failures, []);
});

test('imported palette names keep their identity through selection, reload and removal', async t => {
  const page = await surface(t);
  const failures = await page.evaluate(() => {
    const failures = [];
    for (const id of ['theme','constructor','native','my-palette']) {
      const owner = 'import-' + id;
      let runtime = testSkin(owner);
      const baseline = runtime.getSnapshot().skins.find(v => v.id === 'claude-desktop');
      const value = { ...baseline, id, name: 'Palette ' + id };
      runtime.import(value);
      runtime.select('codex-desktop');
      const root = document.documentElement;
      if (root.hasAttribute('data-omd-palette')) failures.push([id,'changed default']);
      const imported = runtime.getSnapshot().palettes.find(v => v.name === value.name);
      if (!imported || imported.id === 'theme') failures.push([id,'identity']);
      else {
        runtime.selectPalette(imported.id);
        runtime.dispose(); runtime = testSkin(owner);
        if (runtime.getSnapshot().palette !== imported.id || root.dataset.omdPalette !== imported.id) failures.push([id,'reload']);
      }
      runtime.remove(id);
      if (runtime.getSnapshot().palette !== 'theme' || root.hasAttribute('data-omd-palette')) failures.push([id,'remove']);
      runtime.dispose();
    }
    return failures;
  });
  assert.deepEqual(failures, []);
});

// 2b17a8e3, dsh-theme-plugin#9bfbc192. Idle animation is independent of
// layout refreshes. Test both ways of entering and leaving focused work.
test('Glyph follows native geometry while pausing its background during writing or selection', async t => {
  const page = await surface(t);
  const results = await page.evaluate(async () => {
    document.body.innerHTML = `<main data-omd-surface="frame"><section data-omd-surface="conversation" style="height:540px">
      <article data-chat-flow-kind="assistant-step">Native selection</article>
      <div data-composer-card><div data-composer-input contenteditable="true"></div></div>
      </section></main><canvas class="omd-glyph-canvas"></canvas>`;
    const canvas = document.querySelector('canvas'), editor = document.querySelector('[data-composer-input]');
    let id=0, now=0;
    const frames = new Map(), timers = new Map();
    window.requestAnimationFrame = fn => { frames.set(++id, fn); return id; };
    window.cancelAnimationFrame = key => frames.delete(key);
    window.setTimeout = fn => { timers.set(++id, fn); return id; };
    window.clearTimeout = key => timers.delete(key);
    const flush = async () => {
      await Promise.resolve();
      for (const [key, callback] of [...frames]) { frames.delete(key); callback(now+=80); }
      await Promise.resolve();
      return frames.size + timers.size;
    };
    const states = [], stop = mountGlyphRenderer(canvas);
    states.push(canvas.inert && getComputedStyle(canvas).pointerEvents === 'none');
    await flush(); states.push(await flush());
    for (const action of ['input','selection']) {
      if (action === 'input') {
        editor.focus(); editor.textContent = '尚未发出';
        editor.dispatchEvent(new InputEvent('input', { bubbles:true }));
      } else {
        getSelection().selectAllChildren(document.querySelector('article'));
        document.dispatchEvent(new Event('selectionchange'));
      }
      await flush(); states.push(await flush());
      document.dispatchEvent(new Event('scroll')); states.push(frames.size, await flush());
      editor.textContent = ''; editor.dispatchEvent(new InputEvent('input', {bubbles:true})); editor.blur();
      getSelection().removeAllRanges(); document.dispatchEvent(new Event('selectionchange'));
      await flush(); states.push(await flush());
    }
    stop(); document.dispatchEvent(new Event('scroll')); states.push(await flush());
    return states;
  });
  assert.deepEqual(results, [true,1, 0,1,0,1, 0,1,0,1, 0]);
});

test('native checkboxes and toggles remain usable if a Glyph decoration cannot obtain a drawing context', async t => {
  const page = await surface(t);
  const events = [];
  page.on('pageerror',error=>events.push(error.message));
  const result = await page.evaluate(async () => {
    document.body.innerHTML = `<canvas class="omd-glyph-canvas" style="position:fixed;inset:0"></canvas>
      <button role="switch" aria-checked="false">Toggle</button>
      <input type="checkbox"><label><input type="radio"></label>`;
    const original = HTMLCanvasElement.prototype.getContext;
    let available = false;
    HTMLCanvasElement.prototype.getContext = function (...args) {
      if (!available && this.classList.contains('omd-glyph-chrome')) return null;
      return original.apply(this, args);
    };
    const stop = mountGlyphRenderer(document.querySelector('canvas'), {reduced:true});
    const frame = () => new Promise(resolve => requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    const counts = [];
    await frame(); counts.push(document.querySelectorAll('[data-glyph-control]').length);
    document.querySelector('input').click();
    available = true;
    window.dispatchEvent(new Event('resize')); await frame();
    counts.push(document.querySelectorAll('[data-glyph-control]').length);
    stop(); counts.push(document.querySelectorAll('[data-glyph-control],.omd-glyph-chrome').length);
    return [counts,document.querySelector('input').checked];
  });
  assert.equal(result[0][0], 0);
  assert(result[0][1] > 0);
  assert.equal(result[0][2], 0);
  assert.equal(result[1], true);
  assert.deepEqual(events, []);
});

// These are widths of the conversation, including panes beside a workbench.
// The native host assigns short tables a fill class and matrices a focusable
// scrollport. Keep the latter scrollable at every width and text size.
test('narrow assistant tables fit, matrices scroll and toolbar actions never collide', async t => {
  const page = await surface(t);
  await page.addStyleTag({ content: `
    * {box-sizing:border-box}
    ._tableScroll_host {max-width:100%;overflow-x:auto}
    ._tableScroll_host table {border-collapse:collapse;width:max-content;max-width:max-content}
    ._tableFill_host table {width:100%;max-width:none}
    ._tableScroll_host :is(th,td) {min-width:100px;padding:10px 16px}
    [data-composer-card] {container-type:inline-size}
    .uV2eYG_row,.uV2eYG_tools,.uV2eYG_trailing,.uV2eYG_standardControls {display:flex;align-items:center;min-width:0;gap:12px}
    .uV2eYG_row {justify-content:space-between;flex-wrap:wrap}
    .uV2eYG_trailing {margin-left:auto;flex:none}
    .uV2eYG_standardControls button {flex-shrink:0;white-space:nowrap;min-width:0;overflow:hidden}
    .omd-model-trigger {text-overflow:ellipsis}
  ` });
  const result = await page.evaluate(async () => {
    const runtime = testSkin();
    const matrix = '<td>Revenue</td>'.repeat(9);
    document.body.innerHTML = `<main class="wSkVaW_root">
      <div class="hWmORq_body"><div class="_markdown_host">
        <div id="brief" class="_tableScroll_host _tableFill_host">
          <table><thead><tr><th>视图</th><th>时间范围</th><th>对比</th></tr></thead>
          <tbody><tr><td>周报</td><td>最近 7 天</td><td>上一周</td></tr></tbody></table>
        </div>
        <div id="wide" class="_tableScroll_host md-table-wide" tabindex="0"><table><tbody><tr>${matrix}</tr></tbody></table></div>
      </div></div>
      <div data-composer-card><div class="uV2eYG_row">
        <div class="uV2eYG_tools"><button class="uV2eYG_add">+</button><button>允许</button></div>
        <div class="uV2eYG_trailing"><div class="uV2eYG_standardControls">
          <button>优化</button><button>BT</button><button class="omd-model-trigger">Workspace model with a long name</button>
        </div><button class="uV2eYG_primary">↑</button></div>
      </div></div>
    </main>`;
    const problems = [], main = document.querySelector('main'), card = document.querySelector('[data-composer-card]');
    const brief = document.querySelector('#brief'), wide = document.querySelector('#wide');
    const buttons = [...card.querySelectorAll('button')];
    const rect = node => node.getBoundingClientRect();
    let checks = 0;
    for (const { id } of runtime.getSnapshot().skins) {
      runtime.select(id);
      await new Promise(done => requestAnimationFrame(done));
      for (const size of [13, 17]) for (const width of [238, 254, 272, 321, 360, 440, 555, 700]) {
        main.style.width = width + 'px';
        main.style.setProperty('--dsh-content-font-size', size + 'px');
        wide.scrollLeft = 0; wide.scrollLeft = wide.scrollWidth;
        const error = (...reason) => problems.push([id, size, width, ...reason]);
        if (brief.scrollWidth > brief.clientWidth + 1 || brief.clientWidth < 128) error('brief', brief.scrollWidth, brief.clientWidth);
        if (wide.scrollLeft <= 0 || rect(wide).right > rect(main).right + 1 || rect(wide.querySelector('td:last-child')).right > rect(wide).right + 1) error('matrix');
        const bounds = rect(card);
        const areas = buttons.map(rect);
        for (const [i, a] of areas.entries()) {
          if (a.width < 20 || a.left < bounds.left - 1 || a.right > bounds.right + 1) error('outside', i);
          for (const b of areas.slice(i + 1)) if (Math.min(a.right,b.right) - Math.max(a.left,b.left) > 1
            && Math.min(a.bottom,b.bottom) - Math.max(a.top,b.top) > 1) error('collision', i);
        }
        checks++;
      }
    }
    runtime.dispose();
    return { checks, problems };
  });
  assert.ok(result.checks >= 96);
  assert.deepEqual(result.problems, []);
});

// e990ab1c, 329d58de, dsh-theme-plugin#311c2da2. CSS modules scope
// grid names independently from classes. A compact custom header must
// leave a real, scrollable region for the native settings content.
test('a native settings grid keeps its title, category navigation and last field reachable', async t => {
  const page = await surface(t);
  const failures = [];
  for (const [prefix, width] of [['rc3',320],['web_42',390],['native-3',767],['desk',820]]) {
    await page.setViewportSize({width,height:580});
    const errors = await page.evaluate(async prefix => {
      const host = document.createElement('style');
      host.dataset.pluginCss = '@deepseek-ai/dsh-client-ui-settings-general/SettingsRoot.module.css';
      host.textContent = `
        body{margin:0} *{box-sizing:border-box}
        .${prefix}_panel {display:grid;grid-template:"${prefix}_title ${prefix}_header" "${prefix}_nav ${prefix}_nav" "${prefix}_options ${prefix}_options" minmax(0,1fr)/minmax(0,1fr) auto;
          width:100vw;height:100vh;overflow:hidden;position:relative}
        .${prefix}_navTitle {grid-area:${prefix}_title}
        .${prefix}_nav {grid-area:${prefix}_nav;display:flex;min-height:0}
        .${prefix}_header {grid-area:${prefix}_header;display:flex;align-items:center}
        .${prefix}_actions {display:flex}
        .${prefix}_options {grid-area:${prefix}_options;min-height:0;min-width:0;overflow-y:auto}
      `;
      document.head.append(host);
      document.body.innerHTML = `<section class="${prefix}_panel" role="dialog" data-shortcut-modal="settings">
        <div class="${prefix}_navTitle">设置</div>
        <nav class="${prefix}_nav"><button>外观</button></nav>
        <div class="${prefix}_header"><div class="${prefix}_actions"></div><button class="${prefix}_close">×</button></div>
        <div class="${prefix}_options"><section class="omd-appearance"><div style="height:1350px"></div><button id="tail">保存</button></section></div></section>`;
      const runtime = testSkin(prefix);
      const [title, nav, header, content] = document.querySelector('section').children;
      const tail = document.getElementById('tail');
      const errors = [];
      const hittable = el => {
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && el.contains(document.elementFromPoint(r.x + r.width/2, r.y + r.height/2));
      };
      const toggle = document.createElement('button');
      toggle.className = 'gm-settings-toggle'; toggle.textContent = '分类';
      for (const {id} of runtime.getSnapshot().skins) {
        runtime.select(id);
        const material = id === 'google-material-expressive';
        if (material) header.firstElementChild.append(toggle);
        await new Promise(done => requestAnimationFrame(done));
        content.scrollTop = content.scrollHeight;
        if (!hittable(header.lastElementChild) || content.clientHeight < 180 || !hittable(tail)) errors.push([id,'fields',content.clientHeight]);
        if (material) {
          if (!hittable(toggle)) errors.push([id,'toggle']);
          toggle.setAttribute('aria-expanded','true');
          if (!hittable(nav.firstElementChild) || hittable(tail)) errors.push([id,'categories']);
          toggle.remove();
        } else if (!hittable(title) || !hittable(nav.firstElementChild)) errors.push([id,'navigation']);
      }
      runtime.dispose(); host.remove();
      return errors;
    }, prefix);
    failures.push(...errors.map(f=>[prefix, ...f]));
  }
  assert.deepEqual(failures, []);
});

// dsh-theme-plugin#52edb8ad. A no-wallpaper theme still needs all its
// appearance controls. The user's image survives changes to presentation.
test('wallpaper visibility and editor controls remain independent for every skin and motion setting', async t => {
  const page = await surface(t);
  const result = await page.evaluate(async () => {
    const runtime = testSkin();
    const sidebarSheet = document.createElement('style');
    sidebarSheet.dataset.pluginCss = '@deepseek-ai/dsh-client-ui-sidebar/SidebarRoot.module.css';
    sidebarSheet.textContent = '.desktop_root { background: white }';
    document.head.append(sidebarSheet);
    document.body.insertAdjacentHTML('beforeend', '<div><aside><div class="desktop_root"></div></aside><main></main><div data-rightbar-col></div><div data-shell-overlay></div></div>');
    const example = document.createElement('canvas');
    const file = new File([await new Promise(done=>example.toBlob(done))], 'paper.png', { type:'image/png' });
    const row = document.createElement('div');
    row.className = 'omd-palette-swatches';
    document.body.append(row);
    const problems = [];
    await runtime.background.upload(file);
    await runtime.background.update({ blur: 12 });
    const url = runtime.getSnapshot().background.url;
    if (!url?.startsWith('blob:')) problems.push('upload');
    for (const {id, layout} of runtime.getSnapshot().skins) {
      runtime.select(id);
      for (const reduced of [true, false, true]) {
        runtime.reduceEffects(reduced);
        const layer = document.querySelector('[data-omd-background-layer]');
        const show = layout !== 'glyph-motion';
        if (show && getComputedStyle(layer.firstElementChild).filter !== (reduced ? 'blur(0px)' : 'blur(12px)')) problems.push([id, 'blur', reduced]);
        if (getComputedStyle(row).display !== 'flex') problems.push([id, 'controls']);
        if (Boolean(layer && !layer.hidden) !== show || document.documentElement.hasAttribute('data-omd-background') !== show) problems.push([id, 'visibility']);
        if (runtime.getSnapshot().background.url !== url) problems.push([id, 'lost image']);
      }
    }
    runtime.select('codex-desktop');
    await runtime.background.update({ scope: 'sidebar' });
    const layer = document.querySelector('[data-omd-background-layer]');
    if (layer.hidden || layer.parentElement.tagName !== 'ASIDE' || getComputedStyle(document.querySelector('.desktop_root')).backgroundColor !== 'rgba(0, 0, 0, 0)') problems.push('sidebar obscured');
    runtime.reduceEffects(false); runtime.select('default');
    await runtime.background.clear();
    if (document.documentElement.hasAttribute('data-omd-background')) problems.push('clear');
    runtime.dispose();
    if (document.querySelector('[data-omd-background-layer]') || getComputedStyle(row).display === 'flex') problems.push('dispose');
    return problems;
  });
  assert.deepEqual(result, []);
});

test('storage reads cannot end a pending image decode, and clear or replacement wins in either completion order', async t => {
  const page = await surface(t);
  for (const clear of [true,false]) for (const reverse of [true,false]) {
    const result = await page.evaluate(async ({clear,reverse}) => {
      const decode = window.createImageBitmap;
      const pending = [];
      window.createImageBitmap = () => new Promise(resolve => pending.push(resolve));
      const runtime = testSkin(), background = runtime.background;
      const read = new Promise(done => {
        const unsubscribe = runtime.subscribe(() => {
          if (background.getSnapshot().opacity === 63) { unsubscribe(); done(); }
        });
      });
      const upload = name => background.upload(new File(['image'], name, {type:'image/png'}));
      const jobs = [upload('first.png')];
      await background.update({opacity:63}); await read;
      const loading = background.getSnapshot().loading;
      if (clear) await background.clear();
      else jobs.push(upload('second.png'));
      const bitmap = document.createElement('canvas');
      for (const index of pending.map((_,i)=>i).sort((a,b)=>reverse?b-a:a-b)) {
        pending[index](await decode(bitmap));
        await jobs[index];
      }
      const saved = background.getSnapshot();
      runtime.dispose(); window.createImageBitmap = decode;
      return {loading,name:saved.name,pending:saved.loading,opacity:saved.opacity};
    }, {clear,reverse});
    assert.deepEqual(result, {loading:true,name:clear?'':'second.png',pending:false,opacity:clear?85:63});
  }
});

test('theme preferences use the available host writer once and refuse edits after disposal', async t => {
  const page = await surface(t);
  for (const kind of ['missing', 'memory', 'persistent', 'declined']) {
    const result = await page.evaluate(async kind => {
      const calls = [];
      const runtime = testSkin('form-' + kind, 0, ctx => {
        ctx.theme.setTheme = value => calls.push(['memory',value]);
        if (kind !== 'missing') ctx.configForms = { get: () => ({
          getSnapshot: () => ({mode:kind}),
          set: async (key,value) => { calls.push([key,value]); return kind !== 'declined'; },
        }) };
      });
      const save = value => runtime.setAppearance(value).then(() => true,()=>false);
      const saved = await save('dark');
      runtime.dispose();
      return [saved,await save('light'),calls];
    },kind);
    assert.deepEqual(result,[kind!=='declined',false,[[['missing','memory'].includes(kind)?'memory':'preference','dark']]]);
  }
});
