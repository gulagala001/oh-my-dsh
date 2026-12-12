import { createHash } from 'node:crypto';

import { frozenJsonValue } from '../frozen-json.mjs';
export { frozenJsonValue };

const metrics = new WeakMap();
function reading(value) {
  const cacheable = value !== null && typeof value === 'object' && frozenJsonValue(value);
  let entry = cacheable && metrics.get(value);
  if (!entry) {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    entry = { bytes: Buffer.byteLength(text), hash: createHash('sha256').update(text).digest('hex') };
    if (cacheable) metrics.set(value, entry);
  }
  return entry;
}
export const hash = value => reading(value).hash;
export const jsonBytes = value => typeof value === 'string' ? Buffer.byteLength(JSON.stringify(value)) : reading(value).bytes;
export function requestBytes(options) {
  const messages = options.messages;
  const ordinary = () => jsonBytes({ messages, tools: options.tools, system: options.system });
  if (!Array.isArray(messages) || Object.getPrototypeOf(messages) !== Array.prototype || messages.toJSON !== undefined) return ordinary();
  for (const message of messages) if (!message || typeof message !== 'object' || !frozenJsonValue(message)) return ordinary();
  return jsonBytes({ messages: [], tools: options.tools, system: options.system })
    + messages.reduce((bytes, message) => bytes + jsonBytes(message), 0) + Math.max(0, messages.length - 1);
}
