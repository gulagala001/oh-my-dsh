// Shared by host defaults, the context pipeline and settings UI.
export const CONTEXT_FREQUENCY_PRESETS = Object.freeze({
  always: Object.freeze({ digestEvery: 32, digestWindow: 32, coordinatorEvery: 2, coordinatorMinGapMs: 30000, surgeryCooldownSteps: 20 }),
  medium: Object.freeze({ digestEvery: 48, digestWindow: 48, coordinatorEvery: 3, coordinatorMinGapMs: 60000, surgeryCooldownSteps: 30 }),
  slow: Object.freeze({ digestEvery: 64, digestWindow: 64, coordinatorEvery: 4, coordinatorMinGapMs: 120000, surgeryCooldownSteps: 40 }),
});

// The slider stores the lower edge in thousands of tokens, never a trigger.
export const frequencyBand = Object.freeze({ min: 200, max: 600, width: 50, reserve: 100, defaultK: 400 });
export const validTarget = k => Number.isInteger(k) && k >= frequencyBand.min && k <= frequencyBand.max;

export function targetK(cfg, state) {
  return validTarget(state?.frequencyTargetK) ? state.frequencyTargetK : cfg.frequencyTargetK ?? frequencyBand.defaultK;
}

export function compactThresholdK(low = frequencyBand.defaultK) {
  return low + frequencyBand.width + frequencyBand.reserve;
}

// One band of look-ahead at most. Timings include the wait for a background
// slot. Never let a single large result forecast an unbounded stream.
export function checkCadence(cfg, state, tokens, feedback) {
  const low = targetK(cfg, state) * 1000, width = frequencyBand.width * 1000;
  if (!Number.isFinite(tokens) || tokens < 0 || !validTarget(low / 1000)) return cfg;
  const growth = feedback?.growth ?? 0;
  const horizon = Math.min(30000, 5000 + (feedback?.latency ?? 10000));
  const lead = Math.min(width, growth, (feedback?.rate ?? 0) * horizon);
  const projected = tokens + lead;
  const error = projected < low ? projected - low : Math.max(0, projected - low - width);

  // An expensive miss, a keep decision or a low-yield replacement should
  // earn a longer pause, especially while the main prefix is still hot.
  const last = state.lastReplacement;
  const age = state.steps - state.lastReplacementStep;
  const saved = last?.inputTokens - last?.outputTokens;
  const poorYield = last?.inputTokens > 0 && Number.isFinite(saved) && age >= 0
    && [undefined, 'coordinator', 'adaptive'].includes(last.source)
    ? Math.max(0, 1 - saved / width) * Math.max(0, 1 - age / 30) : 0;
  const cost = Math.max(feedback?.kept ? 1 : 0, Math.min(1, (feedback?.coldInput ?? 0) / width),
    (feedback?.cache ?? 0) * 0.6, poorYield);
  const backoff = cost * Math.max(0, 1 - growth / width);
  const factor = 2 ** Math.min(1, -error / (2 * width + Math.abs(error)) + backoff);
  const scale = n => n === 0 ? 0 : Math.max(feedback?.kept ? n : 1, Math.round(n * factor));

  // Allow one early review only for a real increment. Large old contexts
  // alone must not bypass the ordinary event/record gates.
  // A skip or a full band of uncached input must earn another attempt
  // through the regular gates. Don't launch speculative work that Auto
  // Compact would immediately cancel at the next request boundary.
  const expensive = feedback?.kept || feedback?.coldInput >= width;
  const imminent = cfg.autoCompactEnabled && projected >= compactThresholdK(low / 1000) * 1000;
  const early = !state.pending && !expensive && !imminent && projected >= low + width
    && growth >= width * (0.4 + 0.6 * Math.min(1, cost));
  return { ...cfg, digestEvery: early ? 1 : scale(cfg.digestEvery),
    coordinatorEvery: early ? 1 : scale(cfg.coordinatorEvery),
    coordinatorMinGapMs: early ? Math.round(cfg.coordinatorMinGapMs / 2) : scale(cfg.coordinatorMinGapMs) };
}
