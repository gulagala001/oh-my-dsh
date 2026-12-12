/** One estimator for model-visible content, shared by the host and plugins.
 * This is explicitly an estimate, never a provider receipt or a tokenizer.
 * ASCII and non-ASCII have different densities; transport/replay metadata is
 * excluded. Route-owned image/file projection supplies model-visible media.
 */
import { ESTIMATOR_VERSION } from '../../lib/host/metering-version.mjs';
import { textBoundary } from '../text-boundary.mjs';
import { frozenJsonValue } from '../frozen-json.mjs';
export { ESTIMATOR_VERSION };

// Only media-free, immutable content has a route-independent token count.
const contentTokens = new WeakMap(), toolTokens = new WeakMap();
export const ROLE_OVERHEAD = 4;
export const BLOCK_OVERHEAD = 4;
// Integer quarter-tokens keep prefix fitting and the full-text estimate identical.
function quarters(cp) {
  if (cp < 0x80) return 1;
  if (cp > 0xffff) return 8;
  return cp < 0x800 || (cp >= 0x3400 && cp <= 0x9fff) || (cp >= 0xf900 && cp <= 0xfaff)
    || (cp >= 0x3040 && cp <= 0x30ff) || (cp >= 0xac00 && cp <= 0xd7af) ? 4 : 6;
}
export function estimateText(value) {
  const text = String(value ?? ''), len = text.length;
  if (len >= 64 && !/[^\x00-\x7f]/.test(text)) return Math.ceil(len / 4);
  let units = 0;
  for (let i = 0; i < len; i++) {
    const cp = text.codePointAt(i);
    units += quarters(cp);
    if (cp > 0xffff) i++;
  }
  return Math.ceil(units / 4);
}
export function textPrefixLength(text, maxChars, tokens = Infinity) {
  let units = 4 * Math.max(0, Math.floor(tokens));
  const end = textBoundary(text, Math.min(text.length, maxChars, units));
  if (units >= end * 6 || !/[^\x00-\x7f]/.test(text.slice(0, end))) return end;
  let i = 0;
  while (i < end) {
    const cp = text.codePointAt(i);
    if ((units -= quarters(cp)) < 0) break;
    i += cp > 0xffff ? 2 : 1;
  }
  return i;
}
export const textUpperBound = value => Buffer.byteLength(String(value ?? ''));
export function estimateStructuralBlock(block) {
  const { offloaded, ...reference } = block;
  return BLOCK_OVERHEAD + estimateText(JSON.stringify(block.type === 'image' ? reference : block));
}
export function estimateContent(blocks = [], { imagePricing, fileText } = {}) {
  const cached = contentTokens.get(blocks);
  const images = [];
  let hasFiles = false;
  const collect = blocks => {
    for (const block of blocks) {
      if (block.type === 'image') images.push(block);
      else if (block.type === 'file') hasFiles = true;
      else if (block.type === 'tool-result') collect(block.content ?? []);
    }
  };
  if (cached === undefined) collect(blocks);
  const prices = imagePricing?.priceImages(images);
  if (prices && prices.length !== images.length) throw Error('Image pricing returned a mismatched occurrence count');
  if (cached !== undefined) return cached;
  let cursor = 0;
  const visit = blocks => blocks.reduce((total, block) => {
    if (block.type === 'text' || block.type === 'reasoning') return total + estimateText(block.text) + BLOCK_OVERHEAD;
    if (block.type === 'tool-call') return total + estimateText(block.name) + estimateText(typeof block.arguments === 'string' ? block.arguments : JSON.stringify(block.arguments)) + BLOCK_OVERHEAD;
    if (block.type === 'tool-result') return total + visit(block.content ?? []) + BLOCK_OVERHEAD;
    if (block.type === 'file' && fileText) return total + estimateText(fileText(block.attachment)) + BLOCK_OVERHEAD;
    if (block.type === 'image' && prices) { const price = prices[cursor++]; return total + price.visualTokens + estimateText(price.text) + BLOCK_OVERHEAD; }
    return total + estimateStructuralBlock(block);
  }, 0);
  const tokens = visit(blocks);
  if (!images.length && !hasFiles && frozenJsonValue(blocks)) contentTokens.set(blocks, tokens);
  return tokens;
}
export function estimateSystemMessage(message) {
  if (!message?.content?.length) return 0;
  return estimateText(message.content.map(b => b.type === 'text' ? b.text : JSON.stringify(b)).join('')) + ROLE_OVERHEAD;
}
export function estimateMessage(message, pricing) {
  if (!message) return 0;
  return message.role === 'system' ? estimateSystemMessage(message) : estimateContent(message.content ?? [], pricing) + ROLE_OVERHEAD;
}
export function estimateToolsTokens(header) {
  const tools = header?.tools;
  if (!tools?.length) return 0;
  const cached = toolTokens.get(tools);
  if (cached !== undefined) return cached;
  const tokens = estimateText(JSON.stringify(tools)) + BLOCK_OVERHEAD;
  if (Array.isArray(tools) && frozenJsonValue(tools)) toolTokens.set(tools, tokens);
  return tokens;
}
export function measureRequest(request, pricing = {}) {
  const system = typeof request.system === 'string' ? request.system : request.system ? JSON.stringify(request.system) : '';
  const systemTokens = system ? estimateText(system) + ROLE_OVERHEAD : 0;
  const toolsTokens = estimateToolsTokens(request);
  const messageTokens = (request.messages ?? []).reduce((n,m) => n + estimateMessage(m, pricing), 0);
  return Object.freeze({ unit: 'tokens', scope: 'request-input', precision: 'estimated', estimatorVersion: ESTIMATOR_VERSION,
    systemTokens, toolsTokens, messageTokens, tokens: systemTokens + toolsTokens + messageTokens });
}
export function requestPricing(llm, route) {
  return { imagePricing: route && llm?.imageRequestPricing?.(route.provider, route.model),
    fileText: llm?.fileRequestText ? ref => llm.fileRequestText(ref) : undefined };
}
export function inputBudget({ inputLimit = Infinity, contextWindow, maxTokens = 0, headroom = 0 } = {}) {
  for (const [key, value] of Object.entries({ inputLimit, contextWindow, maxTokens, headroom })) {
    if (key === 'contextWindow' && value === undefined) continue;
    if (value === Infinity && (key === 'contextWindow' || key === 'inputLimit')) continue;
    if (!Number.isSafeInteger(value) || value < 0) throw Error(`Invalid token budget: ${key}`);
  }
  return Math.max(0, Math.min(inputLimit, contextWindow == null ? Infinity : contextWindow - maxTokens - headroom));
}
export function assertRequestFits(request, limit, pricing) {
  const measurement = measureRequest(request, pricing);
  if (limit !== Infinity && (!Number.isSafeInteger(limit) || limit < 0)) throw Error('Invalid token budget: limit');
  if (measurement.tokens > limit) throw Object.assign(Error(`完整请求预计 ${measurement.tokens} tokens，超过输入预算 ${limit}；原文保留`), { code: 'INPUT_BUDGET_EXCEEDED', measurement, limit });
  return measurement;
}

// Deliberately conservative reservation for text-only background jobs. This is
// a labelled upper estimate, separate from ordinary request measurement and
// from wire bytes. No replay state, event IDs or transport encoding is billed.
export function requestUpperBound(request) {
  const visible={system:request.system,tools:request.tools,messages:(request.messages??[]).map(m=>({role:m.role,content:m.content}))};
  return Object.freeze({unit:'tokens',scope:'request-input',precision:'upper-bound',estimatorVersion:ESTIMATOR_VERSION,
    tokens:textUpperBound(JSON.stringify(visible))+64});
}

// A replacement invalidates the provider prefix. Preview the newly estimated
// context, not the last measured total minus an unrelated local estimate.
export function replacementEstimate(measurement, removedTokens, addedTokens) {
  if(!Number.isFinite(measurement?.surfaceTokens))return null;
  return Math.max(0,measurement.surfaceTokens+(measurement.breakdown?.toolsTokens??0)-removedTokens+addedTokens);
}
