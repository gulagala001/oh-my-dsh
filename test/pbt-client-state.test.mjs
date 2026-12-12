import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { forAll, gen } from './helpers/pbt.mjs';
import { api, qs } from '../src/client/api.mjs';
import { ConsoleRefresh, useAction, usePoll } from '../src/client/console/requests.mjs';
import { createSettingsState } from '../src/client/settings-state.mjs';
import { clock, money, toneOf, eventKindLabel, kindLabel, statusOf, colorOf } from '../src/client/console/model.mjs';
import { effortChoices, highestEffort } from '../src/model-efforts.mjs';

test('404992d5 / c0fa98dc — late body cancellation, truncated JSON and failing status cannot acknowledge success', async t => {
  let next;
  t.mock.method(globalThis, 'fetch', (...args) => next(...args));
  await forAll(gen.record({ text: gen.unicodeString(1, 30), status: gen.oneOf(400, 404, 410, 502), reason: gen.oneOf(false, 0, null, '') }),
    async ({ text, status, reason }) => {
      const args = { text, zero: 0, value: false };
      const query = new URLSearchParams(qs({ ...args, missing: undefined, nothing: null, empty: '' }));
      assert.deepEqual([...query], [['text', text], ['zero', '0'], ['value', 'false']]);
      next = (path, init) => {
        assert.equal(path, 'oh-my-dsh/api/save');
        assert.equal(init.method, 'POST');
        assert.deepEqual(JSON.parse(init.body), args);
        return Response.json(args);
      };
      assert.deepEqual(await api('/save', args), args);
      next = () => new Response('{');
      await assert.rejects(api('/save', args), /JSON/);
      next = () => new Response('', { status });
      await assert.rejects(api('/read'), e => e.status === status && e.statusCode === status);
      next = () => Response.json({ error: text }, { status });
      await assert.rejects(api('/read'), e => e.message === text);
      next = () => new Response(null, { status: 204 });
      assert.deepEqual(await api('/save', args), {});
      const abort = new AbortController();
      next = () => ({ ok: true, status: 200, async json() { abort.abort(reason); return args; } });
      const [result] = await Promise.allSettled([api('/read', undefined, abort.signal)]);
      assert.equal(result.status, 'rejected');
      assert.equal(result.reason, reason);
    }, { runs: 35 });
});

test('40e4ac2d / 260b2806 — queued settings preserve newer intent across failed and acknowledged-but-lost responses', () =>
  forAll(gen.array(gen.record({ key: gen.oneOf('mode', 'model', 'list'), value: gen.oneOf(false, null, gen.nat(), gen.unicodeString()),
    phase: gen.oneOf('delivered', 'lost', 'refused') }), 1, 12), async operations => {
    let server = {}, view, i = 0;
    const manager = createSettingsState({
      read: async () => ({ config: { ...server } }), onChange: next => { view = next.config; },
      write: async patch => {
        const { phase } = operations[i++];
        if (phase !== 'refused') server = { ...server, ...patch };
        if (phase !== 'delivered') throw Error(phase);
        return { ...server };
      },
    });
    await manager.load();
    const writes = operations.map(op => manager.commit({ [op.key]: op.value }));
    assert.deepEqual(view, Object.fromEntries(operations.map(op => [op.key, op.value])));
    const expected = {};
    const success = operations.map(({ key, value, phase }) => {
      if (phase !== 'refused') expected[key] = value;
      return Object.is(expected[key], value);
    });
    assert.deepEqual(await Promise.all(writes), success);
    assert.deepEqual(view, expected);
    assert.deepEqual(view, server);
    manager.dispose();
    assert.equal(await manager.commit({ mode: 1 }), false);
  }));

test('one committed polling refresh per change and latest action ownership under reordered responses', async t => {
  const dom = new JSDOM('<main></main>', { pretendToBeVisual: true, url: 'http://localhost/' });
  const previous = new Map(['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(document.querySelector('main'));
  t.after(async () => {
    await act(() => root.unmount());
    dom.window.close();
    for (const [key, desc] of previous) if (desc) Object.defineProperty(globalThis, key, desc); else delete globalThis[key];
  });
  let state, action, sequence = 0;
  const reads = [];
  function Probe({ id, enabled, interval }) {
    state = usePoll(signal => {
      const d = Promise.withResolvers();
      reads.push({ id, signal, ...d });
      return d.promise;
    }, id, { enabled, interval });
    action = useAction(undefined, id);
    return null;
  }
  const render = (id, interval, tick, enabled = true) => act(async () => {
    root.render(React.createElement(ConsoleRefresh.Provider, { value: tick }, React.createElement(Probe, { id, enabled, interval })));
  });
  await forAll(gen.record({ order: gen.bool(), fail: gen.bool(), switchSession: gen.bool() }), async ({ order, fail, switchSession }) => {
    const count = reads.length, id = String(++sequence);
    await render(id, 600000, sequence);
    await render(id, 300000, sequence + 1);
    assert.equal(reads.length, count + 2);
    const [old, fresh] = reads.slice(-2);
    assert.equal(old.signal.aborted, true);
    await act(async () => { fresh.resolve(id); old.resolve('stale'); });
    assert.equal(state.data, id);
    const a = Promise.withResolvers(), b = Promise.withResolvers();
    let first, second;
    await act(async () => {
      first = action.run('a', () => a.promise, 'stale');
      second = action.run('b', () => b.promise, 'saved');
    });
    assert.equal(action.busy, 'b');
    if (switchSession) await render(id + 'x', 600000, sequence + 2, false);
    const finishA = () => act(async () => { if (fail) a.reject(Error('old failure')); else a.resolve(1); await first; });
    const finishB = () => act(async () => { b.resolve(2); await second; });
    if (order) { await finishB(); await finishA(); }
    else { await finishA(); assert.equal(action.busy, switchSession ? null : 'b'); await finishB(); }
    assert.equal(action.busy, null);
    assert.equal(action.error, '');
    assert.equal(action.notice, switchSession ? '' : 'saved');
    assert.equal(state.data, switchSession ? null : id);
  }, { runs: 24 });
});

test('6ee87052 — unknown model efforts preserve adapter order, and level IDs never inherit labels', () =>
  forAll(gen.array(gen.oneOf('max', 'off', 'medium', 'high', 'ultra', 'custom', 'constructor', '__proto__', 'toString'), 1, 17), ids => {
    const ranking = ['off', 'medium', 'high', 'max', 'ultra'];
    const reasoning = { efforts: ids.map(id => ({ id, name: 'host/' + id })) };
    assert.equal(highestEffort(reasoning), ids.every(id => ranking.includes(id)) ? ranking.findLast(v => ids.includes(v)) : ids.at(-1));
    for (const { id, label } of effortChoices({ reasoning }).slice(1)) {
      if (ranking.includes(id)) continue;
      assert.equal(label, 'host/' + id);
      assert.equal(kindLabel(id), id);
      assert.equal(eventKindLabel(id), id);
      assert.equal(toneOf(id), 'gray');
      assert.deepEqual(statusOf(id), [id, 'gray']);
      assert.equal(typeof colorOf(id), 'string');
    }
  }));

test('console timestamps and prices match native locale formatting at every magnitude', () =>
  forAll(gen.record({ day: gen.nat(30000), tick: gen.nat(86399999), amount: gen.float(0, 2e6) }), ({ day, tick, amount }) => {
    const time = day * 86400000 + tick;
    assert.equal(clock(time), new Date(time).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }));
    assert.equal(money({ currency: 'USD', amount }), 'USD ' + amount.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 6 }));
    assert.equal(clock(NaN), '—');
  }));
