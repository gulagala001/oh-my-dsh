import test from 'node:test';
import assert from 'node:assert/strict';
import { gen, forAll } from './helpers/pbt.mjs';
import { FixtureSession, adapter, user, system } from './context-fixture.mjs';
import { summaryMessageReader } from '../src/task-context.mjs';
import { prepareCandidate, preparationStop, preparationWorkload, candidateInput, assertPreparationTools } from '../src/context/core.mjs';
import { preparationPlan, serializePreparationInput } from '../src/context/input-budget.mjs';
import { measureRequest } from '../src/metering/estimate.mjs';

const state = { records: [] };
const config = { keepTailEvents: 0, digestLookback: 3, digestWindow: 5, summaryTargetChars: 200, prepareContinueTokens: 0 };
const append = (s, type, role, content, extra) => s.append(type, { message: { id: 'event-' + s.seq, role, content, ...extra } }, { surfaceOp: 'append' });
const text = value => ({ type: 'text', text: value });
const call = (id, name, code) => ({ type: 'tool-call', name, id, arguments: JSON.stringify(code ? { code } : {}) });
const result = (s, id, value) => append(s, 'tool/result', 'tool', [text(value)], { toolCallId: id });
const assistant = (s, blocks) => append(s, 'assistant/message', 'assistant', blocks);
const planPairing = { before: () => true, after: () => true };

// 935ace9b, 334171e2. A closed call ID can be reused by another tool.
// Active duplicates remain ambiguous until every outstanding result returns.
test('closed reused call IDs classify each result in its own generation, regardless of read order', async () => {
  await forAll(gen.array(gen.record({ saved: gen.bool(), program: gen.bool(), id: gen.nat(2), immutable: gen.bool() }), 2, 40), operations => {
    const s = new FixtureSession(), visible = [];
    for (const { saved, program, id, immutable } of operations) {
      const name = saved ? 'recall' : 'read', key = 'id:' + id;
      const event = assistant(s, [call(key, program ? 'run_code' : name, program && 'console.log(await tools.' + name + '({}));')]);
      if (immutable) Object.freeze(event.data.message.content[0]);
      result(s, key, 'result ' + s.seq);
      visible.push(!saved, !saved);
    }
    const read = summaryMessageReader(s);
    for (const event of s.snapshotEvents().reverse()) assert.equal(Boolean(read(event)), visible[event.seq], 'seq ' + event.seq);
    assert.equal(preparationWorkload(s, state, s.events).events, visible.filter(Boolean).length);
  }, { label: 'closed-call-reuse' });
});

test('ambiguous overlapping control calls stay excluded until the outstanding count returns to zero', async () => {
  await forAll(gen.record({ count: gen.int(2, 15), index: gen.nat(40) }), ({ count, index }) => {
    const s = new FixtureSession();
    for (let i = 0; i < count; i++) assistant(s, [call('same', i === index % count ? 'recall' : 'read')]);
    for (let i = 0; i < count; i++) {
      assert.equal(preparationStop(s, config), 0);
      result(s, 'same', 'ambiguous');
    }
    assert.equal(preparationStop(s, config), count * 2);
    assistant(s, [call('same', 'read')]);
    result(s, 'same', 'new work');
    const read = summaryMessageReader(s);
    assert.deepEqual(s.events.filter(event => read(event)).map(event => event.seq), [2 * count, 2 * count + 1]);
  }, { label: 'concurrent-call-reuse' });
});

// 334171e2. Use complete groups as an independent oracle. A group may have
// duplicate IDs and reverse-order results. The tail is a count of messages.
test('both preparation modes select whole rounds, preserve the tail and grow to the first factual threshold', async () => {
  await forAll(gen.record({ widths: gen.array(gen.int(1, 5), 1, 10), tail: gen.nat(14), window: gen.int(1, 18), minimum: gen.nat(26) }),
    ({ widths, tail, window, minimum }) => {
      const s = new FixtureSession(), cuts = [0];
      for (const n of widths) {
        const ids = Array.from({ length: n }, (_, i) => 'call:' + (i % 2));
        assistant(s, ids.map(id => call(id, 'read')));
        for (const id of ids.reverse()) result(s, id, 'row ' + s.seq);
        cuts.push(s.seq);
      }
      const complete = cuts.filter(cut => cut <= s.seq - tail);
      const next = complete.find(cut => cut >= Math.max(window, minimum)) ?? complete.at(-1) ?? 0;
      // The legacy boundary policy prefers the last complete group inside
      // the target if it already meets the independent minimum.
      const prior = complete.filter(cut => cut && cut <= window && cut >= minimum).at(-1);
      const pairing = { before: (_, seq) => cuts.includes(seq), after: (_, seq) => cuts.includes(seq + 1) };
      for (const preprocessBoundaries of [false, true]) {
        const end = preprocessBoundaries ? prior ?? next : next;
        const cfg = { ...config, keepTailEvents: tail, digestWindow: window, preprocessBoundaries };
        assert.equal(preparationStop(s, cfg), complete.at(-1) ?? 0);
        const candidate = prepareCandidate(s, state, cfg, pairing, { minimumEvents: minimum });
        assert.deepEqual(candidate?.map(row => row.seq) ?? [], s.surface.nodes.slice(0, end));
      }
    }, { label: 'balanced-first-window', runs: 180 });
});

// 62caeff3. Reference material can inform a summary but never become one
// of its factual events. Newer user messages do not leak backwards.
test('user evidence is exact, time-bounded and excluded from factual replacement', async () => {
  await forAll(gen.array(gen.unicodeString(1, 150), 1, 20), messages => {
    const s = new FixtureSession();
    const before = user(s, 'before');
    const segment = [], userEvents = [], facts = [];
    for (const value of messages) {
      const note = user(s, value), fact = assistant(s, [text('independent ' + s.seq)]);
      segment.push(note, fact);
      userEvents.push(note);
      facts.push(fact);
    }
    const kept = system(s);
    segment.push(kept);
    segment.retainedSeqs = [kept.seq];
    user(s, 'future');
    const input = candidateInput(s, segment, 3);
    assert.deepEqual(input.summary_scope.event_seqs, facts.map(e => e.seq));
    assert.deepEqual(input.user_messages.map(row => row.text), ['before', ...messages].slice(-8));
    assert.deepEqual(input.decision_sources.map(row => row.quotes.join('')), ['before', ...messages].filter(value => value.trim()));
    assert.deepEqual(input.reference.map(row => row.seq), [before.seq]);
    assert.deepEqual(input.segment.filter(x => x.reference_only).map(x => x.seq), userEvents.map(row => row.seq));
    assert(input.segment.at(-1).protected);
  }, { label: 'user-reference-only' });
});

// 5c550297. Check binary search and arbitrary custom cost against exhaustive
// suffix enumeration. Removing a reference may increase a custom cost.
test('admission keeps the longest affordable suffix even for a nonmonotone host cost', async () => {
  await forAll(gen.record({ rows: gen.array(gen.unicodeString(0, 36), 0, 25), seed: gen.nat(1000), limit: gen.nat(260) }),
    ({ rows, seed, limit }) => {
      const input = { reference: rows.map((value, seq) => ({ seq, value })), segment: [text('real content')] };
      const original = structuredClone(input);
      const all = Array.from({ length: rows.length + 1 }, (_, i) => JSON.stringify({ ...input, reference: input.reference.slice(i) }));
      const measured = encoded => measureRequest({ messages: [{ role: 'user', content: [text(encoded)] }] }).tokens;
      const custom = encoded => (JSON.parse(encoded).reference.length * 57 + seed) % 173;
      for (const cost of [measured, custom]) {
        const run = () => serializePreparationInput(input, limit, cost === measured ? undefined : { build: value => value, measure: value => ({ tokens: cost(value) }) });
        const best = all.find(value => cost(value) <= limit);
        if (best) assert.equal(run(), best);
        else assert.throws(run, { code: 'INPUT_BUDGET_EXCEEDED' });
        assert.deepEqual(input, original);
      }
    }, { label: 'admission-budget', runs: 130 });
});

test('the measured request is the one dispatched, including rejection details after a size retry', async () => {
  await forAll(gen.record({ width: gen.int(1, 28), capacity: gen.int(1, 28), reason: gen.unicodeString(1, 30) }), ({ width, capacity, reason }) => {
    const s = new FixtureSession(), measured = new Set();
    for (let i = 0; i < width; i++) assistant(s, [text('row ' + i)]);
    const agent = { session: s }, rejection = { message: reason, details: { field: 'decisions' } };
    const pipeline = { hub: {}, adapter: { ...adapter, pairing: planPairing, inputLimit: () => capacity, measureRequest(request) {
      measured.add(request);
      const input = JSON.parse(request.messages[0].content[0].text);
      assert.equal(input.previous_rejection, reason);
      assert.deepEqual(input.previous_rejection_details, rejection.details);
      return { tokens: input.segment.length };
    } } };
    const before = structuredClone(s.events);
    const plan = preparationPlan(pipeline, agent, state, { ...config, digestWindow: width }, { rejection });
    assert.equal(plan.events.length, Math.min(width, capacity));
    assert.equal(Boolean(plan.events.inputLimited), capacity < width);
    assert.equal(measured.size, 1 + Math.max(0, width - capacity));
    assert.equal(plan.request, [...measured].at(-1));
    assert.deepEqual(s.events, before);
  }, { label: 'admitted-request' });
});

test('preparation rejects all tool-shaped replies except exactly one authorized submission', async () => {
  await forAll(gen.array(gen.oneOf('submit', 'read', 'other'), 0, 6), names => {
    const reply = { blocks: [text('explanation'), ...names.map((name, i) => call(String(i), name))] };
    for (const allowed of [undefined, 'submit']) {
      const run = () => assertPreparationTools(reply, allowed);
      if (!names.length || names.length === 1 && names[0] === allowed) assert.doesNotThrow(run);
      else assert.throws(run, error => error.details?.reason === 'tool-call');
    }
  }, { label: 'one-preparation-contract' });
});

test('a monotone host selects the same largest affordable whole group as exhaustive retry', async () => {
  await forAll(gen.record({ counts: gen.array(gen.int(1, 4), 1, 20), capacity: gen.nat(75), minimum: gen.nat(23), window: gen.int(1, 60), limit: gen.nat(32) }),
    ({ counts, capacity, minimum, window, limit }) => {
      const s = new FixtureSession(), cuts = new Set([0]);
      for (const count of counts) {
        assistant(s, Array.from({ length: count }, (_, i) => call('call-' + i, 'read')));
        for (let i = 0; i < count; i++) result(s, 'call-' + i, 'fact ' + i);
        cuts.add(s.seq);
      }
      const pairing = { before: (_, n) => cuts.has(n), after: (_, n) => cuts.has(n + 1) };
      const cfg = { ...config, digestWindow: window, prepareContinueTokens: limit };
      const execute = monotoneTextBudget => {
        const measured = new Set();
        const pipeline = { hub: {}, adapter: { ...adapter, monotoneTextBudget, pairing, inputLimit: () => capacity,
          measureRequest(request) {
            measured.add(request);
            return { tokens: JSON.parse(request.messages[0].content[0].text).segment.length };
          } } };
        try {
          const value = preparationPlan(pipeline, { session: s }, state, cfg, { minimumEvents: minimum });
          if (value) {
            assert(measured.has(value.request));
            assert(cuts.has(value.events.length) && value.events.length <= capacity);
          }
          return value;
        } catch (error) {
          if (error.code !== 'INPUT_BUDGET_EXCEEDED') throw error;
          return error.code;
        } finally {
          if (monotoneTextBudget) assert(measured.size <= 1 + Math.ceil(Math.log2(window)));
        }
      };
      assert.deepEqual(execute(true), execute(false));
    }, { label: 'monotone-prefix-search', runs: 160 });
});
