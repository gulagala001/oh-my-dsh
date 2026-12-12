import * as native from '@deepseek-ai/dsh-session';
import { appendPluginRecord } from '../session-api.mjs';

export const PERSONA_SNAPSHOT = 'plugin:dsh-persona/prompt';
export const STYLE_SNAPSHOT = 'plugin:oh-my-dsh/prompt-style';

// Only native immutable append-only sessions can advance a cached offset.
// Mutable legacy adapters and exact earlier fork prefixes always scan.
const snapshots = new WeakMap();
const fields = new Set(['identity', 'style', 'communication', 'presentation']);
function sameSnapshot(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && a[key] === b[key]);
}

// Native records follow the exact fork prefix, cold resume and history edits.
// They never enter the model-visible message surface.
export function readPromptSnapshot(session, type, before = session?.seq) {
  const direct = typeof session?.eventAt === 'function' && Number.isSafeInteger(session.seq);
  const events = direct ? null : session?.snapshotEvents?.() ?? [], length = direct ? session.seq : events.length;
  const end = Math.min(before ?? length, length);
  const cacheable = direct && end === length && typeof native.Session === 'function' && session instanceof native.Session
    && (type === PERSONA_SNAPSHOT || type === STYLE_SNAPSHOT);
  let entries, previous;
  if (cacheable) {
    entries = snapshots.get(session);
    if (!entries) snapshots.set(session, entries = new Map());
    previous = entries.get(type);
    if (previous && (previous.end > end || previous.tail !== session.eventAt(previous.end - 1))) previous = undefined;
    if (previous?.end === end) return previous.value;
  }
  let found = previous?.value;
  for (let index = end - 1; index >= (previous?.end ?? 0); index--) {
    const event = direct ? session.eventAt(index) : events[index];
    if (event?.type !== type || event.ignorable !== true || event.data?.version !== 1) continue;
    const value = event.data.value;
    if (type === PERSONA_SNAPSHOT && (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.entries(value).some(([key, text]) => !fields.has(key) || typeof text !== 'string'))) continue;
    if (type === STYLE_SNAPSHOT && typeof value !== 'string') continue;
    found = value;
    break;
  }
  if (entries && end > 0) entries.set(type, { end, tail: session.eventAt(end - 1), value: found });
  return found;
}

export function writePromptSnapshot(session, type, value) {
  if (typeof session?.snapshotEvents !== 'function' || typeof session.append !== 'function') return false;
  if (!sameSnapshot(readPromptSnapshot(session, type), value)) {
    appendPluginRecord(session, type, { version: 1, value });
  }
  return true;
}
