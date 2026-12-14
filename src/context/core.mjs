import { textBoundary } from '../text-boundary.mjs';
import { estimateText } from '../metering/estimate.mjs';
import { sourceName } from '../message-source.mjs';
import { isTaskInjection, summaryMessageReader, withoutTodo, TODO_META } from '../task-context.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { attachmentsOf, combineAssets, combineUsers, userDocument, describeAsset, materialText, contentChars, messageTokens, assetBlocks } from './materials.mjs';
import { imageSourceValue } from '../image-request-state.mjs';

export const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
export const textBlocks = blocks => (blocks || []).flatMap(b => {
  if (b.type === 'text') return [b.text || ''];
  if (b.type === 'tool-call') return [`${b.name}(${typeof b.arguments === 'string' ? b.arguments : JSON.stringify(b.arguments)})`];
  if (b.type === 'tool-result') return [(b.isError ? '[error] ' : '') + textBlocks(b.content)];
  return [];
}).join('\n');
export const actualUser = e => e.type === 'user/message' && e.data?.source?.kind === 'user';
const userMessage = e => ({
  seq: e.seq, at: eventTime(e), text: textBlocks(e.data.content),
  attachments: (e.data.content || []).filter(b => b.type !== 'text').map(b => ({ type: b.type, name: b.name ?? null, status: 'Attachment retained in the original message; contents not inferred from its name.' })),
});
export const userMessages = session => session.snapshotEvents().filter(actualUser).map(userMessage);
export const userRevision = session => hash(userMessages(session));
export const eventTime = e => {
  const v = e?.timestamp ?? e?.at ?? e?.createdAt ?? e?.time ?? e?.ts ?? e?.data?.timestamp ?? e?.data?.at;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') { const time = Date.parse(v); if (Number.isFinite(time)) return time; }
  return null;
};
export const eventSource = e => e.type === 'user/message' ? sourceName(e.data?.source) : sourceName(e.data?.message?.source);
// User requests and host control/context messages are not conversation material
// that the summarizer may replace, regardless of their surface role.
const protectedSource = e => !e || e.type === 'user/message' || e.type === 'system/message' || Boolean(eventSource(e));
export const rawText = (session, e) => textBlocks(session.deriveEventMessage(e)?.content);
export const sourceHash = (session, seqs) => hash(seqs.map(seq => {
  const e = session.eventAt(seq);
  if (!e) throw new Error(`Missing source event ${seq}`);
  return [e.seq, e.type, e.data];
}));
export const estimate = estimateText;
export const hasOpaqueContent = blocks => (blocks || []).some(b => !['text', 'reasoning', 'tool-call', 'tool-result'].includes(b.type) || (b.type === 'tool-result' && hasOpaqueContent(b.content)));

function invalidPrepared(field, message, details = {}) {
  throw Object.assign(new Error(`预处理校验失败：${field} ${message}`), {code:'PREPARE_VALIDATION', details:{field,...details}});
}
// Lossless host-authored excerpts: the model selects an index instead of
// retranscribing punctuation, escapes or multilingual user text.
export function decisionQuotes(text) {
  const quotes = [];
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + 600, text.length);
    if (end < text.length) {
      const fragment = text.slice(start, end), boundary = Math.max(fragment.lastIndexOf('\n'), fragment.lastIndexOf('。'), fragment.lastIndexOf('. '));
      if (boundary >= 300) end = start + boundary + 1;
      if (/[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    }
    quotes.push(text.slice(start, end)); start = end;
  }
  return quotes;
}
function indexedQuote(source, index, field) {
  const { seq, quotes } = source;
  const available = Array.isArray(quotes) ? quotes.length : 0;
  if (Number.isSafeInteger(index) && index >= 0 && index < available) return quotes[index];

  // Keep the JSON type visible without logging arbitrary model-supplied objects.
  const preview = typeof index === 'string' ? JSON.stringify(index.slice(0, 40))
    : Array.isArray(index) ? '[array]' : index && typeof index === 'object' ? '[object]' : String(index);
  const actual = preview.slice(0, textBoundary(preview, 40));
  const details = { seq, actual, available };
  if (!available) invalidPrepared(field, `序号 ${seq} 没有可引用的文本（收到 ${actual}），请删除这条决定`, { ...details, reason: 'no-quote' });
  const integer = Number.isSafeInteger(index);
  invalidPrepared(field, `序号 ${seq} 的索引${integer ? '越界' : '必须是整数'}（收到 ${actual}），有效范围为 0 到 ${available - 1}`,
    { ...details, reason: integer ? 'index-out-of-range' : 'invalid-index-type' });
}
export function assertPreparationTools(result, allowed) {
  const calls = result?.blocks?.filter(block => block.type === 'tool-call') || [];
  if (!calls.length || (allowed && calls.length === 1 && calls[0].name === allowed)) return;
  invalidPrepared('response.tools', allowed ? `只允许一次 ${allowed} 结果提交；其他调用未执行，原文保留`
    : '只允许返回摘要 JSON；工具调用未执行，原文保留', {reason:'tool-call', tools:[...new Set(calls.map(call => call.name))].slice(0,8)});
}
export function validatePrepared(value, decisionSources = []) {
  if (!value || typeof value.summary !== 'string') invalidPrepared('summary','必须是字符串', {reason:'type'});
  if (!Array.isArray(value.documents)) invalidPrepared('documents','必须是数组', {reason:'type'});
  for (const [i,d] of value.documents.entries()) for (const key of ['title','text']) {
    if (!d || typeof d[key] !== 'string' || !d[key].trim()) invalidPrepared(`documents[${i}].${key}`,'必须是非空字符串', {reason:'empty-or-type'});
  }
  const decisions = value.decisions;
  if (decisions !== undefined && !Array.isArray(decisions)) invalidPrepared('decisions','必须是数组', {reason:'type'});
  if (decisions?.length > 12) invalidPrepared('decisions',`有 ${decisions.length} 项，最多 12 项`, {reason:'too-many',actual:decisions.length,limit:12});
  const sources = new Map(decisionSources.map(s => [s.seq, s]));
  const normalized = [];
  for (const [i,d] of (decisions || []).entries()) {
    const prefix = `decisions[${i}]`;
    if (!d || typeof d.text !== 'string' || !d.text.trim()) invalidPrepared(`${prefix}.text`,'必须是非空字符串', {reason:'empty-or-type'});
    if (d.text.length > 1200) invalidPrepared(`${prefix}.text`,`长度 ${d.text.length} 超过上限 1200`, {reason:'too-long',actual:d.text.length,limit:1200});
    if (!Number.isSafeInteger(d.seq)) invalidPrepared(`${prefix}.seq`,'必须是本批原话的整数序号', {reason:'type'});
    if (!sources.has(d.seq)) invalidPrepared(`${prefix}.seq`,`${d.seq} 不在本批可引用的 decision_sources 中，请删除这条决定`, {reason:'missing-source',seq:d.seq});
    const source = sources.get(d.seq);
    let quote = d.quote;
    if (Object.hasOwn(d, 'quoteIndex')) {
      if (Object.hasOwn(d, 'quote')) invalidPrepared(`${prefix}.quoteIndex`,'不能同时指定原话和引用索引', {reason:'ambiguous-source',seq:d.seq});
      quote = indexedQuote(source, d.quoteIndex, `${prefix}.quoteIndex`);
    }
    if (typeof quote !== 'string' || !quote.trim()) invalidPrepared(`${prefix}.quote`,'必须包含非空的用户原话', {reason:'empty-or-type',seq:d.seq});
    if (quote.length > 600) invalidPrepared(`${prefix}.quote`,`长度 ${quote.length} 超过上限 600，请摘录更短的连续原话`, {reason:'too-long',seq:d.seq,actual:quote.length,limit:600});
    if (!(source.text ?? source.quotes?.join(''))?.includes(quote)) invalidPrepared(`${prefix}.quote`,`与序号 ${d.seq} 的真实用户原话不匹配，必须逐字摘录连续片段`, {reason:'quote-mismatch',seq:d.seq});
    normalized.push({text:d.text.trim(),seq:d.seq,quote});
  }
  const total = (decisions || []).reduce((n, d) => n + Array.from(d.text).length, 0);
  if (total > 1200) invalidPrepared('decisions[].text',`总长度 ${total} 超过上限 1200`, {reason:'too-long',actual:total,limit:1200});
  if (!value.summary.trim() && !decisions?.length) invalidPrepared('summary','摘要和用户决定不能同时为空', {reason:'empty'});
  return { summary: value.summary.trim(), documents: value.documents.map(d => ({ title: d.title.trim(), text: d.text.trim() })),
    ...(normalized.length ? { decisions: normalized } : {}) };
}
export function decodeResult(result, toolName) {
  assertPreparationTools(result, toolName);
  const call = result?.blocks?.findLast(b => b.type === 'tool-call' && b.name === toolName);
  if (!call) throw new Error(`后台未调用 ${toolName}`);
  return typeof call.arguments === 'string' ? JSON.parse(call.arguments) : call.arguments;
}
export function recordText(record, mode = 'detail') {
  const ranges = (record.ranges || []).map(r => `${r.from}..${r.to}`).join(', ');
  const when = record.timeStart == null ? '时间未记录' : new Date(record.timeStart).toISOString() + (record.timeEnd && record.timeEnd !== record.timeStart ? ' — ' + new Date(record.timeEnd).toISOString() : '');
  return `[Context record ${record.id} · ${when} · events ${ranges} · view=${mode}]\n${record.summary}`
    + ((record.decisions || []).length ? '\n[Historical user decisions]\n' + record.decisions.map(d => `[event ${d.seq}] ${d.text}`).join('\n') : '')
    + (mode === 'detail' && record.documents.length ? '\n\n' + record.documents.map(d => `## ${d.title}\n${d.text}`).join('\n\n') : '')
    + ((record.assets || []).length ? `\n[${record.assets.length} saved attachments; recall with id and asset (1-based) to reopen one.]` : '')
    + (record.evidenceRefs?.length ? `\n[Immutable tool originals: ${record.evidenceRefs.join(', ')}; use recall(rawRef).]` : '')
    + `\n[${record.documents.length ? "Saved documents" : "Archived record"}: recall({"id":"${record.id}"})]`;
}
export function activeRecords(state) { return state.records.filter(r => !r.mergedInto); }
export function protectedEvent(session, e) {
  if (!e) return true;
  const source = eventSource(e), message = session.deriveEventMessage(e);
  return e.type === 'developer/message'
    || (e.type === 'system/message' && source !== 'oh-my-dsh:shadow')
    || (message?.role === 'system' && source !== 'oh-my-dsh:shadow')
    || source === 'oh-my-dsh:todo-prefix' || source === '@deepseek-ai/dsh-system-prompt' || source === 'oh-my-dsh:trace' || source === 'oh-my-dsh:manual-global' || source === 'oh-my-dsh:dream-memory' || source === 'oh-my-dsh:project-catalog';
}
export function preparationStop(session, cfg) {
  const nodes = session.surface.nodes;
  let remaining = cfg.keepTailEvents ?? 30, nominal = remaining ? 0 : nodes.length;
  // Locate the protected suffix from the end. The forward pairing pass then
  // visits only the preceding events, so no message has to be derived twice.
  for (let i = nodes.length - 1; remaining > 0 && i >= 0; i--) {
    if (session.deriveEventMessage(session.eventAt(nodes[i]))) { nominal = i; remaining--; }
  }
  const pending = new Map(); let balanced = 0;
  const addCall = id => pending.set(id, (pending.get(id) ?? 0) + 1);
  const resolveCall = id => { const n = pending.get(id); if (n > 1) pending.set(id, n - 1); else pending.delete(id); };
  for (let i = 0; i < nominal; i++) {
    const message = session.deriveEventMessage(session.eventAt(nodes[i]));
    if (message?.role === 'tool') resolveCall(message.toolCallId);
    const blocks = message?.content || [];
    for (const block of blocks) {
      if (block.type === 'tool-call') addCall(block.id);
      else if (block.type === 'tool-result' && !(message.role === 'tool' && message.toolCallId === block.toolCallId)) resolveCall(block.toolCallId);
    }
    if (!pending.size) balanced = i + 1;
  }
  return balanced;
}
export function resolveTraceSlot(session, slot) {
  if (!slot) return slot;
  const matches = seq => {
    const message = withoutTodo(session.deriveEventMessage(session.eventAt(seq)));
    return sourceName(message?.source) === 'oh-my-dsh:trace'
      && hash(imageSourceValue(message.content.slice(1))) === hash(imageSourceValue(slot.original?.content || []));
  };
  if (session.surface.nodes.includes(slot.carrierSeq) && matches(slot.carrierSeq)) return slot;
  // Rebind stale sidecar positions only to the same original request carried
  // by one live Trace message; never treat an unrelated visible seq as Trace.
  const carriers = session.surface.nodes.filter(matches);
  return carriers.length === 1 ? { ...slot, carrierSeq: carriers[0] } : null;
}
export function carrierBarrier(session, state, cfg) {
  const nodes = session.surface.nodes;
  const saved = resolveTraceSlot(session, state.traceSlot)?.carrierSeq;
  const trace = saved ?? nodes.find(seq => eventSource(session.eventAt(seq)) === 'oh-my-dsh:trace');
  const anchor = trace ?? (cfg.traceEnabled && !state.fullCompaction ? nodes.find(seq => actualUser(session.eventAt(seq)) || eventSource(session.eventAt(seq)) === 'oh-my-dsh:todo-prefix') : undefined);
  return nodes.indexOf(anchor);
}
export function protectedSeqs(session, state, cfg) {
  const keep = new Set(session.surface.nodes.filter(seq => protectedEvent(session, session.eventAt(seq))));
  // The established Trace slot carries the first request. Keep that anchor in
  // place, but read across it; it is never a segmentation boundary.
  if (cfg.traceEnabled && !state.traceSlot && !state.fullCompaction) {
    const anchor = session.surface.nodes.find(seq => actualUser(session.eventAt(seq)) || eventSource(session.eventAt(seq)) === 'oh-my-dsh:todo-prefix');
    if (anchor !== undefined) keep.add(anchor);
  }
  return keep;
}
// One synchronous snapshot per bulk check; never cache it across an await.
export function createSurfaceIndex(session) {
  const nodes = session.surface.nodes, positions = new Map();
  for (let i = 0; i < nodes.length; i++) positions.set(nodes[i], i);
  return { nodes, positions };
}
export function splitGroups(nodes, seqs, index = createSurfaceIndex({ surface: { nodes } })) {
  const positions = [...new Set(seqs)].map(seq => index.positions.get(seq)).filter(p => p !== undefined).sort((a, b) => a - b);
  const groups = []; let previous = -2;
  for (const p of positions) {
    if (p !== previous + 1) groups.push([]);
    groups.at(-1).push(nodes[p]); previous = p;
  }
  return groups;
}
export function liveSpan(session, record, index = createSurfaceIndex(session)) {
  const raw = record.mode === 'raw';
  if (record.kind !== 'window' && (record.kind !== 'full' || raw)
    && (!Array.isArray(record.sourceSeqs) || record.sourceSeqs.some(seq => protectedSource(session.eventAt(seq))))) return null;
  const seqs = raw ? record.sourceSeqs : [record.carrierSeq];
  if (!Array.isArray(seqs) || !seqs.length) return null;
  const groups = [], { nodes, positions } = index;
  let end = -1, retained;
  for (const seq of seqs) {
    const position = positions.get(seq);
    if (!Number.isSafeInteger(seq) || position === undefined || position <= end) return null;
    if (end < 0 || position !== end + 1) {
      if (end >= 0) {
        if (record.kind !== 'window') return null;
        retained ??= new Set(record.retainedSeqs || []);
        for (let i = end + 1; i < position; i++) if (!retained.has(nodes[i])) return null;
      }
      groups.push([]);
    }
    if (raw && record.kind === 'window' && protectedEvent(session, session.eventAt(seq))) return null;
    groups.at(-1).push(seq);
    end = position;
  }
  if (raw && sourceHash(session, seqs) !== record.sourceHash) return null;
  const start = positions.get(seqs[0]);
  return { seqs: [...seqs], groups, start, end };
}

// Compare the records actually supplied to the coordinator, not a growing
// conversation-wide hash: unrelated new steps must not invalidate good work.
export function recordSnapshot(session, record, index = createSurfaceIndex(session)) {
  if (!record || record.mergedInto) return null;
  const span = liveSpan(session, record, index); if (!span) return null;
  return hash(imageSourceValue([record.version, record.mode, record.carrierSeq ?? null, record.sourceHash,
    record.summary, record.documents, record.assets || [], span.seqs,
    span.seqs.map(seq => session.deriveEventMessage(session.eventAt(seq)))]));
}

// Continuation considers fresh work only, never lookback, protected messages,
// old checkpoints, or binary attachment bytes already stored by the host.
const preparationMessage = (e, message) => ['assistant/message', 'tool/result'].includes(e.type) && !eventSource(e)
  && message?.content.some(b => b.type !== 'reasoning' && (b.type !== 'text' || b.text?.trim())) ? message : null;
export function preparationWorkload(session, state, events) {
  if (!events.length) return { events: 0, estimatedTokens: 0 };
  const index = createSurfaceIndex(session), covered = new Set();
  for (const record of activeRecords(state)) for (const seq of liveSpan(session, record, index)?.seqs ?? []) covered.add(seq);
  const read = summaryMessageReader(session);
  let count = 0, estimatedTokens = 0;
  for (const event of events) {
    if (!index.positions.has(event.seq) || covered.has(event.seq)) continue;
    const message = preparationMessage(event, read(event));
    if (message) { count++; estimatedTokens += messageTokens(message); }
  }
  return { events: count, estimatedTokens };
}

export function normalizeChoices(value, state, session, allowedIds) {
  const index = createSurfaceIndex(session);
  if (!Array.isArray(value?.choices)) throw new Error('中枢未提交 choices');
  const records = new Map(activeRecords(state).map(r => [r.id, r])), used = new Set();
  return value.choices.map(choice => {
    if (choice?.action === 'merge') throw new Error('中枢合并已关闭');
    if (!['keep', 'detail', 'brief'].includes(choice?.action) || !Array.isArray(choice.ids)) throw new Error('中枢选项无效');
    const ids = choice.ids;
    if (ids.length !== 1) throw new Error('单项选择必须一个 ID');
    const [id] = ids;
    if (typeof id !== 'string' || !records.has(id) || used.has(id) || (allowedIds && !allowedIds.has(id))) throw new Error(`记录不存在、已合并或重复选择：${id}`);
    used.add(id);
    const r = records.get(id), span = liveSpan(session, r, index);
    if (!span) throw new Error(`记录已不在当前上下文：${id}`);
    const observed = { id, version: r.version, carrierSeq: r.carrierSeq ?? null, mode: r.mode, start: span.start, sourceHash: r.sourceHash, snapshot: recordSnapshot(session, r, index) };
    if ((choice.summary ?? '') !== '' || (choice.documents ?? []).length) throw new Error('中枢选择不能生成正文');
    return { action: choice.action, ids: [id], observed: [observed] };
  });
}

export function exposedTrace(session, { maxChars = 0, afterSeq = -1 } = {}) {
  const events = session.snapshotEvents();
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.seq <= afterSeq || e.type !== 'assistant/message' || sourceName(e.data?.message?.source)) continue;
    const blocks = e.data?.message?.content;
    if (!Array.isArray(blocks)) continue;
    const text = blocks.filter(b => b.type === 'reasoning' && typeof b.text === 'string').map(b => b.text).join('\n').trim();
    if (text) return { sourceSeq: e.seq, at: eventTime(e), text: maxChars > 0 && maxChars < text.length ? text.slice(textBoundary(text, text.length - maxChars, 1)) : text, truncated: maxChars > 0 && text.length > maxChars };
  }
  return null;
}

function legacyPrepareCandidate(session, state, cfg, pairing, minimumEvents) {
  const nodes = session.surface.nodes, stop = preparationStop(session, cfg);
  const reserved = new Set(activeRecords(state).flatMap(r => r.mode === 'raw' ? r.sourceSeqs : [r.carrierSeq]));
  const read = summaryMessageReader(session);
  const boundary = event => {
    if (isTaskInjection(event)) return false;
    if (protectedSource(event) || reserved.has(event.seq) || event.data?.source?.form === 'snapshot') return true;
    const message = session.deriveEventMessage(event);
    return !message || hasOpaqueContent(message.content);
  };
  // Track the latest balanced prefix and its work as the segment grows. A
  // short closed segment yields to later work, while the final short segment
  // remains visible to the caller for deferral and progress reporting.
  let run = [], safe = 0, count = 0, tokens = 0, skipped = 0, ready = false, substantive = false;
  for (let i = 0; i < stop; i++) {
    const event = session.eventAt(nodes[i]);
    if (boundary(event)) {
      if (ready && substantive) return run.slice(0, safe);
      run = []; safe = count = tokens = skipped = 0; ready = substantive = false;
      continue;
    }
    if (!run.length && !pairing.before(session, event.seq)) {
      skipped = (skipped + 1) % cfg.digestWindow;
      continue;
    }
    run.push(event);
    substantive ||= !isTaskInjection(event);
    const fresh = preparationMessage(event, read(event));
    if (fresh) { count++; tokens += messageTokens(fresh); }
    if (pairing.after(session, event.seq)) {
      safe = run.length;
      ready = count >= minimumEvents && tokens >= (cfg.prepareContinueTokens || 0);
    }
    if (run.length + skipped >= cfg.digestWindow) {
      if (ready && substantive) return run.slice(0, safe);
      skipped = 0;
    }
  }
  return safe && substantive ? run.slice(0, safe) : null;
}

export function prepareCandidate(session, state, cfg, pairing, { minimumEvents = 0 } = {}) {
  if (cfg.preprocessBoundaries === true) {
    const events = legacyPrepareCandidate(session, state, cfg, pairing, minimumEvents);
    if (events?.some(isTaskInjection)) Object.assign(events, { wholeWindow: true, windowSeqs: events.map(e => e.seq), retainedSeqs: [] });
    return events;
  }
  const index = createSurfaceIndex(session), nodes = index.nodes, stop = preparationStop(session, cfg);
  if (!stop) return null;
  const keep = protectedSeqs(session, state, cfg), owners = new Set(), spans = new Map(), records = activeRecords(state);
  const boundaries = new Int32Array(nodes.length);
  for (const record of records) {
    const span = liveSpan(session, record, index); if (!span) continue;
    spans.set(record.id, span);
    for (const seq of span.seqs) owners.add(seq);
    boundaries[span.start]++; boundaries[span.end]--;
  }
  const summaryRead = summaryMessageReader(session);
  const meaningful = seq => !keep.has(seq) && Boolean(summaryRead(session.eventAt(seq)));
  let first = -1;
  for (let i = 0; i < stop; i++) {
    if (!meaningful(nodes[i]) || owners.has(nodes[i])) continue;
    if (pairing.before(session, nodes[i])) { first = i; break; }
  }
  if (first < 0) return null;
  let crossing = 0;
  for (let i = 0; i < first; i++) crossing += boundaries[i];
  let end = first, lastSafe = -1, members = 0, freshTokens = 0, freshEvents = 0, inputLimited = false;
  for (; end < stop; end++) {
    const seq = nodes[end], e = session.eventAt(seq);
    const message = summaryRead(e), fresh = !keep.has(seq) && !owners.has(seq) && preparationMessage(e, message);
    if (fresh) { freshTokens += messageTokens(fresh); freshEvents++; }
    if (message && !keep.has(seq)) members++;
    crossing += boundaries[end];
    if (!crossing && pairing.after(session, seq)) {
      lastSafe = end;
      // A short first window must grow with new arrivals instead of blocking
      // every later attempt below the minimum text threshold forever.
      if (members >= cfg.digestWindow && freshEvents >= minimumEvents && freshTokens >= (cfg.prepareContinueTokens || 0)) break;
    }
  }
  if (end >= stop) end = lastSafe;
  if (end < first || lastSafe < first) return null;
  const windowSeqs = nodes.slice(first, end + 1), selected = windowSeqs.filter(seq => !keep.has(seq));
  const barrier = carrierBarrier(session, state, cfg);
  if (!selected.some(seq => index.positions.get(seq) > barrier && session.deriveEventMessage(session.eventAt(seq)))) return null;
  const selectedSet = new Set(selected);
  // A previously prepared range is indivisible even when it lies inside this window.
  const parents = records.filter(r => {
    const span = spans.get(r.id); return span && span.seqs.some(seq => selectedSet.has(seq));
  });
  if (parents.some(r => !spans.get(r.id).seqs.every(seq => selectedSet.has(seq)))) return null;
  const events = selected.map(seq => session.eventAt(seq));
  Object.assign(events, { windowSeqs, retainedSeqs: windowSeqs.filter(seq => keep.has(seq)), parents: parents.map(r => r.id), wholeWindow: true, inputLimited });
  return events;
}
export function backlogView(session, state, cfg, index = createSurfaceIndex(session), spans) {
  const keep = protectedSeqs(session, state, cfg), reserved = new Set();
  for (const r of activeRecords(state)) for (const seq of (spans ? spans.get(r) : liveSpan(session, r, index))?.seqs || []) reserved.add(seq);
  const nodes = session.surface.nodes, stop = preparationStop(session, cfg);
  const read = summaryMessageReader(session);
  let events = 0, tokens = 0, recentEvents = 0;
  for (let i = 0; i < nodes.length; i++) {
    const seq = nodes[i], e = session.eventAt(seq), m = preparationMessage(e, read(e));
    if (keep.has(seq) || reserved.has(seq) || !m) continue;
    if (i >= stop) { recentEvents++; continue; }
    events++; tokens += messageTokens(m);
  }
  return { events, estimatedTokens: tokens, recentEvents, protectedEvents: keep.size };
}
export function candidateInput(session, events, lookback) {
  const all = session.snapshotEvents(), read = summaryMessageReader(session, all), firstSeq = events[0].seq;
  const start = all[firstSeq]?.seq === firstSeq ? firstSeq : all.findIndex(e => e.seq === firstSeq);
  const prior = [], retained = new Set(events.retainedSeqs);
  let precedingUser;
  for (let i = start - 1; i >= 0 && (prior.length < lookback || !precedingUser); i--) {
    const e = all[i], user = actualUser(e);
    if (user) precedingUser ??= e;
    if (prior.length < lookback && (user || e.type === 'assistant/message' || e.type === 'tool/result')) prior.push(e);
  }
  const segment = (events.windowSeqs || events.map(e => e.seq)).map(seq => session.eventAt(seq));
  const lastSeq = segment.reduce((last, event) => Math.max(last, event.seq), -1);
  const recent = [];
  for (let i = all.length - 1; i >= 0 && recent.length < 8; i--) if (all[i].seq <= lastSeq && actualUser(all[i])) recent.push(userMessage(all[i]));
  const sources = new Map();
  if (precedingUser) sources.set(precedingUser.seq, precedingUser);
  const material = [], visible = new Set();
  for (const e of segment) {
    const user = actualUser(e), keep = retained.has(e.seq);
    if (user) sources.set(e.seq, e);
    const message = read(e);
    if (!message) continue;
    if (!user && !keep) visible.add(e.seq);
    material.push({ seq: e.seq, at: eventTime(e), type: e.type, protected: keep, reference_only: user,
      text: user ? '[User message archived verbatim; see user_messages for reference only.]'
        : keep ? '[Protected host context retained in place.]' : materialText(message.content, e.seq) });
  }
  const reference = [];
  for (const e of prior.reverse()) {
    const message = read(e);
    if (message) reference.push({ seq: e.seq, type: e.type, text: materialText(message.content, e.seq) });
  }
  return { summary_scope: { source: 'segment', event_seqs: events.filter(e => visible.has(e.seq)).map(e => e.seq), reference_only_fields: ['reference', 'user_messages'] },
    decision_sources: Array.from(sources.values(), e => ({ seq: e.seq, quotes: decisionQuotes(textBlocks(e.data.content)) }))
      .filter(source => source.quotes.some(quote => quote.trim())),
    reference, user_messages: recent.reverse(), segment: material };
}
export function coordinatorInput(session, state, cfg) {
  const index = createSurfaceIndex(session);
  const read = summaryMessageReader(session);
  return {
    summary_scope: { source: 'selected records only', reference_only_fields: ['user_messages', 'recent_events', 'compacted_conversation', 'context'] },
    user_messages: userMessages(session).filter(e => e.seq > (state.fullCompaction?.throughSeq ?? -1)),
    ...(state.fullCompaction ? { compacted_conversation: state.records.find(r => r.id === state.fullCompaction.recordId)?.summary } : {}),
    context: { entries: session.surface.nodes.map((seq, position) => ({ seq, position })), pressureRatio: cfg.pressureRatio ?? null,
      backlog: backlogView(session, state, cfg, index), last_rejection: state.review?.lastRejection || null, summary_target_characters: cfg.summaryTargetChars || 1200 },
    records: activeRecords(state).flatMap(r => {
      const span = liveSpan(session, r, index);
      return span ? [{ id: r.id, version: r.version, position: span.start, representation: r.mode, ranges: r.ranges,
        timeStart: r.timeStart, timeEnd: r.timeEnd, summary: r.summary, documents: r.documents,
        attachments: (r.assets || []).map(describeAsset),
        currentTokens: span.seqs.reduce((n, seq) => n + messageTokens(session.deriveEventMessage(session.eventAt(seq))), 0),
        detailTokens: messageTokens({ role: 'user', content: recordBlocks(r, 'detail') }), briefTokens: messageTokens({ role: 'user', content: recordBlocks(r, 'brief') }),
        originalChars: r.originalChars, detailedChars: recordText(r).length, briefChars: recordText(r, 'brief').length }] : [];
    }),
    recent_events: (cfg.coordinatorRecentEvents ? session.surface.nodes.slice(-cfg.coordinatorRecentEvents) : []).map(seq => {
      const e = session.eventAt(seq), message = read(e); return { seq, type: e.type, text: message ? materialText(message.content, seq) : '[Task state omitted from summary input.]' };
    }),
  };
}

export function newRecord(session, events, prepared, binding, { state, wholeWindow = events.wholeWindow || false } = {}) {
  const seqs = [], originals = [], assetsByEvent = [], parentIds = new Set(events.parents);
  const parents = (state?.records || []).filter(record => parentIds.has(record.id));
  const carriers = new Set(parents.map(record => record.carrierSeq)), sourceSeqs = new Set();
  let timeStart = null, timeEnd = null, originalChars = 0, byMessage;
  for (const e of events) {
    seqs.push(e.seq);
    const at = eventTime(e);
    if (Number.isFinite(at)) { timeStart = Math.min(timeStart ?? at, at); timeEnd = Math.max(timeEnd ?? at, at); }
    const message = session.deriveEventMessage(e);
    if (message && !carriers.has(e.seq)) sourceSeqs.add(e.seq);
    originalChars += contentChars(message?.content);
    attachmentsOf(message?.content, session.id, e.seq, [], assetsByEvent);
    if (actualUser(e)) { originals.push(e); continue; }
    const base = withoutTodo(message);
    if (base?.source?.kind !== 'user' && sourceName(message?.source) !== 'oh-my-dsh:todo-prefix') continue;
    if (!byMessage) {
      byMessage = new Map();
      for (const source of session.snapshotEvents()) if (actualUser(source) && !byMessage.has(source.data.id)) byMessage.set(source.data.id, source);
    }
    const originalSeq = message?.[TODO_META]?.originalSeq, byId = byMessage.get(base?.id);
    const bySeq = Number.isSafeInteger(originalSeq) ? session.eventAt(originalSeq) : null;
    const origin = bySeq && actualUser(bySeq) && (!byId || bySeq.seq < byId.seq) ? bySeq : byId;
    if (origin) originals.push(origin);
  }
  for (const d of prepared.decisions || []) {
    const e = session.eventAt(d.seq);
    if (!actualUser(e) || !textBlocks(e.data.content).includes(d.quote)) throw Error('用户决定来源已改变');
    if (!originals.some(x => x.seq === e.seq)) originals.push(e);
  }
  const userOriginals = combineUsers(parents.flatMap(r => r.userOriginals || []), originals.map(e => ({
    sessionId: session.id, seq: e.seq, at: eventTime(e), content: e.data.content,
  })));
  const assets = combineAssets(parents.flatMap(r => r.assets || []), assetsByEvent);
  for (const parent of parents) for (const seq of parent.originalSeqs || parent.sourceSeqs) sourceSeqs.add(seq);
  for (const original of originals) sourceSeqs.add(original.seq);
  const originalSeqs = [...sourceSeqs].sort((a, b) => a - b);
  if (!originalSeqs.length) throw Error('摘要没有可定位的原文事件，原文保留');
  return { id: randomUUID(), version: 1, mode: 'raw', ...(wholeWindow ? { kind: 'window', retainedSeqs: events.retainedSeqs || [] } : {}),
    sourceSeqs: seqs, sourceHash: sourceHash(session, seqs), originalSeqs,
    ranges: [{ sessionId: session.id, from: originalSeqs[0], to: originalSeqs.at(-1) }],
    timeStart, timeEnd, originalChars,
    ...prepared, documents: [...prepared.documents.filter(d => d.kind !== 'user-original'), ...userDocument(userOriginals)], assets, userOriginals,
    sessionId: session.id, project: binding.project, scope: binding.scope, createdAt: Date.now(), parents: parents.map(r => r.id) };
}
export function recordBlocks(record, mode = 'detail') {
  return [{ type: 'text', text: recordText(record, mode) }, ...(mode === 'detail' ? assetBlocks(record) : [])];
}
