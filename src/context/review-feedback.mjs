import { usageReceipt } from '../metering/usage.mjs';

// Session-local telemetry, never serialized into the archive or the prompt.
// A main request's input is comparable only with another reading on the same
// route and surface. In particular, opening a 500K chat isn't 500K of growth.
export class ReviewFeedback {
  sessions = new WeakMap();

  observe(session, state, route, usage, now = Date.now(), measure) {
    const receipt = usageReceipt(usage, { hasOutput: true });
    let input = receipt.inputTotalTokens;
    if (input == null && measure) {
      try { input = measure(); } catch { /* Meter unavailable; keep event-based checks. */ }
    }
    const key = JSON.stringify([route?.provider, route?.model, receipt.inputTotalTokens != null]);
    let sample = this.sessions.get(session);
    if (!Number.isFinite(input) || input <= 0) { this.sessions.delete(session); return; }
    if (!sample || sample.key !== key || !this.current(sample, state, now) || input < sample.input - 8000) {
      // After a successful automatic replacement the old input baseline is
      // invalid, but we still know how long and costly that check was.
      const carry = sample?.key === key && sample.mode === state.compressionModeRevision
        && sample.replacement !== state.lastReplacement?.id && now >= sample.at && now - sample.at <= 90000
        && ['coordinator', 'adaptive'].includes(state.lastReplacement?.source)
        ? { latency: sample.latency, coldInput: sample.coldInput } : {};
      sample = { ...carry, key, replacement: state.lastReplacement?.id, mode: state.compressionModeRevision, input, at: now, growth: 0, rate: 0, reviewed: 0 };
      this.sessions.set(session, sample);
    }
    // Net growth, not the sum of positive movements of a jittery meter.
    const delta = input - sample.input;
    const rate = Math.max(0, delta) / Math.max(1000, now - sample.at);
    sample.rate = 0.5 * sample.rate + 0.5 * rate;
    sample.growth = Math.max(0, sample.growth + delta);
    sample.cache = receipt.inputTotalTokens != null && receipt.cacheReadTokens != null ? receipt.cacheReadTokens / input : null;
    sample.input = input;
    sample.at = now;
    return sample;
  }

  current(sample, state, now) {
    return sample && sample.replacement === state.lastReplacement?.id && sample.mode === state.compressionModeRevision
      && now >= sample.at && now - sample.at <= 90000;
  }

  read(session, state, now = Date.now()) {
    const sample = this.sessions.get(session);
    if (!this.current(sample, state, now)) return;
    return { ...sample, growth: Math.max(0, sample.growth - sample.reviewed),
      rate: sample.rate * Math.max(0, 1 - (now - sample.at) / 30000) };
  }

  begin(session, now = Date.now()) {
    const sample = this.sessions.get(session);
    if (!sample) return;
    const through = sample.growth;
    return (kept, usage, end = Date.now()) => {
      if (this.sessions.get(session) !== sample) return;
      // Work arriving during inference belongs to the next check.
      sample.reviewed = through;
      sample.kept = kept;
      const elapsed = Math.max(0, end - now);
      sample.latency = sample.latency == null ? elapsed : (sample.latency + elapsed) / 2;
      const r = usageReceipt(usage, { hasOutput: true });
      sample.coldInput = r.inputTotalTokens != null && r.cacheReadTokens != null
        ? r.inputTotalTokens - r.cacheReadTokens : null;
    };
  }
}
