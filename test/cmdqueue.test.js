const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CommandQueue, MAX_ITEMS, MAX_LEN } = require('../src/cmdqueue');
const { Terminals } = require('../src/terminals');
const { RESET_MARGIN, CONTINUE_WAIT } = require('../src/limits');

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

// what main.js does with the commands that are due; → the ones that went out
function deliver(q, terminals, sessions) {
  const sent = [];
  for (const c of q.due(sessions)) {
    if (terminals.sendLine(c.control, c.text)) sent.push(c.text);
    else q.putBack(c.id, c.text);
  }
  return sent;
}

test('a command that could not be typed goes back to the front, is tried once more, then at the next finish', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agq-'));
  const file = path.join(dir, 'queue.json');
  const q = new CommandQueue(file);
  const terminals = new Terminals(() => {});
  let tries = 0;
  const type = terminals.sendLine.bind(terminals);
  terminals.sendLine = (...a) => (tries++, type(...a));
  const at = (status) => deliver(q, terminals, [S(status, { control: 'own:1' })]);
  q.add('abc', 'one');
  q.add('abc', 'two');
  at('busy');
  assert.deepStrictEqual(at('idle'), [], 'its terminal is gone');
  assert.deepStrictEqual(q.list('abc'), ['one', 'two']);
  assert.deepStrictEqual(new CommandQueue(file).list('abc'), ['one', 'two'], 'kept in the file too');
  at('idle');
  for (let i = 0; i < 5; i++) at('idle');
  assert.strictEqual(tries, 2, 'no endless tries');
  assert.deepStrictEqual(q.list('abc'), ['one', 'two']);

  terminals.terms.set('own:1', { key: 'own:1', exited: true, proc: { write() {} } });
  assert.deepStrictEqual(at('idle'), []);
  at('busy');
  assert.deepStrictEqual(at('idle'), ['one'], 'the next finish');
  assert.deepStrictEqual(at('idle'), []);
  assert.deepStrictEqual(new CommandQueue(file).list('abc'), ['two']);
  fs.rmSync(dir, { recursive: true });
});

test('a failed last command is not lost, and the second try can succeed', () => {
  const q = new CommandQueue(null);
  q.add('abc', 'one');
  q.due([S('busy')]);
  const [c] = q.due([S('idle')]);
  assert.deepStrictEqual(q.toJSON(), {});
  q.putBack(c.id, c.text);
  assert.deepStrictEqual(q.toJSON(), { abc: ['one'] });
  assert.deepStrictEqual(q.due([S('idle')]).map((x) => x.text), ['one']);
  assert.deepStrictEqual(q.due([S('idle')]), []);
});

const T = 1_800_000_000_000;
const RESET = T + 3600_000;
const full = { enabled: true, fiveHour: { pct: 100, resetsAt: RESET }, week: { pct: 20, resetsAt: RESET * 2 } };
const free = { enabled: true, fiveHour: { pct: 3, resetsAt: RESET * 2 }, week: { pct: 20, resetsAt: RESET * 2 } };
// a queue whose due() is asked at a given time with given limits → the texts to send
function limited(...texts) {
  const q = new CommandQueue(null);
  for (const t of texts) q.add('abc', t);
  return { q, at: (now, limits, ...sessions) => q.due(sessions, limits, now).map((x) => x.text) };
}

test('limit used up: nothing goes out and the queue is kept; it goes on after the reset, one per finish', () => {
  const { q, at } = limited('one', 'two');
  at(T, full, S('busy'));
  assert.deepStrictEqual(at(T, full, S('idle')), []);
  assert.deepStrictEqual(q.list('abc'), ['one', 'two']);
  assert.deepStrictEqual(q.held, ['abc']);
  assert.deepStrictEqual(at(RESET + RESET_MARGIN - 1, full, S('idle')), [], 'the very moment of the reset is too early');
  assert.deepStrictEqual(at(RESET + RESET_MARGIN, full, S('idle')), ['one'], 'reset, though no session has told the new percentage yet');
  assert.deepStrictEqual(q.held, []);
  assert.deepStrictEqual(at(RESET + RESET_MARGIN, full, S('idle')), [], 'the next one waits for a finish');
  at(RESET + RESET_MARGIN, free, S('busy'));
  assert.deepStrictEqual(at(RESET + RESET_MARGIN, free, S('idle')), ['two']);
});

test('limit: a lower percentage before the reset lets the queue go on too, and the weekly limit holds like the other', () => {
  const { at } = limited('one', 'two');
  const week = { enabled: true, fiveHour: null, week: { pct: 100, resetsAt: RESET } };
  assert.deepStrictEqual(at(T, week, S('idle')), []);
  assert.deepStrictEqual(at(T, free, S('idle')), ['one']);
});

test('limit: after the reset only the sessions at their prompt get a command', () => {
  const q = new CommandQueue(null);
  const ids = ['idle', 'busy', 'waiting', 'asleep', 'other'];
  for (const id of ids) q.add(id, id);
  const all = (busy) =>
    [S('idle', { id: 'idle' }), S(busy, { id: 'busy' }), S('waiting', { id: 'waiting' }), S('sleeping', { id: 'asleep', dormant: true }), S('idle', { id: 'other', control: null })];
  assert.deepStrictEqual(q.due(all('busy'), full, T), []);
  assert.deepStrictEqual(q.due(all('busy'), free, T).map((x) => x.id), ['idle']);
  assert.deepStrictEqual(q.due(all('idle'), free, T).map((x) => x.id), ['busy'], 'when it finishes');
  assert.deepStrictEqual(Object.keys(q.toJSON()), ['waiting', 'asleep', 'other']);
});

test('limits not followed or not known: the queue works as if there were none', () => {
  const hit = { at: T, resetsAt: RESET, account: true, continues: false };
  for (const limits of [undefined, { enabled: false }, { ...full, enabled: false }]) {
    const { at } = limited('one');
    at(T, limits, S('busy', { statusSince: T }));
    assert.deepStrictEqual(at(T + 1520, limits, S('idle', { statusSince: T, limitHit: hit })), ['one'], JSON.stringify(limits));
  }
  const { at } = limited('one');
  at(T, { enabled: true }, S('busy'));
  assert.deepStrictEqual(at(T, { enabled: true }, S('idle')), ['one'], 'followed, but nothing came yet');
});

test('limits switched off, or unreadable for a moment, during the hold: that is no reset', () => {
  const { q, at } = limited('one', 'two');
  at(T, full, S('busy'));
  at(T, full, S('idle'));
  assert.deepStrictEqual(at(T, { enabled: false }, S('idle')), []);
  assert.deepStrictEqual(at(T, full, S('idle')), []);
  assert.deepStrictEqual(at(T, free, S('idle')), ['one'], 'the real reset');
  at(T, full, S('idle'));
  at(T, { enabled: false }, S('busy'));
  assert.deepStrictEqual(at(T, { enabled: false }, S('idle')), ['two'], 'switched off: the next finish, as without limits');
  assert.deepStrictEqual(q.toJSON(), {});
});

test('a turn that ended with the limit error holds the queue, also when the percentage does not say so', () => {
  const { q, at } = limited('one');
  const hit = { at: T, resetsAt: RESET, account: true, continues: false };
  at(T, free, S('busy'));
  // Claude Code writes the error some 50 ms after the status: a check in between must not send
  assert.deepStrictEqual(at(T + 20, free, S('idle', { statusSince: T })), []);
  assert.deepStrictEqual(at(T + 1520, free, S('idle', { statusSince: T, limitHit: hit })), []);
  assert.deepStrictEqual(q.list('abc'), ['one']);
  assert.deepStrictEqual(at(RESET + RESET_MARGIN, free, S('idle', { statusSince: T, limitHit: hit })), ['one']);
});

test('a finished turn is sent on at the next check when the first look came right after it', () => {
  const { at } = limited('one');
  at(T, free, S('busy'));
  assert.deepStrictEqual(at(T + 20, free, S('idle', { statusSince: T })), []);
  assert.deepStrictEqual(at(T + 1520, free, S('idle', { statusSince: T })), ['one']);
});

test('a session that goes on by itself after the reset is let finish first', () => {
  const { at } = limited('one', 'two');
  const s = (status, extra) => S(status, { limitHit: { at: T, resetsAt: RESET, account: true, continues: true }, ...extra });
  at(T, full, s('busy'));
  assert.deepStrictEqual(at(T, full, s('idle')), []);
  assert.deepStrictEqual(at(RESET + 60_000, free, s('idle')), [], 'a command now would cancel the stopped task');
  assert.deepStrictEqual(at(RESET + 61_000, free, s('busy')), []);
  assert.deepStrictEqual(at(RESET + 90_000, free, s('idle', { limitHit: null })), ['one'], 'the stopped task is done');
  // it never went on (Claude Code was closed meanwhile): the queue does not wait for ever
  assert.deepStrictEqual(at(RESET + 91_000, free, s('idle')), []);
  assert.deepStrictEqual(at(RESET + CONTINUE_WAIT, free, s('idle')), ['two']);
});

test('a turn stopped with Esc sends nothing; the queue goes on after the next finished turn', () => {
  for (const limits of [undefined, free]) {
    const { q, at } = limited('commit', 'push');
    at(T, limits, S('busy', { unanswered: true }));
    // the record of the stop can come just after the status: the first look decides nothing
    assert.deepStrictEqual(at(T + 20, limits, S('idle', { statusSince: T })), []);
    assert.deepStrictEqual(at(T + 1520, limits, S('idle', { statusSince: T, unanswered: true })), []);
    assert.deepStrictEqual(at(T + 9000, limits, S('idle', { statusSince: T, unanswered: true })), []);
    assert.deepStrictEqual(q.list('abc'), ['commit', 'push'], 'kept');
    at(T + 10_000, limits, S('busy', { statusSince: T + 10_000, unanswered: true }));
    assert.deepStrictEqual(at(T + 20_000, limits, S('idle', { statusSince: T + 15_000 })), ['commit']);
  }
});
