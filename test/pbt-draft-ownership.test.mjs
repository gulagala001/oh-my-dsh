import assert from 'node:assert/strict';
import test from 'node:test';
import { forAll, gen } from './helpers/pbt.mjs';
import { initializeDraft, ProjectlessDrafts } from '../src/client/projectless-state.mjs';
import { DraftOptimizer, captureDraft, encodeDraft, decodeDraft } from '../src/client/prompt-optimizer-state.mjs';

// c57abb77, 9cf08dc0. The fallback composer must respect the same lock
// and attachment boundaries as the native input initializer.
test('draft initialization preserves locked and occupied inputs in every admission state', () => {
  for (const phase of ['plain','adjudicating','submitting','sending']) for (const draft of ['', '  ', 'hello']) {
    for (const attachmentIds of [[], ['a']]) for (const prompt of [undefined,'','new']) for (const clearPreviousDraft of [false,true]) {
      const state = { phase, draft, attachmentIds };
      const writes = [], input = { state: { getSnapshot: () => state }, setDraft: text => writes.push(text) };
      const result = initializeDraft({input: {for: () => input}}, {}, {prompt, clearPreviousDraft});
      const permitted = clearPreviousDraft || prompt !== undefined && !draft && !attachmentIds.length;
      const expected = phase !== 'plain' ? 'blocked' : permitted ? 'applied' : 'preserved';
      assert.equal(result, expected);
      assert.deepEqual(writes, expected === 'applied' ? [prompt ?? ''] : []);
    }
  }
});

// c57abb77, e77b6f66. Persisted effort is keyed by scope, provider and
// model. Neither separators in names nor leaving the view may leak a choice.
test('manual effort memory follows native workspace membership and available levels', () => {
  const data = new Map(), storage = { getItem:k=>data.get(k), setItem:(k,v)=>data.set(k,v) };
  const items = ['a','a:b','b'].map(workspaceId => ({workspaceId, sessionIds:[workspaceId]}));
  const ctx = {get:()=>({list:{getSnapshot:()=>({items})}})};
  const choices = ['a','a:b','b','global'].flatMap((id,i) =>
    [['a:b','c'],['a','b:c'],['abc','d']].map(([provider,model],j)=>({id,provider,model,reasoningEffort:String(3*i+j)})));
  const owner = new ProjectlessDrafts(ctx,{storage});
  for (const {id,...selection} of choices) owner.rememberModel(id,selection,{mode:'ultra',submode:'team'});
  owner.dispose();
  const current = new ProjectlessDrafts(ctx,{storage});
  for (const {id,...route} of choices) {
    owner.rememberModel(id,{...route,reasoningEffort:'late'},{mode:'ultra'});
    for (const include of [true,false]) {
      const efforts = choices.filter(c=>include || c.reasoningEffort !== route.reasoningEffort).map(c=>({id:c.reasoningEffort}));
      assert.equal(current.preferredUltraEffort(id,route,{reasoning:{efforts}}),include?route.reasoningEffort:undefined);
    }
  }
  current.dispose();
});

// 295f1562. Keep the snapshot, version history, cursor, candidate and
// instruction together through navigation and late failed sends.
test('navigation restores only the matching draft and retains each independent failed send', () =>
  forAll(gen.record({ count:gen.int(1,7), reverse:gen.oneOf(true,false), edit:gen.oneOf(true,false),
    prefix:gen.unicodeString(0,16) }), ({count,reverse,edit,prefix}) => {
    let draft = '';
    const shell = { state:{getSnapshot:()=>({draft,draftRev:1,attachmentIds:[],occurrences:[]}),subscribe:()=>()=>{}},
      editor:{getEditorState:()=>({toJSON:()=>({draft})})} };
    const source = new DraftOptimizer({shell});
    const record = i => {
      draft = prefix + i;
      source.remember(captureDraft(shell));
      source.publish({instruction:'i'+i,candidate:{draft:'c'+i}});
    };
    const ids = Array.from({length:count},(_,i)=>i);
    for (const id of ids) { record(id); source.submission({kind:'pending',id}); }
    record(count);
    for (const id of reverse ? ids.slice().reverse() : ids) {
      source.submission({kind:'error',id,restored:false});
      source.submission({kind:'error',id,restored:false});
    }
    const saved = source.navigationState();
    source.dispose();
    if (edit) draft += ' changed';
    const next = new DraftOptimizer({shell});
    next.restoreNavigation(saved);
    const state = next.getSnapshot();
    assert.equal(state.instruction,edit?'':'i'+count);
    assert.equal(state.candidate?.draft,edit?undefined:'c'+count);
    assert.equal(state.cursor,edit?-1:0);
    assert.deepEqual(state.recoveries.map(s=>s.draft).sort(),(edit?[...ids,count]:ids).map(i=>prefix+i).sort());
    next.dispose();
  },{runs:60}));

test('reference chips survive UTF-16 offsets and reorderings, while lost or duplicated chips fail closed', () =>
  forAll(gen.array(gen.unicodeString(0,15),1,14), chunks => {
    let draft = '';
    const occurrences = [], children = [];
    for (const [i,chunk] of chunks.entries()) {
      const clipboardText = '@ref-' + i;
      draft += chunk;
      occurrences.push({source:'ref',ref:String(i),offset:draft.length,length:clipboardText.length});
      children.push({type:'reference-chip',clipboardText,ref:String(i)});
      draft += clipboardText;
    }
    const {text,references} = encodeDraft({draft,occurrences,document:{root:{children}}});
    assert.equal(decodeDraft(text,references).draft,draft);
    assert.equal(decodeDraft(references.map(r=>r.token).reverse().join(''),references).draft,
      children.map(c=>c.clipboardText).reverse().join(''));
    const token = references[0].token;
    for (const changed of [text.replace(token,''), text+token, text+'OMDREF_foreign_99_END'])
      assert.throws(()=>decodeDraft(changed,references),/引用/);
  },{runs:55}));
