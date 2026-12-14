import { ReviewFeedback } from './review-feedback.mjs';
import { checkCadence, validTarget } from '../frequency.mjs';
import { reserveMaintenance } from '../host/maintenance.mjs';
import { forkParentOf } from '../host/session-fork.mjs';
import { replacementEstimate } from '../metering/estimate.mjs';
import { catalogPage } from './catalog.mjs';
import { sourceName } from '../message-source.mjs';
import { pipelineConfig } from '../config.mjs';
import { isDeepStrictEqual } from 'node:util';
export { contextConfig } from '../config.mjs';
import { randomUUID } from 'node:crypto';
import { preparationPlan } from './input-budget.mjs';
import { compactFull } from './full-compaction.mjs';
import { ContextStore } from './store.mjs';
import { createSurfaceIndex, hash, userRevision, userMessages, rawText, actualUser, eventTime, coordinatorInput, newRecord, activeRecords, liveSpan, validatePrepared, normalizeChoices, decodeResult, recordText, backlogView, recordSnapshot, preparationWorkload, resolveTraceSlot } from './core.mjs';
import { attachmentsOf, combineAssets, describeAsset, messageOf } from './materials.mjs';
import { createTransaction, applyTransaction } from './transactions.mjs';
import { repairShadows } from './shadow.mjs';
import { SUMMARY_PROMPT_VERSION, PREPARE_TOOL, COORDINATE_SYSTEM, COORDINATE_TOOL } from './prompts.mjs';
import { taskContextMeta, withoutRuntime } from '../task-context.mjs';
import { forkArchiveSnapshot } from './fork.mjs';
import { publishDreamMemory } from '../dream/publication.mjs';
import { isQuotaExceededError, QUOTA_EXCEEDED_CODE, ACCOUNT_QUOTA_EXCEEDED_CODE } from '@deepseek-ai/dsh-llm';
import { AdaptiveCompaction, adaptiveRouteKey } from './adaptive.mjs';
import { AutoCompaction } from './auto-compact.mjs';
import { CachedPreparation, decodeCachedPreparation } from './cached-preparation.mjs';

// Job kinds are fixed single words. Session IDs may themselves contain ':'.
const ownsJob = (key, id) => !id || (key.lastIndexOf(':') === id.length && key.startsWith(id));
const delegated = s => s.header?.origin === 'subagent' || Number(s.header?.delegationDepth) > 0;
const transientFailure = error => /(?:\b(?:408|429|5\d\d)\b|rate_limit|temporarily unavailable|provider unavailable|overloaded|timeout|timed out|超时|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|fetch failed|network error|socket hang up)/i.test(String(error?.message || error));
const legacyPreparationRejection = message => /^(?:用户决定摘要|预处理没有提交完整摘要与文档|详细文档的标题和正文必须完整|基础摘要超过目标长度两倍|后台未调用 prepare_segment)/.test(message || '')
  || /^(?:Unexpected|Expected|Unterminated|Bad|No number|Exponent part).*\bJSON\b/i.test(message || '')
  || /^".*" is not valid JSON$/s.test(message || '');
const legacyProviderFailure = message => /^(?:[^\s:]+\s+)?API error\s*\(\d{3}\):/i.test(message || '');
const quotaFailure = failure => [QUOTA_EXCEEDED_CODE, ACCOUNT_QUOTA_EXCEEDED_CODE].includes(failure.code) || isQuotaExceededError(failure.message || '');
const mainRecoverableProviderFailure = failure => quotaFailure(failure) || /(?:\b(?:401|403)\b|unauthori[sz]ed|invalid api key|余额不足)/i.test(failure.message || '');
const preparationEvent = event => actualUser(event) || (['assistant/message', 'tool/result'].includes(event.type) && !sourceName(event.data?.message?.source));
const iso = n => n == null ? '时间未记录' : new Date(n).toISOString();

export class ContextPipeline {
  constructor(hub, adapter) {
    this.hub = hub; this.adapter = adapter; this.activeCalls = 0; this.callWaiters = []; this.manualSessions = new Map(); this.store = new ContextStore(hub.store.dir);
    this.agents = new Map(); this.releasing = new Set(); this.jobs = new Map(); this.timers = new Map(); this.reviewTimers = new Map(); this.idleSince = new Map(); this.controllers = new Map(); this.closed = false;
    this.feedback = new ReviewFeedback();
    this.adaptive = new AdaptiveCompaction(this);
    this.autoCompact = new AutoCompaction(this);
    this.cachedPreparation = new CachedPreparation(this);
  }
  config() { return pipelineConfig(this.hub.config()); }
  contextTokens(session) {
    try { return this.adapter.measureContext?.(session)?.totalTokens ?? null; }
    catch { return null; } // A cold meter must not block ordinary scheduling.
  }
  cadence(session, state, cfg = this.config(), tokens) {
    if (this.hub.bc?.active(session) || delegated(session)) return cfg;
    return checkCadence(cfg, state, tokens === undefined ? this.contextTokens(session) : tokens, this.feedback.read(session, state));
  }
  setFrequency(session, targetK) {
    if (delegated(session)) throw Error('请在主会话中调整频率');
    if (targetK !== null && !validTarget(targetK)) throw Error('无效的上下文目标区间');
    this.store.update(this.store.state(session.id), { frequencyTargetK: targetK });
    return { targetK };
  }
  watchSettings(ctx) {
    let previous = this.config();
    ctx.on('app-boot/config-reload', () => {
      const next = this.config();
      if (isDeepStrictEqual(previous, next)) return;
      this.reconfigure();
      previous = next;
    });
  }
  mode(session) { return !this.hub.bc?.active(session) && this.store.peek(session.id)?.compressionMode === 'adaptive' ? 'adaptive' : 'pipeline'; }
  setMode(session, mode) {
    if (!['pipeline', 'adaptive'].includes(mode)) throw Error('压缩模式只能是 pipeline 或 adaptive');
    if (delegated(session)) throw Error('请在主会话中选择压缩模式');
    const s = this.state(session);
    if (s.transaction || this.manualSessions.has(session.id)) throw Error('当前压缩尚未完成，请完成后切换模式');
    if (this.mode(session) === mode) return this.view(session);
    if (s.manualQueue.length) throw Error('已有手动压缩操作排队，请等待结算后再切换模式');
    const preparedHandoff = mode === 'pipeline' && s.pending?.source === 'adaptive' && this.agents.has(session.id);
    this.store.update(s, { compressionMode: mode, compressionModeRevision: (s.compressionModeRevision || 0) + 1,
      adaptive: {}, pending: ['coordinator', 'adaptive'].includes(s.pending?.source) ? null : s.pending,
      ...(preparedHandoff ? { review: { ...s.review, needed: true } } : {}) });
    for (const kind of ['prepare', 'coordinate', 'adaptive']) this.controllers.get(session.id + ':' + kind)?.abort(Error('压缩模式已切换'));
    this.clearTimers(session.id);
    this.idleSince.delete(session.id); this.adaptive.drop(session.id);
    this.cachedPreparation.drop(session.id);
    if (preparedHandoff) {
      // A mode change cancels the old decision, not its validated archive.
      // Explicitly review that shared preparation once, respecting minGap.
      void this.coordinate(this.agents.get(session.id), true);
    }
    return this.view(session);
  }
  async call(agent, kind, request, signal, admit, options) {
    return this.withCallSlot(() => { admit?.();return this.hub.call(agent, kind, request, signal, options); }, signal);
  }
  async withCallSlot(run, signal, lowPriority = false) {
    signal?.throwIfAborted();
    if (this.closed) throw Error('上下文组件已关闭');
    if (this.activeCalls >= this.config().backgroundConcurrency) {
      await new Promise((resolve, reject) => {
        const cancel = reason => {
          const index = this.callWaiters.indexOf(item);
          if (index >= 0) this.callWaiters.splice(index, 1);
          signal?.removeEventListener('abort', abort);
          reject(reason);
        };
        const abort = () => cancel(signal.reason || Error('后台排队已取消'));
        const item = { lowPriority, cancel, grant: () => { signal?.removeEventListener('abort', abort); this.activeCalls++; resolve(); } };
        const firstBackground = this.callWaiters.findIndex(waiter => waiter.lowPriority);
        if (lowPriority || firstBackground < 0) this.callWaiters.push(item);
        else this.callWaiters.splice(firstBackground, 0, item);
        signal?.addEventListener('abort', abort, { once: true });
        if (signal?.aborted) abort();
      });
    } else this.activeCalls++;
    try { signal?.throwIfAborted(); if (this.closed) throw Error('上下文组件已关闭'); return await run(); }
    finally {
      this.activeCalls--;
      this.drainCalls();
    }
  }
  drainCalls() {
    if (this.closed || !this.callWaiters.length) return;
    const limit = this.config().backgroundConcurrency;
    while (this.callWaiters.length && this.activeCalls < limit) this.callWaiters.shift().grant();
  }

  state(session) {
    const scope = this.hub.scope(session);
    const binding = { scope: scope.mode === 'session' ? 'session' : 'project', project: scope.project, title: session.header?.title || session.id };
    const state = this.store.state(session.id, binding);
    const inherited = forkArchiveSnapshot(session, state, this.store, id => this.hub.store.peek?.(id)?.parentSession ?? this.hub.ctx.sessions?.get?.(id)?.header.parentSession, forkParentOf(session.header, this.hub.store));
    if (inherited) {
      this.store.write(this.store.path(state.id), { ...state, ...inherited });
      Object.assign(state, inherited);
    }
    const traceSlot = resolveTraceSlot(session, state.traceSlot);
    if (!state.transaction && traceSlot && traceSlot !== state.traceSlot) {
      state.traceSlot = traceSlot; this.store.save(state);
    }
    // Older counters measured uncovered backlog, not newly arrived events.
    // Rebase once; archives stay intact and the ordinary idle flush remains available.
    if (state.prepareCadenceVersion !== 1) {
      if (state.initialized) state.eventsSincePrepare = 0;
      state.prepareCadenceVersion = 1;
      this.store.save(state);
    }
    // Drop queued merges even when saved under the current summary policy.
    // Durable transactions still finish recovery; their writes may already exist.
    if (state.pending?.choices?.some(c => c.action === 'merge')) {
      state.pending = null; state.review.needed = true;
      this.store.notice(state, '中枢合并已关闭；待执行的合并方案已取消，原文与档案保留。');
      this.store.save(state);
    }
    if (state.summaryPromptVersion !== SUMMARY_PROMPT_VERSION) {
      state.summaryPromptVersion = SUMMARY_PROMPT_VERSION; this.store.save(state);
    }
    for (const kind of ['prepare', 'coordinate']) {
      const failure = state.failures[kind];
      if (failure && failure.validation === undefined && failure.providerFailure === undefined) {
        if (kind === 'prepare' && legacyPreparationRejection(failure.message)) {
          failure.validation = true;
          const events = session.snapshotEvents();
          failure.newEvents = Number.isFinite(failure.at) ? events.filter(event => preparationEvent(event) && eventTime(event) > failure.at).length : 0;
          failure.lastEventSeq = events.findLast(preparationEvent)?.seq ?? -1;
          this.store.save(state);
        } else if (legacyProviderFailure(failure.message) || quotaFailure(failure)) {
          failure.providerFailure = true; this.store.save(state);
        }
      }
    }
    // A blank session can still change its scope before any data has been read or prepared.
    if (!state.records.length && !state.transaction && !Object.keys(state.publications.catalog).length && state.publications.globalRevision === null && (state.binding.scope !== binding.scope || state.binding.project !== binding.project) && !userMessages(session).length) {
      state.binding = binding; this.store.save(state);
    }
    return state;
  }
  start(agent) {
    if (delegated(agent.session) || this.closed) return;
    this.releasing.delete(agent.session.id);
    this.agents.set(agent.session.id, agent); const s = this.state(agent.session);
    if (!s.initialized) {
      const covered = new Set(s.records.flatMap(r => r.sourceSeqs));
      s.eventsSincePrepare = agent.session.surface.nodes.filter(seq => { const e = agent.session.eventAt(seq); return !covered.has(seq) && (actualUser(e) || (['assistant/message', 'tool/result'].includes(e.type) && !sourceName(e.data?.message?.source))); }).length;
      s.initialized = true; this.store.save(s);
    }
    if (this.mode(agent.session) === 'adaptive') { void this.adaptive.check(agent); return; }
    void this.prepare(agent, false); this.arm(agent);
    if (s.failures.prepare?.mainSuccess) void this.resumeMainSuccess(agent, 'prepare');
    else if (s.prepareRetryAt > Date.now()) this.arm(agent, s.prepareRetryAt - Date.now(), 'prepare');
    if (s.failures.coordinate?.mainSuccess) void this.resumeMainSuccess(agent, 'coordinate');
  }
  observe(session, event) {
    if (delegated(session) || this.closed) return;
    if (['user/message', 'assistant/message', 'tool/result', 'compaction/end'].includes(event.type)) {
      const active = this.agents.get(session.id);
      if (active) this.autoCompact.kick(active);
    }
    if (!this.config().contextEnabled) return;
    if (!actualUser(event) && (!['assistant/message', 'tool/result'].includes(event.type) || sourceName(event.data?.message?.source))) return;
    const agent = this.agents.get(session.id);
    if (!agent) return;
    const s = this.state(session);
    s.eventsSincePrepare = (s.eventsSincePrepare || 0) + 1;
    if (s.failures.prepare?.validation && s.failures.prepare.count > this.config().backgroundMaxRetries
      && event.seq > (s.failures.prepare.lastEventSeq ?? -1)) {
      s.failures.prepare.newEvents = (s.failures.prepare.newEvents || 0) + 1;
      s.failures.prepare.lastEventSeq = event.seq;
    }
    this.store.touch(s); this.arm(agent);
    if (this.mode(session) === 'adaptive') { void this.adaptive.check(agent); return; }
    // Keep production of fixed-size source windows independent of review
    // cadence: slowing both would accumulate unprocessed history.
    if (!s.records.length || s.eventsSincePrepare >= this.config().digestEvery) void this.prepare(agent, false);
  }
  arm(agent, delay = this.config().flushIdleMs, kind = 'idle', since = Date.now(), options = {}) {
    const id = agent.session.id, key = id + ':' + kind;
    const previous = kind === 'coordinate' ? this.reviewTimers.get(key) : null;
    const forceReview = (options.force ?? true) || Boolean(previous?.force);
    if (previous) delay = Math.min(delay, Math.max(1, previous.dueAt - Date.now()));
    clearTimeout(this.timers.get(key)); this.timers.delete(key);
    this.reviewTimers.delete(key);
    if (kind === 'idle') this.idleSince.delete(id);
    if (!delay || this.closed || !this.agents.has(id) || this.manualSessions.has(id)) return;
    // Only pending work in a genuinely idle session gets an idle deadline.
    // Model/tool execution and explicit failure retries are independent of it.
    if (kind === 'idle') {
      if (this.mode(agent.session) === 'adaptive') return;
      if (!this.config().contextEnabled || !this.config().idlePreprocessEnabled || agent.status !== 'idle') return;
      const s = this.state(agent.session);
      if (!(s.eventsSincePrepare > 0 || s.review.newRecords > 0)) return;
      this.idleSince.set(id, since);
    }
    const timer = setTimeout(() => {
      this.timers.delete(key); this.reviewTimers.delete(key);
      if (kind === 'idle') this.idleSince.delete(id);
      const work = ['prepare', 'coordinate'].includes(kind) && this.state(agent.session).failures[kind]?.mainSuccess ? this.resumeMainSuccess(agent, kind)
        : kind === 'coordinate' ? this.coordinate(agent, forceReview, { retry: true })
        : kind === 'prepare' ? this.prepare(agent, Boolean(this.state(agent.session).failures.prepare?.forced), { retry: true }) : this.flushIdle(agent);
      void work.catch(e => this.reportError(agent, kind, e));
    }, kind === 'idle' ? Math.max(1, since + delay - Date.now()) : delay);
    timer.unref?.(); this.timers.set(key, timer);
    if (kind === 'coordinate') this.reviewTimers.set(key, { force: forceReview, dueAt: Date.now() + delay });
  }
  async flushIdle(agent) {
    if (this.mode(agent.session) === 'adaptive') return;
    if (this.closed || !this.agents.has(agent.session.id) || agent.status !== 'idle' || !this.config().contextEnabled || !this.config().idlePreprocessEnabled) return;
    const s = this.state(agent.session);
    // Reviewing a prepared record must not drain unrelated historical backlog.
    if (s.eventsSincePrepare > 0) await this.prepare(agent, false, { retry: true });
    if (!this.closed && this.agents.get(agent.session.id) === agent && agent.status === 'idle'
      && this.config().idlePreprocessEnabled && (s.review.newRecords > 0 || s.review.needed)) await this.coordinate(agent, true, { retry: true });
  }
  followsMain(kind) {
    if (kind === 'prepare' && this.config().memoryCacheEnabled) return true;
    const cfg = this.config(), route = cfg.backgroundMode === 'unified' ? cfg.unifiedBackground : cfg[kind === 'coordinate' ? 'surgeon' : 'background'];
    return !route?.provider && !route?.model;
  }
  waitsForMain(s, kind) {
    const failure = s.failures[kind];
    return Boolean(failure && failure.count > this.config().backgroundMaxRetries && this.followsMain(kind)
      && (failure.providerFailure && mainRecoverableProviderFailure(failure)
        || (failure.recoverable ?? transientFailure(failure.message))));
  }
  mainSucceeded(session, route, usage) {
    const agent = this.agents.get(session.id);
    if (agent && !this.closed && !delegated(session) && this.cachedPreparation.confirm(session, route)) {
      if (this.config().autoCompactEnabled) this.autoCompact.kick(agent);
    }
    if (!agent || this.closed || delegated(session) || !this.config().contextEnabled) return;
    const s = this.state(session);
    const sample = !this.hub.bc?.active(session) && this.feedback.observe(session, s, route, usage, Date.now(),
      () => this.contextTokens(session));
    if (this.mode(session) === 'adaptive') { this.adaptive.confirm(agent, route); return; }
    if (this.manualSessions.has(session.id)) return;
    // A burst may make already prepared material worth reviewing before the
    // next segment. Never queue extra work behind an active job or a decision.
    if (sample && sample.growth > sample.reviewed && s.review.newRecords > 0 && !s.pending
        && !s.transaction && !s.manualQueue.length && !s.failures.coordinate
        && !this.jobs.has(session.id + ':prepare') && !this.jobs.has(session.id + ':coordinate')
        && !this.reviewTimers.get(session.id + ':coordinate')?.force) {
      const cfg = this.config();
      if (s.review.newRecords >= checkCadence(cfg, s, sample.input, this.feedback.read(session, s)).coordinatorEvery)
        this.arm(agent, 1, 'coordinate', Date.now(), { force: false });
    }
    for (const kind of ['prepare', 'coordinate']) {
      const key = session.id + ':' + kind;
      if (!this.waitsForMain(s, kind) || this.jobs.has(key)) continue;
      const current = this.hub.route(agent, kind);
      if (!route?.provider || !route.model || current.provider !== route.provider || current.model !== route.model) continue;
      const failure = s.failures[kind], previous = failure.mainSuccess;
      if (!previous || previous.provider !== route.provider || previous.model !== route.model) {
        failure.mainSuccess = { provider: route.provider, model: route.model, at: Date.now() }; this.store.save(s);
      }
      void this.resumeMainSuccess(agent, kind);
    }
  }
  async resumeMainSuccess(agent, kind) {
    const id = agent.session.id, key = id + ':' + kind;
    if (this.closed || this.agents.get(id) !== agent || delegated(agent.session)) return;
    const s = this.state(agent.session), failure = s.failures[kind], success = failure?.mainSuccess;
    if (!success) return;
    const current = this.hub.route?.(agent, kind);
    if (!this.config().contextEnabled || this.manualSessions.has(id) || s.manualQueue.length || !this.waitsForMain(s, kind)
      || current?.provider !== success.provider || current?.model !== success.model) {
      delete failure.mainSuccess; this.store.save(s); return;
    }
    if (this.jobs.has(key)) return;
    if (kind === 'prepare' && Date.now() < (s.prepareRetryAt || 0)) {
      this.arm(agent, s.prepareRetryAt - Date.now(), 'prepare'); return;
    }
    clearTimeout(this.timers.get(key)); this.timers.delete(key); this.reviewTimers.delete(key);
    if (kind === 'coordinate') s.review.needed = true;
    this.store.save(s);
    await this[kind](agent, kind !== 'prepare' || Boolean(failure.forced), { retry: true, mainSuccess: success });
  }
  admitMainSuccess(agent, kind, success, controller) {
    if (!success) return;
    const s = this.state(agent.session), failure = s.failures[kind], current = this.hub.route?.(agent, kind);
    const valid = !this.closed && this.agents.get(agent.session.id) === agent && !delegated(agent.session)
      && this.config().contextEnabled && !this.manualSessions.has(agent.session.id) && !s.manualQueue.length
      && failure?.mainSuccess === success && this.waitsForMain(s, kind)
      && current?.provider === success.provider && current?.model === success.model;
    if (failure?.mainSuccess === success) {
      delete failure.mainSuccess;
      // Admission owns the one probe. Queued or cancelled work cannot change
      // the exhausted counter or authorize a call on a new background route.
      if (valid) failure.count = this.config().backgroundMaxRetries;
      this.store.save(s);
    }
    if (!valid) { controller.abort(Error('后台恢复条件已改变'));controller.signal.throwIfAborted(); }
  }
  reportError(agent, kind, error, providerFailure = false, validationFailure = false) {
    const s = this.state(agent.session);
    s.failures[kind] = { count: (s.failures[kind]?.count || 0) + 1, at: Date.now(), message: error.message,
      recoverable: providerFailure && transientFailure(error), providerFailure,
      ...(['prepare','autoCompact'].includes(kind) && (error.details?.reason === 'tool-call' || s.failures[kind]?.boundedPreparation)
        ? { boundedPreparation: true } : {}),
      ...(typeof error.code === 'string' ? { code: error.code } : {}),
      ...(validationFailure && error.code === 'PREPARE_VALIDATION' ? {details:error.details} : {}),
      ...(validationFailure ? { validation: true, newEvents: 0, lastEventSeq: agent.session.snapshotEvents().findLast(preparationEvent)?.seq ?? -1 } : {}) };
    this.store.notice(s, `${kind}：${error.message}`);
    this.hub.action(agent.session, `context${kind}Errors`, 1);
    this.hub.event?.(agent.session, { kind, status: 'error', title: { prepare: '预处理失败', coordinate: '中枢判断失败' }[kind] || '失败', detail: error.message,
      data: { count: s.failures[kind].count, recoverable: s.failures[kind].recoverable, code: s.failures[kind].code, ...(s.failures[kind].details ? {details:s.failures[kind].details} : {}) } });
    this.hub.ctx.logger?.warn?.(`上下文${kind}：${error.message}`);
  }
  resumeBackend(agent) {
    const { session } = agent;
    if (!this.state(session).pendingBackend) return;
    setImmediate(() => {
      if (this.closed || this.agents.get(session.id) !== agent || agent.status !== 'idle' || !this.state(session).pendingBackend) return;
      const apply = signal => this.hub.bc.applyChoice(session, signal);
      Promise.resolve().then(() => agent.runMaintenance ? agent.runMaintenance(apply) : apply())
        .catch(error => this.hub.ctx.logger?.warn?.(error.message));
    });
  }
  async prepare(agent, force = false, { retry = false, mainSuccess, handoff = false } = {}) {
    if (this.mode(agent.session) === 'adaptive') return this.adaptive.check(agent, { force });
    if (this.closed || delegated(agent.session) || this.manualSessions.has(agent.session.id) || (!handoff && !this.config().contextEnabled)) return;
    const session = agent.session, key = session.id + ':prepare';
    if (this.jobs.has(key)) return this.jobs.get(key);
    const s = this.state(session);
    const recovering = Boolean(s.failures.prepare);
    let rejection = s.failures.prepare;
    if (force && !retry) { delete s.failures.prepare; delete s.prepareRetryAt; }
    if (Date.now() < (s.prepareRetryAt || 0)) {
      if (s.failures.prepare?.validation && s.failures.prepare.count > this.config().backgroundMaxRetries
        && (s.failures.prepare.newEvents || 0) >= this.config().digestEvery)
        this.arm(agent, s.prepareRetryAt - Date.now(), 'prepare');
      return;
    }
    if (!mainSuccess && (s.failures.prepare?.count || 0) > this.config().backgroundMaxRetries) {
      if (!s.failures.prepare.validation || (s.failures.prepare.newEvents || 0) < this.config().digestEvery) return;
      // A rejected reply exhausts the short burst, not the whole conversation.
      // Genuine new work at the normal cadence grants one probe; another bad
      // reply returns to the exhausted state without starting a new burst.
      s.failures.prepare.count = this.config().backgroundMaxRetries;
      s.failures.prepare.newEvents = 0; this.store.save(s);
    }
    if (s.records.length && !force && !recovering && (s.eventsSincePrepare || 0) < this.config().digestEvery) return;
    clearTimeout(this.timers.get(key)); this.timers.delete(key);
    const controller = new AbortController(); this.controllers.set(key, controller);
    let providerFailure = false, validationFailure = false;
    const job = (async () => {
      let completed = 0, seenEvents = s.eventsSincePrepare || 0;
      // Only recovery from a recorded failure receives a catch-up batch.
      const batchLimit = recovering ? this.config().prepareBatchWindows : 1;
      do {
        const cfg = this.config(), minimumEvents = !force && !handoff && !s.records.length ? cfg.digestWindow : 0;
        const plan = preparationPlan(this, agent, s, cfg, { minimumEvents, rejection });
        const events = plan?.events;
        const workload = preparationWorkload(session, s, events || []);
        if (workload.events < minimumEvents || events && workload.estimatedTokens < cfg.prepareContinueTokens) {
          s.prepareDeferred = { ...workload, minimumEvents, inputBudget: cfg.prepareInputTokens, reason: workload.events < minimumEvents
            ? events?.inputLimited ? 'first-window-budget' : 'first-window' : 'below-minimum', at: Date.now() };
          s.prepareBacklog = backlogView(session, s, cfg); this.store.touch(s); break;
        }
        delete s.prepareDeferred;
        if (!events) { this.store.touch(s); break; }
        const { inputs, request } = plan;
        const cached = cfg.memoryCacheEnabled ? this.cachedPreparation.build(agent, events, inputs, { bounded: rejection?.boundedPreparation }) : null;
        // A reusable prefix is optional; cold or over-budget sessions use the same bounded segment.
        const admit = () => this.admitMainSuccess(agent, 'prepare', mainSuccess, controller);
        const execute = () => {
          if (cached) return this.cachedPreparation.call(agent, cached, controller, controller.signal, admit);
          return this.call(agent, 'prepare', request, controller.signal, admit);
        };
        const result = await execute().catch(error => { providerFailure = true; throw error; });
        mainSuccess = undefined;
        controller.signal.throwIfAborted();
        let prepared;
        try {
          prepared = validatePrepared(cached ? decodeCachedPreparation(result) : decodeResult(result, PREPARE_TOOL.name), inputs.decision_sources);
          if (prepared.summary.length > cfg.summaryTargetChars * 2) throw Object.assign(Error(`基础摘要长度 ${prepared.summary.length} 超过上限 ${cfg.summaryTargetChars * 2}；原文保留，重试时请缩短摘要而非截断`),
            {code:'PREPARE_VALIDATION',details:{field:'summary',reason:'too-long',actual:prepared.summary.length,limit:cfg.summaryTargetChars * 2}});
        } catch (error) { validationFailure = true; throw error; }
        const record = newRecord(session, events, prepared, s.binding, { state: s });
        record.summaryFormatVersion = 2; record.summaryPromptVersion = SUMMARY_PROMPT_VERSION;
        rejection = undefined;
        // A write-ahead replacement owns the session records until its disk flush completes.
        if (s.transaction) { this.store.notice(s, '预处理完成时替换事务尚未提交，原文保留并等待下一批'); break; }
        // Other maintenance may have replaced this source while the model ran.
        if (!liveSpan(session, record)) { this.store.notice(s, '预处理完成时原区间已变化，未发布过期记录'); break; }
        if (record.parents.length) {
          const parents = new Set(record.parents);
          for (const parent of s.records) if (parents.has(parent.id)) parent.mergedInto = record.id;
          s.pending = null;
        }
        s.records.push(record); s.review.newRecords++; s.review.needed = true;
        s.review.rejectedPlans = []; s.review.replanAttempts = 0;
        delete s.failures.coordinate;
        s.eventsSincePrepare = Math.max(0, (s.eventsSincePrepare || 0) - seenEvents);
        seenEvents = 0; completed++;
        s.prepareBacklog = backlogView(session, s, cfg);
        delete s.failures.prepare; delete s.prepareRetryAt;
        clearTimeout(this.timers.get(session.id + ':prepare')); this.timers.delete(session.id + ':prepare');
        this.store.save(s);
        this.hub.action(session, 'preparedSegments', 1);
        this.hub.event?.(session, { kind: 'prepare', status: 'success', title: '预处理产出摘要', detail: record.summary?.slice(0, 300),
          count: events.length, data: { recordId: record.id, documents: record.documents?.length || 0, assets: record.assets?.length || 0, merged: record.parents.length } });
        void this.coordinate(agent, false);
        if (completed >= batchLimit || !s.prepareBacklog.events) break;
      } while (!this.closed && !controller.signal.aborted);
    })().catch(e => {
      if (!controller.signal.aborted && e.code === 'INPUT_BUDGET_EXCEEDED') {
        s.prepareDeferred = { reason:'input-budget',inputBudget:this.config().prepareInputTokens,events:0,estimatedTokens:0,at:Date.now(),message:e.message,force };
        this.store.save(s); return;
      }
      if (!controller.signal.aborted) {
        this.reportError(agent, 'prepare', e, providerFailure, validationFailure);
        s.failures.prepare.forced = force;
        const delay = Math.min(60000, 1000 * 2 ** Math.min(6, s.failures.prepare?.count || 1));
        s.prepareRetryAt = Date.now() + delay; this.store.save(s);
        if (s.failures.prepare.count <= this.config().backgroundMaxRetries) this.arm(agent, delay, 'prepare');
        else this.store.notice(s, this.waitsForMain(s, 'prepare') ? '预处理短重试已用尽，等待主会话请求成功后自动恢复；原文保留，也可手动重新准备。'
          : validationFailure ? `${e.code === 'PREPARE_VALIDATION' ? e.message : '预处理回复校验未通过'}。原文保留，新增事件达到正常间隔后自动重试，也可手动重新准备。`
            : '预处理已达到自动重试上限；原文保留，可手动重新准备。');
      }
    }).finally(() => { this.jobs.delete(key); this.controllers.delete(key); });
    this.jobs.set(key, job); return job;
  }
  discardCoordinator(session, state, reason, ids = []) {
    state.review.lastDiscard = { at: Date.now(), reason, ids };
    state.review.discarded = (state.review.discarded || 0) + 1;
    // Obsolete work is not a provider failure or a rejected plan.
    this.store.save(state);
    this.hub.action(session, 'contextDecisionsDiscarded', 1);
  }
  async coordinate(agent, force = false, { retry = false, mainSuccess } = {}) {
    if (this.hub.bc?.active(agent.session)) return;
    if (this.mode(agent.session) === 'adaptive') return;
    if (this.closed || delegated(agent.session) || this.manualSessions.has(agent.session.id) || !this.config().contextEnabled) return;
    // Review a completed preparation batch once instead of reviewing
    // intermediate records after each window.
    const preparing = this.jobs.get(agent.session.id + ':prepare');
    if (preparing) {
      await preparing;
      if (this.agents.get(agent.session.id) !== agent) return;
      return this.coordinate(agent, force, { retry, mainSuccess });
    }
    const session = agent.session, key = session.id + ':coordinate', s = this.state(session), cfg = force ? this.config() : this.cadence(session, s);
    // Successful preparation can retire the old coordinator failure while its
    // recovery waiter is suspended. Continue only the newly due normal review;
    // an obsolete recovery token must not occupy and cancel that work.
    if (mainSuccess && s.failures.coordinate?.mainSuccess !== mainSuccess) {
      if (s.failures.coordinate) return;
      mainSuccess = undefined;force = false;retry = false;
    }
    // Joining an existing call is not another request for a review.
    if (this.jobs.has(key)) return this.jobs.get(key);
    if (force && !retry) { delete s.failures.coordinate; s.review.rejectedPlans = []; s.review.replanAttempts = 0; s.review.needed = true; }
    if (!mainSuccess && (s.failures.coordinate?.count || 0) > cfg.backgroundMaxRetries) return;
    if (s.transaction || (!force && s.review.newRecords < cfg.coordinatorEvery)) return;
    const elapsed = Date.now() - s.review.lastAt;
    if (elapsed < cfg.coordinatorMinGapMs) { this.arm(agent, cfg.coordinatorMinGapMs - elapsed, 'coordinate', Date.now(), { force }); return; }
    const input = coordinatorInput(session, s, { ...cfg, pressureRatio: this.adapter.pressure?.(session) ?? null });
    if (!input.records.length) return;
    const keyHash = hash(input);
    if (keyHash === s.review.lastKey && !s.review.needed) return;
    const finishReview = this.feedback.begin(session);
    const seenRevision = userRevision(session), seenNewRecords = s.review.newRecords, seenPendingId = s.pending?.id;
    const seenInputIds = new Set(input.records.map(r => r.id));
    const seenIndex = createSurfaceIndex(session);
    const seenRecords = new Map(s.records.filter(r => seenInputIds.has(r.id)).map(r => [r.id, recordSnapshot(session, r, seenIndex)]));
    clearTimeout(this.timers.get(key)); this.timers.delete(key); this.reviewTimers.delete(key);
    let stale = false, retryFailure = false, providerFailure = false;
    const controller = new AbortController(); this.controllers.set(key, controller);
    const job = (async () => {
      const result = await this.call(agent, 'coordinate', { system: COORDINATE_SYSTEM,
        messages: [this.adapter.message(JSON.stringify(input), 'coordinate-input')], tools: [COORDINATE_TOOL],
        ...(cfg.surgeonMaxTokens > 0 ? { maxTokens: cfg.surgeonMaxTokens } : {}) }, controller.signal,
      () => {
        this.admitMainSuccess(agent, 'coordinate', mainSuccess, controller);
        s.review.lastAt = Date.now();s.review.needed = false;this.store.save(s);
      }).catch(error => { providerFailure = true; throw error; });
      controller.signal.throwIfAborted();
      const currentIndex = createSurfaceIndex(session);
      const currentRecords = new Map(s.records.map(record => [record.id, record]));
      const changedIds = [...seenRecords].filter(([id, signature]) => signature !== recordSnapshot(session, currentRecords.get(id), currentIndex)).map(([id]) => id);
      const newerPending = s.pending && s.pending.id !== seenPendingId;
      const changedRequest = seenRevision !== userRevision(session);
      if (s.transaction || changedIds.length || newerPending || changedRequest) {
        stale = true; s.review.needed = s.review.newRecords > 0;
        this.discardCoordinator(session, s, s.transaction ? 'transaction-in-progress' : changedIds.length ? 'records-changed' : newerPending ? 'newer-plan' : 'user-request-changed', changedIds);
        return; // Preserve any newer pending plan. Never retry obsolete input.
      }
      const choices = normalizeChoices(decodeResult(result, COORDINATE_TOOL.name), s, session, seenInputIds);
      finishReview?.(!choices.some(c => c.action !== 'keep'), result.usage);
      const signature = hash(choices.map(({ observed, ...c }) => c));
      if (s.review.rejectedPlans?.includes(signature)) {
        s.review.lastKey = keyHash; s.review.newRecords = Math.max(0, s.review.newRecords - seenNewRecords);
        s.review.needed = s.review.newRecords > 0;
        this.store.notice(s, '相同替换方案已被拒绝，不再重复执行'); return;
      }
      s.pending = { id: randomUUID(), createdAt: Date.now(), userRevision: seenRevision, choices, source: 'coordinator', summaryPromptVersion: SUMMARY_PROMPT_VERSION };
      s.review.lastKey = keyHash; s.review.newRecords = Math.max(0, s.review.newRecords - seenNewRecords);
      s.review.lastInput = input; s.review.lastChoices = choices;
      delete s.failures.coordinate; this.store.save(s);
      this.hub.action(session, 'contextDecisions', 1);
      const tally = choices.reduce((m, c) => (m[c.action] = (m[c.action] || 0) + c.ids.length, m), {});
      this.hub.event?.(session, { kind: 'coordinate', status: 'success', title: '中枢决定替换方案',
        detail: Object.entries(tally).map(([k, n]) => `${{ keep: '保留', detail: '详细', brief: '简略' }[k] || k} ${n}`).join(' · '),
        count: choices.reduce((n, c) => n + (c.action === 'keep' ? 0 : c.ids.length), 0), data: { tally, planId: s.pending.id } });
    })().catch(e => {
      if (!controller.signal.aborted) {
        this.reportError(agent, 'coordinate', e, providerFailure);
        retryFailure = s.failures.coordinate.count <= cfg.backgroundMaxRetries;
        s.review.needed = retryFailure; this.store.save(s);
      }
    }).finally(() => {
      this.jobs.delete(key); this.controllers.delete(key);
      if (this.closed || controller.signal.aborted) return;
      const next = this.cadence(session, s);
      const normalDue = s.review.newRecords >= next.coordinatorEvery;
      // Staleness alone is not a trigger. Check real work at the usual cadence.
      if (retryFailure || (normalDue && (!stale || !s.pending))) {
        this.arm(agent, Math.max(1000, next.coordinatorMinGapMs), 'coordinate', Date.now(),
          { force: retryFailure });
      }
    });
    this.jobs.set(key, job); return job;
  }
  async applyReady(agent, { manual = false, ids, mode = 'detail', ignoreCooldown = false, sourceCommandId, source, retainTrace = true, route, manualRequestKey } = {}) {
    const session = agent.session, s = this.state(session), cfg = this.config();
    if (manual && this.manualSessions.get(session.id) === 'auto-compact' && source !== 'auto-compact') throw Error('本会话正在 Auto Compact，请稍候');
    if (s.transaction) return applyTransaction(session, s, s.transaction, this.store, this.adapter);
    if (!manual && this.hub.bc?.active(session)) return null;
    if (!manual && (this.manualSessions.has(session.id) || !cfg.contextEnabled || !cfg.automaticReplace || (!ignoreCooldown && s.steps - s.lastReplacementStep < cfg.surgeryCooldownSteps))) return null;
    const index = createSurfaceIndex(session);
    let plan = s.pending;
    // Applying a prepared plan preserves the coordinator's keep/brief/detail
    // choices. An explicit selection is the user's override of that plan.
    if (manual && (ids || !plan)) {
      if (!['detail', 'brief'].includes(mode)) throw new Error('手动应用请选择 detail 或 brief');
      const chosen = ids || activeRecords(s).filter(r => r.mode === 'raw' && liveSpan(session, r, index)).map(r => r.id);
      if (!Array.isArray(chosen) || !chosen.length) return null;
      plan = { id: randomUUID(), createdAt: Date.now(), userRevision: userRevision(session), source: 'manual',
        choices: normalizeChoices({ choices: chosen.map(id => ({ action: mode, ids: [id] })) }, s, session) };
    }
    if (!plan) return null;
    // A prepared archive remains useful, but its automatic representation
    // decision belongs to the user request and effective route that made it.
    // Written transactions were handled above and retain their recovery contract.
    if (!manual && (plan.userRevision !== userRevision(session)
      || plan.source === 'adaptive' && route && plan.routeKey !== adaptiveRouteKey(route))) {
      s.pending = null;
      if (plan.source === 'adaptive') {
        s.adaptive ||= {};
        s.adaptive.lastDecision = 'stale'; s.adaptive.reason = '用户要求或模型路由已变化，未应用旧结果';
      } else {
        s.review.needed = true;
        this.discardCoordinator(session, s, 'user-request-changed');
        this.arm(agent, Math.max(1000, cfg.coordinatorMinGapMs), 'coordinate', Date.now(), { force: true });
      }
      this.store.save(s); return null;
    }
    if (!manual) {
      const changedIds = plan.choices.filter(c => c.action !== 'keep').flatMap(c => c.ids.filter((id, i) => {
        const r = s.records.find(r => r.id === id), observed = c.observed?.[i];
        return !r || r.mergedInto || !observed || !liveSpan(session, r, index) || observed.version !== r.version
          || observed.mode !== r.mode || observed.carrierSeq !== (r.carrierSeq ?? null) || observed.sourceHash !== r.sourceHash
          || (observed.snapshot && observed.snapshot !== recordSnapshot(session, r, index));
      }));
      if (changedIds.length) {
        s.pending = null; s.review.needed = s.review.newRecords > 0;
        this.discardCoordinator(session, s, 'pending-plan-stale', changedIds);
        const next = this.cadence(session, s);
        if (s.review.newRecords >= next.coordinatorEvery) this.arm(agent, Math.max(1000, next.coordinatorMinGapMs), 'coordinate', Date.now(), { force: false });
        return null;
      }
    }

    if (sourceCommandId || source) plan = { ...plan, ...(sourceCommandId ? { sourceCommandId } : {}), ...(source ? { source } : {}) };
    let tx;
    try { tx = createTransaction(session, s, plan, retainTrace ? cfg : { ...cfg, traceEnabled: false }, this.adapter.pairing, this.adapter.pricing?.(session)); }
    catch (error) {
      s.pending = null; s.review.lastRejection = { message: error.message, ...error.cost };
      s.review.rejectedPlans = [...(s.review.rejectedPlans || []), hash(plan.choices.map(({ observed, ...c }) => c))].slice(-8);
      s.review.replanAttempts = (s.review.replanAttempts || 0) + 1;
      s.review.needed = s.review.replanAttempts <= cfg.backgroundMaxRetries; this.store.notice(s, error.message);
      if (s.review.needed) this.arm(agent, Math.max(1000, cfg.coordinatorMinGapMs), 'coordinate');
      if (manual) throw error; return null;
    }
    if (!tx) { s.pending = null; this.store.save(s); return null; }
    if (manualRequestKey) tx.manualRequestKey = manualRequestKey;
    const outcome = await applyTransaction(session, s, tx, this.store, this.adapter);
    this.hub.action(session, 'contextReplacements', 1);
    this.replacementEvent(session, outcome, manual);
    if (source !== 'auto-compact') await this.autoCompact.check(agent, undefined, { maintenance: false });
    return outcome;
  }
  replacementEvent(session, outcome, manual) {
    if (manual && this.hub.bc?.active(session)) this.hub.bc.rebase(session, '手动资料表示已更新');
    if (!outcome?.stats && outcome?.inputTokens == null) return;
    const kind = outcome.source === 'compact-f' ? 'compactFull' : outcome.source === 'compact-p' ? 'compactProcessed' : 'replace';
    const st = outcome.stats || {};
    this.hub.event?.(session, { kind, status: 'success',
      title: { compactFull: '全量压缩', compactProcessed: '手动压缩已处理内容', replace: manual ? '手动应用替换' : '自动应用替换' }[kind],
      detail: `${st.currentMessages ?? '?'} 条消息 → ${st.resultRecords ?? '?'} 段摘要`, count: st.currentMessages ?? null,
      savedTokens: st.estimatedSavedTokens ?? (outcome.inputTokens - outcome.outputTokens), inputTokens: outcome.inputTokens, outputTokens: outcome.outputTokens,
      data: { source: outcome.source, originalEvents: st.originalEvents, resultRecords: st.resultRecords, selectedRecords: st.selectedRecords, costBasis: st.costBasis, replacementId: outcome.id } });
  }
  async requestCompaction(session, agent, operation, { signal, sourceCommandId } = {}) {
    if (!['processed', 'full'].includes(operation)) throw Error('未知压缩模式');
    if (delegated(session)) throw Error('请在主会话中使用压缩命令');
    signal?.throwIfAborted();
    if (this.manualSessions.has(session.id)) throw Error('本会话正在压缩，请勿重复提交');
    if (!agent || agent.status !== 'idle') return this.queueManual(session, { operation, sourceCommandId });
    const run = ownSignal => this.runManual(agent, { operation, sourceCommandId }, signal && ownSignal ? AbortSignal.any([signal, ownSignal]) : signal || ownSignal);
    const reservation = reserveMaintenance(agent, run);
    if (!reservation) return this.queueManual(session, { operation, sourceCommandId });
    const result = await reservation.work;
    await this.autoCompact.check(agent, signal);
    return { changed: Boolean(result), queued: false, result };
  }
  async runManual(agent, { operation, sourceCommandId }, signal, manualRequestKey) {
    const session = agent.session, id = session.id, s = this.state(session);
    if (this.closed) throw Error('上下文组件已关闭');
    if (this.manualSessions.has(id)) throw Error('本会话正在压缩，请勿重复提交');
    signal?.throwIfAborted();
    this.manualSessions.set(id, operation);
    const key = id + ':manual', controller = new AbortController();
    this.controllers.set(key, controller);
    const joined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    try {
      // Superseded background replies cannot republish an old detailed/merge choice.
      for (const kind of ['prepare', 'coordinate', 'adaptive']) this.controllers.get(id + ':' + kind)?.abort();
      for (const kind of ['prepare', 'coordinate']) if (s.failures[kind]) delete s.failures[kind].mainSuccess;
      this.clearTimers(id);
      this.idleSince.delete(id);
      s.pending = null; s.review.needed = false; this.store.save(s);
      if (s.transaction) {
        const recovered = await applyTransaction(session, s, s.transaction, this.store, this.adapter);
        if (recovered.source === (operation === 'full' ? 'compact-f' : 'compact-p')) return recovered;
      }
      joined.throwIfAborted();
      let result;
      if (operation === 'full') {
        const tx = await compactFull(this, agent, joined, sourceCommandId);
        joined.throwIfAborted();
        if (tx && manualRequestKey) tx.manualRequestKey = manualRequestKey;
        result = tx ? await applyTransaction(session, s, tx, this.store, this.adapter) : null;
        if (result) { this.hub.action(session, 'contextReplacements', 1); this.replacementEvent(session, result, true); }
      } else {
        const ids = activeRecords(s).filter(r => r.mode !== 'brief' && liveSpan(session, r)).map(r => r.id);
        result = await this.applyReady(agent, { manual: true, ids, mode: 'brief', sourceCommandId, source: 'compact-p', retainTrace: false, manualRequestKey });
        s.review.needed = false; s.review.newRecords = 0;
      }
      delete s.failures[operation === 'full' ? 'compactFull' : 'compactProcessed']; this.store.save(s);
      return result;
    } catch (error) {
      if (!joined.aborted) this.reportError(agent, operation === 'full' ? 'compactFull' : 'compactProcessed', error);
      throw error;
    } finally { this.manualSessions.delete(id); this.resumeBackend(agent); this.controllers.delete(key); this.releaseState(id); }
  }
  async preStep(agent, signal, route) {
    if (delegated(agent.session)) return;
    signal?.throwIfAborted();
    if (this.closed) throw Error('上下文组件已关闭');
    this.agents.set(agent.session.id, agent);
    const checkOwner = () => {
      signal?.throwIfAborted();
      if (this.closed || this.agents.get(agent.session.id) !== agent) throw Error('会话上下文已释放');
    };
    await this.hub.bc?.applyChoice(agent.session, signal);
    checkOwner();
    const s = this.state(agent.session); s.steps++; this.store.touch(s);
    // agent/request is a proposal; adapter defaults are resolved by the native
    // host afterwards. Compare the same effective knobs as llm/stream capture.
    if (route && s.pending?.source === 'adaptive' && !s.transaction && !s.manualQueue.length) {
      route = (await this.hub.ctx.llm?.prepareCall?.(route, signal))?.config ?? route;
      checkOwner();
    }
    // Auto Compact is opt-in and completes threshold work before this request.
    await this.autoCompact.check(agent, signal);
    checkOwner();
    const manual = s.manualQueue[0], manualRequestKey = manual && hash(manual);
    const recovered = s.transaction ? await this.applyReady(agent) : null;
    checkOwner();
    if (!this.hub.config().stateHintsEnabled && !this.hub.config().budgetHintsEnabled) await this.stripRuntime(agent.session);
    checkOwner();
    await this.retireLegacyInjections(agent.session);
    checkOwner();
    let result;
    if (manual) {
      let failure;
      try {
        result = recovered?.manualRequestKey === manualRequestKey ? recovered : manual.operation
          ? await this.runManual(agent, manual, signal, manualRequestKey)
          : await this.applyReady(agent, { ...manual, manual: true, manualRequestKey });
        checkOwner();
      } catch (error) {
        if (signal?.aborted || s.transaction || this.closed || this.agents.get(agent.session.id) !== agent) throw error;
        failure = error;
      }
      // Successful replacements acknowledge their request in the write-ahead
      // commit. No-op/failed work retires here, outside the execution catch so
      // a failed save cannot consume another request or masquerade as success.
      this.store.update(s, { manualQueue: s.manualQueue.filter(item => hash(item) !== manualRequestKey),
        ...(failure ? { notices: [...s.notices, { at: Date.now(), text: failure.message }].slice(-40) }
          : manual.operation ? { failures: Object.fromEntries(Object.entries(s.failures).filter(([kind]) => kind !== (manual.operation === 'full' ? 'compactFull' : 'compactProcessed'))) } : {}) });
    } else result = await this.applyReady(agent, { route });
    if (repairShadows(agent.session)) await this.adapter.flush(agent.session);
    checkOwner();
    this.publishMemory(agent.session);
    this.start(agent);
    return result;
  }
  stripRuntime(session, options) {
    this.runtimeRetirements ||= new Map();
    if (this.runtimeRetirements.has(session.id)) return this.runtimeRetirements.get(session.id);
    const job = Promise.resolve().then(() => this.applyRuntimeRemoval(session, options)).finally(() => { this.runtimeRetirements.delete(session.id); this.releaseState(session.id); });
    this.runtimeRetirements.set(session.id, job); return job;
  }
  async applyRuntimeRemoval(session, { admit = () => !this.closed } = {}) {
    if (!admit()) return null;
    // A failed final flush can leave the entire removal visible in memory.
    // Recover its durable commit even when there is no runtime text left.
    const pending = this.store.peek(session.id)?.transaction;
    if (!pending && !session.deriveMessages().some(m => taskContextMeta(m)?.runtime)) return null;
    const s = this.state(session);
    const recovered = s.transaction ? await applyTransaction(session, s, s.transaction, this.store, this.adapter) : null;
    if (!admit()) return recovered;
    const operations = session.surface.nodes.flatMap(seq => {
      const m = session.deriveEventMessage(session.eventAt(seq)), meta = taskContextMeta(m);
      if (!meta?.runtime) return [];
      const id = randomUUID(), restored = withoutRuntime(m);
      if (!restored) return [{ id, kind: 'delete', seqs: [seq], text: '', todoCleanup: true }];
      return [{ id, kind: 'todo-restore', seqs: [seq], message: { ...restored, id }, text: '' }];
    });
    if (!operations.length) return recovered;
    const tx = { id: randomUUID(), planId: 'runtime-disable', source: 'runtime-disable', createdAt: Date.now(), operations,
      records: structuredClone(s.records), traceSlot: structuredClone(s.traceSlot), applied: {},
      inputChars: 0, outputChars: 0, userRevision: userRevision(session) };
    return applyTransaction(session, s, tx, this.store, this.adapter);
  }
  async retireLegacyInjections(session) {
    const s = this.state(session);
    if (s.migrationVersion === 1) return;
    const old = session.surface.nodes.map(seq => session.eventAt(seq)).filter(e => e.type === 'user/message' && ['oh-my-dsh:memory', 'oh-my-dsh:task-memory'].includes(sourceName(e.data?.source)));
    if (old.length) {
      const tx = { id: randomUUID(), planId: 'legacy-memory-retirement', source: 'migration', createdAt: Date.now(),
        operations: old.map(e => ({ id: randomUUID(), kind: 'delete', seqs: [e.seq], text: '', position: session.surface.nodes.indexOf(e.seq) })),
        records: structuredClone(s.records), traceSlot: structuredClone(s.traceSlot), applied: {},
        inputChars: old.reduce((n, e) => n + rawText(session, e).length, 0), outputChars: 0, userRevision: userRevision(session) };
      await applyTransaction(session, s, tx, this.store, this.adapter);
      this.store.notice(s, '旧自动记忆注入已从后续请求退出；原始日志与旧数据文件保留，项目不继续携带旧全局记忆。');
    }
    s.migrationVersion = 1; this.store.save(s);
  }
  publishMemory(session) {
    const s = this.state(session);
    if (s.binding.scope !== 'project') return;
    const global = this.store.global();
    let changed = false;
    if (s.publications.globalRevision !== global.revision) {
      changed = true;
      if (global.text || s.publications.globalRevision != null) this.adapter.publish(session,
        `[User-written global background · revision ${global.revision}]\n${global.text || '(cleared by the user)'}`, 'manual-global');
      s.publications.globalRevision = global.revision;
    }
    if (this.hub.dream) publishDreamMemory(this.hub, session);
    if (changed) this.store.save(s);
  }
  queueManual(session, args = {}) {
    const s = this.state(session);
    if (args.operation !== undefined && !['processed', 'full'].includes(args.operation)) throw new Error('未知压缩模式');
    if (args.ids !== undefined && (!Array.isArray(args.ids) || args.ids.some(id => typeof id !== 'string'))) throw new Error('ids 必须是摘要编号数组');
    if (args.mode !== undefined && !['detail', 'brief'].includes(args.mode)) throw new Error('手动替换只能应用已有摘要或文档');
    for (const id of args.ids || []) if (!s.records.some(r => r.id === id && !r.mergedInto && liveSpan(session, r))) throw new Error('选中摘要不在本会话可替换范围');
    const request = args.operation ? { operation: args.operation, ...(args.sourceCommandId ? { sourceCommandId: args.sourceCommandId } : {}) } : { ids: args.ids, mode: args.mode || 'detail' };
    if (!s.manualQueue.some(q => hash(q) === hash(request))) this.store.update(s, { manualQueue: [...s.manualQueue, request] });
    return { queued: true, changed: false };
  }
  reconfigure() {
    const cfg = this.config();
    this.cachedPreparation.configure();
    if (!cfg.contextEnabled && !cfg.autoCompactEnabled) this.cachedPreparation.drop();
    if (!cfg.contextEnabled) {
      for (const [id, agent] of this.agents) {
        for (const kind of ['prepare', 'coordinate', 'adaptive']) this.controllers.get(id + ':' + kind)?.abort(Error('上下文整理已关闭'));
        this.clearTimers(id);
        this.idleSince.delete(id);
        this.adaptive.drop(id);
        const s = this.state(agent.session);
        if (['adaptive', 'coordinator'].includes(s.pending?.source)) { s.pending = null; this.store.save(s); }
      }
    }
    this.autoCompact.reconfigure(cfg);
    this.drainCalls();
    // Settings may adjust an existing deadline, never wake a dormant session.
    // Keep its original idle start, including repeated settings callbacks.
    for (const [id, since] of [...this.idleSince]) {
      const agent = this.agents.get(id);
      if (agent) this.arm(agent, cfg.flushIdleMs, 'idle', since);
    }
    // Re-evaluate material already waiting on a setting the user has relaxed.
    // This does not wake sessions without deferred work or bypass their cadence.
    if (cfg.contextEnabled) for (const agent of this.agents.values()) {
      const s = this.state(agent.session), deferred = s.prepareDeferred;
      if (!deferred || this.mode(agent.session) !== 'pipeline') continue;
      const enough = deferred.events >= (s.records.length ? 0 : cfg.digestWindow) && deferred.estimatedTokens >= cfg.prepareContinueTokens;
      if (enough || ['first-window-budget','input-budget'].includes(deferred.reason) && cfg.prepareInputTokens > deferred.inputBudget) void this.prepare(agent, deferred.force ?? false);
    }
    this.adaptive.reconfigure();
  }
  recall(session, args = {}) {
    const s = this.state(session);
    if (args.cursor != null && (args.id || args.from !== undefined || args.to !== undefined)) throw Error('目录游标不能用于记录或原文范围读取');
    if ((args.from !== undefined || args.to !== undefined) && (!Number.isSafeInteger(args.from) || !Number.isSafeInteger(args.to))) throw new Error('原文回查需要同时提供 from 和 to');
    if (Number.isSafeInteger(args.from) && Number.isSafeInteger(args.to)) {
      const lo = Math.min(args.from, args.to), hi = Math.max(args.from, args.to);
      return session.snapshotEvents().filter(e => e.seq >= lo && e.seq <= hi && Boolean(session.deriveEventMessage(e)))
        .map(e => `[event ${e.seq}]\n${rawText(session, e)}`).join('\n\n') || 'No original events in this range.';
    }
    if (args.id) {
      const r = this.store.get(session.id, args.id);
      this.hub.action(session, 'documentRecalls', 1);
      return recordText(r) + ((r.assets || []).length ? '\n\n' + r.assets.map(describeAsset).join('\n') : '') + (r.mergedInto ? `\nHistorical record; combined into ${r.mergedInto}.` : '')
        + (r.parents.length ? `\nOriginal documents remain available under IDs: ${r.parents.join(', ')}.` : '');
    }
    const page = catalogPage(this.store.visible(session.id), args);
    const text = page.entries.map(r => `[${r.id} | session ${r.sessionTitle} | ${iso(r.timeStart)}]
${r.summary}`).join('\n\n') || 'No matching saved summaries.';
    const next = page.nextCursor ? `
[More saved summaries: recall(${JSON.stringify({ query: args.query || '', cursor: page.nextCursor })})]` : '';
    const warning = this.store.readErrors?.size ? '\n[Some historical archives could not be read; these results are incomplete.]' : '';
    return text + next + warning;
  }
  recallAssets(session, args = {}) {
    this.state(session);
    if (args.id) return this.store.get(session.id, args.id).assets || [];
    if (!Number.isSafeInteger(args.from) || !Number.isSafeInteger(args.to)) throw Error('读取附件需要记录编号或完整原文范围');
    const lo = Math.min(args.from, args.to), hi = Math.max(args.from, args.to);
    return combineAssets(session.snapshotEvents().filter(e => e.seq >= lo && e.seq <= hi)
      .flatMap(e => attachmentsOf(messageOf(e)?.content, session.id, e.seq)));
  }
  recallContent(session, args = {}) {
    if (args.asset === undefined) return [{ type: 'text', text: this.recall(session, args) }];
    if (!Number.isSafeInteger(args.asset) || args.asset < 1) throw Error('附件编号从 1 开始');
    const assets = this.recallAssets(session, args), asset = assets[args.asset - 1];
    if (!asset) throw Error('该记录没有这个附件编号');
    const block = structuredClone(asset.block);
    if (block.type === 'image') delete block.offloaded;
    this.hub.action(session, 'attachmentRecalls', 1);
    return [{ type: 'text', text: describeAsset(asset, args.asset - 1) }, block];
  }
  // Read-only dry run of the same transaction builder; cached per surface so
  // console polling never repeats token counting for an unchanged session.
  estimate(session, s, index, spans, cfg = this.config()) {
    if (s.transaction) return null;
    const reading=this.hub.ctx.tokenMeter?.measure(session);
    const key = [JSON.stringify(cfg),reading?.nodes?.map(n=>n.tokens).join(','),reading?.estimatorVersion,session.seq, JSON.stringify(session.requestHeader?.()), session.surface.nodes.length, session.surface.nodes.at(-1), s.pending?.id, s.records.length, s.records.map(r => r.version + r.mode).join()].join(':');
    const cache = this.estimates ??= new Map(), hit = cache.get(session.id);
    if (hit?.key === key) return hit.value;
    const pricing = this.adapter.pricing?.(session);
    const run = plan => {
      try {
        const tx = plan && createTransaction(session, { ...s, transaction: null }, plan, { ...cfg, traceEnabled: false }, this.adapter.pairing, pricing);
        return tx ? { ...tx.stats, inputTokens: tx.inputTokens, outputTokens: tx.outputTokens,
          afterTokens:replacementEstimate(reading,tx.inputTokens,tx.outputTokens) } : null;
      } catch (error) { return { error: error.message }; }
    };
    let compact = null;
    try {
      index ??= createSurfaceIndex(session);
      const ids = activeRecords(s).filter(r => r.mode !== 'brief' && (spans ? spans.get(r) : liveSpan(session, r, index))).map(r => r.id);
      if (ids.length) compact = run({ choices: normalizeChoices({ choices: ids.map(id => ({ action: 'brief', ids: [id] })) }, s, session) });
    } catch (error) { compact = { error: error.message }; }
    const value = { pending: s.pending ? run(s.pending) : null, compact };
    cache.set(session.id, { key, value });
    if (cache.size > 32) cache.delete(cache.keys().next().value);
    return value;
  }
  view(session, { compact = false } = {}) {
    const s = this.state(session), index = createSurfaceIndex(session), cfg = this.config();
    const cadence = this.cadence(session, s, cfg);
    this.autoCompact.reconcile(session, s, cfg);
    const spans = new Map(s.records.map(record => [record, liveSpan(session, record, index)]));
    return { schema: 1, frequency: { globalK: cfg.frequencyTargetK, targetK: s.frequencyTargetK ?? null, readOnly: delegated(session) },
      compressionMode: this.mode(session), bc: this.hub.bc?.view(session), autoCompact: { ...s.autoCompact, enabled: cfg.autoCompactEnabled,
      threshold: this.autoCompact.threshold(session, cfg), mode: cfg.autoCompactMode, running: this.jobs.has(session.id + ':autoCompact'),
      retry: !s.failures.autoCompact ? null : s.failures.autoCompact.count > cfg.backgroundMaxRetries &&
        s.failures.autoCompact.key === this.autoCompact.fingerprint(session, s, cfg) ? 'waiting-change' : 'retrying' },
      adaptive: { running: this.jobs.has(session.id + ':adaptive'), lastAt: s.adaptive?.lastAt ?? null,
      lastDecision: s.adaptive?.lastDecision ?? null, reason: s.adaptive?.reason ?? null, error: s.adaptive?.error ?? null,
      waitingReason: s.adaptive?.waitingReason ?? null, cacheReadTokens: s.adaptive?.cacheReadTokens ?? null }, scope: s.binding, steps: s.steps, pending: s.pending, lastReplacement: s.lastReplacement || null, todoRefresh: s.todoRefresh || null,
      ...(compact ? { recordCount: activeRecords(s).length } : { records: s.records.map(record => {
        const { documents, assets = [], userOriginals, originalSeqs, sourceSeqs, sourceHash, ...r } = record;
        return { ...r, documentCount: documents.length, assetCount: assets.length, originalEventCount: (originalSeqs || sourceSeqs).length, live: Boolean(spans.get(record)) };
      }) }),
      backlog: backlogView(session, s, cfg, index, spans), eventsSincePrepare: s.eventsSincePrepare || 0, prepareDeferred: s.prepareDeferred || null,
      prepareProgress: { current: s.eventsSincePrepare || 0, target: this.mode(session) === 'adaptive' ? cadence.digestEvery : s.records.length ? cfg.digestEvery : cfg.digestWindow, initial: !s.records.length, enabled: cfg.contextEnabled },
      memoryCache: { cacheReadTokens: s.memoryCache?.cacheReadTokens ?? null, enabled: cfg.memoryCacheEnabled },
      limits: { batchWindows: cfg.prepareBatchWindows, concurrency: cfg.backgroundConcurrency, continueTokens: cfg.prepareContinueTokens },
      failures: s.failures, retry: Object.fromEntries(['prepare', 'coordinate'].map(kind => [kind, !s.failures[kind] ? null : this.waitsForMain(s, kind) ? 'waiting-main' : s.failures[kind].count > cfg.backgroundMaxRetries ? kind === 'prepare' && s.failures[kind].validation ? 'waiting-events' : 'manual' : 'retrying'])), notices: s.notices, trace: s.traceSlot ? { sourceSeq: s.traceSlot.sourceSeq, sourceAt: s.traceSlot.sourceAt, truncated: s.traceSlot.truncated } : null,
      preparing: this.jobs.has(session.id + ':prepare'), coordinating: this.jobs.has(session.id + ':coordinate'), transactionPending: Boolean(s.transaction),
      manualQueued: s.manualQueue.length, manualOperation: this.manualSessions.get(session.id) || null,
      queuedOperations: s.manualQueue.map(q => q.operation || 'ready'),
      estimate: (() => { try { return this.estimate(session, s, index, spans, cfg); } catch { return null; } })(),
      review: { lastAt: s.review.lastAt, newRecords: s.review.newRecords, every: cadence.coordinatorEvery,
        dueAt: this.reviewTimers.get(session.id + ':coordinate')?.dueAt ?? null,
        choices: s.review.lastChoices || [], lastRejection: s.review.lastRejection || null, lastDiscard: s.review.lastDiscard || null, discarded: s.review.discarded || 0 } };
  }
  clearTimers(id) {
    for (const [key, timer] of this.timers) if (ownsJob(key, id)) { clearTimeout(timer); this.timers.delete(key); }
    for (const key of this.reviewTimers.keys()) if (ownsJob(key, id)) this.reviewTimers.delete(key);
  }
  releaseState(id) {
    if ((!this.closed && !this.releasing.has(id)) || this.agents.has(id) || this.manualSessions.has(id) || this.runtimeRetirements?.has(id)
      || [...(this.hub.live?.values() || [])].some(call => call.sessionId === id)
      || [...this.jobs.keys()].some(key => ownsJob(key, id))) return;
    this.store.release(id); this.hub.store.release?.(id); this.releasing.delete(id);
  }
  async dispose(id) {
    this.cachedPreparation.drop(id);
    this.adaptive.drop(id);
    const ids = id ? [id] : [...new Set([...this.agents.keys(), ...this.store.cache.keys(), ...this.releasing])];
    for (const key of ids) this.releasing.add(key);
    if (!id) this.closed = true;
    const reason = Error(id ? '会话上下文已释放' : '上下文组件已关闭');
    const cancelled = new Set([reason]);
    for (const [key, c] of this.controllers) if (ownsJob(key, id)) { c.abort(reason); cancelled.add(c.signal.reason); }
    for (const key of ids) {
      this.feedback.sessions.delete(this.agents.get(key)?.session);
      const signal = this.autoCompact.signals.get(this.agents.get(key));
      if (signal?.aborted) cancelled.add(signal.reason);
    }
    if (!id) for (const waiter of [...this.callWaiters]) waiter.cancel(reason);
    this.clearTimers(id);
    if (id) { this.agents.delete(id); this.idleSince.delete(id); }
    else { this.agents.clear(); this.idleSince.clear(); }
    const pending = [...this.jobs].filter(([key]) => ownsJob(key, id)).map(([, job]) => job);
    const settled = await Promise.allSettled(pending);
    const errors = settled.filter(result => result.status === 'rejected' && !cancelled.has(result.reason)).map(result => result.reason);
    for (const key of id ? ids : new Set([...ids, ...this.store.cache.keys()])) {
      try { this.store.flush(key); this.releaseState(key); }
      catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, '上下文退出清理失败');
  }
}
