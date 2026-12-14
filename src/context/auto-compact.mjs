import { compactThresholdK, targetK } from '../frequency.mjs';
import { hash, activeRecords, createSurfaceIndex, liveSpan, decodeResult, validatePrepared, newRecord, backlogView } from './core.mjs';
import { preparationPlan } from './input-budget.mjs';
import { SUMMARY_PROMPT_VERSION, PREPARE_TOOL } from './prompts.mjs';
import { decodeCachedPreparation } from './cached-preparation.mjs';
import { cachedRouteKey } from './request-snapshots.mjs';

export class AutoCompaction {
  constructor(pipeline) { this.pipeline = pipeline; this.signals = new WeakMap(); this.followups = new Set(); this.configuration = this.settingsKey(); }
  settingsKey(cfg = this.pipeline.config()) {
    return JSON.stringify([cfg.autoCompactEnabled, cfg.autoCompactMode, cfg.memoryCacheEnabled, cfg.prepareInputTokens,
      cfg.digestWindow, cfg.digestLookback, cfg.digestMaxTokens, cfg.summaryTargetChars, cfg.backgroundMaxRetries]);
  }
  reconfigure(cfg) {
    const next = this.settingsKey(cfg);
    if (next === this.configuration) return;
    this.configuration = next;
    const p = this.pipeline;
    for (const agent of p.agents.values()) {
      const id = agent.session.id, job = p.jobs.get(id + ':autoCompact');
      p.controllers.get(id + ':autoCompact')?.abort(Error('Auto Compact 设置已变化'));
      const restart = () => {
        if (p.closed || p.agents.get(id) !== agent) return;
        const s = p.state(agent.session);
        if (s.autoCompact) { delete s.autoCompact.lastKey; delete s.autoCompact.deferred; p.store.save(s); }
        if (s.failures.autoCompact) { delete s.failures.autoCompact.key; p.store.save(s); }
        this.kick(agent);
      };
      if (job) void job.then(restart, restart); else restart();
    }
  }
  threshold(session, cfg = this.pipeline.config()) {
    const low = cfg.activeTargetK ?? targetK(cfg, this.pipeline.store.peek?.(session.id));
    return Math.min(compactThresholdK(low) * 1000, this.pipeline.adapter.safetyThreshold?.(session) ?? Infinity);
  }
  used(session) { return this.pipeline.adapter.measureContext?.(session)?.totalTokens ?? this.pipeline.hub.ctx.tokenMeter?.measure(session)?.totalTokens ?? 0; }
  fingerprint(session, state, cfg) {
    const p = this.pipeline, agent = p.agents.get(session.id);
    const route = (agent && p.hub.route?.(agent, 'prepare')) ?? session.requestHeader?.()?.config ?? agent?.options ?? {};
    return hash([session.surface.nodes, state.records.map(r => [r.id, r.version, r.mode, r.mergedInto]), this.settingsKey(cfg), cachedRouteKey(route),
      p.adapter.inputLimit?.(session, route, cfg.prepareInputTokens), this.threshold(session, cfg),
      cfg.memoryCacheEnabled, cfg.memoryCacheEnabled ? this.pipeline.cachedPreparation.version(session) : null]);
  }
  clearFailure(state) {
    if (!state.failures.autoCompact && !state.autoCompact?.error && !state.autoCompact?.deferred) return;
    delete state.failures.autoCompact;
    state.autoCompact = { ...state.autoCompact, error: null, deferred: null };
    this.pipeline.store.save(state);
  }
  reconcile(session, state, cfg = this.pipeline.config()) {
    if (state.transaction || this.pipeline.jobs.has(session.id + ':autoCompact')) return;
    if (!state.failures.autoCompact && !state.autoCompact?.error && !state.autoCompact?.deferred) return;
    // Manual/native compression and cold reloads must retire an obsolete
    // threshold failure without erasing independent preparation failures.
    if (this.used(session) < this.threshold(session, cfg)) { this.clearFailure(state); return; }
    const failure = state.failures.autoCompact;
    if (failure?.code === 'INPUT_BUDGET_EXCEEDED') {
      delete state.failures.autoCompact;
      state.autoCompact = { ...state.autoCompact, error: null, deferred: { reason: 'input-budget', at: failure.at, message: failure.message } };
      this.pipeline.store.save(state);
    }
  }
  idle(agent) {
    const signal = this.signals.get(agent);
    this.signals.delete(agent);
    if (signal?.aborted) this.pipeline.controllers.get(agent.session.id + ':autoCompact')?.abort(signal.reason);
    else this.kick(agent);
  }
  kick(agent) {
    void this.check(agent).catch(error => this.pipeline.hub.ctx.logger?.warn?.(`Auto Compact：${error.message}`));
  }
  check(agent, signal = this.signals.get(agent), { maintenance = true } = {}) {
    if (signal) this.signals.set(agent, signal);
    const p = this.pipeline, session = agent.session, id = session.id, key = id + ':autoCompact', cfg = { ...p.config() };
    if (p.hub.bc?.active(session)) return Promise.resolve(null);
    if (p.closed || !cfg.autoCompactEnabled || session.header?.origin === 'subagent' || Number(session.header?.delegationDepth) > 0
      || p.agents.get(id) !== agent || p.adaptive.isManaged && !p.adaptive.isManaged(session)) return Promise.resolve(null);
    if (p.jobs.has(key)) {
      this.followups.add(id);
      const controller = p.controllers.get(key), abort = () => controller?.abort(signal.reason);
      if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
      return p.jobs.get(key).finally(() => { signal?.removeEventListener('abort', abort); signal?.throwIfAborted(); });
    }
    if (signal?.aborted || p.manualSessions.has(id)) return Promise.resolve(null);
    const s = p.state(session);
    // Keep this run on its admitted band; the next check reads any slider change.
    cfg.activeTargetK = targetK(cfg, s);
    this.reconcile(session, s, cfg);
    if (s.transaction || s.manualQueue.length || this.used(session) < this.threshold(session,cfg)) return Promise.resolve(null);
    const startedKey = this.fingerprint(session, s, cfg);
    if (s.autoCompact?.lastKey === startedKey) { this.clearFailure(s); return Promise.resolve(null); }
    if (s.autoCompact?.deferred?.key === startedKey) return Promise.resolve(null);
    if (s.failures.autoCompact?.key === startedKey && s.failures.autoCompact.count > cfg.backgroundMaxRetries) return Promise.resolve(null);
    let checkedKey;
    const controller = new AbortController();
    const joined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    p.controllers.set(key, controller);
    p.manualSessions.set(id, 'auto-compact');
    let resumeReview = false, reviewSignal = joined;
    const run = async ownSignal => {
      const activeSignal = ownSignal ? AbortSignal.any([joined, ownSignal]) : joined;
      reviewSignal = activeSignal;
      const current = () => {
        activeSignal.throwIfAborted();
        if (p.closed || p.agents.get(id) !== agent || !p.config().autoCompactEnabled
          || p.adaptive.isManaged && !p.adaptive.isManaged(session)) throw Error('Auto Compact 已取消');
      };
      current();
      resumeReview = p.jobs.has(id + ':coordinate') || p.reviewTimers.has(id + ':coordinate') || s.pending?.source === 'coordinator';
      for (const kind of ['prepare', 'coordinate', 'adaptive']) p.controllers.get(id + ':' + kind)?.abort(Error('Auto Compact 已接管本次整理'));
      await Promise.allSettled(['prepare', 'coordinate', 'adaptive'].map(kind => p.jobs.get(id + ':' + kind)).filter(Boolean));
      current();
      if (this.used(session) < this.threshold(session,cfg)) return null;
      s.pending = null;
      if (resumeReview) s.review.needed = true;
      s.autoCompact = { ...s.autoCompact, lastAt: Date.now(), mode: cfg.autoCompactMode, threshold: this.threshold(session, cfg), beforeTokens: this.used(session), error: null, deferred: null };
      p.store.save(s);
      let result = null;
      // A threshold trigger bypasses cadence, cooldown and the ordinary recent
      // tail, but never splits a tool round-trip or replaces protected prompts.
      const preparation = { ...cfg, preprocessBoundaries: false, keepTailEvents: 0, prepareContinueTokens: 0 };
      const limit = session.surface.nodes.length;
      for (let i = 0; i <= limit; i++) {
        current();
        // Share only this synchronous batch; rebuild after any awaited work.
        let index;
        const ids = activeRecords(s).filter(r => liveSpan(session, r, index ??= createSurfaceIndex(session))
          && (cfg.autoCompactMode === 'brief' ? r.mode !== 'brief' : r.mode === 'raw')).map(r => r.id);
        if (ids.length) {
          const applied = await p.applyReady(agent, { manual: true, ids, mode: cfg.autoCompactMode, source: 'auto-compact' });
          if (applied) result = applied;
        }
        current();
        if (this.used(session) < this.threshold(session,cfg)) break;
        const plan = preparationPlan(p, agent, s, preparation, { rejection: s.failures.autoCompact?.details ? s.failures.autoCompact : null });
        if (!plan) break;
        const { events, inputs, request } = plan;
        const cached = cfg.memoryCacheEnabled ? p.cachedPreparation.build(agent, events, inputs, { bounded: s.failures.autoCompact?.boundedPreparation }) : null;
        // Cache reuse may improve cost, but cannot block a safety compression.
        let reply;
        if (cached) reply = await p.cachedPreparation.call(agent, cached, controller, activeSignal);
        else {
          reply = await p.call(agent, 'prepare', request, activeSignal);
        }
        current();
        const prepared = validatePrepared(cached ? decodeCachedPreparation(reply) : decodeResult(reply, PREPARE_TOOL.name), inputs.decision_sources);
        if (prepared.summary.length > cfg.summaryTargetChars * 2) throw Error('基础摘要超过目标长度两倍；原文保留');
        const record = newRecord(session, events, prepared, s.binding, { state: s });
        record.summaryFormatVersion = 2; record.summaryPromptVersion = SUMMARY_PROMPT_VERSION;
        if (s.transaction || !liveSpan(session, record)) throw Error('Auto Compact 生成期间原区间已变化，原文保留');
        for (const parent of s.records) if (record.parents.includes(parent.id)) parent.mergedInto = record.id;
        // The accepted window has consumed its retry feedback and cache fallback.
        delete s.failures.autoCompact;
        s.records.push(record); s.review.newRecords++; s.review.needed = true; p.store.save(s);
        p.hub.action(session, 'preparedSegments', 1);
        p.hub.event?.(session, { kind: 'prepare', status: 'success', title: 'Auto Compact 产出摘要',
          count: events.length, data: { recordId: record.id, documents: record.documents.length, mode: cfg.autoCompactMode } });
      }
      s.prepareBacklog = backlogView(session, s, cfg);
      s.autoCompact.afterTokens = this.used(session);
      checkedKey = this.fingerprint(session, s, cfg);
      p.hub.event?.(session, { kind: 'autoCompact', status: result ? 'success' : 'skip',
        title: cfg.autoCompactMode === 'brief' ? 'Auto Compact · 仅摘要' : 'Auto Compact · 摘要＋资料',
        detail: result ? '阈值触发后已立即应用' : '当前没有可安全缩减的内容，原文保留',
        savedTokens: s.autoCompact.beforeTokens - s.autoCompact.afterTokens,
        data: { threshold: s.autoCompact.threshold, beforeTokens: s.autoCompact.beforeTokens, afterTokens: s.autoCompact.afterTokens } });
      return result;
    };
    // Register the job before maintenance emits status or replacement events.
    const job = Promise.resolve().then(() => maintenance && agent.status === 'idle' && agent.runMaintenance ? agent.runMaintenance(run) : run())
      .then(result => {
        delete s.failures.autoCompact;
        s.autoCompact = { ...s.autoCompact, lastKey: checkedKey ?? startedKey, error: null, deferred: null }; p.store.save(s);
        return result;
      }).catch(error => {
        if (!reviewSignal.aborted && !p.closed) {
          checkedKey = this.fingerprint(session, s, cfg);
          if (error.code === 'INPUT_BUDGET_EXCEEDED') {
            delete s.failures.autoCompact;
            s.autoCompact = { ...s.autoCompact, error: null, deferred: { reason: 'input-budget', key: checkedKey, at: Date.now(), message: error.message } };
            p.store.save(s);
            p.hub.event?.(session, { kind: 'autoCompact', status: 'skip', title: 'Auto Compact 等待输入预算', detail: error.message });
          } else {
            s.autoCompact = { ...s.autoCompact, error: error.message };
            if (s.failures.autoCompact?.key !== checkedKey) delete s.failures.autoCompact;
            p.reportError(agent, 'autoCompact', error, false, error.code === 'PREPARE_VALIDATION');
            s.failures.autoCompact.key = checkedKey; p.store.save(s);
          }
        }
        if (signal?.aborted) throw error;
        return null;
      }).finally(() => {
        if (p.jobs.get(key) === job) p.jobs.delete(key);
        if (p.controllers.get(key) === controller) p.controllers.delete(key);
        p.manualSessions.delete(id); p.releaseState(id);
        const followup = this.followups.delete(id);
        if (followup && !signal?.aborted && !p.closed && p.agents.get(id) === agent && p.config().autoCompactEnabled
          && this.fingerprint(session, s, p.config()) !== (checkedKey ?? startedKey)) this.kick(agent);
        p.resumeBackend?.(agent);
        if (followup && !signal?.aborted && !p.closed && p.agents.get(id) === agent && p.config().contextEnabled && p.mode(session) === 'adaptive')
          void p.adaptive.check(agent).catch(error => p.hub.ctx.logger?.warn?.(`主动异步整理：${error.message}`));
        // Threshold maintenance does not consume the coordinator's turn.
        // Resume against the new surface only after releasing its exclusion.
        if (!reviewSignal.aborted && !p.closed && p.agents.get(id) === agent && p.config().contextEnabled
          && p.mode(session) !== 'adaptive' && !s.transaction && !p.reviewTimers.has(id + ':coordinate')
          && (resumeReview || s.review.newRecords >= p.cadence(session, s).coordinatorEvery)) {
          void p.coordinate(agent, resumeReview, { retry: true }).catch(error => {
            if (!p.closed && p.agents.get(id) === agent) p.reportError(agent, 'coordinate', error);
          });
        }
      });
    p.jobs.set(key, job);
    return job;
  }
}
