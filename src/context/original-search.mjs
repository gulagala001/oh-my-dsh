import { textBoundary } from '../text-boundary.mjs';
import { frozenJsonValue } from '../frozen-json.mjs';
import { createHash } from 'node:crypto';
import { setImmediate as yieldImmediate } from 'node:timers/promises';
import { deriveEventMessage } from '@deepseek-ai/dsh-session';
import { sourceName } from '../message-source.mjs';

export const ORIGINAL_SEARCH_LIMIT = 5;
export const ORIGINAL_SEARCH_MAX_LIMIT = 20;
export const ORIGINAL_SEARCH_MAX_QUERY = 512;
export const ORIGINAL_SEARCH_MAX_PAGE_BYTES = 24 * 1024;
const CHUNK_SIZE = 32 * 1024, SNIPPET_SIZE = 360;
const echoTools = new Set(['recall', 'memory_search', 'decompress', 'search_context', 'acp_status', 'acp_cache', 'acp_retrieve', 'acp_read_original_image']);
const messageTypes = new Set(['user/message', 'assistant/message', 'tool/result']);
const fold = text => text.replace(/[A-Z][\x00-\x7f]*/g, value => value.toLowerCase());
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const identifier = /^[a-z0-9_./:@-]+$/i;
const wordChar = char => Boolean(char && /[a-z0-9_]/i.test(char));

function validate(args, session) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw Error('原文搜索参数必须是对象');
  if (args.search !== undefined && args.search !== 'original') throw Error('未知搜索范围；原文搜索使用 search=original');
  if (['memory', 'project', 'reference', 'id', 'asset', 'from', 'to'].some(key => args[key] !== undefined)) throw Error('原文搜索不能与摘要、记忆、附件或事件区间读取组合');
  if (typeof args.query !== 'string' || !args.query.trim()) throw Error('原文搜索 query 必须是非空字符串');
  if (args.query.length > ORIGINAL_SEARCH_MAX_QUERY || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(args.query)) throw Error(`原文搜索 query 不能超过 ${ORIGINAL_SEARCH_MAX_QUERY} 字符或包含控制字符`);
  const query = args.query.trim(), terms = [...new Set(fold(query).match(/[\p{L}\p{N}_./:@-]+/gu) || [])];
  if (!terms.length || terms.length > 64) throw Error('原文搜索 query 需要 1 至 64 个文字或标识符词项');
  const limit = args.limit === undefined ? ORIGINAL_SEARCH_LIMIT : args.limit;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > ORIGINAL_SEARCH_MAX_LIMIT) throw Error(`原文搜索 limit 必须是 1 至 ${ORIGINAL_SEARCH_MAX_LIMIT} 的整数`);
  if (args.sessionId !== undefined && (typeof args.sessionId !== 'string' || !args.sessionId.trim() || args.sessionId.length > 512 || /[\u0000-\u001f\u007f]/.test(args.sessionId))) throw Error('原文搜索 sessionId 必须是有效的非空会话 ID');
  if (!session || typeof session.id !== 'string' || !session.id || session.id.length > 512 || typeof session.snapshotEvents !== 'function') throw Error('宿主没有可用的目标会话原始事件快照');
  if (session.header?.id !== undefined && session.header.id !== session.id) throw Error('目标会话头部与 sessionId 不一致');
  if (args.sessionId !== undefined && args.sessionId !== session.id) throw Error('原文搜索 sessionId 与目标会话不一致');
  if (args.cursor !== undefined && (typeof args.cursor !== 'string' || !args.cursor || args.cursor.length > 2048)) throw Error('原文搜索 cursor 必须是返回的非空游标');
  return { query, terms, limit };
}

function decodeCursor(value) {
  if (value === undefined) return null;
  try {
    if (!/^[a-z0-9_-]+$/i.test(value)) throw Error();
    const raw = Buffer.from(value, 'base64url');
    if (raw.toString('base64url') !== value) throw Error();
    const cursor = JSON.parse(raw.toString('utf8'));
    if (cursor?.v !== 1 || !Number.isSafeInteger(cursor.through) || cursor.through < 1
      || !Number.isSafeInteger(cursor.seq) || cursor.seq < 0 || cursor.seq >= cursor.through
      || !Number.isSafeInteger(cursor.score) || cursor.score < 0 || cursor.score > 400000
      || !['generation', 'query', 'snapshot'].every(key => typeof cursor[key] === 'string' && /^[a-f0-9]{64}$/.test(cursor[key]))) throw Error();
    return cursor;
  } catch { throw Error('原文搜索 cursor 无效；请使用本次搜索返回的 nextCursor'); }
}

// Validate before opening an explicitly selected archive. Snapshot identity is
// checked again by searchOriginal after the resolved read-only target exists.
export function validateOriginalSearchArgs(args, targetId) {
  const value = validate(args, { id: targetId, snapshotEvents() {} });
  const cursor = decodeCursor(args.cursor);
  if (cursor && cursor.query !== digest([value.query, value.limit])) throw Error('原文搜索 cursor 不属于此查询或 limit；请重新搜索');
  return value;
}

const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const callId = value => typeof value === 'string' && value.length > 0 && value.length <= 512 && !/[\u0000-\u001f\u007f]/.test(value);

function jsonArguments(value) {
  const pending = [value], seen = new Set();
  while (pending.length) {
    const item = pending.pop();
    if (item === null || typeof item === 'string' || typeof item === 'boolean') continue;
    if (typeof item === 'number') { if (Number.isFinite(item)) continue; return false; }
    if (!item || typeof item !== 'object' || seen.has(item)) return false;
    seen.add(item);
    if (!Array.isArray(item) && ![Object.prototype, null].includes(Object.getPrototypeOf(item))) return false;
    const values = Object.values(item);
    if (Array.isArray(item) && values.length !== item.length) return false;
    for (const child of values) pending.push(child);
  }
  return true;
}

function dispatchContent(blocks, calls) {
  if (!Array.isArray(blocks)) return false;
  const pending = [...blocks].reverse(), seen = new Set(), nested = new Map();
  // Validation is synchronous. Keep only this dispatch's overrides instead of
  // copying every earlier call for each PTC result in a long session. Nothing
  // is published to calls until the complete dispatch has passed validation.
  const lookup = { get: id => nested.has(id) ? nested.get(id) : calls.get(id) };
  while (pending.length) {
    const block = pending.pop();
    if (!record(block) || seen.has(block)) return false;
    seen.add(block);
    if (block.type === 'tool-call' && callId(block.id) && callId(block.name)) nested.set(block.id, block.name);
    if (echoValue(block, lookup)) continue;
    if (['text', 'reasoning'].includes(block.type)) { if (typeof block.text !== 'string') return false; }
    else if (block.type === 'tool-call') {
      if (!callId(block.id) || !callId(block.name) || !jsonArguments(block.arguments)) return false;
    } else if (block.type === 'tool-result') {
      if (!callId(block.toolCallId) || !Array.isArray(block.content) || (block.isError !== undefined && typeof block.isError !== 'boolean')) return false;
      for (let index = block.content.length - 1; index >= 0; index--) pending.push(block.content[index]);
    } else if (['image', 'file'].includes(block.type)) {
      const ref = block.attachment;
      if (!record(ref) || !callId(ref.attachmentId) || !Number.isSafeInteger(ref.bytes) || ref.bytes < 0
        || (ref.name !== undefined && !callId(ref.name))) return false;
      if (block.type === 'file' && !callId(ref.name)) return false;
      if (block.type === 'image' && (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(ref.mediaType)
        || !Number.isSafeInteger(ref.width) || ref.width < 1 || !Number.isSafeInteger(ref.height) || ref.height < 1)) return false;
    } else return false;
  }
  return true;
}

function dispatchIdentity(data, calls) {
  if (!record(data) || !['rootCallId', 'parentCallId', 'subCallId', 'name'].every(key => callId(data[key]))) return false;
  const prefix = `${data.parentCallId}:ptc:`, ordinal = data.subCallId.slice(prefix.length);
  return data.subCallId.startsWith(prefix) && /^[1-9][0-9]*$/.test(ordinal) && Number.isSafeInteger(Number(ordinal))
    && calls.get(data.parentCallId) === 'run_code' && calls.has(data.rootCallId) && !echoTools.has(calls.get(data.rootCallId));
}

function nativeDispatch(event, calls) {
  const data = event.data;
  if (typeof data.isError !== 'boolean' || !Object.hasOwn(data, 'arguments')
    || !jsonArguments(data.arguments) || !dispatchContent(data.content, calls)) return null;
  if (data.error !== undefined && (!data.isError || !record(data.error) || !callId(data.error.name) || !callId(data.error.code)
    || (data.error.reason !== undefined && typeof data.error.reason !== 'string'))) return null;
  // The PTC value is transient. Only the SDK's durable content and dispatched
  // arguments are original material; presentation meta and error detail are not.
  return { id: data.subCallId, role: 'tool', toolCallId: data.subCallId, isError: data.isError,
    content: data.content, dispatch: { rootCallId: data.rootCallId, parentCallId: data.parentCallId, name: data.name, arguments: data.arguments } };
}

// Only accepted logged events grant source access. Display text never expands
// this session's prefix, and log-only PTC outcomes need no surface projection.
function originalMessage(event, calls) {
  let message;
  if (event.type === 'tool/call') {
    const data = event.data;
    if (record(data) && callId(data.callId) && callId(data.name) && typeof data.arguments === 'string') calls.set(data.callId, data.name);
    return null;
  }
  if (event.type === 'tool/ptc-dispatch') {
    // A legal SDK dispatch belongs to a logged run_code call in this prefix.
    // Do not authorize fabricated log-only records or follow a parent session.
    if (!dispatchIdentity(event.data, calls)) return null;
    // Echo calls grant no source material: do not traverse their arguments or
    // nested content even to construct a searchable message.
    if (echoTools.has(event.data.name)) {
      calls.set(event.data.subCallId, event.data.name);
      return null;
    }
    message = nativeDispatch(event, calls);
    if (!message) return null;
    calls.set(message.toolCallId, message.dispatch.name);
    registerCalls(message.content, calls);
  } else {
    if (!messageTypes.has(event.type)) return null;
    const logged = event.type === 'user/message' ? event.data : event.data?.message;
    const role = event.type === 'tool/result' ? 'tool' : event.type.split('/')[0];
    if (!record(logged) || logged.role !== role || !Array.isArray(logged.content)
      || (logged.source !== undefined && (!record(logged.source) || (logged.source.kind !== undefined && typeof logged.source.kind !== 'string')))) return null;
    // Use the native unprojected reader, not a live surface or canonical value.
    message = deriveEventMessage(event);
    if (!message || !['user', 'assistant', 'tool'].includes(message.role) || sourceName(message.source)) return null;
    if (message.role === 'assistant') registerCalls(message.content, calls);
  }
  if (message.role === 'tool' && echoTools.has(calls.get(message.toolCallId ?? message.source?.callId))) return null;
  return message;
}

function echoValue(value, calls) {
  if (typeof value === 'string' && /^\s*[\[{]/.test(value)) {
    try { value = JSON.parse(value); } catch { return false; }
  }
  return record(value) && (echoTools.has(value.name) || value.search === 'original'
    || echoTools.has(calls.get(value.toolCallId)));
}

function* argumentParts(value, path, calls) {
  if (typeof value === 'string') {
    // PTC arguments are JSON values; native assistant calls may carry the same
    // structure serialized as JSON. Do not let nested recall echoes re-enter it.
    if (/^\s*[\[{]/.test(value)) {
      let parsed;
      try { parsed = JSON.parse(value); } catch {}
      if (parsed !== undefined) { yield* argumentParts(parsed, path, calls); return; }
    }
    yield { text: value, path, kind: 'tool-call' };
  } else if (value && typeof value === 'object') {
    if (echoValue(value, calls)) return;
    const attachment = argumentAttachment(value);
    if (attachment) { yield attachmentPart(attachment, path); return; }
    for (const [key, child] of Object.entries(value)) {
      if (echoValue(child, calls)) continue;
      yield { text: key, path: [...path, key], kind: 'tool-call' };
      yield* argumentParts(child, [...path, key], calls);
    }
  } else if (value !== undefined) yield { text: JSON.stringify(value), path, kind: 'tool-call' };
}

function argumentAttachment(value) {
  if (['image', 'file'].includes(value.type)) return value;
  if (record(value.attachment)) return { type: typeof value.attachment.mediaType === 'string' && value.attachment.mediaType.startsWith('image/') ? 'image' : 'file', attachment: value.attachment };
  if (typeof value.attachmentId === 'string') return { type: typeof value.mediaType === 'string' && value.mediaType.startsWith('image/') ? 'image' : 'file', attachment: value };
  return null;
}

function attachmentReference(block, path) {
  const reference = {}, original = block.attachment || {};
  for (const key of ['attachmentId', 'name', 'mediaType', 'bytes', 'width', 'height']) {
    const value = original[key] ?? (key === 'name' ? block.name : undefined);
    if (typeof value === 'string' && value.length <= 512) reference[key] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) reference[key] = value;
  }
  return { type: String(block.type).slice(0, 64), path, reference, contentsRead: false };
}

function attachmentPart(block, path) {
  const attachment = attachmentReference(block, path);
  return { text: Object.values(attachment.reference).filter(value => typeof value === 'string').join('\n'), path, kind: 'attachment-reference', attachment };
}

function* contentParts(blocks, calls, path = [], isError = false) {
  if (!Array.isArray(blocks)) return;
  for (const [index, block] of blocks.entries()) {
    if (!record(block)) continue;
    const at = [...path, index];
    // Reasoning is durable, but is not a full-text recall source.
    if (block.type === 'reasoning' || echoValue(block, calls)) continue;
    if (block.type === 'text') {
      if (typeof block.text !== 'string') continue;
      const text = originalArgument(block.text, calls);
      if (text !== excludedArgument) yield { text, path: at, kind: block.type, isError };
    } else if (block.type === 'tool-call') {
      yield { text: block.name || '', path: at, kind: 'tool-call', isError };
      yield* argumentParts(block.arguments, [...at, 'arguments'], calls);
    } else if (block.type === 'tool-result') {
      yield* contentParts(block.content, calls, at, isError || block.isError === true);
    } else if (['image', 'file'].includes(block.type)) yield attachmentPart(block, at);
  }
}

function registerCalls(blocks, calls) {
  if (!Array.isArray(blocks)) return;
  for (const block of blocks) {
    if (!record(block)) continue;
    if (block.type === 'tool-call' && typeof block.id === 'string') calls.set(block.id, block.name);
    else if (block.type === 'tool-result' && !echoValue(block, calls)) registerCalls(block.content, calls);
  }
}

function* messageParts(message, calls) {
  if (message.dispatch) {
    yield { text: message.dispatch.name, path: ['name'], kind: 'tool-call' };
    yield* argumentParts(message.dispatch.arguments, ['arguments'], calls);
  }
  yield* contentParts(message.content, calls, message.dispatch ? ['content'] : [], message.isError === true);
}

const excludedArgument = Symbol('recall echo');
function originalArgument(value, calls) {
  if (typeof value === 'string' && /^\s*[\[{]/.test(value)) {
    let parsed;
    try { parsed = JSON.parse(value); } catch {}
    if (parsed !== undefined) {
      const clean = originalArgument(parsed, calls);
      if (clean === excludedArgument) return clean;
      return JSON.stringify(clean) === JSON.stringify(parsed) ? value : JSON.stringify(clean);
    }
  }
  if (!value || typeof value !== 'object') return value;
  if (echoValue(value, calls)) return excludedArgument;
  const attachment = argumentAttachment(value);
  if (attachment) return { type: attachment.type, attachment: attachmentReference(attachment, []).reference };
  if (Array.isArray(value)) return value.map(child => originalArgument(child, calls)).filter(child => child !== excludedArgument);
  return Object.fromEntries(Object.entries(value).flatMap(([key, child]) => {
    const clean = originalArgument(child, calls);
    return clean === excludedArgument ? [] : [[key, clean]];
  }));
}
const argumentText = (value, calls) => {
  const clean = originalArgument(value, calls);
  return clean === excludedArgument ? '[recall echo excluded]' : typeof clean === 'string' ? clean : JSON.stringify(clean);
};
function originalText(blocks, calls) {
  if (!Array.isArray(blocks)) return '';
  return blocks.flatMap(block => {
    if (!record(block) || echoValue(block, calls)) return [];
    if (block.type === 'text') {
      if (typeof block.text !== 'string') return [];
      const clean = originalArgument(block.text, calls);
      return clean === excludedArgument ? [] : [clean];
    }
    if (block.type === 'tool-call') return [`${block.name}(${argumentText(block.arguments, calls)})`];
    if (block.type === 'tool-result') return [(block.isError ? '[error] ' : '') + originalText(block.content, calls)];
    if (['image', 'file'].includes(block.type)) return [`[${block.type} attachment reference; contents not read] ${JSON.stringify(attachmentReference(block, []).reference)}`];
    return [];
  }).join('\n');
}

// Shared only by original search and explicit original-text retrieval. This is
// not a Dream generation source and never opens a session, index or attachment.
export function originalEvent(event, calls = new Map(), includeText = true) {
  const message = originalMessage(event, calls);
  if (!message || !includeText) return null;
  const attachments = [];
  for (const part of messageParts(message, calls)) if (part.attachment) attachments.push(part.attachment);
  const body = (message.isError ? '[error] ' : '') + originalText(message.content, calls);
  const text = message.dispatch ? `${message.dispatch.name}(${argumentText(message.dispatch.arguments, calls)})\n${body}` : body;
  return { text, ...(message.role === 'tool' ? { isError: message.isError === true } : {}), ...(attachments.length ? { attachments } : {}) };
}

function foldedPattern(term) {
  // Match only ASCII case pairs, just like fold(), without copying every
  // history chunk. Explicit pairs leave all Unicode characters unchanged.
  if (!/[a-z]/.test(term)) return null;
  return new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[a-z]/g, char => `[${char}${char.toUpperCase()}]`), 'g');
}

function findTerm(chunk, term, offset, original, pattern) {
  if (pattern) pattern.lastIndex = 0;
  let at = pattern ? pattern.exec(chunk)?.index ?? -1 : chunk.indexOf(term);
  while (at >= 0) {
    const pos = offset + at;
    if (!identifier.test(term) || ((!wordChar(term[0]) || !wordChar(original[pos - 1]))
      && (!wordChar(term.at(-1)) || !wordChar(original[pos + term.length])))) return pos;
    if (pattern) pattern.lastIndex = at + 1;
    at = pattern ? pattern.exec(chunk)?.index ?? -1 : chunk.indexOf(term, at + 1);
  }
  return -1;
}

function snippet(part, at, length) {
  const context = Math.min(100, Math.max(0, SNIPPET_SIZE - length));
  const start = textBoundary(part.text, Math.max(0, at - context), 1);
  const end = textBoundary(part.text, Math.min(part.text.length, start + SNIPPET_SIZE));
  return { text: part.text.slice(start, end), offset: start, path: [...part.path], kind: part.kind,
    before: start > 0, after: end < part.text.length, ...(part.isError ? { isError: true } : {}) };
}

const compare = (a, b) => b.score - a.score || a.seq - b.seq;
const after = (candidate, cursor) => !cursor || compare(candidate, cursor) > 0;
const cursorFor = value => Buffer.from(JSON.stringify(value)).toString('base64url');

// Cache only proven immutable accepted prefixes, never arbitrary mutable facades.
// Each caller still resolves/authorizes its Session and takes a fresh snapshot.
let originalIndexes = new WeakMap();
const liveIndexes = new Set();
const INDEX_MAX_BYTES = 8 * 1024 * 1024, INDEX_MAX_EVENTS = 4096, INDEX_IDLE_MS = 30_000;
export function clearOriginalSearchCache() {
  for (const index of liveIndexes) clearTimeout(index.timer);
  liveIndexes.clear(); originalIndexes = new WeakMap();
}
const samePath = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const isAsciiWord = c => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95;
const foldChar = c => (c >= 65 && c <= 90) ? c + 32 : c;

function indexParts(parts, seq, words, bigrams) {
  const seenWords = new Set(), seenBigrams = new Set();
  for (const part of parts) {
    const text = part.text, len = text.length;
    let wStart = -1, prevCp = -1;
    for (let i = 0; i < len; ) {
      const c = text.charCodeAt(i);
      const isPair = c >= 0xd800 && c <= 0xdbff && i + 1 < len && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00;
      const cp = isPair ? (((c - 0xd800) << 10) + (text.charCodeAt(i + 1) - 0xdc00) + 0x10000) : c;
      if (!isPair && isAsciiWord(c)) {
        if (wStart < 0) wStart = i;
      } else if (wStart >= 0) {
        const w = text.slice(wStart, i).toLowerCase();
        if (!seenWords.has(w)) {
          seenWords.add(w);
          let list = words.get(w); if (!list) { list = []; words.set(w, list); }
          list.push(seq);
        }
        wStart = -1;
      }
      if (prevCp >= 0 && (prevCp >= 128 || cp >= 128)) {
        const bg = String.fromCodePoint(foldChar(prevCp), foldChar(cp));
        if (!seenBigrams.has(bg)) {
          seenBigrams.add(bg);
          let list = bigrams.get(bg); if (!list) { list = []; bigrams.set(bg, list); }
          list.push(seq);
        }
      }
      prevCp = cp;
      i += isPair ? 2 : 1;
    }
    if (wStart >= 0) {
      const w = text.slice(wStart).toLowerCase();
      if (!seenWords.has(w)) {
        seenWords.add(w);
        let list = words.get(w); if (!list) { list = []; words.set(w, list); }
        list.push(seq);
      }
    }
  }
}

function intersectPostings(a, b, limit) {
  const out = [];
  let i = 0, j = 0;
  const al = a.length, bl = b.length;
  while (i < al && j < bl) {
    const va = a[i]; if (va >= limit) break;
    const vb = b[j]; if (vb >= limit) break;
    if (va === vb) { out.push(va); i++; j++; }
    else if (va < vb) i++;
    else j++;
  }
  return out;
}

function slicePostings(list, limit) {
  if (!list || !list.length) return [];
  if (list[list.length - 1] < limit) return list;
  let lo = 0, hi = list.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (list[mid] < limit) lo = mid + 1; else hi = mid; }
  return list.slice(0, lo);
}

function unionPostings(lists, limit) {
  if (lists.length === 1) return slicePostings(lists[0], limit);
  const seen = new Set();
  for (const list of lists) {
    if (!list) continue;
    for (let i = 0; i < list.length; i++) {
      const v = list[i]; if (v >= limit) break;
      seen.add(v);
    }
  }
  return [...seen].sort((x, y) => x - y);
}

function candidateSeqs(prepared, query, terms, grams, cachedThrough) {
  if (!prepared || !cachedThrough) return null;
  const lists = [];
  // Word-boundary pruning is strictly sound only when the full query itself
  // enforces identifier boundaries (otherwise an exact phrase like "foo bar"
  // can match inside "xfoo barz" without word boundaries on its outer edges).
  const queryIsIdentifier = identifier.test(query);
  for (const term of terms) {
    if (queryIsIdentifier && identifier.test(term)) {
      const runs = term.match(/[a-z0-9_]+/g);
      if (runs?.length) {
        for (const run of runs) {
          const p = prepared.words.get(run);
          if (!p) return [];
          lists.push(p);
        }
      }
    } else if (grams.has(term)) {
      const values = grams.get(term);
      const need = Math.ceil(0.75 * values.length);
      const probeCount = values.length - need + 1;
      const probeLists = [];
      for (let k = 0; k < probeCount; k++) {
        const p = prepared.bigrams.get(values[k]);
        if (p) probeLists.push(p);
      }
      if (!probeLists.length) return [];
      lists.push(unionPostings(probeLists, cachedThrough));
    } else {
      const chars = Array.from(term);
      for (let i = 0; i + 1 < chars.length; i++) {
        const c0 = chars[i].codePointAt(0), c1 = chars[i + 1].codePointAt(0);
        if (c0 >= 128 || c1 >= 128) {
          const p = prepared.bigrams.get(chars[i] + chars[i + 1]);
          if (!p) return [];
          lists.push(p);
        }
      }
    }
  }
  if (!lists.length) return null;
  lists.sort((a, b) => a.length - b.length);
  let acc = slicePostings(lists[0], cachedThrough);
  for (let i = 1; i < lists.length && acc.length; i++) {
    acc = intersectPostings(acc, lists[i], cachedThrough);
  }
  return acc;
}

async function originalIndex(session, events, through, generation, signal) {
  if (!Object.isFrozen(events)) return null;
  const cache = originalIndexes;
  let previous = cache.get(session);
  const target = Math.min(through, INDEX_MAX_EVENTS);
  if (previous) {
    const records = previous.records;
    if (previous.generation !== generation || records.length > events.length) previous = undefined;
    else if (previous.eventsRef.deref() !== events && records.some((rec, i) => rec.event.deref() !== events[i])) previous = undefined;
  }
  if (previous && (previous.records.length >= target || previous.capped)) {
    // Fresh arrays can contain getters. Compare their values on every call,
    // and reserve the identity shortcut for descriptor-verified snapshots.
    previous.timer?.refresh?.();
    return previous;
  }
  if (previous && previous.eventsRef.deref() !== events && previous.records.some((rec, i) =>
    Object.getOwnPropertyDescriptor(events, i)?.value !== rec.event.deref())) return null;
  const records = previous?.records ?? [], startLength = records.length;
  const calls = previous ? previous.calls : new Map();
  const words = previous ? previous.words : new Map();
  const bigrams = previous ? previous.bigrams : new Map();
  const hash = records.at(-1)?.hash.copy() ?? createHash('sha256');
  const pendingRecords = [], pendingCalls = new Map();
  let bytes = previous?.bytes ?? 0, capped = false, work = 0, sliceStart = performance.now();
  const cooperate = async () => {
    signal?.throwIfAborted();
    if (++work >= 64) {
      work = 0;
      if (performance.now() - sliceStart >= 2) { await yieldImmediate(); signal?.throwIfAborted(); sliceStart = performance.now(); }
    }
  };
  for (let index = records.length; index < target; index++) {
    await cooperate();
    // Object.freeze permits accessor properties. Only cache fixed data slots.
    const slot = Object.getOwnPropertyDescriptor(events, index);
    if (!slot || !Object.hasOwn(slot, 'value')) return null;
    const event = slot.value;
    if (!event || event.seq !== index) throw Error('目标会话原始事件序列不完整');
    if (!frozenJsonValue(event)) return null;
    const updates = new Map(), nextCalls = {
      get: id => updates.has(id) ? updates.get(id) : pendingCalls.has(id) ? pendingCalls.get(id) : calls.get(id),
      has: id => updates.has(id) || pendingCalls.has(id) || calls.has(id),
      set(id, name) { updates.set(id, name); return this; },
    }, message = originalMessage(event, nextCalls);
    const parts = message ? [...messageParts(message, nextCalls)] : [];
    const weight = 512 + parts.reduce((sum, part) => sum + part.text.length * 2 + 160, 0);
    if (bytes + weight > INDEX_MAX_BYTES) { capped = true; break; }
    hash.update(JSON.stringify([event.seq, event.type, message?.id, message?.role, message?.source, message?.toolCallId, message?.isError,
      message?.dispatch && [message.dispatch.rootCallId, message.dispatch.parentCallId, message.dispatch.name]]));
    for (const part of parts) {
      await cooperate();
      hash.update(JSON.stringify([part.path, part.kind, part.text.length, part.attachment, part.isError]));
      for (let offset = 0; offset < part.text.length; offset += CHUNK_SIZE) {
        await cooperate(); hash.update(part.text.slice(offset, offset + CHUNK_SIZE), 'utf16le');
      }
    }
    pendingRecords.push({ seq: index, event: new WeakRef(event), message: message ? { role: message.role, isError: message.isError } : null, parts, hash: hash.copy(), digestHex: null, updates });
    for (const [id, name] of updates) pendingCalls.set(id, name);
    bytes += weight;
  }
  signal?.throwIfAborted();
  // Another reader may have published a different fork at the same offsets.
  // Fall back to this request's own snapshot instead of mixing call identities.
  if (cache !== originalIndexes || records.length !== startLength || (previous && cache.get(session) !== previous)) return null;
  for (const { updates, ...stored } of pendingRecords) {
    records.push(stored);
    if (stored.parts.length) indexParts(stored.parts, stored.seq, words, bigrams);
    for (const [id, name] of updates) calls.set(id, name);
  }
  if (previous) {
    previous.bytes = bytes; previous.capped = previous.capped || capped; previous.eventsRef = new WeakRef(events);
    previous.timer?.refresh?.();
    return previous;
  }
  const index = { generation, records, calls, words, bigrams, bytes, capped, owner: new WeakRef(session), eventsRef: new WeakRef(events), queryCache: new Map() };
  const prior = originalIndexes.get(session);
  clearTimeout(prior?.timer); liveIndexes.delete(prior);
  originalIndexes.set(session, index); liveIndexes.add(index);
  while (liveIndexes.size > 3) {
    const old = liveIndexes.values().next().value, owner = old.owner.deref();
    clearTimeout(old.timer); liveIndexes.delete(old);
    if (owner && originalIndexes.get(owner) === old) originalIndexes.delete(owner);
  }
  index.timer = setTimeout(() => {
    const owner = index.owner.deref(); liveIndexes.delete(index);
    if (owner && originalIndexes.get(owner) === index) originalIndexes.delete(owner);
  }, INDEX_IDLE_MS);
  index.timer.unref();
  return index;
}

/** Search one already-resolved session; never open parents, catalogs or sidecars.
 * A read-only facade needs id, header, inheritedEventCount and snapshotEvents().
 * Continuations scan the original fixed prefix, so logging this recall and later
 * appends cannot skip/repeat hits. A fresh search includes those new events.
 * A bounded, short-lived index reuses only deeply immutable accepted prefixes;
 * mutable snapshots use the original scanning path, including cursor hashing.
 */
export async function searchOriginal(session, args = {}, { signal } = {}) {
  signal?.throwIfAborted();
  const { query, terms, limit } = validate(args, session), cursor = decodeCursor(args.cursor);
  const inherited = session.inheritedEventCount ?? 0;
  if (!Number.isSafeInteger(inherited) || inherited < 0) throw Error('目标会话的冻结继承范围无效');
  const generation = digest([session.id, session.header?.version, session.header?.createdAt, session.header?.parentSession, Boolean(session.header?.isSeeded), inherited]);
  const queryDigest = digest([query, limit]);
  if (cursor && (cursor.generation !== generation || cursor.query !== queryDigest)) throw Error('原文搜索 cursor 不属于此会话、查询或 limit；请重新搜索');
  const events = session.snapshotEvents();
  if (!Array.isArray(events)) throw Error('宿主没有返回可读取的原始事件快照');
  const through = cursor?.through ?? events.length;
  if (through > events.length || inherited > events.length) throw Error('原文搜索快照已变化；请重新搜索');
  const prepared = await originalIndex(session, events, through, generation, signal);
  const cachedThrough = Math.min(through, prepared?.records.length ?? 0);
  const fullCached = Boolean(prepared) && cachedThrough === through;
  const queryCacheKey = fullCached ? `${queryDigest}\0${through}\0${inherited}\0${args.cursor ?? ''}` : null;
  if (queryCacheKey) {
    const cachedPage = prepared.queryCache.get(queryCacheKey);
    if (cachedPage) {
      prepared.queryCache.delete(queryCacheKey); prepared.queryCache.set(queryCacheKey, cachedPage);
      signal?.throwIfAborted();
      return structuredClone(cachedPage);
    }
  }
  const hash = fullCached ? null : (cachedThrough ? prepared.records[cachedThrough - 1].hash.copy() : createHash('sha256'));
  const calls = fullCached ? null : new Map(prepared?.calls), best = [];
  const foldedQuery = fold(query), grams = new Map();
  for (const term of terms) if (/^\p{Script=Han}{3,}$/u.test(term)) {
    const chars = Array.from(term);
    grams.set(term, [...new Set(chars.slice(0, -1).map((char, index) => char + chars[index + 1]))]);
  }
  const fuzzyTerms = terms.filter(term => !grams.has(term));
  const foldedQueryPattern = foldedPattern(foldedQuery);
  const queryHasAsciiLetters = /[a-z]/i.test(query);
  const patterns = new Map();
  patterns.set(foldedQuery, foldedQueryPattern);
  for (const term of terms) if (!patterns.has(term)) patterns.set(term, foldedPattern(term));
  const overlap = Math.max(query.length, ...terms.map(term => term.length), 2) - 1;
  const pruned = cachedThrough ? candidateSeqs(prepared, query, terms, grams, cachedThrough) : null;
  let work = 0, totalMatches = 0, cursorHit = !cursor, sliceStart = performance.now();
  const shouldYield = () => {
    signal?.throwIfAborted();
    if (++work >= 64) {
      work = 0;
      if (performance.now() - sliceStart >= 2) return true;
    }
    return false;
  };
  const scanRange = async (seqList, startIdx, endIdx) => {
    const count = seqList ? seqList.length : (endIdx - startIdx);
    for (let pos = 0; pos < count; pos++) {
      if (shouldYield()) { await yieldImmediate(); signal?.throwIfAborted(); sliceStart = performance.now(); }
      const index = seqList ? seqList[pos] : (startIdx + pos);
      const event = events[index];
      if (!event || event.seq !== index) throw Error('目标会话原始事件序列不完整');
      const cached = index < cachedThrough ? prepared.records[index] : undefined;
      const message = cached ? cached.message : originalMessage(event, calls);
      if (!cached) hash.update(JSON.stringify([event.seq, event.type, message?.id, message?.role, message?.source, message?.toolCallId, message?.isError,
        message?.dispatch && [message.dispatch.rootCallId, message.dispatch.parentCallId, message.dispatch.name]]));
      if (!message) continue;
      let found, gramHits;
      const marks = [], attachments = [];
      let exact = false, foldedExact = false, foundCount = 0;
      const singleFoldedTerm = terms.length === 1 && terms[0] === foldedQuery;
      const mark = (part, at, length, priority = false) => {
        if (at < 0) return;
        const entry = snippet(part, at, length);
        if (marks.some(old => samePath(old.path, entry.path) && Math.abs(old.offset - entry.offset) < SNIPPET_SIZE / 2)) return;
        if (priority) marks.unshift(entry); else marks.push(entry);
        marks.splice(2);
      };
      for (const part of cached ? cached.parts : messageParts(message, calls)) {
        if (shouldYield()) { await yieldImmediate(); signal?.throwIfAborted(); sliceStart = performance.now(); }
        if (!cached) hash.update(JSON.stringify([part.path, part.kind, part.text.length, part.attachment, part.isError]));
        if (part.attachment && attachments.length < 2) attachments.push(structuredClone(part.attachment));
        const plen = part.text.length;
        for (let offset = 0; offset < plen; offset += CHUNK_SIZE) {
          if (shouldYield()) { await yieldImmediate(); signal?.throwIfAborted(); sliceStart = performance.now(); }
          const text = plen <= CHUNK_SIZE ? part.text : part.text.slice(offset, offset + CHUNK_SIZE + overlap);
          if (!cached) hash.update(plen <= CHUNK_SIZE ? part.text : part.text.slice(offset, offset + CHUNK_SIZE), 'utf16le');
          if (!exact) { const at = findTerm(text, query, offset, part.text); if (at >= 0) { exact = true; mark(part, at, query.length, true); } }
          let foldedAt;
          if (!foldedExact) {
            if (!queryHasAsciiLetters) {
              if (exact) { foldedExact = true; foldedAt = 0; }
              else foldedAt = -1;
            } else {
              foldedAt = findTerm(text, foldedQuery, offset, part.text, foldedQueryPattern);
              if (foldedAt >= 0) { foldedExact = true; mark(part, foldedAt, query.length, true); }
            }
          }
          if (singleFoldedTerm) {
            if (!foundCount && (exact || foldedExact)) foundCount = 1;
          } else {
            for (const term of terms) {
              if (found?.has(term)) continue;
              const at = term === foldedQuery && foldedAt !== undefined ? foldedAt : findTerm(text, term, offset, part.text, patterns.get(term));
              if (at >= 0) { (found ??= new Set()).add(term); foundCount++; mark(part, at, term.length); }
            }
          }
          if (grams.size) {
            gramHits ??= new Map();
            for (const [term, values] of grams) {
              let hits = gramHits.get(term);
              for (const gram of values) if (!hits?.has(gram)) { const at = text.indexOf(gram); if (at >= 0) { (hits ??= new Set()).add(gram); mark(part, offset + at, gram.length); } }
              if (hits) gramHits.set(term, hits);
            }
          }
        }
      }
      let score = exact ? 400000 : foldedExact ? 390000 : foundCount === terms.length ? 300000 : 0;
      if (!score && grams.size && fuzzyTerms.every(term => found?.has(term))) {
        const ratios = [...grams].map(([term, values]) => found?.has(term) ? 1 : (gramHits?.get(term)?.size || 0) / values.length);
        if (ratios.every(ratio => ratio >= 0.75)) score = 200000 + Math.floor(1000 * Math.min(...ratios));
      }
      if (!score) continue;
      totalMatches++;
      const candidate = { seq: event.seq, score };
      if (cursor && compare(candidate, cursor) === 0) cursorHit = true;
      if (!after(candidate, cursor)) continue;
      if (best.length > limit && compare(candidate, best[limit]) >= 0) continue;
      const result = { ...candidate, sessionId: session.id, role: message.role, type: event.type, inherited: event.seq < inherited,
        from: event.seq, to: event.seq, recall: { sessionId: session.id, from: event.seq, to: event.seq }, snippets: marks,
        ...(message.role === 'tool' ? { isError: message.isError === true } : {}), ...(attachments.length ? { attachments } : {}) };
      let at = best.length;
      while (at && compare(result, best[at - 1]) < 0) at--;
      best.splice(at, 0, result);
      if (best.length > limit + 1) best.pop();
    }
  };
  if (pruned !== null) {
    if (pruned.length) await scanRange(pruned, 0, 0);
    if (cachedThrough < through) await scanRange(null, cachedThrough, through);
  } else {
    await scanRange(null, 0, through);
  }
  signal?.throwIfAborted();
  const snapshot = fullCached
    ? (cachedThrough ? (prepared.records[cachedThrough - 1].digestHex ??= prepared.records[cachedThrough - 1].hash.copy().digest('hex')) : createHash('sha256').digest('hex'))
    : hash.digest('hex');
  if (cursor && cursor.snapshot !== snapshot) throw Error('原文搜索快照已变化；请重新搜索');
  if (!cursorHit) throw Error('原文搜索 cursor 的位置无效；请重新搜索');
  const selected = [], base = { search: 'original', sessionId: session.id, query, limit, through, totalMatches };
  const continuation = last => cursorFor({ v: 1, generation, query: queryDigest, snapshot, through, score: last.score, seq: last.seq });
  // The response is a JSON array plus an ASCII base64url cursor. Count each
  // UTF-8 member once instead of serializing every growing prefix.
  let bytes = Buffer.byteLength(JSON.stringify({ ...base, results: [], nextCursor: null })) - 4;
  for (const result of best.slice(0, limit)) {
    const cursorBytes = best.length > selected.length + 1 ? continuation(result).length + 2 : 4;
    bytes += (selected.length ? 1 : 0) + Buffer.byteLength(JSON.stringify(result));
    if (bytes + cursorBytes > ORIGINAL_SEARCH_MAX_PAGE_BYTES) break;
    selected.push(result);
  }
  if (best.length && !selected.length) throw Error('原文搜索单项引用超过输出上限；请缩短查询或使用事件区间回查');
  const page = { ...base, results: selected, nextCursor: best.length > selected.length ? continuation(selected.at(-1)) : null };
  if (queryCacheKey) {
    if (prepared.queryCache.size >= 32) prepared.queryCache.delete(prepared.queryCache.keys().next().value);
    prepared.queryCache.set(queryCacheKey, structuredClone(page));
  }
  return page;
}

export function originalSearchContent(result) {
  return [{ type: 'text', text: JSON.stringify(result) }];
}
