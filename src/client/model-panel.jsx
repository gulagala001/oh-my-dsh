import { Button, Input, Menu } from './native-controls.jsx';
import { usePresence } from './motion.mjs';
import { Icon } from './native-icons.jsx';
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { effortChoices } from '../model-efforts.mjs';
import css from './model-panel.css';
import { useMainConversation } from './main-conversation.mjs';
import { decorateSlotComponent } from './slot-decoration.mjs';
import { preferredUltraSubmode, readUltraSubmode, rememberUltraSubmode } from './ultra-submode-preference.mjs';
import { modelModeApi as modeApi } from './projectless-state.mjs';

const emptyStore = { subscribe: () => () => {}, getSnapshot: () => undefined };
const useStore = store => useSyncExternalStore(fn => store.subscribe(fn), () => store.getSnapshot());
const seeded = (index, salt) => { const value = Math.sin((index+1)*12.9898+salt*78.233)*43758.5453; return value-Math.floor(value); };
const particles = Array.from({ length: 14 }, (_, i) => ({
  left: `${4+seeded(i,14)*92}%`, top: `${12+seeded(i,23)*76}%`,
  '--particle-opacity':.4+seeded(i,11)*.6, '--particle-scale':.5+seeded(i,12)*.45,
  animationDelay: `${-(i*.14+seeded(i,17)*1.2)}s`, '--particle-duration': `${1.9/(.8+seeded(i,21)*.4)}s`,
}));
const ultraSubmodes = [
  { id: 'workflow', label: 'Workflow', description: '按工作流编排任务与子代理。' },
  { id: 'team', label: 'Agent Team', description: '通过成员沟通与共享任务板协作。' },
  { id: 'free', label: '自由', description: '由模型自行组织多 AI 协作，专注完成任务。' },
];
const sameRoute = (a, b) => a?.provider === b?.provider && a?.model === b?.model;
const inUltraMenu = target => Boolean(target?.closest?.('[role="menu"]')?.querySelector('[data-omd-ultra-option]'));
function Chevron({ back = false }) { return <Icon name="chevron" size={14} className={back ? 'omd-model-back' : undefined}/>; }
function Reset() { return <Icon name="refresh" size={16}/>; }

function NativeOptions({ id, renderSlot, controls }) {
  const [detail, openPane] = useState(null);
  const container = useRef(null), previousKey = useRef(null);
  useLayoutEffect(() => {
    const root = container.current;
    if (detail) {
      previousKey.current = detail.key;
      if (!root.contains(document.activeElement)) root.querySelector('button')?.focus();
    } else if (previousKey.current) {
      const opener = [...root.querySelectorAll('[data-model-menu-pane]')].find(row => row.dataset.modelMenuPane === previousKey.current);
      (opener ?? root)?.focus({ preventScroll: true });
    }
  }, [detail]);
  return <div ref={container} id={id} className="omd-native-model-options" role="group" tabIndex={-1}
    aria-label={detail?.title ?? '模型选项'} onKeyDown={event => {
      if (detail && event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault(); event.stopPropagation(); openPane(null);
      }
    }}>
    {detail ? <>
      <Button size="sm" variant="ghost" type="button" aria-label="返回模型选项" onClick={() => openPane(null)}><Chevron back/>{detail.title}</Button>
      {renderSlot('conversation.input.model.pane', controls, { entryKey: detail.key })}
    </> : renderSlot('conversation.input.model.options', { ...controls, openPane })}
  </div>;
}

function ModelPanel({ ctx, sessionId, locked, available, directory, load, select, renderSlot, hasOptions = false, rememberModel, beforeModelChoice, preferredUltraEffort, additive = false }) {
  const state = useStore(directory);
  const faces = useMemo(() => {
    const projections = ctx.sessions.binding(sessionId)?.session.projections;
    return { mode: projections?.faceOf('omdUltracode') ?? emptyStore, preset: projections?.faceOf('agentPreset') ?? emptyStore,
      team: projections?.faceOf('agentTeam') ?? emptyStore };
  }, [ctx, sessionId]);
  const projected = useStore(faces.mode), preset = useStore(faces.preset), teamEnabled = useStore(faces.team)?.enabled;
  const [mode, setMode] = useState(null), [error, setError] = useState(''), [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false), [pane, setPane] = useState('effort'), [query, setQuery] = useState('');
  const motion = usePresence(open, undefined, sessionId);
  const [draft, setDraft] = useState(null), [dragging, setDragging] = useState(false);
  const [submodeDraft, setSubmodeDraft] = useState(null);
  const [submodeOpen, setSubmodeOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const headingButton = useRef(null);
  const [position, setPosition] = useState({ visibility: 'hidden' });
  const trigger = useRef(null), panel = useRef(null), slider = useRef(null), search = useRef(null), modelButton = useRef(null);
  const live = useRef(true), ticket = useRef(0), writing = useRef(false), draggingRef = useRef(false), draftRef = useRef(null), commitTimer = useRef();
  const gestureRevision = useRef(null), focusAfterSave = useRef(null);
  const pendingSubmode = useRef(null);
  const id = useId();
  useEffect(() => { live.current = true; return () => { live.current = false; clearTimeout(commitTimer.current); }; }, []);
  const refresh = useCallback(async (preserveError = false) => {
    if (!available || writing.current) return;
    const revision = ++ticket.current;
    try { const next = await modeApi(sessionId); if (live.current && revision === ticket.current) { setMode(next); if (!preserveError) setError(''); } }
    catch (e) { if (live.current && revision === ticket.current) setError(current => preserveError && current ? current : e.message); }
  }, [sessionId, available]);
  useEffect(() => { void refresh(); }, [refresh, projected, preset, teamEnabled,
    state.current?.provider, state.current?.model, state.current?.reasoningEffort]);
  useEffect(() => ctx.modules?.entries.state.subscribe(() => { void refresh(); }), [ctx, refresh]);
  useEffect(() => { if (!available || locked) setOpen(false); }, [available, locked]);

  // The native directory owns both the selection and its availability. Mode
  // metadata can arrive later (or belong to the previous default/selection).
  const selected = state.current;
  const modeReady = Boolean(mode && selected && sameRoute(mode.selected, selected)
    && mode.selected.reasoningEffort === selected.reasoningEffort);
  const group = state.groups.find(item => item.id === selected?.provider);
  const model = group?.models.find(item => item.id === selected?.model);
  const choices = useMemo(() => [
    ...effortChoices(model).map(choice => /^ultra$/i.test(choice.label) ? { ...choice, label: `${choice.label} 推理` } : choice),
    ...modeReady && mode?.eligible ? [{ id: 'omd:ultra', label: 'Ultra', mode: 'ultra' }] : [],
  ], [model, modeReady, mode?.eligible]);
  const effective = selected?.reasoningEffort ?? model?.reasoning?.defaultEffort;
  const ultraEfforts = choices.filter(choice => !choice.mode && choice.id !== undefined);
  const activeMode = modeReady ? mode.mode : 'off';
  const submodes = ultraSubmodes.filter(item => (item.id !== 'workflow' || mode?.workflowAvailable !== false)
    && (item.id !== 'team' || mode?.teamAvailable === true));
  const submode = submodes.find(item => item.id === (submodeDraft ?? mode?.submode)) ?? ultraSubmodes[2];
  const selectedIndex = activeMode !== 'off' ? choices.findIndex(item => item.mode === activeMode) : choices.findIndex(item => !item.mode && item.id === effective);
  const value = draft ?? Math.max(0, selectedIndex), level = choices[value] ?? choices[0];
  const modelName = model?.name ?? selected?.model ?? '选择模型';
  const renderModelLabel = (providerGroup, catalogModel, placement) => {
    if (!providerGroup || !catalogModel) return modelName;
    const provider = providerGroup.provider ?? { id: providerGroup.id, name: providerGroup.name };
    return <span data-provider-id={provider.id} data-model-id={catalogModel.id}>{renderSlot && !additive
      ? renderSlot('conversation.input.model.label', { provider, model: catalogModel, placement,
        selected: sameRoute(selected, { provider: providerGroup.id, model: catalogModel.id }) }, { fallback: catalogModel.name })
      : catalogModel.name}</span>;
  };
  const label = selectedIndex < 0 && draft === null ? effective ?? '默认' : level?.label ?? '默认';
  const savedLabel = selectedIndex < 0 ? effective ?? '默认' : choices[selectedIndex]?.label ?? '默认';
  const busy = saving || state.pending !== null, sliderDisabled = busy || !modeReady || !model || choices.length < 2;
  useEffect(() => { if (open && state.status === 'ready' && state.routable === false) setPane('model'); }, [open, state.status, state.routable]);
  useEffect(() => { if (!open || pane !== 'effort' || level?.mode !== 'ultra') setSubmodeOpen(false); }, [open, pane, level?.mode]);

  useEffect(() => { setOptionsOpen(false); }, [open, pane, level?.mode]);

  const close = (focus = false) => { clearTimeout(commitTimer.current); gestureRevision.current = null; focusAfterSave.current = null; setSubmodeOpen(false); setOpen(false); setDraft(null); draftRef.current = null; setDragging(false); draggingRef.current = false; if (focus) trigger.current?.focus(); };
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = trigger.current?.getBoundingClientRect(), menu = panel.current;
      if (!rect || !menu) return;
      const margin = 10, width = menu.offsetWidth, height = menu.offsetHeight;
      setPosition({ left: Math.max(margin, Math.min(rect.right - width, innerWidth - width - margin)), top: Math.max(margin, Math.min(rect.top - height - 8, innerHeight - height - margin)) });
    };
    place(); const observer = new ResizeObserver(place); observer.observe(panel.current);
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
    const outside = event => { if (!trigger.current?.contains(event.target) && !panel.current?.contains(event.target) && !inUltraMenu(event.target)) close(); };
    document.addEventListener('pointerdown', outside);
    return () => { observer.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); document.removeEventListener('pointerdown', outside); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== trigger.current && !panel.current?.contains(active)) return;
    (pane === 'model' ? search.current : slider.current?.disabled ? modelButton.current : slider.current)?.focus();
  }, [open, pane]);
  useLayoutEffect(() => {
    const previous = focusAfterSave.current;
    if (!previous || busy) return;
    focusAfterSave.current = null;
    if (!open || document.activeElement !== panel.current) return;
    const target = previous.isConnected && !previous.disabled ? previous
      : pane === 'model' ? search.current : sliderDisabled ? modelButton.current : slider.current;
    target?.focus({ preventScroll: true });
  }, [busy, open, pane, sliderDisabled]);

  const save = async (route, nextMode, reasoningEffort, nextSubmode = nextMode === 'off' ? mode?.savedSubmode ?? submode.id
    : activeMode === 'ultra' ? submode.id : preferredUltraSubmode(submodes, submode.id), remember = false) => {
    if (!modeReady || writing.current || locked) return false;
    writing.current = true; ++ticket.current;
    // Native disabled controls lose focus. Keep Escape/Tab available while
    // saving, then restore only if the user has not moved to another control.
    draftRef.current = null;
    if (panel.current?.contains(document.activeElement)) {
      focusAfterSave.current = document.activeElement; panel.current.focus({ preventScroll: true });
    }
    setSaving(true); setError('');
    let reconciled = false;
    try {
      const waitedForRestore = await beforeModelChoice?.(sessionId);
      if (nextMode === 'ultra' && reasoningEffort === undefined && (activeMode !== 'ultra' || !sameRoute(route, selected))) {
        const nextModel = state.groups.find(group => group.id === route.provider)?.models.find(model => model.id === route.model);
        reasoningEffort = preferredUltraEffort?.(sessionId, route, nextModel);
      }
      let revision = waitedForRestore ? (await modeApi(sessionId)).revision : mode.revision;
      while (true) {
        reconciled = false;
        const next = await modeApi(sessionId, { ...route, reasoningEffort, mode: nextMode, submode: nextSubmode, expectedRevision: revision });
        if (live.current) setMode(next);
        // A successful receipt can arrive after a newer native choice. Confirm
        // its ownership before updating the preferences used by future chats.
        const confirmed = await modeApi(sessionId);
        reconciled = !(faces.mode.getSnapshot()?.revision > confirmed.revision);
        if (live.current && reconciled) setMode(confirmed);
        const current = reconciled && confirmed.revision === next.revision && sameRoute(confirmed.selected, next.selected)
          && confirmed.selected?.reasoningEffort === next.selected?.reasoningEffort && confirmed.mode === next.mode
          && confirmed.savedSubmode === next.savedSubmode;
        const queued = pendingSubmode.current; pendingSubmode.current = null;
        if (current && queued !== null && (confirmed.mode !== 'ultra' || queued !== confirmed.submode)) {
          // Include clicks queued during confirmation without replaying over
          // a newer native selection from another control.
          nextMode = 'ultra'; reasoningEffort = undefined; nextSubmode = queued; revision = confirmed.revision; remember = true;
          continue;
        }
        if (current) {
          rememberModel?.(sessionId, confirmed.selected, confirmed);
          if (confirmed.mode === 'ultra' && (remember || readUltraSubmode() === undefined)) rememberUltraSubmode(confirmed.savedSubmode ?? confirmed.submode);
        }
        return true;
      }
    } catch (e) { if (live.current) setError(e.message); return false; }
    finally {
      writing.current = false; pendingSubmode.current = null;
      if (live.current) {
        setSaving(false); setSubmodeDraft(null); setDraft(null); draftRef.current = null;
        // Projection refreshes were skipped during this write. Reconcile
        // once with the native state, including a conflict or a lost response,
        // while retaining the save error until the user retries.
        if (!reconciled) void refresh(true);
      }
    }
  };
  const chooseSubmode = next => {
    if (!submodes.some(item => item.id === next) || locked || !mode || !selected || state.pending !== null) return;
    setSubmodeOpen(false);
    clearTimeout(commitTimer.current); gestureRevision.current = null;
    draggingRef.current = false; setDragging(false);
    setSubmodeDraft(next);
    if (writing.current) { pendingSubmode.current = next; return; }
    void save({ provider: selected.provider, model: selected.model }, 'ultra', undefined, next, true);
  };
  const chooseUltraOption = next => {
    if (next === 'model-options') {
      setSubmodeOpen(false); setOptionsOpen(true); return;
    }
    if (!next.startsWith('effort:')) return chooseSubmode(next);
    const effort = next.slice('effort:'.length);
    if (busy || locked || !modeReady || !ultraEfforts.some(choice => choice.id === effort)) return;
    setSubmodeOpen(false);
    clearTimeout(commitTimer.current); gestureRevision.current = null;
    draggingRef.current = false; setDragging(false);
    void save({ provider: selected.provider, model: selected.model }, 'ultra', effort);
  };
  const commit = index => {
    clearTimeout(commitTimer.current);
    const revision = gestureRevision.current; gestureRevision.current = null;
    if (revision !== null && revision !== mode?.revision) {
      setDraft(null); draftRef.current = null; setError('模型设置已在另一处更新，请重新选择'); return;
    }
    const choice = choices[index];
    if (!choice || !selected || sliderDisabled) return;
    if (index === selectedIndex) { setDraft(null); draftRef.current = null; return; }
    void save({ provider: selected.provider, model: selected.model }, choice.mode ?? 'off', choice.mode ? undefined : choice.id);
  };
  const change = index => { gestureRevision.current ??= mode?.revision; draftRef.current = index; setDraft(index); };
  const chooseModel = async (provider, next) => {
    const effort = activeMode === 'ultra' ? undefined
      : sameRoute(selected, {provider, model:next.id}) ? selected.reasoningEffort : next.reasoning?.defaultEffort;
    if (busy || locked) return;
    if (!modeReady) {
      if (!select) return;
      try {
        const result = await select({ provider, model: next.id, reasoningEffort: effort });
        if (!live.current) return;
        if (result?.ok) { setPane('effort'); void refresh(); }
        else if (result) setError(result.error.message);
      } catch (failure) { if (live.current) setError(failure.message); }
      return;
    }
    const origin = document.activeElement;
    if (await save({provider,model:next.id}, activeMode, effort)
      && panel.current && (document.activeElement === panel.current || document.activeElement === origin)) setPane('effort');
  };
  const keyDown = event => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape' && submodeOpen) {
      event.preventDefault(); event.stopPropagation(); setSubmodeOpen(false);
      panel.current?.querySelector('.omd-ultra-mode-button')?.focus({preventScroll:true});
      return;
    }
    if (inUltraMenu(event.target)) return;
    if (event.key === 'Escape' && optionsOpen) {
      event.preventDefault(); event.stopPropagation(); setOptionsOpen(false);
      headingButton.current?.focus({ preventScroll: true }); return;
    }
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      if (pane === 'model') { setPane('effort'); queueMicrotask(() => modelButton.current?.focus()); } else close(true);
    } else if (event.key === 'Tab') {
      const focusable = [...panel.current.querySelectorAll('button:not([disabled]),input:not([disabled]):not([tabindex="-1"])')];
      if (event.shiftKey && (document.activeElement === panel.current || document.activeElement === focusable[0]) || !event.shiftKey && document.activeElement === focusable.at(-1)) { event.preventDefault(); close(true); }
    } else if (pane === 'model' && ['ArrowDown','ArrowUp'].includes(event.key)) {
      const items = [...panel.current.querySelectorAll('[role="option"]:not([disabled])')];
      if (!items.length) return;
      event.preventDefault(); const index = items.indexOf(document.activeElement), delta = event.key === 'ArrowDown' ? 1 : -1;
      items[(index + delta + items.length) % items.length]?.focus();
    }
  };
  if (!available) return null;
  return <>
    <Button size="sm" variant="ghost" ref={trigger} type="button" className="omd-model-trigger" data-mode={activeMode} disabled={locked} aria-label={`${additive ? 'OMD 模式与思考强度' : '模型与思考强度'}：${modelName} · ${savedLabel}${activeMode === 'ultra' ? ` · ${submode.label}` : ''}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => { if (open) close(); else { setPane(model && state.routable !== false ? 'effort' : 'model'); setQuery(''); setOpen(true); load(); void refresh(); } }}>
      <span>{additive && activeMode !== 'ultra' ? 'OMD' : renderModelLabel(group, model, 'trigger')}</span><span className="omd-model-caption">· {savedLabel}{activeMode === 'ultra' ? ` · ${submode.label}` : ''}</span><span aria-hidden="true">⌃</span>
    </Button>
    {motion.present && createPortal(<section ref={panel} id={id} className="omd-model-panel omd-motion-popup" data-motion-exit={motion.closing || undefined} inert={motion.closing ? '' : undefined} aria-hidden={motion.closing || undefined} data-pane={pane} style={position} role="dialog" aria-label="模型与思考强度" aria-busy={busy} tabIndex={-1} onKeyDown={keyDown}>
      {pane === 'effort' ? <>
        <header className="omd-effort-heading">
          <h2 key={label} className={level?.mode === 'ultra' ? 'omd-effort-ultra' : ''}>
            {level?.mode === 'ultra' ? <Menu open={submodeOpen} onClose={() => setSubmodeOpen(false)}
              portal side="top" align="center" autoFocus selectedIds={[submode.id, `effort:${effective}`]}
              items={[...submodes.map(item => ({id:item.id,disabled:busy || locked,
                label:<span className="omd-ultra-menu-option" data-omd-ultra-option={item.id}><strong>{item.label}</strong><small>{item.description}</small></span>})),
                { type:'separator', id:'effort:separator' }, { type:'label', id:'effort:title', text:'思考强度' },
                ...ultraEfforts.length ? ultraEfforts.map(choice => ({ id:`effort:${choice.id}`, disabled:busy || locked || !modeReady,
                  label:`${choice.label}（${choice.id}）` })) : [{ type:'label', id:'effort:default', text:'由模型提供方决定' }],
                ...(hasOptions ? [{ type:'separator', id:'options:separator' }, { id:'model-options', label:'更多模型选项' }] : [])]}
              onSelect={chooseUltraOption}
              anchor={<Button ref={headingButton} type="button" variant="ghost" size="sm" className="omd-ultra-mode-button"
                disabled={locked || !mode || !selected || state.pending !== null} aria-label={`Ultra 协作方式与思考强度：${submode.label} · ${effective ?? '默认'}`}
                aria-haspopup="menu" aria-expanded={submodeOpen} title={`当前：${submode.label} · ${effective ?? '默认'} · 点击选择协作方式与思考强度`}
                onClick={() => setSubmodeOpen(value => !value)}>Ultra<Icon name="down" size={12}/></Button>}/>
              : hasOptions ? <Button ref={headingButton} type="button" variant="ghost" size="sm" className="omd-effort-options-button"
                  aria-expanded={optionsOpen} aria-controls={id + '-options'} onClick={() => setOptionsOpen(value => !value)}>
                  {label}<Icon name="down" size={12}/>
                </Button> : label}
          </h2>
          <Button size="sm" variant="ghost" type="button" className="omd-model-reset" aria-label="恢复默认思考强度" title="恢复默认思考强度" disabled={busy || !model || !modeReady}
            onClick={() => void save({provider:selected.provider,model:selected.model}, 'off', model.reasoning?.defaultEffort)}><Reset/></Button>
          <Button size="sm" variant="ghost" ref={modelButton} type="button" className="omd-model-current" onClick={() => { setPane('model'); setQuery(''); }}><span>{renderModelLabel(group, model, 'menu')}</span><Chevron/></Button>
        </header>
        {hasOptions && optionsOpen && <NativeOptions id={id + '-options'} renderSlot={renderSlot}
          controls={{ locked: Boolean(locked || busy), dismiss: () => close(true), reportFailure: setError }}/>}
        <div className="omd-effort-control" data-effort-value={value} data-effort-max={choices.length - 1} data-ultra={level?.mode === 'ultra' || undefined} data-dragging={dragging || undefined} style={{'--effort-progress':`${choices.length > 1 ? value / (choices.length - 1) * 100 : 0}%`,'--effort-ratio':choices.length > 1 ? value / (choices.length - 1) : 0}}>
          <div className="omd-effort-track" aria-hidden="true"><div className="omd-effort-fill"><i className="omd-effort-glow"/>{particles.map((style,i) => <i key={i} className="omd-effort-particle" style={style}/>)}</div>
            <div className="omd-effort-ticks">{choices.map((_,i) => <i key={i} data-selected={i<=value||undefined} style={{left:`${choices.length > 1 ? i/(choices.length-1)*100 : 0}%`}}/>)}</div>
          </div><div className="omd-effort-thumb" aria-hidden="true"/>
          <input ref={slider} type="range" min="0" max={choices.length-1} step="1" value={value} disabled={sliderDisabled} aria-label="思考强度" aria-valuetext={label}
            onChange={event => { const index = Number(event.target.value); change(index); clearTimeout(commitTimer.current); if (!draggingRef.current) commitTimer.current = setTimeout(() => commit(index), 250); }}
            onPointerDown={event => { if (sliderDisabled) return; gestureRevision.current = mode.revision; draggingRef.current = true; setDragging(true); event.currentTarget.setPointerCapture(event.pointerId); }}
            onPointerUp={() => { draggingRef.current = false; setDragging(false); commit(draftRef.current ?? value); }}
            onPointerCancel={() => { gestureRevision.current = null; draggingRef.current = false; setDragging(false); setDraft(null); draftRef.current = null; }}
            onKeyUp={event => { if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(event.key)) commit(draftRef.current ?? value); }}
            onBlur={() => { if (!draggingRef.current && draftRef.current !== null) commit(draftRef.current); }}/>
        </div>
        <div className="omd-effort-notice" data-visible={mode?.pending || undefined} role="status">{mode?.pending ? '已保存，下一轮生效。' : ''}</div>
      </> : <>
        <div className="omd-model-search"><Button size="sm" variant="ghost" type="button" aria-label="返回思考强度" onClick={() => setPane('effort')}><Chevron back/></Button><Input ref={search} type="search" aria-label="搜索模型" placeholder="搜索模型" value={query} onChange={e=>setQuery(e.target.value)}/></div>
        {state.routable === false && <p className="omd-model-error">已保存的模型渠道 {selected?.provider} / {selected?.model} 当前不可选，请重新选择。草稿内容已保留。</p>}
        <div className="omd-model-options" role="listbox" aria-label="模型">
          {state.groups.map(group => { const models = group.models.filter(item => `${group.name} ${item.name} ${item.id}`.toLowerCase().includes(query.toLowerCase())); return !models.length ? null : <div role="group" aria-label={group.name} key={group.id}><div className="omd-model-provider">{group.name}</div>{models.map(item => <Button size="sm" variant="ghost" type="button" role="option" aria-selected={sameRoute(selected,{provider:group.id,model:item.id})} key={item.id} disabled={locked || busy || (!modeReady && !select)} onClick={() => void chooseModel(group.id,item)}><span>{renderModelLabel(group, item, 'option')}</span>{sameRoute(selected,{provider:group.id,model:item.id}) && <span aria-hidden="true">✓</span>}</Button>)}</div>; })}
          {state.status === 'loading' && <p className="omd-model-status">正在加载模型…</p>}
          {state.status !== 'loading' && !state.groups.some(group => group.models.some(item => `${group.name} ${item.name} ${item.id}`.toLowerCase().includes(query.toLowerCase()))) && <p className="omd-model-status">没有匹配的模型</p>}
        </div>
      </>}
      {(error || state.error || state.failures.length > 0) && <div className="omd-model-error" role="alert"><span>{error || state.error || state.failures.map(f=>`${f.name}：${f.message}`).join('；')}</span><Button size="sm" variant="ghost" type="button" disabled={busy} onClick={() => { load(); void refresh(); }}>重试</Button></div>}
    </section>, document.body)}
  </>;
}

export function applyModelPanel(ctx, { rememberModel, beforeModelChoice, preferredUltraEffort } = {}) {
  ctx.effect(() => { const style = document.createElement('style'); style.dataset.plugin = 'omd-model-panel'; style.textContent = css; document.head.append(style); return () => style.remove(); });
  const name = 'conversation.input.model';
  const listeners = new Set();
  let additive = false;
  const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
  ctx.slots.inject(name, () => {
    let stopped = false;
    const nativeEntries = new WeakSet();
    const isNative = entry => {
      const children = entry?.children, label = children?.[name + '.label'], options = children?.[name + '.options'];
      // Match required slots, not their total: DSH added a keyed detail pane in RC1.
      return entry?.component.name === 'ModelSelect' && entry.locale === 'model' && typeof entry.inject === 'function'
        && label?.kind === 'single' && label.scope === 'session' && label.inline === true
        && options?.kind === 'list' && options.scope === 'session';
    };
    // Keep the native entry identity: its renderSlot binding authorizes the
    // label and options children and cannot be transferred to a shadow registration.
    const dispose = decorateSlotComponent(ctx.slots, name, (_key, entry) => isNative(entry), original => {
      nativeEntries.add(original);
      return function Panel(props) {
        const main = useMainConversation(props);
        const hasOptions = useSyncExternalStore(fn => ctx.slots.subscribe(name + '.options', fn),
          () => ctx.slots.entriesOfSlot(name + '.options').length > 0);
        return main ? <ModelPanel key={props.sessionId} ctx={ctx} {...props} hasOptions={hasOptions} rememberModel={rememberModel} beforeModelChoice={beforeModelChoice} preferredUltraEffort={preferredUltraEffort}/> : null;
      };
    });
    const reconcile = () => {
      if (stopped || ctx.fiber?.uid === null) return;
      const winner = ctx.slots.entriesOfSlot(name)[0];
      const next = Boolean(winner && !nativeEntries.has(winner));
      if (next !== additive) { additive = next; for (const fn of listeners) fn(); }
    };
    const off = ctx.slots.subscribe(name, reconcile); reconcile();
    return () => { stopped = true; off(); dispose(); additive = false; for (const fn of listeners) fn(); };
  });
  ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
    name: 'conversation.input.right', id: 'omd-model-mode', order: 120,
    inject: sessionId => {
      const directory = ctx.get('modelDirectories')?.directoryFor(sessionId);
      const available = Boolean(directory) && ctx.sessions.subagentAddress(sessionId) === undefined;
      return { directory: directory?.store ?? emptyStore, available, select: selection => directory?.select(selection),
        load: () => { if (available) directory.load().catch(() => {}); } };
    },
  }, function ModeEntry(props) {
    const main = useMainConversation(props);
    const shown = useSyncExternalStore(subscribe, () => additive);
    const removed = props.useSession(s => s.removed) ?? false;
    return main && shown && props.available ? <ModelPanel key={props.sessionId} ctx={ctx} {...props} locked={removed} rememberModel={rememberModel} beforeModelChoice={beforeModelChoice} preferredUltraEffort={preferredUltraEffort} additive/> : null;
  }));
}
