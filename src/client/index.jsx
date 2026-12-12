import { api } from './api.mjs';
import { setHostStyle } from '../../plugins/glyph-theme/src/shared/host-styles.mjs';
import { Icon } from './native-icons.jsx';
import { applyAppearanceBrand } from './appearance-brand.jsx';
import { installTemporaryChat } from './temporary-chat.jsx';
import { isOmdPreset } from '../legacy-identity.mjs';
import { installDesktopLifecycle } from './desktop-lifecycle.mjs';
import { applySessionTimeZone } from './session-time-zone.mjs';
import { apply as applyRewind, inject as rewindInject } from '../../vendor/rewind/src/client/index.jsx';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button, MenuItemButton, SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives';
import { Menu } from './native-controls.jsx';
import { TASK_VERIFICATION_OPTIONS, TASK_VERIFICATION_HINTS } from '../task-verification.mjs';
import { applyConsole } from './console/shell.jsx';
import { openConsole } from './console/nav.mjs';
import css from './style.css';
import workbenchCss from './workbench.css';
import shellCss from './shell.css';
import { bindComputerUse } from './computer-use.mjs';
import { createOpenCU } from '../../vendor/opencu/lib/client.factory.mjs';
import { createChatSettings } from './chat-settings.mjs';
import { installConversationLifecycle } from './conversation-lifecycle.mjs';

import versionCss from './version-info.css';
import { whaleCss } from './brand.mjs';
import { applyOmdSettings } from './omd-settings.jsx';
import { bindSettingsNavigation } from './settings-nav.mjs';
import { applyHistorySize } from './history-settings.jsx';
import { applySkins } from './skins/settings.jsx';
import { applyConversationRecords } from './conversation-records.jsx';
import { applyEvidenceRecords } from './context-evidence.jsx';
import { applyFeatureClients } from './recommended-plugins.mjs';
import { applyPromptOptimizer } from './prompt-optimizer.jsx';
import { applyModelPanel } from './model-panel.jsx';
import { applySubscriptionFast } from './subscription-fast.jsx';
import { applyMemoryPermissions } from './permission-memory.jsx';
import { applyPromptStylePermissions } from './permission-prompt-style.jsx';
import { acquirePersonaClient } from '../../plugins/persona/src/client/index.jsx';
import { useMainConversation } from './main-conversation.mjs';
import { apply as applyWorkflowClient } from '../../vendor/workflow/src/client/index.jsx';
import { applyStatsCacheLabel } from './stats-cache.jsx';
import { applySessionOverview } from './session-overview.jsx';
import overviewPanelCss from './session-overview-panel.css';
import motionCss from './motion.css';
import { applyProjectlessWorkspaces } from './projectless-workspaces.jsx';
import { apply as applyDeepSeekWorkbench } from '../../plugins/deepseek-workbench/src/client/index.jsx';
import { apply as applyExtensions, inject as extensionsInject } from '../../plugins/dsh-extensions/src/client/index.jsx';
import { apply as applyBtw, inject as btwInject } from '../../vendor/btw/src/client/index.jsx';
import { mountOptionalClient } from './optional-client.mjs';
import { applyStartupNotice } from './startup.jsx';
import { applyPluginPreflight } from './plugin-preflight.jsx';
import { applyPresetProjection } from './preset-projection.jsx';
import { applyFileContext } from './file-context.jsx';

export { CONTEXT_UI_VERSION as contextUIVersion } from './context-client.mjs';

const suffix = id => `?${id ? `session=${encodeURIComponent(id)}` : ''}`;
function BetterTodoChip(props) {
  const preset = props.useSessions(s => s.byId[props.sessionId]?.projectionValues?.agentPreset);
  const main = useMainConversation(props);
  return main && isOmdPreset(preset) ? <BetterTodoSessionChip {...props}/> : null;
}
function BetterTodoSessionChip({ sessionId, useSessionStatus }) {
  const modeId = useId();
  const [state, setState] = useState(null), [open, setOpen] = useState(false), [saving, setSaving] = useState(false), [error, setError] = useState('');
  const running = useSessionStatus(s => s.get(sessionId)?.running), active = useRef(sessionId), revision = useRef(0), writing = useRef(null); active.current = sessionId;
  const load = useCallback(async () => {
    if (writing.current?.sessionId === sessionId) return;
    const ticket = ++revision.current;
    try { const next = await api('/better-todo' + suffix(sessionId)); if (active.current === sessionId && revision.current === ticket) { setState({ sessionId, ...next }); setError(''); } }
    catch (e) { if (active.current === sessionId && revision.current === ticket) setError(e.message); }
  }, [sessionId]);
  useEffect(() => { setOpen(false); setSaving(false); setError(''); }, [sessionId]);
  useEffect(() => { void load(); }, [load, running]);
  useEffect(() => {
    const refresh = () => { void load(); };
    window.addEventListener('omd:settings-saved', refresh);
    return () => window.removeEventListener('omd:settings-saved', refresh);
  }, [load]);
  const ready = state?.sessionId === sessionId;
  const update = async patch => {
    if (!ready || saving) return;
    const write = { sessionId }; writing.current = write; ++revision.current;
    setSaving(true); setError('');
    try {
      const next = await api('/better-todo' + suffix(sessionId), patch);
      if (active.current === sessionId) setState({ sessionId, ...next });
    } catch (e) { if (active.current === sessionId) setError(e.message); }
    finally { if (writing.current === write) writing.current = null; if (active.current === sessionId) setSaving(false); }
  };
  const mode = ready ? state.verificationMode : 'default';
  const chip = <Button size="sm" variant="ghost" type="button" className={cx('tx-scope-chip', 'tx-bt-chip', ready && !state.todo && mode === 'off' && 'tx-bt-off')} aria-label="BT · Better Todo" aria-haspopup="menu" aria-expanded={open} title="Better Todo · 待办与验证" onClick={() => { void load(); setOpen(!open); }}><strong>BT</strong><Icon name="down" size={12}/></Button>;
  const items = [{ type: 'label', id: 'title', text: 'Better Todo' },
    { id: 'todo', disabled: !ready || saving, label: <span className="tx-bt-option"><span><strong>待办完成提醒</strong><small>仍有未完成待办时提醒继续</small></span></span> }];
  return <Menu open={open} anchor={chip} items={items} selection="check" selectedIds={ready && state.todo ? ['todo'] : []}
    footer={[{ type: 'label', id: 'status', text: error || '仅本会话 · 可随时更改' }]}
    onSelect={id => { if (id === 'todo') void update({ todo: !state.todo }); }} onClose={() => setOpen(false)} portal side="top" align="end" compact autoFocus>
    <div className="tx-bt-verification">
      <strong>任务验证</strong>
      <SegmentedControl id={modeId} label="任务验证" value={mode} options={TASK_VERIFICATION_OPTIONS} disabled={!ready || saving} onChange={verificationMode => { void update({ verificationMode }); }}/>
      <small id={`${modeId}-${mode}-panel`} role="tabpanel" aria-labelledby={`${modeId}-${mode}`}>{TASK_VERIFICATION_HINTS[mode]}</small>
    </div>
    <MenuItemButton separatorBefore onSelect={() => { setOpen(false); openConsole('evidence'); }}>
      <span className="tx-bt-option"><span><strong>查看任务证据</strong><small>{mode === 'off' ? '任务验证已关闭 · 已有记录保留' : '需求原文、验证命令与结果'}</small></span><span className="tx-bt-state">›</span></span>
    </MenuItemButton>
  </Menu>;
}

const cx = (...parts) => parts.filter(Boolean).join(' ');

// Let the installed client own conversation, chat and open-in-app. Missing
// optional services only postpone their own enhancements.
export const inject = ['slots'];
export async function apply(ctx) {
  const report = applyStartupNotice(ctx);
  const computer = bindComputerUse(ctx, () => createOpenCU(require), report);
  await mountOptionalClient(ctx, 'OMD 界面增强', async () => ({
    inject: ['slots', 'locale', 'connection', 'remote', 'layout', 'remote.agentPresets', 'sidebarRightTabs', 'sidebarRight', 'theme', 'configForms', 'modules', 'remote.session', 'remote.subagents', 'conversation', 'sessions', 'uiConversation', 'uiWorkspace', 'uiSession'],
    apply: async scope => {
      applyPresetProjection(scope);
      applyFileContext(scope);
      scope.provide('omdConversationLifecycle', installConversationLifecycle(scope));
      const projectlessDrafts = applyProjectlessWorkspaces(scope, { onError: error => report('新会话', error) });
      const chatSettings = createChatSettings(() => scope.configForms.get('ui-chat'), () => () => {});
      scope.effect(() => () => chatSettings.dispose());
      await applyEnhancements(scope, { chatSettings, projectlessDrafts, report, computer });
    },
  }), report);
}

async function applyEnhancements(ctx, { chatSettings, projectlessDrafts, report, computer }) {
  applyPluginPreflight(ctx);
  const persona = await acquirePersonaClient(ctx, { embedded: true });
  applySessionTimeZone(ctx);
  applyFeatureClients(ctx, { 'dsh-deepseek-workbench': applyDeepSeekWorkbench, 'dsh-extensions': { apply: applyExtensions, inject: extensionsInject } });
  ctx.inject(['commandUi', 'sidebarRight', 'sidebarRightTabs', 'sessions', 'slots'], installTemporaryChat);
  applyHistorySize(ctx);
  installDesktopLifecycle(ctx);
  await mountOptionalClient(ctx, '旁聊', async () => ({ inject: btwInject, apply: applyBtw }), report);
  await mountOptionalClient(ctx, '回合撤回', async () => ({ inject: rewindInject, apply: applyRewind }), report);
  await mountOptionalClient(ctx, '会话总览', async () => ({
    apply(scope) { scope.effect(() => computer.overview(applySessionOverview(scope))); },
  }), report);
  const optimizer = applyPromptOptimizer(ctx);
  applyModelPanel(ctx, { beforeModelChoice: id => projectlessDrafts.beforeModelChoice(id), rememberModel: (id, selected, mode) => projectlessDrafts.rememberModel(id, selected, mode),
    preferredUltraEffort: (id, route, model) => projectlessDrafts.preferredUltraEffort(id, route, model) });
  applySubscriptionFast(ctx);
  ctx.inject(['locale'], applyStatsCacheLabel);
  await applyMemoryPermissions(ctx);
  await applyPromptStylePermissions(ctx);
  await mountOptionalClient(ctx, '工作流', async () => ({ apply: applyWorkflowClient }), report);
  function RunningMarker(props) {
    const running = props.useSessionStatus(s => Boolean(s.get(props.sessionId)?.running));
    return <span hidden data-omd-running={running ? '' : undefined}/>;
  }
  const getAppearanceRuntime = applySkins(ctx);
  ctx.effect(() => {
    const tag = document.createElement('style'); tag.dataset.plugin = 'oh-my-dsh'; setHostStyle(tag, css + '\n' + shellCss + '\n' + whaleCss + '\n' + versionCss + '\n' + workbenchCss + '\n' + overviewPanelCss + '\n' + motionCss); document.head.appendChild(tag);
    const runtime = getAppearanceRuntime();
    // Feature integration scope only; native DSH never installs the selectable skin base.
    const sync = () => document.documentElement.classList.toggle('omd-shell', runtime.getSnapshot().active !== false);
    const off = runtime.subscribe(sync); sync();
    return () => { off(); tag.remove(); document.documentElement.classList.remove('omd-shell'); };
  });
  applyAppearanceBrand(ctx, getAppearanceRuntime);
  applyOmdSettings(ctx, { optimizer: optimizer.preferences, persona, computer });
  ctx.effect(() => bindSettingsNavigation(ctx));
  ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({ name: 'conversation.session.header.utilities', id: 'omd-running', order: 25 }, RunningMarker));
  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({ name: 'conversation.input.right', id: 'omd-better-todo', order: 100 }, BetterTodoChip));
  applyConsole(ctx, {
    performanceMode: { get: () => chatSettings.getSnapshot()?.value?.performanceUsage, subscribe: listener => chatSettings.subscribe(listener) } });
  applyConversationRecords(ctx);
  applyEvidenceRecords(ctx);
}
