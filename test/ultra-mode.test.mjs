import test from 'node:test';
import assert from 'node:assert/strict';
import { UltracodeControl, savedUltraMode, hasNativeTeamTools } from '../src/ultracode.mjs';

const teamTools = ['send_message', 'list_agents', 'wait_agent', 'interrupt_agent',
  'team_task_create', 'team_task_list', 'team_task_get', 'team_task_update'].map(name =>
    ({ name, parameters: { properties: name === 'send_message' ? { agent: { type: 'string' } } : {} } }));

function fixture(saved, teamEnabled = false) {
  const events = [{ seq: 0, type: 'model/selection', data: { provider: 'local', model: 'main', reasoningEffort: 'xhigh' } }];
  const session = { id: 'session-mode', header: {}, get seq() { return events.length; }, eventAt: seq => events[seq] };
  const tools = { schemas: () => [{ name: 'workflow', parameters: { properties: { resumeFromRunId: {} } } }, ...teamEnabled ? teamTools : []] };
  const agent = { session, status: 'idle', ctx: { get: () => tools } };
  const state = { id: session.id, ultracode: saved };
  const store = { peek: () => state, state: () => state, update: (_state, patch) => Object.assign(state, patch), save: next => Object.assign(state, next) };
  const ctx = { agents: { get: () => agent }, sessions: { flush: async () => {} },
    llm: { resolveModelInfo: async () => ({ reasoning: { efforts: [{ id: 'xhigh' }, { id: 'max' }] } }) },
    get: name => name === 'agentTeams' ? { isEnabled: () => teamEnabled } : name === 'sessionController' ? { selectModel: async input => {
      const { sessionId, ...selected } = input;
      events.push({ seq: events.length, type: 'model/selection', data: selected }); return { selected };
    } } : undefined };
  let omd = true;
  const control = new UltracodeControl(ctx, () => omd, store);
  const select = (mode, submode) => control.select(session.id, { provider: 'local', model: 'main', mode, submode, expectedRevision: control.view(session, agent).revision });
  const turn = n => { const event = { seq: events.length, type: 'turn/start', data: { turn: n } }; events.push(event); control.committed(session, event); };
  return { agent, session, state, ctx, control, select, turn, events,
    setOmd: enabled => { omd = enabled; }, setTeamEnabled: enabled => { teamEnabled = enabled; } };
}

test('legacy Pro becomes Ultra Workflow while the retired mode cannot reactivate', async () => {
  const f = fixture({ mode: 'pro', selectionSeq: 0 });
  assert.equal(f.control.view(f.session).mode, 'ultra');
  assert.equal(f.control.view(f.session).submode, 'workflow');
  for (const old of [{ mode: 'ultracode', enabled: true }, { enabled: true }, undefined]) {
    assert.deepEqual(savedUltraMode(old), { mode: 'off', submode: 'free' });
  }
  await assert.rejects(f.select('pro'), /无效/);
  await assert.rejects(f.select('ultracode'), /无效/);
});

test('consumed model choices follow later native request routes while pending choices retain priority', () => {
  const f = fixture();
  const header = config => f.events.push({ seq: f.session.seq, type: 'request/header', data: { header: { config } } });
  const chosen = f.events[0].data;
  header(chosen);
  header({ provider: 'current', model: 'current-model', reasoningEffort: 'high' });
  assert.equal(f.control.view(f.session).selected.model, 'current-model', 'a consumed historical choice is not a pending choice');
  f.events.push({ seq: f.session.seq, type: 'model/selection', data: { provider: 'next', model: 'pending-model' } });
  header({ provider: 'current', model: 'current-model' });
  assert.equal(f.control.view(f.session).selected.model, 'pending-model', 'an older in-flight request cannot consume a different pending choice');
});

test('all Ultra strategies default to xhigh and remember selection while off', async () => {
  const f = fixture(undefined, true);
  for (const submode of ['workflow', 'team', 'free']) {
    const value = await f.select('ultra', submode);
    assert.equal(value.selected.reasoningEffort, 'xhigh');
    assert.equal(value.submode, submode);
  }
  await f.select('ultra', 'team');
  const off = await f.select('off');
  assert.equal(off.mode, 'off'); assert.equal(off.submode, 'team');
  assert.equal((await f.select('ultra')).submode, 'team');
  await assert.rejects(f.select('ultra', 'invented'), /无效/);
});

test('Ultra accepts supported efforts, preserves them across strategies and reloads, and falls back for another model', async () => {
  const f = fixture(undefined, true);
  const levels = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
  f.ctx.llm.resolveModelInfo = async () => ({ reasoning: { efforts: levels.map(id => ({ id })) } });
  assert.equal((await f.select('ultra', 'free')).selected.reasoningEffort, 'xhigh');
  for (const reasoningEffort of levels) {
    const value = await f.control.select(f.session.id, { provider: 'local', model: 'main', mode: 'ultra', reasoningEffort });
    assert.equal(value.mode, 'ultra');
    assert.equal(value.selected.reasoningEffort, reasoningEffort);
    assert.equal(f.events.at(-1).data.reasoningEffort, reasoningEffort);
  }
  assert.equal((await f.select('ultra', 'workflow')).selected.reasoningEffort, 'ultra');
  const reloaded = new UltracodeControl(f.ctx, () => true, { peek: () => f.state });
  assert.equal(reloaded.view(f.session).selected.reasoningEffort, 'ultra');
  await f.control.select(f.session.id, { provider: 'local', model: 'main', mode: 'off', reasoningEffort: 'low' });
  assert.equal(f.control.view(f.session).savedReasoningEffort, 'ultra');
  assert.equal((await f.select('ultra')).selected.reasoningEffort, 'ultra', 'ordinary effort never replaces saved Ultra effort');
  const count = f.events.length;
  await assert.rejects(f.control.select(f.session.id, { provider: 'local', model: 'main', mode: 'ultra', reasoningEffort: 'invalid' }), /不支持/);
  assert.equal(f.events.length, count);
  f.ctx.llm.resolveModelInfo = async () => ({ reasoning: { efforts: [{ id: 'high' }, { id: 'xhigh' }] } });
  assert.equal((await f.control.select(f.session.id, { provider: 'local', model: 'other', mode: 'ultra' })).selected.reasoningEffort, 'xhigh');
  f.ctx.llm.resolveModelInfo = async () => ({ reasoning: { efforts: [{ id: 'high' }] } });
  assert.equal((await f.select('ultra', 'team')).selected.reasoningEffort, 'high');
  f.ctx.llm.resolveModelInfo = async () => ({});
  assert.equal((await f.select('ultra', 'free')).selected.reasoningEffort, undefined);
});

test('Team availability follows existing DSH tools and does not activate or replace them', async () => {
  const f = fixture({ mode: 'ultra', submode: 'team', selectionSeq: 0 });
  const disabled = f.control.view(f.session);
  assert.equal(disabled.teamAvailable, false);
  assert.equal(disabled.submode, 'free'); assert.equal(disabled.savedSubmode, 'team');
  await assert.rejects(f.select('ultra', 'team'), /DSH/);
  assert.equal(f.state.ultracode.submode, 'team');
  assert.equal(hasNativeTeamTools(teamTools.slice(1)), false);
  assert.equal(hasNativeTeamTools(teamTools.filter(tool => tool.name !== 'interrupt_agent')), true);
  assert.equal(hasNativeTeamTools(teamTools.map(tool => tool.name === 'send_message'
    ? { ...tool, parameters: { properties: { agent_id: {} } } } : tool)), false);

  f.setTeamEnabled(true);
  assert.equal(f.control.view(f.session).teamAvailable, true);
  assert.equal(f.control.view(f.session).submode, 'team');
  f.agent.status = 'running'; f.turn(1);
  const native = { name: 'team:policy', text: 'Native policy' }, identity = { name: 'team:identity', text: 'Native identity' };
  const assembly = await f.control.assemble(f.agent, async () => ({ sections: [native], contexts: [identity], tools: teamTools }));
  assert.equal(assembly.tools, teamTools); assert.equal(assembly.contexts[0], identity);
  assert.equal(assembly.sections.length, 1); assert.match(assembly.sections[0].text, /Ultra Agent Team/);
  assert.equal(native.text, 'Native policy');
  f.setTeamEnabled(false);
  const fallback = await f.control.assemble(f.agent, async () => ({ sections: [] }));
  assert.match(fallback.sections.at(-1).text, /Ultra Free mode/);
  assert.equal(f.state.ultracode.submode, 'team');
  assert.equal(f.control.view(f.session).pending, false);
  const remembered = await f.select('off');
  assert.equal(remembered.savedSubmode, 'team'); assert.equal(remembered.submode, 'free');
});

test('native Workflow can run new scripts without advertising journal recovery', async () => {
  const f = fixture();
  f.agent.ctx.get('tools').schemas = () => [{ name: 'workflow', parameters: { properties: { script: {}, meta: {} } } }];
  const view = await f.select('ultra', 'workflow');
  assert.equal(view.mode, 'ultra');
  assert.equal(view.workflowAvailable, true);
  assert.equal(view.workflowResumeReady, false);
});

test('Workflow capability gates only the Workflow strategy, including a running turn', async () => {
  const f = fixture(undefined, true);
  await f.select('ultra', 'workflow');
  f.agent.status = 'running'; f.turn(1);
  const tools = f.agent.ctx.get('tools'), originalSchemas = tools.schemas;
  tools.schemas = () => [{ name: 'workflow', parameters: { properties: {} } }, ...teamTools];
  const suspended = f.control.view(f.session);
  assert.equal(suspended.eligible, true); assert.equal(suspended.teamAvailable, true); assert.equal(suspended.workflowAvailable, false);
  assert.equal(suspended.mode, 'off'); assert.equal(suspended.savedMode, 'ultra'); assert.equal(suspended.savedSubmode, 'workflow');
  assert.equal(f.control.currentMode(f.agent), 'off');
  const assemble = () => f.control.assemble(f.agent, async () => ({ sections: [] }));
  assert.match((await assemble()).sections.at(-1).text, /Ultra is off/);
  await assert.rejects(f.select('ultra', 'workflow'), /Workflow 续跑/);
  tools.schemas = originalSchemas;
  assert.equal(f.control.currentMode(f.agent), 'ultra');
  tools.schemas = () => teamTools;
  f.agent.status = 'idle';
  for (const submode of ['free', 'team']) {
    assert.equal((await f.select('ultra', submode)).mode, 'ultra');
    assert.match((await assemble()).sections.at(-1).text, submode === 'free' ? /Ultra Free mode/ : /Ultra Agent Team/);
  }
  f.session.header.origin = 'subagent';
  assert.equal(f.control.currentMode(f.agent), 'off');
  await assert.rejects(f.select('ultra', 'free'), /子代理/);
});

test('cold OMD inspection separates Workflow capability without hydrating the session', async () => {
  const f = fixture({ mode: 'ultra', submode: 'free', selectionSeq: 0 }, true);
  f.ctx.agents.get = () => undefined;
  f.ctx.sessions.get = () => f.session;
  f.session.snapshotEvents = () => f.events;
  f.session.header.agentPreset = 'oh-my-dsh';
  let workflowEnabled = false, schemas = [], leased = 0, released = 0;
  const native = f.ctx.get;
  f.ctx.get = name => name === 'agentPresets' ? {
    compositionInventory: async () => [{ id: 'oh-my-dsh', rows: [{ moduleName: 'oh-my-dsh/host/tool-workflow', enabled: workflowEnabled, fiberState: 2 }] }],
    acquireScope: async () => { leased++; return { key: 'preset', [Symbol.asyncDispose]: async () => { released++; } }; },
  } : name === 'tools' ? { schemas: () => schemas } : native(name);
  const inspect = () => f.control.inspect(f.session.id);
  let view = await inspect();
  assert.equal(view.eligible, true); assert.equal(view.mode, 'ultra'); assert.equal(view.workflowAvailable, false); assert.equal(leased, 0);
  f.state.ultracode.submode = 'workflow';
  workflowEnabled = true;
  view = await inspect();
  assert.equal(view.mode, 'off'); assert.equal(view.savedSubmode, 'workflow'); assert.equal(view.workflowAvailable, false);
  schemas = [{ name: 'workflow', parameters: { properties: { resumeFromRunId: {} } } }];
  view = await inspect();
  assert.equal(view.mode, 'ultra'); assert.equal(view.workflowAvailable, true); assert.equal(view.workflowResumeReady, false);
  assert.equal(leased, 2); assert.equal(released, leased);
});

test('a running turn keeps its strategy until the next turn, including disable', async () => {
  const f = fixture(); await f.select('ultra', 'workflow');
  f.agent.status = 'running'; f.turn(1);
  const pending = await f.select('ultra', 'free');
  assert.equal(pending.pending, true);
  assert.equal(pending.currentMode, 'ultra'); assert.equal(pending.currentSubmode, 'workflow');
  assert.equal(pending.savedMode, 'ultra'); assert.equal(pending.submode, 'free');
  const assemble = () => f.control.assemble(f.agent, async () => ({ sections: [] }));
  assert.match((await assemble()).sections.at(-1).text, /Workflow authoring reference/);
  f.turn(2);
  assert.equal(f.control.view(f.session).pending, false);
  assert.match((await assemble()).sections.at(-1).text, /Ultra Free mode is on/);
  assert.equal((await f.select('off')).pending, true);
  assert.equal(f.control.currentMode(f.agent), 'ultra');
  f.turn(3); assert.equal(f.control.currentMode(f.agent), 'off');
  assert.ok(!(await assemble()).sections.some(section => section.text.includes('Ultra Free mode is on')));
});

test('restoring a saved Ultra snapshot preserves unavailable Team memory', async () => {
  const f = fixture({ mode: 'ultra', submode: 'team', selectionSeq: 0 });
  const before = f.control.view(f.session);
  await f.control.select(f.session.id, { provider: 'local', model: 'other', mode: 'ultra', submode: 'workflow' });
  const restored = await f.control.restore(f.session.id, before);
  assert.equal(restored.savedMode, 'ultra'); assert.equal(restored.savedSubmode, 'team');
  assert.equal(restored.mode, 'ultra'); assert.equal(restored.submode, 'free');
  assert.equal(restored.selected.model, 'other', 'compensation restores mode intent without reverting the host model route');
  await assert.rejects(f.select('ultra', 'team'), /DSH/, 'ordinary selection still requires native Team');
});

test('mode reads wait until an already queued native selection and plugin save finish', async () => {
  const f = fixture();
  let releaseFlush, flushStarted;
  const started = new Promise(resolve => { flushStarted = resolve; });
  f.ctx.sessions.flush = () => { flushStarted(); return new Promise(resolve => { releaseFlush = resolve; }); };
  const writing = f.select('ultra', 'workflow');
  await started;
  let readFinished = false;
  const reading = f.control.inspectView(f.session, f.agent).then(value => { readFinished = true; return value; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(readFinished, false, 'the model projection must not expose the transient off mode');
  releaseFlush(); await writing;
  const value = await reading;
  assert.equal(value.savedMode, 'ultra'); assert.equal(value.currentSubmode, 'workflow');
});

test('model preparation cannot overwrite a newer native selection', async () => {
  const f = fixture({ mode: 'ultra', submode: 'free', selectionSeq: 0 });
  const started = Promise.withResolvers(), prepared = Promise.withResolvers();
  f.ctx.llm.resolveModelInfo = () => { started.resolve(); return prepared.promise; };
  const writing = f.select('ultra', 'workflow');
  await started.promise;
  f.events.push({ seq: f.session.seq, type: 'model/selection', data: { provider: 'local', model: 'newer' } });
  const saved = structuredClone(f.state.ultracode);
  prepared.resolve({ reasoning: { efforts: [{ id: 'xhigh' }] } });
  await assert.rejects(writing, /另一处更新/);
  assert.equal(f.events.length, 2, 'the rejected operation must not dispatch a native selection');
  assert.equal(f.control.view(f.session).selected.model, 'newer');
  assert.deepEqual(f.state.ultracode, saved, 'a conflict must not rewrite saved mode intent');
  assert.equal(f.control.writes.size, 0);
  assert.equal((await f.select('ultra', 'workflow')).selected.model, 'main', 'an explicit retry uses the new revision');
});

test('Ultra admission uses capabilities after model preparation', async t => {
  for (const unavailable of ['team', 'preset']) {
    await t.test(unavailable, async () => {
      const f = fixture({ mode: 'ultra', submode: 'free', selectionSeq: 0 }, true);
      const started = Promise.withResolvers(), prepared = Promise.withResolvers();
      f.ctx.llm.resolveModelInfo = () => { started.resolve(); return prepared.promise; };
      const writing = f.select('ultra', unavailable === 'team' ? 'team' : 'workflow');
      await started.promise;
      if (unavailable === 'team') f.setTeamEnabled(false); else f.setOmd(false);
      const saved = structuredClone(f.state.ultracode);
      prepared.resolve({ reasoning: { efforts: [{ id: 'xhigh' }] } });
      await assert.rejects(writing, unavailable === 'team' ? /启用 Agent Team/ : /OMD 协作能力/);
      assert.equal(f.events.length, 1, unavailable + ': no native model write');
      assert.deepEqual(f.state.ultracode, saved);
      assert.equal(f.control.writes.size, 0);
    });
  }
});

test('queued mode choices conflict without replay and native changes during flush keep their ownership', async () => {
  const f = fixture();
  const started = Promise.withResolvers(), prepared = Promise.withResolvers();
  f.ctx.llm.resolveModelInfo = () => { started.resolve(); return prepared.promise; };
  const first = f.select('ultra', 'workflow');
  await started.promise;
  const second = f.select('ultra', 'free');
  const rejected = assert.rejects(second, /另一处更新/);
  prepared.resolve({ reasoning: { efforts: [{ id: 'xhigh' }] } });
  await first; await rejected;
  assert.equal(f.events.length, 2); assert.equal(f.state.ultracode.submode, 'workflow');
  const saved = structuredClone(f.state.ultracode);
  const flushed = Promise.withResolvers(), flushing = Promise.withResolvers();
  f.ctx.sessions.flush = () => { flushing.resolve(); return flushed.promise; };
  const writing = f.select('off');
  await flushing.promise;
  f.events.push({ seq: f.session.seq, type: 'model/selection', data: { provider: 'local', model: 'native-newer' } });
  flushed.resolve();
  await assert.rejects(writing, /再次变更/);
  assert.deepEqual(f.state.ultracode, saved);
  assert.equal(f.control.view(f.session).selected.model, 'native-newer');
  assert.equal(f.control.view(f.session).mode, 'off');
  assert.equal(f.control.writes.size, 0);
});

test('periodic human claims survive an uncommitted assembly and retire on the native header', async () => {
  const f = fixture(); await f.select('ultra', 'free'); f.turn(1);
  const assemble = () => f.control.assemble(f.agent, async () => ({sections:[]}));
  await assemble(); f.control.committed(f.session, {type:'request/header'});
  for (let i = 0; i < 10; i++) {
    const message = {id:'input-' + i, source:{kind:'user'}};
    f.events.push({seq:f.events.length, type:'user/message', data:message});
    f.control.claimed(f.agent, message);
  }
  await assemble(); assert.ok(f.control.frames.get(f.agent).emit);
  await assemble(); assert.ok(f.control.frames.get(f.agent).emit);
  f.control.committed(f.session, {type:'request/header'});
  await assemble(); assert.equal(f.control.frames.get(f.agent).emit, false);
});


test('a fresh ordinary session explicitly states Ultra is off without enabling continuation', async () => {
  const f = fixture();
  const assembly = await f.control.assemble(f.agent, async () => ({ sections: [] }));
  assert.ok(Number.isFinite(assembly.sections.find(s => s.name === 'omd:ultra').order));
  assert.match(assembly.sections.find(s => s.name === 'omd:ultra').text, /^## Collaboration mode\nUltra is off/);
  assert.equal(f.control.view(f.session).enabled, false);
});
