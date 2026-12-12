import { cacheRatio, tokenAmount } from '../monitor-format.mjs';
import { Button as NativeButton } from '../native-controls.jsx';
import { decorateSlotComponent } from '../slot-decoration.mjs';
import React, { useEffect, useState } from 'react';
import { IconDatabaseOutlineRegular, IconGaugeOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { api, qs, usePoll, usePopover, Popover, Steps, Button, Icon, Dot, cx } from './ui.jsx';
import { k, ago } from './model.mjs';
import { pipelineSteps } from './context.jsx';
import { openConsole } from './nav.mjs';
import { useMainConversation } from '../main-conversation.mjs';
import { isOmdPreset } from '../../legacy-identity.mjs';

// Native ui-chat readings, so a replaced pill reads exactly like the original.
const exact = n => n == null ? '未返回' : Number(n).toLocaleString('en-US');
const tok = n => { const v = Math.max(0, n || 0), s = x => x >= 100 ? String(Math.round(x)) : String(Math.round(x * 10) / 10); return v < 1e3 ? String(v) : v < 1e6 ? `${s(v / 1e3)}K` : `${s(v / 1e6)}M`; };
const tps = v => { const c = Math.max(0, v); return c >= 10 ? String(Math.round(c)) : String(Math.round(c * 10) / 10); };
const secs = ms => { const s = ms / 1000; if (s < 60) return `${Math.round(s * 10) / 10}秒`; const w = Math.round(s); return `${Math.floor(w / 60)}分${w % 60}秒`; };
function useIsOmd(props) {
  const main = useMainConversation(props);
  const preset = props.useSessions(s => s.byId?.[props.sessionId]?.projectionValues?.agentPreset);
  return main && isOmdPreset(preset);
}
const Jump = ({ section, extra, children = '在控制台查看' }) => <NativeButton size="sm" variant="ghost" type="button" className="omc-pop-jump" onClick={() => openConsole(section, extra)}>{children}<Icon name="chevron" size={12}/></NativeButton>;

function Pill({ seat, stat, icon, label, aria, title, value, children, footer, tone, className }) {
  return <span ref={seat.rootRef} className={cx('omc-pill-anchor', className)} data-composer-stat={stat}>
    <NativeButton size="sm" variant="ghost" type="button" className={cx('omc-pill', tone && `omc-pill-${tone}`)} aria-haspopup="dialog" aria-expanded={seat.open} aria-label={aria}
      onClick={() => seat.setOpen(!seat.open)}>{icon}{label != null && <span className="omc-pill-label">{label}</span>}</NativeButton>
    <Popover seat={seat} title={title} value={value} icon={icon} footer={footer}>{children}</Popover>
  </span>;
}
const Sep = () => <span className="omc-pill-sep" aria-hidden="true">·</span>;

const speedOf = (stats,usage) => !(usage?.outputUnreported>0) && stats.decodeMs > 0 ? `${tps(stats.decodeTokens / (stats.decodeMs / 1000))} tok/s` : null;
const billed = usage => usage.knownInputTokens ?? 0;
const bucket = (usage,key,missing) => usage.calls>0&&usage[missing]===usage.calls?'未返回':`${usage[missing]?'≥':''}${exact(usage[key])}`;
const cacheOf = usage => { const ratio=cacheRatio(usage); return ratio==='—'?null:ratio.replace(/%$/,''); };

function ActivityRows({ stats, usage }) {
  const speed = speedOf(stats,usage);
  return <dl className="omc-kv">
    {stats.llmMs > 0 && <><dt>模型用时</dt><dd>{secs(stats.llmMs)}</dd></>}
    {stats.toolMs > 0 && <><dt>工具调用用时</dt><dd>{secs(stats.toolMs)}</dd></>}
    {stats.ttftSteps > 0 && <><dt>首 token 平均（TTFT）</dt><dd>{secs(stats.ttftMs / stats.ttftSteps)}</dd></>}
    {speed && <><dt>输出速度（TPS）</dt><dd>{speed}</dd></>}
  </dl>;
}
function UsageRows({ usage, sessionId, open }) {
  // OMD background usage is not part of the native session total: show it beside it.
  const { data } = usePoll(signal => api(`/monitor?${qs({ session: sessionId, range: 'session', period: 'all', view: 'usage', limit: 1 })}`, undefined, signal), `${sessionId}`, { enabled: open, interval: 10000 });
  const background = data ? Object.entries(data.metrics || {}).filter(([kind]) => !['main', 'subagent'].includes(kind)) : [];
  const bgTokens = background.reduce((n, [, m]) => n + (m.knownTotalTokens || 0), 0), bgCalls = background.reduce((n, [, m]) => n + (m.calls || 0), 0);
  const cache = cacheOf(usage);
  return <>
    <dl className="omc-kv">
      {cache && <><dt>缓存命中</dt><dd>{cache}%</dd></>}
      <dt>未缓存输入</dt><dd>{bucket(usage,'uncachedInputTokens','inputBucketUnreported')} tok</dd>
      <dt>缓存读取</dt><dd>{bucket(usage,'cacheReadTokens','cacheUnreported')} tok</dd>
      {usage.cacheWriteTokens !== 0 && <><dt>缓存写入</dt><dd>{bucket(usage,'cacheWriteTokens','cacheWriteUnreported')} tok</dd></>}
      <dt>输出</dt><dd>{bucket(usage,'outputTokens','outputUnreported')} tok</dd>
    </dl>
    {data && bgCalls > 0 && <div className="omc-pop-section"><span>OMD 后台（另计）</span><b>{tok(bgTokens)} tok · {bgCalls} 次</b></div>}
  </>;
}

// Native 0.3 reports four disjoint buckets. Keep richer OMD projections
// (including missing-field counters) intact rather than inventing totals.
function dockUsage(usage) {
  if (!usage || 'knownTotalTokens' in usage) return usage;
  const { uncachedInputTokens, cacheReadTokens, cacheWriteTokens, outputTokens } = usage;
  if (![uncachedInputTokens, cacheReadTokens, cacheWriteTokens, outputTokens].every(Number.isFinite)) return;
  const inputTotalTokens = uncachedInputTokens + cacheReadTokens + cacheWriteTokens;
  const totalTokens = inputTotalTokens + outputTokens;
  return { ...usage, inputTokens: uncachedInputTokens, inputTotalTokens, knownInputTokens: inputTotalTokens,
    totalTokens, knownTotalTokens: totalTokens };
}

function ActivityPill({ stats, usage }) {
  const seat = usePopover(), speed = speedOf(stats,usage), icon = <IconGaugeOutlineRegular/>;
  const counts = `${stats.turns} 轮 ${stats.steps} 步`;
  return <Pill seat={seat} stat="activity" icon={icon} aria={speed ? `${counts} · ${speed}` : counts} title="会话统计"
    label={<>{counts}{speed && <><Sep/>{speed}</>}</>} footer={<Jump section="calls" extra={{ kind: 'main' }}>主执行调用日志</Jump>}>
    <ActivityRows stats={stats} usage={usage}/>
  </Pill>;
}
function UsagePill({ usage, sessionId }) {
  const seat = usePopover(), icon = <IconDatabaseOutlineRegular/>, cache = cacheOf(usage);
  const cacheText = cache != null ? `缓存命中 ${cache}%` : null;
  const totalText = `${tokenAmount(usage,tok)} tok`;
  return <Pill seat={seat} stat="usage" icon={icon} aria={cacheText ? `${totalText} · ${cacheText}` : totalText} title="Token 用量" value={`${tokenAmount(usage,exact)} tok`}
    label={<>{totalText}{cacheText && <><Sep/>{cacheText}</>}</>} footer={<Jump section="overview">用量概览</Jump>}>
    <UsageRows usage={usage} sessionId={sessionId} open={seat.open}/>
  </Pill>;
}

function decorateStat({ component: Original, options: { id } }) {
  return function Stat(props) {
    const main = useMainConversation(props);
    const mode = props.usePerformanceUsage?.(value => value);
    const stats = props.useProjection?.('sessionStats');
    const usage = dockUsage(props.useProjection?.('tokenUsage'));
    if (!main || mode !== 'detailed') return <Original {...props}/>;
    if (id === 'activity' && stats?.steps > 0) return <ActivityPill stats={stats} usage={usage}/>;
    if (id === 'usage' && usage && (usage.calls > 0 || billed(usage) > 0 || usage.outputTokens > 0)) {
      return <UsagePill usage={usage} sessionId={props.sessionId}/>;
    }
    return <Original {...props}/>;
  };
}

/** OMD context pipeline: preparing pulse, replaceable segments and savings. */
export function ContextDockItem(props) {
  const isOmd = useIsOmd(props), seat = usePopover(), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const { data: c, refresh } = usePoll(signal => api(`/context?${qs({ session: props.sessionId, compact: true })}`, undefined, signal), props.sessionId, { enabled: isOmd, interval: seat.open ? 2500 : 5000 });
  useEffect(() => { if (!seat.open) setMsg(''); }, [seat.open]);
  if (!isOmd || !c) return null;
  const pending = c.estimate?.pending && !c.estimate.pending.error ? c.estimate.pending : null;
  const working = c.preparing || c.coordinating || c.adaptive?.running || c.manualOperation || c.transactionPending;
  const failed = Object.keys(c.failures || {}).length > 0;
  const last = c.lastReplacement, saved = last ? last.stats?.estimatedSavedTokens ?? (last.inputTokens - last.outputTokens) : 0;
  const bc = c.bc?.backend === 'bc';
  // Idle stays a quiet glyph; words appear only when there is something to act on.
  const label = c.manualOperation ? '压缩中' : working ? '整理中' : pending ? `可替换 −${k(pending.estimatedSavedTokens)}` : failed || c.bc?.error ? '整理异常' : bc ? 'BC' : null;
  const tone = pending ? 'green' : failed && !working ? 'red' : undefined;
  const apply = async () => {
    setBusy(true); setMsg('');
    try { const r = await api(`/compact?${qs({ session: props.sessionId })}`, {}); setMsg(r.queued ? '已排队，下一次请求边界应用' : r.changed ? '已应用' : '没有可应用的结果'); refresh(); }
    catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  return <Pill seat={seat} stat="omd-context" tone={tone} icon={working ? <Dot tone="blue" pulse/> : <Icon name="compress" size={14}/>}
    aria={label ? `OMD 上下文：${label}` : 'OMD 上下文整理'} title={bc ? 'BC 压缩与 OMD 档案' : c.compressionMode === 'adaptive' ? 'OMD 主动异步整理' : 'OMD 上下文整理'} label={label}
    footer={<Jump section="context"/>}>
    <Steps steps={pipelineSteps(c)}/>
    {pending && <div className="omc-pop-callout"><div><b>{pending.selectedRecords} 段可替换</b><span>{pending.currentMessages} 条消息 · 预计 −{k(pending.estimatedSavedTokens)}</span></div>
      <Button kind="primary" busy={busy} onClick={apply}>应用</Button></div>}
    <dl className="omc-kv">
      {bc && <><dt>BC 发送估算</dt><dd>{c.bc.status?.sentTokens == null ? '等待读数' : `≈${k(c.bc.status.sentTokens)} tokens`}</dd></>}
      <dt>未处理原文</dt><dd>{c.backlog?.events ?? 0} 条 · ≈{k(c.backlog?.estimatedTokens)}</dd>
      {c.autoCompact?.deferred && <><dt>自动压缩</dt><dd>等待输入预算；可调整预算或使用 /compact-f</dd></>}
      <dt>分段摘要</dt><dd>{c.recordCount ?? (c.records || []).filter(r => !r.mergedInto).length} 段</dd>
      {c.estimate?.compact && !c.estimate.compact.error && <><dt>/compact-p 预计</dt><dd>−{k(c.estimate.compact.estimatedSavedTokens)}</dd></>}
      {last && <><dt>上次替换</dt><dd>{ago(last.at)} · 省 ≈{k(saved)}</dd></>}
    </dl>
    {msg && <p className="omc-hint">{msg}</p>}
  </Pill>;
}

/** Keep a recent terminal receipt in the same place as the running job. */
export function DreamDockItem(props) {
  const isOmd = useIsOmd(props), seat = usePopover();
  const { data: live, refresh } = usePoll(signal => api(`/monitor/live?${qs({ session: props.sessionId })}`, undefined, signal), props.sessionId, { enabled: isOmd, interval: seat.open ? 3000 : 8000 });
  const data = live?.dream, job = data?.job;
  if (!isOmd || !job) return null;
  const status = { running: '整理中', queued: '排队', budget: '等额度', complete: '已完成', failed: '失败', paused: '已暂停' }[job.state] ?? job.state;
  const stop = async () => {
    if (!job) return;
    try { await api(`/dream/job?${qs({ session: props.sessionId })}`, { id: job.id, action: 'stop' }); }
    catch (error) { try { props.ctx?.conversation.input.for(props.ctx.sessions.scope(props.sessionId)).notify('error', '停止 Dream 失败：' + error.message); } catch {} }
    refresh();
  };
  const scope = { session: '会话', project: '项目', global: '全局' }[job?.scope] || '';
  return <Pill seat={seat} stat="omd-dream" icon={<Dot tone="pink" pulse={Boolean(data.activeJobs)}/>} aria={`Dream ${status}`}
    label={job.state === 'running' ? `Dream ${job.done || 0}/${job.total ?? '—'}` : `Dream ${status}`} title={`Dream ${scope}整理`} footer={<Jump section="memory"/>}>
    {job ? <dl className="omc-kv"><dt>状态</dt><dd>{status}</dd><dt>目标</dt><dd>{job.targetTitle || job.target}</dd><dt>进度</dt><dd>{job.done || 0}/{job.total ?? '—'} 个范围</dd>
      <dt>调用</dt><dd>{job.calls || 0} 次</dd><dt>今日额度</dt><dd>{k(data.usage?.used)} / {k(data.dailyTokens)}</dd></dl> : <p className="omc-hint">等待执行</p>}
    {job && ['running', 'queued', 'budget'].includes(job.state) && <Button icon="stop" onClick={stop}>停止</Button>}
  </Pill>;
}

// The live chat owner supplies the mode hook. Keep its registration and
// native fallback, including compact mode, missing projections and reloads.
export function applyDock(ctx) {
  const slot = 'conversation.composer.dock';
  ctx.slots.inject(slot, function* () {
    yield decorateSlotComponent(ctx.slots, slot, (_key, entry) => entry.locale === 'chat'
      && ['activity', 'usage'].includes(entry.options.id), decorateStat);
    yield ctx.slots.register({ name: 'conversation.composer.dock', id: 'omd-context', order: 20 }, ContextDockItem);
    yield ctx.slots.register({ name: 'conversation.composer.dock', id: 'omd-dream', order: 21 }, props => <DreamDockItem {...props} ctx={ctx}/>);
  });
}
