const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CommandQueue, atPrompt, turnEnded, MAX_ITEMS, MAX_LEN } = require('../src/cmdqueue');

const S = (status, extra = {}) => ({ id: 'abc', control: 'bg:abc', status, ...extra });

test('a queued command goes out when the session finishes, one per finish', () => {
  const q = new CommandQueue(null);
  assert.ok(q.add('abc', 'run the tests'));
  assert.ok(q.add('abc', 'then commit'));
  assert.deepStrictEqual(q.due([S('busy')]), []);
  assert.deepStrictEqual(q.due([S('idle')]), [{ id: 'abc', control: 'bg:abc', text: 'run the tests' }]);
  assert.deepStrictEqual(q.due([S('idle')]), [], 'still idle: nothing more until it has worked again');
  q.due([S('busy')]);
  assert.deepStrictEqual(q.due([S('idle')]).map((x) => x.text), ['then commit']);
  assert.deepStrictEqual(q.list('abc'), []);
});

test('a session whose background command still runs has finished its turn too', () => {
  const q = new CommandQueue(null);
  q.add('abc', 'one');
  q.add('abc', 'two');
  q.due([S('busy')]);
  assert.deepStrictEqual(q.due([S('shell')]).map((x) => x.text), ['one']);
  assert.deepStrictEqual(q.due([S('idle')]), [], 'the background command ended: that is not another finish');
  q.due([S('busy')]);
  assert.deepStrictEqual(q.due([S('shell')]).map((x) => x.text), ['two']);
});

test('what counts as the end of a turn', () => {
  assert.ok(turnEnded('busy', 'idle') && turnEnded('busy', 'shell'));
  for (const [was, now] of [['shell', 'idle'], ['idle', 'shell'], ['waiting', 'idle'], ['shell', 'busy'], ['busy', 'waiting'], [undefined, 'idle']])
    assert.ok(!turnEnded(was, now), `${was} → ${now}`);
  assert.deepStrictEqual(['idle', 'shell', 'busy', 'waiting', 'sleeping'].filter(atPrompt), ['idle', 'shell']);
});

test('a question first: waiting, dormant or not driven by Agentinan gets nothing', () => {
  const q = new CommandQueue(null);
  q.add('abc', 'x');
  q.due([S('busy')]);
  assert.deepStrictEqual(q.due([S('waiting')]), []);
  q.due([S('busy', { dormant: true })]);
  assert.deepStrictEqual(q.due([S('idle', { dormant: true })]), []);
  q.due([S('busy', { control: null })]);
  assert.deepStrictEqual(q.due([S('idle', { control: null })]), []);
  assert.deepStrictEqual(q.list('abc'), ['x']);
});

test('bad input is refused; the queue has limits', () => {
  const q = new CommandQueue(null);
  assert.strictEqual(q.add('abc', '   '), false);
  assert.strictEqual(q.add('../x', 'hi'), false);
  assert.strictEqual(q.add('abc', 5), false);
  for (let i = 0; i < MAX_ITEMS; i++) assert.ok(q.add('abc', 'c' + i));
  assert.strictEqual(q.add('abc', 'one too many'), false);
  q.add('long', 'y'.repeat(MAX_LEN + 50));
  assert.strictEqual(q.list('long')[0].length, MAX_LEN);
  assert.ok(q.remove('abc', 0));
  assert.strictEqual(q.remove('abc', 99), false);
  assert.strictEqual(q.list('abc')[0], 'c1');
});

test('queues are kept in a file and read back, junk dropped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agq-'));
  const file = path.join(dir, 'queue.json');
  const a = new CommandQueue(file);
  a.add('abc', 'later');
  const b = new CommandQueue(file);
  assert.deepStrictEqual(b.list('abc'), ['later']);
  fs.writeFileSync(file, JSON.stringify({ abc: ['ok', 5, ''], '../bad': ['x'], other: 'nope' }));
  const c = new CommandQueue(file);
  assert.deepStrictEqual(c.toJSON(), { abc: ['ok'] });
  fs.writeFileSync(file, '{not json');
  assert.deepStrictEqual(new CommandQueue(file).toJSON(), {});
  fs.rmSync(dir, { recursive: true });
});
