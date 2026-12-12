import assert from 'node:assert/strict';
import test from 'node:test';
import { setHostStyle } from '../plugins/glyph-theme/src/shared/host-styles.mjs';

// 581cc6e5, 04ab4051, 07bdbdcb. Native, bundled and late-loaded conversation
// sheets can have unrelated prefixes. A second owner may share the observer.
function documentWith(sheets) {
  let mutations;
  const doc = {
    head: { querySelectorAll: () => sheets },
    defaultView: { MutationObserver: class {
      constructor(fn) { mutations = fn; }
      observe() {}
      disconnect() { mutations = null; }
    } },
  };
  return {
    attach: () => ({ ownerDocument: doc, isConnected: true }),
    update: (sheet, changes = {}) => mutations?.([{ type: 'childList', target: doc.head, addedNodes: [sheet], removedNodes: [], ...changes }]),
    observing: () => Boolean(mutations),
  };
}

const host = (prefix, path) => ({
  nodeType: 1, matches: selector => selector === 'style[data-plugin-css]',
  getAttribute: () => path + '.module.css',
  textContent: '.' + prefix + '_attachmentRow{} .' + prefix + '_root{}',
});

test('message and view selectors track their declaring modules across load orders and ownership changes', () => {
  const native = host('m-a', '@deepseek-ai/dsh-client-ui-chat/MessageItem');
  const bundled = host('_2b', 'oh-my-dsh/chat/MessageItem');
  const header = host('h_d', '@deepseek-ai/dsh-client-ui-conversation/ConversationRoot');
  const other = host('foreign', 'another-plugin/chat/MessageItem');
  const css = '.Sixlwa_bubble {color:white} .wSkVaW_tab {margin:0}';
  for (const order of [[native, bundled, header], [header, bundled, native], [bundled, header, native]]) {
    const sheets = [other], doc = documentWith(sheets), first = doc.attach(), second = doc.attach();
    setHostStyle(first, css);
    for (const entry of order) {
      assert.match(first.textContent, /\[data-message-bubble\]/);
      sheets.push(entry); doc.update(entry);
      setHostStyle(second, css);
      assert.equal(first.textContent, second.textContent);
      for (const [sheet, name] of [[native, '.m-a_bubble'], [bundled, '._2b_bubble'], [header, '.h_d_tab'], [other, '.foreign_bubble']]) {
        assert.equal(first.textContent.includes(name), sheet !== other && sheets.includes(sheet), name);
      }
    }
    for (const entry of order) {
      sheets.splice(sheets.indexOf(entry), 1); doc.update(entry, { addedNodes: [], removedNodes: [entry] });
    }
    assert.match(first.textContent, /\.Sixlwa_bubble/);
    assert.doesNotMatch(first.textContent, /m-a|_2b|h_d/);
    first.isConnected = second.isConnected = false; doc.update(header);
    assert.equal(doc.observing(), false);
  }
});

test('in-place host edits refresh active templates and never resurrect a replaced skin', () => {
  for (const kind of ['childList', 'characterData', 'attributes', 'replace']) {
    const row = host('prev', 'oh-my-dsh/conversation/ConversationRoot'), doc = documentWith([row]);
    const first = doc.attach(), second = doc.attach();
    setHostStyle(first, '.wSkVaW_tab{}'); setHostStyle(second, '.wSkVaW_tabs{}');
    setHostStyle(first, '.independent{}');
    row.textContent = '._next_root{}';
    doc.update(row, kind === 'replace' ? {} : { type: kind, target: kind === 'characterData' ? { parentElement: row } : row, addedNodes: [] });
    assert.equal(first.textContent, '.independent{}', kind);
    assert.equal(second.textContent, '._next_tabs{}', kind);
    second.isConnected = false; doc.update(row);
    assert.equal(doc.observing(), false);
  }
});
