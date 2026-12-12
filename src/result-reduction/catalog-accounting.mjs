import { hash } from './json-metrics.mjs';
import { textOf } from './reducers.mjs';
import { estimateSystemMessage, estimateToolsTokens, measureRequest } from '../metering/estimate.mjs';

const tracked = new Set(['tools:sdk', 'omd:optional-sdk', 'omd:tool-discovery']);

// A section-aware host keeps older declarations in the conversation prefix.
// Reconstruct only the effective blocks, and only in the estimated baseline.
function activeSections(messages) {
  let active;
  for (let i = 0; i < messages.length; i++) {
    const { role, source, content } = messages[i];
    if (role !== 'system' || source?.kind !== 'system-prompt' || !Array.isArray(source.sections)) continue;
    active ??= new Map();
    if (source.reset || source.complete) active.clear();
    for (const { name, state, contentIndex } of source.sections) {
      if (!tracked.has(name)) continue;
      const block = content[contentIndex];
      if (state === 'active' && block?.type === 'text' && block.text) active.set(name, { i, contentIndex, text: block.text });
      else active.delete(name);
    }
  }
  return active;
}

function restoreSections(request, changes) {
  const messages = request.messages.slice();
  for (const [location, text] of changes) {
    if (!location) continue;
    const { i, contentIndex } = location, message = messages[i];
    const content = message.content.slice();
    content[contentIndex] = { ...content[contentIndex], text };
    messages[i] = { ...message, content };
  }
  return { ...request, messages };
}

export function catalogBaseline(plans, sessionId, request) {
  if (!plans?.size) return;
  const active = activeSections(request.messages);
  const notice = active?.get('omd:tool-discovery'), sdk = active?.get('tools:sdk'), extension = active?.get('omd:optional-sdk');
  if (active && !notice) return;
  let signature, system;
  for (const plan of plans.values()) {
    if (plan.sessionId !== undefined && plan.sessionId !== sessionId) continue;
    if (!plan.sdk && (signature ??= hash(request.tools ?? [])) !== plan.signature) continue;
    if (active) {
      if (notice.text !== plan.notice && notice.text !== '## Tool discovery\n' + plan.notice) continue;
      if (sdk?.text !== (plan.sdk ?? undefined) || extension?.text !== plan.extension) continue;
      const before = restoreSections(request, [[notice, ''], [sdk, plan.fullSdk], [extension, '']]);
      return plan.sdk ? before : { ...before, tools: plan.fullTools };
    }
    // Earlier hosts have a single text prompt and no section identities.
    system ??= [typeof request.system === 'string' ? request.system : '',
      ...request.messages.filter(m => m.role === 'system').map(m => textOf(m.content) ?? '')].join('\n');
    if (!system.includes(plan.notice) || plan.sdk && !system.includes(plan.sdk) || plan.extension) continue;
    const restore = text => (plan.sdk ? text.replace(plan.sdk, () => plan.fullSdk) : text).replace(plan.notice, '');
    return { ...request, ...(typeof request.system === 'string' ? { system: restore(request.system) } : {}),
      tools: plan.fullTools ?? request.tools,
      messages: request.messages.map(m => m.role === 'system' ? { ...m,
        content: m.content.map(b => b.type === 'text' ? { ...b, text: restore(b.text) } : b) } : m) };
  }
}

export function catalogSavings(before, actual) {
  let saved = before.system === actual.system ? 0 : measureRequest({ system: before.system }).tokens - measureRequest({ system: actual.system }).tokens;
  if (before.tools !== actual.tools) saved += estimateToolsTokens(before) - estimateToolsTokens(actual);
  for (let i = 0; i < before.messages.length; i++) {
    if (before.messages[i] !== actual.messages[i]) saved += estimateSystemMessage(before.messages[i]) - estimateSystemMessage(actual.messages[i]);
  }
  return Math.max(0, saved);
}
