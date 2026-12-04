const test = require('node:test');
const assert = require('node:assert');
const fs = require('../renderer/fontsize.js');
const { sanitize } = require('../src/settings-schema');

const key = (k, mods = {}) => ({ type: 'keydown', key: k, code: '', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, ...mods });

test('window zoom steps through the list and stops at its ends', () => {
  assert.strictEqual(fs.stepUi(100, 1), 110);
  assert.strictEqual(fs.stepUi(100, -1), 90);
  assert.strictEqual(fs.stepUi(150, 1), 150);
  assert.strictEqual(fs.stepUi(80, -1), 80);
  assert.strictEqual(fs.stepUi(undefined, 1), 110); // unset counts as 100%
});

test('terminal font moves 1 px at a time between 9 and 24', () => {
  assert.strictEqual(fs.stepTerm(13, 1), 14);
  assert.strictEqual(fs.stepTerm(13, -1), 12);
  assert.strictEqual(fs.stepTerm(24, 1), 24);
  assert.strictEqual(fs.stepTerm(9, -1), 9);
  assert.strictEqual(fs.stepTerm(undefined, 1), 14);
});

test('Ctrl + / - / 0 are zoom keys, with "=" and the numpad too', () => {
  assert.strictEqual(fs.zoomKey(key('+', { shiftKey: true })), 1);
  assert.strictEqual(fs.zoomKey(key('=')), 1);
  assert.strictEqual(fs.zoomKey(key('-')), -1);
  assert.strictEqual(fs.zoomKey(key('0')), 0);
  assert.strictEqual(fs.zoomKey({ ...key('x'), code: 'NumpadAdd' }), 1);
  assert.strictEqual(fs.zoomKey({ ...key('x'), code: 'NumpadSubtract' }), -1);
});

test('other keys and modifiers are not zoom keys', () => {
  assert.strictEqual(fs.zoomKey(key('+', { ctrlKey: false })), null);
  assert.strictEqual(fs.zoomKey(key('-', { altKey: true })), null);
  assert.strictEqual(fs.zoomKey(key('c')), null);
  assert.strictEqual(fs.zoomKey({ ...key('0'), type: 'keyup' }), null);
  assert.strictEqual(fs.zoomKey(null), null);
});

test('the settings schema keeps only valid sizes, the same ones fontsize.js uses', () => {
  for (const v of fs.UI_SCALES) assert.deepStrictEqual(sanitize({ uiScale: v }), { uiScale: v });
  assert.deepStrictEqual(sanitize({ uiScale: 105, termFont: 8 }), {});
  assert.deepStrictEqual(sanitize({ uiScale: '100', termFont: 13.5 }), {});
  assert.deepStrictEqual(sanitize({ termFont: fs.TERM_MIN }), { termFont: fs.TERM_MIN });
  assert.deepStrictEqual(sanitize({ termFont: fs.TERM_MAX }), { termFont: fs.TERM_MAX });
  assert.deepStrictEqual(sanitize({ termFont: fs.TERM_MAX + 1 }), {});
});
