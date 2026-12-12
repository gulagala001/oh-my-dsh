// Cache proofs by identity, never by session id. Inspect descriptors without
// invoking accessors. A shared subobject is fine, a back edge is not JSON.
const verified = new WeakSet();
export function frozenJsonValue(value) {
  if (!value || typeof value !== 'object') return !['function', 'symbol', 'bigint'].includes(typeof value);
  if (verified.has(value)) return true;
  if (!Object.isFrozen(value)) return false;
  const pending = [value], visiting = new Set();
  while (pending.length) {
    const item = pending.pop();
    if (item === undefined) {
      const finished = pending.pop();
      visiting.delete(finished);
      verified.add(finished);
      continue;
    }
    if (verified.has(item)) continue;
    if (visiting.has(item) || !Object.isFrozen(item)
      || ![null, Object.prototype, Array.prototype].includes(Object.getPrototypeOf(item))) return false;
    visiting.add(item);
    pending.push(item, undefined);
    for (const key of Reflect.ownKeys(item)) {
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (!Object.hasOwn(descriptor, 'value')) return false;
      const child = descriptor.value;
      if (child && typeof child === 'object') pending.push(child);
      else if (typeof child === 'function' || typeof child === 'symbol' || typeof child === 'bigint') return false;
    }
  }
  return true;
}
