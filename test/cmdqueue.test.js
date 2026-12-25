const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CommandQueue, MAX_ITEMS, MAX_LEN } = require('../src/cmdqueue');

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

test('a turn that leaves a background shell running (status "shell") is a finished turn too', () => {
  const q = new CommandQueue(null);
  q.add('abc', 'run the tests');
  q.add('abc', 'then commit');
  q.due([S('busy')]);
  assert.deepStrictEqual(q.due([S('shell')]).map((x) => x.text), ['run the tests']);
  assert.deepStrictEqual(q.due([S('shell')]), [], 'one per finish');
  assert.deepStrictEqual(q.due([S('idle')]), [], 'the shell ending is not another finish');
  q.due([S('busy')]);
  assert.deepStrictEqual(q.due([S('shell')]).map((x) => x.text), ['then commit']);
});

test('a turn that starts and ends between two checks is a finished turn too', () => {
  const q = new CommandQueue(null);
  for (const t of ['one', 'two', 'three']) q.add('abc', t);
  const at = (status, lastPromptAt, lastReplyAt) => q.due([S(status, { lastPromptAt, lastReplyAt })]).map((x) => x.text);
  assert.deepStrictEqual(at('idle', 100, 150), [], 'first sight: an old turn is not news');
  assert.deepStrictEqual(at('busy', 200, 150), []);
  assert.deepStrictEqual(at('idle', 200, 150), ['one'], 'the reply is not in the transcript yet');
  assert.deepStrictEqual(at('idle', 200, 250), [], 'the same turn, its reply read late: not a second finish');
  assert.deepStrictEqual(at('idle', 300, 250), [], 'prompt in, no reply yet');
  assert.deepStrictEqual(at('idle', 300, 350), ['two'], 'answered without ever being seen busy');
  assert.deepStrictEqual(at('idle', 300, 350), [], 'one per finish');
  assert.deepStrictEqual(at('waiting', 400, 450), []);
  assert.deepStrictEqual(at('idle', 400, 450), [], 'a dismissed question is still not a finish');
});

test('finished: every session that has just finished, also without a queue, a control or being seen busy', () => {
  const q = new CommandQueue(null);
  const at = (...sessions) => (q.due(sessions), q.finished.map((s) => s.id));
  const seen = S('busy', { id: 'seen', control: null });
  const quick = (lastPromptAt, lastReplyAt) => S('idle', { id: 'quick', lastPromptAt, lastReplyAt });
  assert.deepStrictEqual(at(seen, quick(100, 150)), []);
  assert.deepStrictEqual(at({ ...seen, status: 'idle' }, quick(200, 150)), ['seen'], 'the quick one has no reply yet');
  assert.deepStrictEqual(at({ ...seen, status: 'idle' }, quick(200, 250)), ['quick']);
  assert.deepStrictEqual(at({ ...seen, status: 'idle' }, quick(200, 250)), [], 'told once');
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
