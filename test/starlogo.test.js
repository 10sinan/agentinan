const test = require('node:test');
const assert = require('node:assert');
const { slots, summary, target } = require('../renderer/starlogo.js');

const s = (id, status, statusSince = 0) => ({ id, status, statusSince });

test('slots: waiting first (the longest wait leads), then working, idle and sleeping', () => {
  const list = [s('a', 'sleeping'), s('b', 'idle'), s('c', 'waiting', 20), s('d', 'busy'), s('e', 'waiting', 10)];
  assert.deepStrictEqual(slots(list).map((x) => x.id + ':' + x.state), ['e:waiting', 'c:waiting', 'd:busy', 'b:idle', 'a:sleeping']);
});

test('slots: a session working in the background is working, an unknown status is idle', () => {
  assert.deepStrictEqual(slots([s('a', 'shell'), s('b', 'whatever')]).map((x) => x.state), ['busy', 'idle']);
});

test('slots: the order the sessions came in does not move the dots', () => {
  const list = [s('b', 'busy', 1), s('a', 'busy', 2), s('d', 'waiting', 5), s('c', 'waiting', 5)];
  assert.deepStrictEqual(slots(list), slots([...list].reverse()));
  assert.deepStrictEqual(slots(list).map((x) => x.id), ['c', 'd', 'a', 'b']);
});

test('slots: eight at most, and the list is left as it was', () => {
  const list = Array.from({ length: 11 }, (_, i) => s('n' + i, i === 10 ? 'waiting' : 'idle'));
  assert.strictEqual(slots(list).length, 8);
  assert.strictEqual(slots(list)[0].id, 'n10');
  assert.strictEqual(list[0].id, 'n0');
  assert.deepStrictEqual(slots([]), []);
});

test('summary: only the states there are, and how many did not fit', () => {
  assert.strictEqual(summary([]), 'Açık oturum yok');
  assert.strictEqual(summary([s('a', 'waiting'), s('b', 'busy'), s('c', 'shell'), s('d', 'idle')]), '2 çalışıyor · 1 seni bekliyor · 1 boşta');
  assert.strictEqual(summary(Array.from({ length: 10 }, (_, i) => s('n' + i, 'sleeping'))), '10 uykuda · 2 oturum simgeye sığmadı');
});

test('target: the session that has waited longest, or none', () => {
  const old = s('b', 'waiting', 10);
  assert.strictEqual(target([s('a', 'waiting', 20), old, s('c', 'busy', 1)]), old);
  assert.strictEqual(target([s('a', 'busy')]), null);
});
