import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import React, { act, useContext, useSyncExternalStore } from 'react';

const require = createRequire(import.meta.url);
const compiled = await build({ entryPoints: [fileURLToPath(new URL('../../src/client/file-context.jsx', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs', packages: 'external' });
const store = value => {
  const listeners = new Set();
  return { getSnapshot: () => value, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    set(next) { value = next; for (const fn of listeners) fn(); } };
};

export async function fixture(t, { direct = false, copies = 2 } = {}) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/base/' });
  const globals = new Map(['window', 'document', 'IS_REACT_ACT_ENVIRONMENT'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const MarkdownContext = React.createContext(null), module = { exports: {} };
  new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(name => name === '@deepseek-ai/dsh-client-ui-primitives'
    ? { MarkdownDelegateProvider: ({ children, ...props }) => React.createElement(MarkdownContext.Provider, { value: props }, children) }
    : require(name), module, module.exports);
  const cleanups = [], ledgers = new Map(), subscriptions = new Map();
  const slots = {
    entries: name => ledgers.get(name) ?? [], entriesOfSlot: name => (ledgers.get(name) ?? []).filter(entry => !entry.options.priority),
    subscribe(name, fn) { const set = subscriptions.get(name) ?? new Set(); subscriptions.set(name, set); set.add(fn); return () => set.delete(fn); },
    register(options, component) {
      const rows = ledgers.get(options.name) ?? []; ledgers.set(options.name, rows);
      const entry = { options, component }; rows.push(entry); subscriptions.get(options.name)?.forEach(fn => fn());
      return () => { rows.splice(rows.indexOf(entry), 1); subscriptions.get(options.name)?.forEach(fn => fn()); };
    },
  };
  const identity = store({ byId: { one: { cwd: '/chat' }, two: { cwd: '/other' } } });
  const projections = store({ workingDirectory: '/chat/named', omdOverview: { directories: [{ seq: -1, cwd: '/chat' }, { seq: 3, cwd: '/chat/named' }] } });
  const calls = [], refs = [], errors = [], nativeOpen = (path, options) => { calls.push({ path, options }); return Promise.resolve(); };
  const originalReference = function(source, ref) { refs.push({ source, ...ref }); return true; };
  const controller = { openReference: originalReference };
  const binding = { ctx: {}, session: { projections: { faceOf: key => ({ getSnapshot: () => projections.getSnapshot()[key] }) } } };
  const composers = store(copies);
  const ctx = { slots, effect(fn) { const off = fn(); if (typeof off === 'function') cleanups.push(off); },
    sessions: { list: identity, binding: () => binding }, get: name => name === 'inputTriggers' ? { sessionOf: () => controller } : undefined };
  const standard = { sessionId: 'one',
    useSessions: select => select(useSyncExternalStore(identity.subscribe, identity.getSnapshot)),
    useProjection: (key, select = value => value) => select(useSyncExternalStore(projections.subscribe, projections.getSnapshot)[key]),
    t: key => key, openExternalLink: url => calls.push({ external: url }) };
  let view, node, markdown;
  const original = props => {
  const refEntry = slots.register({ name: 'conversation.user.text.node', key: 'file' }, props => React.createElement('button', { id: 'ref', onClick: () => props.openFile('reference.txt') }, 'reference'));
    node = props; markdown = useContext(MarkdownContext);
    const Ref = slots.entries('conversation.user.text.node')[0].component;
    return React.createElement(React.Fragment, null,
      React.createElement('img', { id: 'image', src: markdown.fileImages.resolve('preview #1.png') }),
      React.createElement(Ref, { ...standard, openFile: () => { throw Error('wrong reference opener'); } }));
  };
  slots.register({ name: 'conversation.chat.node', key: 'assistant-step' }, original);
  const request = { hookContext: {}, entryKey: 'assistant-step' };
  const renderSlot = (name, owner, options) => {
    if (name === 'conversation.chat.node') assert.equal(options, request);
    const entry = slots.entries(name)[0];
    return React.createElement(entry.component, { ...standard, renderSlot, ...owner });
  };
  const flow = props => props.renderSlot('conversation.chat.node', { openFile: props.openFile, node: { anchorSeq: 5 } }, request);
  if (!direct) slots.register({ name: 'conversation.chat.flow' }, flow);
  slots.register({ name: 'conversation.composer.bar' }, () => null);
  slots.register({ name: 'conversation.view', id: 'chat' }, props => {
    view = props;
    const count = useSyncExternalStore(composers.subscribe, composers.getSnapshot);
    const Composer = slots.entries('conversation.composer.bar')[0].component;
    // The pinned native ChatView catches opener failures and owns its dialog.
    const openFile = (path, options) => Promise.resolve(props.openFile(path, options)).catch(error => errors.push(error.message));
    return React.createElement(React.Fragment, null,
      direct ? flow({ ...props, openFile }) : props.renderSlot('conversation.chat.flow', { openFile }),
      ...Array.from({ length: count }, (_, index) => React.createElement(Composer, { ...standard, key: index })));
  });
  module.exports.applyFileContext(ctx);
  const View = slots.entries('conversation.view')[0].component;
  const { createRoot } = await import('react-dom/client'); const root = createRoot(document.getElementById('root'));
  t.after(async () => {
    await act(() => root.unmount()); for (const off of cleanups.reverse()) off();
    assert.equal(controller.openReference, originalReference);
    dom.window.close(); for (const [key, descriptor] of globals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
  });
  await act(() => root.render(React.createElement(View, { ...standard, renderSlot, openFile: nativeOpen })));
  return { original, entry: slots.entries('conversation.chat.node')[0], calls, refs, errors, identity, projections, controller, composers, originalReference, get view() { return view; }, get node() { return node; }, get markdown() { return markdown; }, dom };
}
