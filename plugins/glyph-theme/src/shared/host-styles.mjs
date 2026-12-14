// Skin sources use the scoped class names of their original modules. The
// signed desktop, Web build and OMD conversation factories scope those same
// modules differently. Resolve only classes from the declaring stylesheet.
const modules = {
  'BInVoG': ['attachment/DropOverlay', 'wrap'],
  'CY-8Ka': ['tool/bash_sample', 'root'],
  'EvIC1a': ['chat/ChatView', 'root'],
  'JVDQca': ['attachment/AttachmentRail', 'root'],
  'P3OORG': ['sidebar-right/SidebarRight', 'panel'],
  'Q51KRG': ['chat/TurnUsagePanel', 'root'],
  'R_Yw7q': ['attachment/MessageImage', 'frame'],
  'Sixlwa': ['chat/MessageItem', 'attachmentRow', 'bubble'],
  'T1PP_q': ['conversation/EnterBehaviorRow', 'row'],
  'TS9iAW': ['chat/TurnTailNodeView', 'root'],
  'VOzbGW': ['settings-general/SettingsRoot', 'panel', 'navCell', 'options'],
  'XrJvXW': ['chat/ContextInjectionRow', 'root'],
  'YDXeBa': ['workspace/Rows', 'projectRow', 'sessionRow'],
  '_2XZxNq': ['chat/PreferenceRow', 'row'],
  '_54WpYG': ['attachment/ComposerAttachments', 'failureGlyph'],
  '_7KE1Ra': ['model-selection/ModelSelect', 'root'],
  '_8HJdBW': ['theme/AppearanceRow', 'cubeRow'],
  '_WvWnq': ['settings-general/GeneralSection', 'section'],
  'bVCLcG': ['theme/FontSizeRow', 'row'],
  'bhn1Oq': ['workspace/WorkspaceBrowser', 'root'],
  'gSkjMW': ['attachment/FileCard', 'card'],
  'hHd-Xa': ['sidebar/SidebarRoot', 'root', 'newSession'],
  'hWmORq': ['chat/AssistantMarkdown', 'root'],
  'iWlSmW': ['permission-presets/PermissionSelect', 'trigger'],
  'jLrgrW': ['settings-models/OnboardingModal', 'body'],
  'l_V-RG': ['chat/TurnProcessNodeView', 'root'],
  'lcKema': ['chat/ReasoningRow', 'root'],
  'mna1RW': ['approval/ApprovalPanel', 'root'],
  'o3BgMG': ['tool/ToolRow', 'root', 'row'],
  'oY77xG': ['permission-presets/PermissionRow', 'row'],
  'pI_x6G': ['layout/AppFrame', 'frame'],
  'pXSMma': ['conversation/HeroShell', 'root'],
  'pbvGtq': ['settings-plugins/PluginsSettingsSection', 'panel'],
  'qSYn7G': ['settings-plugin-inventory/PluginInventorySettingsTab', 'card'],
  'rtSEdW': ['agent-preset/AgentPresetSection', 'card'],
  'uV2eYG': ['conversation/InputBar', 'root', 'primary', 'add'],
  'wSkVaW': ['conversation/ConversationRoot', 'root', 'header', 'tab'],
  'xzv4MW': ['chat/MessageIconActions', 'action'],
  'zGbnIq': ['settings-models/ModelsSection', 'accountStatus'],
};
const aliases = new RegExp('\\.(' + Object.keys(modules).join('|') + ')_([\\w-]+)', 'g');
const shared = Symbol.for('dsh.appearance.host-styles.v1');

const sources = new Map();
for (const [alias, [module, ...anchors]] of Object.entries(modules)) {
  const entry = { alias, pattern: new RegExp('\\.([\\w-]+)_(?:' + anchors.join('|') + ')(?![\\w-])') };
  for (const owner of ['@deepseek-ai/dsh-client-ui-', 'oh-my-dsh/']) sources.set(owner + module + '.module.css', entry);
}

function readPrefixes(doc) {
  const prefixes = new Map();
  for (const sheet of doc.head.querySelectorAll('style[data-plugin-css]')) {
    const source = sources.get(sheet.getAttribute('data-plugin-css'));
    if (!source) continue;
    const prefix = sheet.textContent.match(source.pattern)?.[1];
    if (!prefix) continue;
    const names = prefixes.get(source.alias) ?? new Set();
    names.add(prefix); prefixes.set(source.alias, names);
  }
  return prefixes;
}

function resolve(text, prefixes) {
  return text.replace(aliases, (original, alias, local) => {
    const names = prefixes.get(alias);
    if (!names) return original;
    const matches = [...names].map(prefix => '.' + prefix + '_' + local);
    return matches.length === 1 ? matches[0] : ':is(' + matches.join(',') + ')';
  });
}

// Attach only explicitly supplied product styles. Third-party styles and the
// host sheets themselves stay owned by their original plugin.
export function setHostStyle(sheet, text) {
  const doc = sheet.ownerDocument;
  // UserMessageBubble moved out of MessageItem. Its semantic marker also
  // covers hosts which load primitive CSS outside the plugin stylesheets.
  text = text.replace(/\.Sixlwa_bubble(?![\w-])/g, ':is([data-message-bubble],.Sixlwa_bubble)');
  let state = doc?.[shared];
  if (!doc?.head?.querySelectorAll || !doc.defaultView?.MutationObserver || text.search(aliases) < 0) {
    if (state?.templates.delete(sheet) && !state.templates.size) state.disconnect?.();
    sheet.textContent = text; return;
  }
  if (!state) {
    state = { prefixes: readPrefixes(doc), templates: new Map() };
    const nativeSheet = node => node?.nodeType === 1 && node.matches('style[data-plugin-css]');
    const observer = new doc.defaultView.MutationObserver(records => {
      const changed = records.some(record => record.type === 'attributes' || nativeSheet(record.target)
        || nativeSheet(record.target.parentElement) || [...record.addedNodes, ...record.removedNodes].some(nativeSheet));
      if (changed) state.prefixes = readPrefixes(doc);
      for (const [element, template] of state.templates) {
        if (!element.isConnected) { state.templates.delete(element); continue; }
        if (changed) {
          const css = resolve(template, state.prefixes);
          if (css !== element.textContent) element.textContent = css;
        }
      }
      if (!state.templates.size) state.disconnect();
    });
    state.disconnect = () => { observer.disconnect(); if (doc[shared] === state) delete doc[shared]; };
    doc[shared] = state;
    observer.observe(doc.head, { childList: true, subtree: true, characterData: true, attributeFilter: ['data-plugin-css'] });
  }
  state.templates.set(sheet, text);
  sheet.textContent = resolve(text, state.prefixes);
}
