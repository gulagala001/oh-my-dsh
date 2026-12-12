// src/metering/native/surface-fold.ts
import { deriveEventMessage } from "@deepseek-ai/dsh-session";

// src/frozen-json.mjs
var verified = /* @__PURE__ */ new WeakSet();
function frozenJsonValue(value) {
  if (!value || typeof value !== "object") return !["function", "symbol", "bigint"].includes(typeof value);
  if (verified.has(value)) return true;
  if (!Object.isFrozen(value)) return false;
  const pending = [value], visiting = /* @__PURE__ */ new Set();
  while (pending.length) {
    const item = pending.pop();
    if (item === void 0) {
      const finished = pending.pop();
      visiting.delete(finished);
      verified.add(finished);
      continue;
    }
    if (verified.has(item)) continue;
    if (visiting.has(item) || !Object.isFrozen(item) || ![null, Object.prototype, Array.prototype].includes(Object.getPrototypeOf(item))) return false;
    visiting.add(item);
    pending.push(item, void 0);
    for (const key of Reflect.ownKeys(item)) {
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (!Object.hasOwn(descriptor, "value")) return false;
      const child = descriptor.value;
      if (child && typeof child === "object") pending.push(child);
      else if (typeof child === "function" || typeof child === "symbol" || typeof child === "bigint") return false;
    }
  }
  return true;
}

// src/metering/estimate.mjs
var contentTokens = /* @__PURE__ */ new WeakMap();
var ROLE_OVERHEAD = 4;
var BLOCK_OVERHEAD = 4;
function quarters(cp) {
  if (cp < 128) return 1;
  if (cp > 65535) return 8;
  return cp < 2048 || cp >= 13312 && cp <= 40959 || cp >= 63744 && cp <= 64255 || cp >= 12352 && cp <= 12543 || cp >= 44032 && cp <= 55215 ? 4 : 6;
}
function estimateText(value) {
  const text = String(value ?? ""), len = text.length;
  if (len >= 64 && !/[^\x00-\x7f]/.test(text)) return Math.ceil(len / 4);
  let units = 0;
  for (let i = 0; i < len; i++) {
    const cp = text.codePointAt(i);
    units += quarters(cp);
    if (cp > 65535) i++;
  }
  return Math.ceil(units / 4);
}
function estimateStructuralBlock(block) {
  const { offloaded, ...reference } = block;
  return BLOCK_OVERHEAD + estimateText(JSON.stringify(block.type === "image" ? reference : block));
}
function estimateContent(blocks = [], { imagePricing, fileText } = {}) {
  const cached = contentTokens.get(blocks);
  const images = [];
  let hasFiles = false;
  const collect = (blocks2) => {
    for (const block of blocks2) {
      if (block.type === "image") images.push(block);
      else if (block.type === "file") hasFiles = true;
      else if (block.type === "tool-result") collect(block.content ?? []);
    }
  };
  if (cached === void 0) collect(blocks);
  const prices = imagePricing?.priceImages(images);
  if (prices && prices.length !== images.length) throw Error("Image pricing returned a mismatched occurrence count");
  if (cached !== void 0) return cached;
  let cursor = 0;
  const visit = (blocks2) => blocks2.reduce((total, block) => {
    if (block.type === "text" || block.type === "reasoning") return total + estimateText(block.text) + BLOCK_OVERHEAD;
    if (block.type === "tool-call") return total + estimateText(block.name) + estimateText(typeof block.arguments === "string" ? block.arguments : JSON.stringify(block.arguments)) + BLOCK_OVERHEAD;
    if (block.type === "tool-result") return total + visit(block.content ?? []) + BLOCK_OVERHEAD;
    if (block.type === "file" && fileText) return total + estimateText(fileText(block.attachment)) + BLOCK_OVERHEAD;
    if (block.type === "image" && prices) {
      const price = prices[cursor++];
      return total + price.visualTokens + estimateText(price.text) + BLOCK_OVERHEAD;
    }
    return total + estimateStructuralBlock(block);
  }, 0);
  const tokens = visit(blocks);
  if (!images.length && !hasFiles && frozenJsonValue(blocks)) contentTokens.set(blocks, tokens);
  return tokens;
}
function estimateSystemMessage(message) {
  if (!message?.content?.length) return 0;
  return estimateText(message.content.map((b) => b.type === "text" ? b.text : JSON.stringify(b)).join("")) + ROLE_OVERHEAD;
}
function estimateMessage(message, pricing) {
  if (!message) return 0;
  return message.role === "system" ? estimateSystemMessage(message) : estimateContent(message.content ?? [], pricing) + ROLE_OVERHEAD;
}

// src/metering/native/surface-fold.ts
function collectProjectedAttachments(blocks, images, files) {
  let imageTokens = 0;
  let fileTokens = 0;
  for (const block of blocks) {
    if (block.type === "image") {
      images.push(block);
      imageTokens += estimateStructuralBlock(block);
    } else if (block.type === "file") {
      files.push(block.attachment);
      fileTokens += estimateStructuralBlock(block);
    }
  }
  return { imageTokens, fileTokens };
}
function analyzeNode(seq, message) {
  if (message === null) {
    return {
      seq,
      heuristicTokens: 0,
      imageStructuralTokens: 0,
      fileStructuralTokens: 0,
      images: [],
      files: []
    };
  }
  const heuristicTokens = estimateMessage(message);
  const images = [];
  const files = [];
  const structural = collectProjectedAttachments(message.content, images, files);
  return {
    seq,
    heuristicTokens,
    imageStructuralTokens: structural.imageTokens,
    fileStructuralTokens: structural.fileTokens,
    images,
    files
  };
}
function planSurfaceTokens(nodes, event) {
  const node = analyzeNode(event.seq, deriveEventMessage(event));
  const tokens = node.heuristicTokens;
  const op = event.surfaceOp;
  if (op === "append") {
    return { tokens, deltaTokens: tokens, node, target: "append" };
  }
  const startIdx = nodes.findIndex((candidate) => candidate.seq === op.startSeq);
  const endIdx = nodes.findIndex((candidate) => candidate.seq === op.endSeq);
  if (startIdx === -1 || endIdx === -1 || startIdx > endIdx) {
    throw new Error(
      `token surface: replace at seq ${event.seq} has invalid current range ${op.startSeq}-${op.endSeq}`
    );
  }
  const removed = nodes.slice(startIdx, endIdx + 1).reduce((total, candidate) => total + candidate.heuristicTokens, 0);
  return { tokens, deltaTokens: tokens - removed, node, target: { startIdx, endIdx } };
}
function commitSurfaceTokens(nodes, plan) {
  if (plan.target === "append") {
    nodes.push(plan.node);
    return;
  }
  nodes.splice(plan.target.startIdx, plan.target.endIdx - plan.target.startIdx + 1, plan.node);
}

// src/metering/native/route-pricing.ts
function priceSurface(nodes, pricing, fileText) {
  const images = pricing === void 0 ? [] : nodes.flatMap((node) => node.images);
  const hasFiles = fileText !== void 0 && nodes.some((node) => node.files.length > 0);
  if ((pricing === void 0 || images.length === 0) && !hasFiles) {
    let surfaceTokens2 = 0;
    const publicNodes2 = nodes.map((node) => {
      surfaceTokens2 += node.heuristicTokens;
      return { seq: node.seq, tokens: node.heuristicTokens, heuristicTokens: node.heuristicTokens };
    });
    return { nodes: publicNodes2, surfaceTokens: surfaceTokens2 };
  }
  const prices = pricing === void 0 ? [] : pricing.priceImages(images);
  if (pricing !== void 0 && prices.length !== images.length) {
    throw new Error(
      `token meter: route image pricing answered ${prices.length} prices for ${images.length} occurrences`
    );
  }
  let cursor = 0;
  let surfaceTokens = 0;
  const publicNodes = nodes.map((node) => {
    let tokens = node.heuristicTokens;
    if (fileText !== void 0 && node.files.length > 0) {
      tokens -= node.fileStructuralTokens;
      for (const file of node.files) {
        tokens += estimateContent([{ type: "text", text: fileText(file) }]);
      }
    }
    if (pricing !== void 0 && node.images.length > 0) {
      tokens -= node.imageStructuralTokens;
      for (let occurrence = 0; occurrence < node.images.length; occurrence += 1) {
        const price = prices[cursor];
        cursor += 1;
        tokens += price.visualTokens + estimateContent([{ type: "text", text: price.text }]);
      }
    }
    surfaceTokens += tokens;
    return { seq: node.seq, tokens, heuristicTokens: node.heuristicTokens };
  });
  return { nodes: publicNodes, surfaceTokens };
}
export {
  commitSurfaceTokens,
  planSurfaceTokens,
  priceSurface
};
