const test = require('node:test');
const assert = require('node:assert');
const { termCopyKey } = require('../renderer/termcopy.js');

const key = (k, mods = {}) => ({ type: 'keydown', key: k, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods });

test('Ctrl+Shift+C copies, with or without a selection', () => {
  assert.strictEqual(termCopyKey(key('C', { ctrlKey: true, shiftKey: true }), true), true);
  assert.strictEqual(termCopyKey(key('C', { ctrlKey: true, shiftKey: true }), false), true);
});

test('Ctrl+C copies only when something is selected; otherwise it is ^C for the shell', () => {
  assert.strictEqual(termCopyKey(key('c', { ctrlKey: true }), true), true);
  assert.strictEqual(termCopyKey(key('c', { ctrlKey: true }), false), false);
});

test('other keys, key-up and extra modifiers are left to the terminal', () => {
  assert.strictEqual(termCopyKey(key('c'), true), false);
  assert.strictEqual(termCopyKey(key('v', { ctrlKey: true }), true), false);
  assert.strictEqual(termCopyKey({ ...key('c', { ctrlKey: true }), type: 'keyup' }, true), false);
  assert.strictEqual(termCopyKey(key('c', { ctrlKey: true, altKey: true }), true), false);
  assert.strictEqual(termCopyKey(null, true), false);
});
