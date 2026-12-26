const test = require('node:test');
const assert = require('node:assert');
const { promptLine, MAX_PROMPT } = require('../src/promptline');
const { Terminals } = require('../src/terminals');
const { CommandQueue } = require('../src/cmdqueue');

test('promptLine: a line break can not split one note into several prompts', () => {
  assert.strictEqual(promptLine('first\nsecond'), 'first second');
  assert.strictEqual(promptLine('first\r!rm -rf ~'), 'first !rm -rf ~');
  assert.strictEqual(promptLine('a\r\n\r\nb c d\te'), 'a b c d e');
});

test('promptLine: escape sequences and other control characters are dropped', () => {
  assert.strictEqual(promptLine('go\x1b[Z'), 'go[Z', 'Shift+Tab (permission mode) is not a key any more');
  assert.strictEqual(promptLine('\x1b[200~x\x1b[201~'), '[200~x[201~', 'bracketed paste markers');
  assert.strictEqual(promptLine('a\x03b\x04c\x7fd\x9be\x00f'), 'abcdef');
  assert.strictEqual(promptLine('  Türkçe — ✓  '), 'Türkçe — ✓', 'printable text stays');
});

test('promptLine: zero-width and direction characters are dropped', () => {
  const ranges = [[0x200b, 0x200f], [0x202a, 0x202e], [0x2060, 0x2064], [0x2066, 0x2069], [0xfeff, 0xfeff]];
  for (const [from, to] of ranges)
    for (let c = from; c <= to; c++) assert.strictEqual(promptLine(`a${String.fromCodePoint(c)}b`), 'ab', `U+${c.toString(16)}`);
  assert.strictEqual(promptLine('sil \u202egpj.exe\u202c \u2066x\u2069'), 'sil gpj.exe x');
  assert.strictEqual(promptLine('\u200b\u200d\ufeff \u2060'), '', 'nothing readable: nothing to send');
});

test('promptLine: Turkish letters, other scripts and emoji stay as they are', () => {
  for (const t of ['ğüşıöç ĞÜŞİÖÇ â î û', 'i\u0307 e\u0301', 'שלום مرحبا 日本語', '👍🏽 ❤️ 1️⃣ 🇹🇷 ✓', '👨‍👩‍👧 👩🏽‍💻 🏳️‍🌈 ❤️‍🔥 🤷‍♀️']) {
    assert.strictEqual(promptLine(t), t);
  }
});

test('promptLine: a joiner stays only between two emoji, and cleaning again changes nothing', () => {
  assert.strictEqual(promptLine('👨\u200d'), '👨');
  assert.strictEqual(promptLine('\u200d👨 a\u200d👨 👨\u200da'), '👨 a👨 👨a');
  assert.strictEqual(promptLine('👨\u200d\u200d👩'), '👨👩');
  for (const t of ['👨\u200b\u200d👩', '👨\u200d\u200b👩', '👨\u200d\x00👩', 'a \u200b b', '👨‍👩‍👧\u202e', '\u200d\u200b\u200d👨', '\u200d a', 'x'.repeat(MAX_PROMPT - 3) + '👨\u200d👩', 'x'.repeat(MAX_PROMPT - 1) + ' yz']) {
    const once = promptLine(t);
    assert.strictEqual(promptLine(once), once, JSON.stringify(t));
  }
});

test('promptLine: length is capped and odd input is a string', () => {
  assert.strictEqual(promptLine('x'.repeat(MAX_PROMPT + 50)).length, MAX_PROMPT);
  assert.strictEqual(promptLine(null), '');
  assert.strictEqual(promptLine(undefined), '');
  assert.strictEqual(promptLine({}), '[object Object]');
});

// a terminal whose pty only records what was written
function fakeTerminals() {
  const t = new Terminals(() => {});
  const written = [];
  t.terms.set('own:1', { key: 'own:1', proc: { write: (d) => written.push(d) }, buffer: '', kind: 'own' });
  return { t, written };
}

test('sendLine types one line, then a single Enter', async () => {
  const { t, written } = fakeTerminals();
  assert.ok(t.sendLine('own:1', 'run tests\r\x1b[Zrm -rf ~\n'));
  await new Promise((r) => setTimeout(r, 200));
  assert.deepStrictEqual(written, ['run tests [Zrm -rf ~', '\r']);
});

test('sendLine refuses text that is empty once cleaned', async () => {
  const { t, written } = fakeTerminals();
  assert.strictEqual(t.sendLine('own:1', '\r\n\x1b\x03'), false);
  await new Promise((r) => setTimeout(r, 200));
  assert.deepStrictEqual(written, []);
});

test('the command queue keeps one clean line per command', () => {
  const q = new CommandQueue(null);
  assert.ok(q.add('abc', 'one\ntwo\x1b[Z'));
  assert.deepStrictEqual(q.list('abc'), ['one two[Z']);
  assert.strictEqual(q.add('abc', '\n\x1b\r'), false, 'nothing left: not queued');
});
