import { compute } from '../compute.mjs';
import { structuralSearch as directSearch } from './ast-engine.mjs';
export { languages, astRuntime } from './ast-engine.mjs';

const hostCache = [];
const MAX_HOST_ENTRIES = 16, MAX_HOST_BYTES = 4 * 1024 * 1024;
let hostBytes = 0;

export function clearAstHostCache() {
  hostCache.length = 0;
  hostBytes = 0;
}

function cloneResult(result) {
  return {
    parseError: result.parseError,
    matches: result.matches.map(m => ({
      range: { start: { ...m.range.start }, end: { ...m.range.end } },
      text: m.text,
    })),
  };
}

export async function structuralSearch(text, language, pattern, signal) {
  signal?.throwIfAborted();
  for (let i = hostCache.length - 1; i >= 0; i--) {
    const entry = hostCache[i];
    if (entry.language === language && entry.pattern === pattern && entry.text.length === text.length && entry.text === text) {
      if (i !== hostCache.length - 1) { hostCache.splice(i, 1); hostCache.push(entry); }
      if (signal) {
        await Promise.resolve();
        signal.throwIfAborted();
      }
      return cloneResult(entry.result);
    }
  }
  // Small inputs avoid a worker round trip. Large parses cannot stall the host.
  const result = text.length < 32 * 1024
    ? await directSearch(text, language, pattern, signal)
    : await compute('ast', { text, language, pattern }, signal);
  signal?.throwIfAborted();
  let bytes = text.length * 2 + 256;
  for (const m of result.matches) bytes += m.text.length * 2 + 128;
  if (bytes <= MAX_HOST_BYTES) {
    while (hostCache.length && (hostCache.length >= MAX_HOST_ENTRIES || hostBytes + bytes > MAX_HOST_BYTES)) {
      hostBytes -= hostCache.shift().bytes;
    }
    hostCache.push({ text, language, pattern, result: cloneResult(result), bytes });
    hostBytes += bytes;
  }
  return result;
}
