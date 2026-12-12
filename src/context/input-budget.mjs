import { prepareCandidate, candidateInput } from './core.mjs';
import { measureRequest, inputBudget } from '../metering/estimate.mjs';
import { PREPARE_SYSTEM, PREPARE_TOOL } from './prompts.mjs';

const textRequest = text => ({ messages: [{ role: 'user', content: [{ type: 'text', text }] }] });
const tooLarge = message => Object.assign(Error(message), { code: 'INPUT_BUDGET_EXCEEDED' });

// The host wraps a plain JSON string in a fixed text envelope. Removing an
// older reference can only shorten that input. Custom measures keep the full
// linear search unless they explicitly guarantee the same monotonicity.
function admitInput(input, maxTokens, {
  build = textRequest, measure = measureRequest, monotone = build === textRequest && measure === measureRequest,
} = {}) {
  const reference = input.reference ?? [];
  const tryAt = skipped => {
    const encoded = JSON.stringify({ ...input, reference: reference.slice(skipped) });
    const request = build(encoded);
    return measure(request).tokens <= maxTokens ? { encoded, request } : null;
  };
  const full = tryAt(0);
  if (full) return full;
  if (monotone && reference.length > 4) {
    let lo = 0, hi = reference.length, best = tryAt(hi);
    if (best) {
      while (lo + 1 < hi) {
        const mid = Math.floor((lo + hi) / 2), candidate = tryAt(mid);
        if (candidate) { hi = mid; best = candidate; } else lo = mid;
      }
      return best;
    }
  } else {
    for (let i = 1; i <= reference.length; i++) {
      const candidate = tryAt(i);
      if (candidate) return candidate;
    }
  }
  throw tooLarge('整窗完整请求超过预处理输入预算，原文保留');
}
export function serializePreparationInput(input, maxTokens, options) {
  return admitInput(input, maxTokens, options).encoded;
}

export function preparationRequest(pipeline, agent, inputs, cfg = pipeline.config()) {
  const route = pipeline.hub.route?.(agent,'prepare') ?? agent.session.requestHeader?.()?.config ?? agent.options ?? {};
  const build = encoded => ({ ...route, system:PREPARE_SYSTEM, messages:[pipeline.adapter.message(encoded,'prepare-input')], tools:[PREPARE_TOOL],
    ...(cfg.digestMaxTokens > 0 ? {maxTokens:cfg.digestMaxTokens} : {}) });
  const limit = pipeline.adapter.inputLimit?.(agent.session,build(''),cfg.prepareInputTokens) ?? inputBudget({inputLimit:cfg.prepareInputTokens});
  return admitInput(inputs, limit, { build, measure: pipeline.adapter.measureRequest ?? measureRequest,
    monotone: pipeline.adapter.monotoneTextBudget === true }).request;
}

// Select the segment and admit the exact request together, including any
// retry feedback. The synchronous caller reuses this plan until its first await.
export function preparationPlan(pipeline, agent, state, cfg, { minimumEvents = 0, rejection } = {}) {
  const choose = (digestWindow, minimumEvents) => prepareCandidate(agent.session, state, { ...cfg, digestWindow },
    pipeline.adapter.pairing, { minimumEvents });
  const admit = events => {
    const inputs = candidateInput(agent.session, events, cfg.digestLookback);
    inputs.target_characters = cfg.summaryTargetChars;
    if (rejection) {
      inputs.previous_rejection = rejection.message;
      if (rejection.details) inputs.previous_rejection_details = rejection.details;
    }
    return { events, inputs, request: preparationRequest(pipeline, agent, inputs, cfg) };
  };
  const first = choose(cfg.digestWindow, minimumEvents);
  if (!first) return null;
  let failure;
  try { return admit(first); }
  catch (error) {
    if (error.code !== 'INPUT_BUDGET_EXCEEDED' || cfg.digestWindow <= 1 || first.length <= 1) throw error;
    failure = error;
  }
  // Only contiguous, unprotected work has a fixed lookback and user history.
  // With a monotone meter, every smaller whole prefix then costs at most as
  // much. Other windows can cross a user message or a legacy boundary.
  const ordered = pipeline.adapter.monotoneTextBudget === true && !cfg.preprocessBoundaries
    && !first.retainedSeqs?.length && !first.parents?.length
    && first.every((e, i) => e.seq === first[0].seq + i && (e.type === 'assistant/message' || e.type === 'tool/result'));
  let lo = 1, hi = Math.min(cfg.digestWindow - 1, first.length - 1), best;
  let rejected = first.map(e => e.seq).join(',');
  while (lo <= hi) {
    const width = ordered ? Math.floor((lo + hi) / 2) : hi;
    const events = choose(width, 0);
    if (!events) {
      if (!ordered) return null;
      lo = width + 1;
      continue;
    }
    // Adjacent widths can resolve to the very same indivisible tool pair.
    const signature = events.map(e => e.seq).join(',');
    if (signature !== rejected) {
      try {
        best = admit(events);
        events.inputLimited = true;
        if (!ordered) return best;
        lo = width + 1;
        continue;
      } catch (error) {
        if (error.code !== 'INPUT_BUDGET_EXCEEDED') throw error;
        failure = error;
        rejected = signature;
      }
    }
    hi = Math.min(width - 1, events.length - 1);
  }
  if (best) return best;
  throw failure;
}
