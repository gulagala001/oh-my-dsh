import assert from 'node:assert/strict';
import test from 'node:test';
import { ReviewFeedback } from '../src/context/review-feedback.mjs';
import { checkCadence, CONTEXT_FREQUENCY_PRESETS } from '../src/frequency.mjs';

const cfg = { ...CONTEXT_FREQUENCY_PRESETS.medium, frequencyTargetK: 400 };
const receipt = (input, cached = 0) => ({ inputTokens: input - cached, cacheReadTokens: cached, cacheWriteTokens: 0 });
const route = { provider: 'local', model: 'a' };

test('a forecast distinguishes fast and slow arrivals at the same position and respects cost and response time', () => {
  const at = (overrides = {}, config = cfg, state = {}) => checkCadence(config, state, 430000,
    { growth: 30000, rate: 2, ...overrides });
  assert.equal(at().coordinatorEvery, 1);
  assert.equal(at().digestEvery, 1);
  assert.ok(at({ rate: 0.02 }).digestEvery > 1);
  assert.ok(at({ latency: 100 }).digestEvery > 1);
  assert.equal(at({ latency: 20000 }).digestEvery, 1);
  assert.ok(at({ cache: 0.98 }).digestEvery > 1);
  assert.ok(at({ coldInput: 65000 }).digestEvery > 1);
  assert.ok(at({ kept: true }).digestEvery >= cfg.digestEvery);
  assert.ok(at({ growth: 0, rate: 10000 }).digestEvery > 1);
  assert.ok(at({}, cfg, { pending: {} }).coordinatorEvery > 1);
  assert.ok(at({}, cfg, { frequencyTargetK: 520 }).coordinatorEvery > 1);
  const imminent = checkCadence({ ...cfg, autoCompactEnabled: true }, {}, 530000, { growth: 75000, rate: 10 });
  assert.ok(imminent.coordinatorEvery > 1);
  const yieldAt = saved => at({}, cfg, { steps: 10, lastReplacementStep: 10,
    lastReplacement: { source: 'coordinator', inputTokens: 200000, outputTokens: 200000 - saved } });
  assert.ok(yieldAt(20000).digestEvery > yieldAt(150000).digestEvery);
});

test('feedback isolates sessions, retains concurrent arrivals and retires obsolete baselines', () => {
  const f = new ReviewFeedback(), s = {}, a = {}, b = {};
  f.observe(a, s, route, receipt(410000, 400000), 0);
  f.observe(b, s, route, receipt(800000), 0);
  assert.equal(f.read(b, s, 1).growth, 0);
  assert.equal(f.read(a, s, 1).cache, 400 / 410);
  f.observe(a, s, route, receipt(440000), 5000);
  const finish = f.begin(a, 5000);
  f.observe(a, s, route, receipt(457000), 8000);
  finish(true, receipt(120000, 100000), 9000);
  const result = f.read(a, s, 9000);
  assert.equal(result.growth, 17000);
  assert.equal(result.coldInput, 20000);
  assert.equal(result.latency, 4000);
  assert.equal(result.kept, true);
  assert.equal(f.read(a, s, 40000).rate, 0);
  assert.equal(f.read(a, s, 100000), undefined);
  const stale = f.begin(a, 10000);
  f.observe(a, s, { ...route, model: 'b' }, receipt(510000), 11000);
  stale(true, receipt(200000), 12000);
  assert.equal(f.read(a, s, 12000).growth, 0);
  assert.equal(f.read(a, s, 12000).kept, undefined);
  f.observe(a, s, { ...route, model: 'b' }, receipt(600000), 13000);
  assert.equal(f.read(a, s, 13000).growth, 90000);
  f.observe(a, s, { ...route, model: 'b' }, receipt(200000), 14000);
  assert.equal(f.read(a, s, 14000).growth, 0);
  assert.equal(f.read(a, { lastReplacement: { id: 'new' } }, 14000), undefined);
  assert.equal(f.read(a, { compressionModeRevision: 1 }, 14000), undefined);
  f.observe(a, s, route, null, 15000, () => 500000);
  assert.equal(f.read(a, s, 15000).cache, null);
  f.observe(a, s, route, null, 16000, () => { throw Error('cold'); });
  assert.equal(f.read(a, s, 16000), undefined);
});

// Replay identical requests through the previous level-only controller and
// the live feedback controller. Model always keeps; no assumed replacement.
function replay({ start, delta, rounds, cached, period = 5000 }, feedback) {
  const f = new ReviewFeedback(), session = {}, state = {}, calls = [];
  let events = 0, last = -Infinity;
  for (let i = 0; i <= rounds; i++) {
    const input = start + i * delta, now = i * period;
    const usage = receipt(input, Math.floor(input * cached));
    f.observe(session, state, route, usage, now);
    const c = checkCadence(cfg, state, input, feedback ? f.read(session, state, now) : undefined);
    if (i) events += 2;
    if (events < c.digestEvery || now - last < c.coordinatorMinGapMs) continue;
    events = 0; last = now; calls.push(input);
    f.begin(session, now)(true, usage, now + 3000);
  }
  return calls;
}

test('slow cached sessions pay for fewer checks, rapid growth is noticed before the fallback line', () => {
  const slow = { start: 420000, delta: 100, rounds: 240, cached: 0.98 };
  assert.ok(replay(slow, true).length < replay(slow, false).length);
  for (const cached of [0.1, 0.95]) {
    const burst = { start: 380000, delta: 10000, rounds: 17, cached };
    const before = replay(burst, false), after = replay(burst, true);
    assert.ok(after[0] >= 400000 && after[0] <= 450000 && after[0] < before[0]);
    assert.ok(after.length <= before.length);
  }
});
