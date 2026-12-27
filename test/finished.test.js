// The sessions that have finished and wait to be read (src/finished.js), and the page's side of it (renderer/mapbar.js).
const test = require('node:test');
const assert = require('node:assert');
const { Finished } = require('../src/finished');
const { unread } = require('../renderer/mapbar.js');

const S = (id, status = 'idle', o = {}) => ({ id, pid: 1, status, lastPromptAt: 100, lastReplyAt: 200, ...o });
const no = () => false;

test('a finished session stays listed with its time until it works again or is closed', () => {
  const f = new Finished();
  assert.deepEqual(f.update([S('a')], [], no, 1000), {}, 'idle all along');
  assert.deepEqual(f.update([S('a'), S('b')], [S('a')], no, 2000), { a: 2000 });
  assert.deepEqual(f.update([S('a', 'sleeping'), S('b')], [S('b')], no, 3000), { a: 2000, b: 3000 }, 'asleep, still unread');
  assert.deepEqual(f.update([S('a', 'busy')], [], no, 4000), {});
  assert.deepEqual(f.update([S('a'), S('b')], [], no, 5000), {}, 'neither comes back by itself');
  assert.deepEqual(f.update([S('a')], [S('a')], no, 6000), { a: 6000 }, 'the next finish has its own time');
});

test('a session that goes on with its queue is not listed', () => {
  const f = new Finished();
  f.update([S('a', 'busy'), S('b', 'busy')], [], no, 500);
  assert.deepEqual(f.update([S('a'), S('b')], [S('a'), S('b')], (id) => id === 'a', 1000), { b: 1000 });
});

test('an interrupted turn has nothing to read; an answer written a moment later counts', () => {
  const f = new Finished();
  f.update([S('a', 'busy')], [], no, 500);
  const cut = S('a', 'idle', { lastPromptAt: 300 });
  assert.deepEqual(f.update([cut], [cut], no, 1000), {});
  assert.deepEqual(f.update([{ ...cut, lastReplyAt: 400 }], [], no, 2000), { a: 1000 });
});

test('a turn the plan\'s limit stopped is not finished', () => {
  const f = new Finished();
  f.update([S('a', 'busy')], [], no, 500);
  const s = S('a', 'idle', { limitHit: { resetsAt: 9000 } });
  assert.deepEqual(f.update([s], [s], no, 1000), {});
});

test('a turn that ends right after your answer to a question counts, a refused one does not', () => {
  const run = (after) => {
    const f = new Finished();
    f.update([S('a', 'waiting')], [], no, 500);
    f.update([S('a', 'idle')], [], no, 1000); // its reply is not in the transcript yet
    return f.update([S('a', 'idle', after)], [], no, 2000);
  };
  assert.deepEqual(run({ lastReplyAt: 300 }), { a: 2000 });
  assert.deepEqual(run({ lastPromptAt: 300 }), {}, 'interrupted at the question');
});

test('a conversation closed at work and opened again, or open twice, does not count as finished', () => {
  const f = new Finished();
  f.update([S('a', 'busy')], [], no, 500);
  const again = S('a', 'idle', { pid: 2 });
  assert.deepEqual(f.update([again], [again], no, 1000), {}, 'another process at the next check');
  f.update([S('b', 'busy')], [], no, 1500);
  f.update([], [], no, 2000);
  assert.deepEqual(f.update([S('b')], [S('b')], no, 2500), {}, 'gone for a while');
  const twice = [S('c', 'busy'), S('c', 'idle', { pid: 2 })];
  f.update(twice, [], no, 3000);
  assert.deepEqual(f.update(twice, [twice[1]], no, 3500), {}, 'still at work in the other window');
});

test('unread: finished and not read since, oldest first', () => {
  const snap = { sessions: [S('a'), S('b'), S('c')], finished: { a: 30, b: 10, gone: 5 } };
  const ids = (seen) => unread(snap, new Map(seen)).map((s) => s.id);
  assert.deepEqual(ids([]), ['b', 'a']);
  assert.deepEqual(ids([['b', 10]]), ['a']);
  assert.deepEqual(ids([['b', 9]]), ['b', 'a'], 'finished again after it was read');
  assert.deepEqual(unread({ sessions: [S('a')] }, new Map()), [], 'before the first snapshot');
});
