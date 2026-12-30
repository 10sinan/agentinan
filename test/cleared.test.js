// What a session keeps when /clear gives it a new id (src/cleared.js, CommandQueue.move(), moveNote()).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ClearedSessions } = require('../src/cleared');
const { CommandQueue } = require('../src/cmdqueue');
const { moveNote } = require('../renderer/notes.js');

const T = 1_800_000_000_000;
const S = (id, status = 'idle', extra = {}) => ({ id, control: 'bg:job1', status, lastPromptAt: 0, ...extra });

test('a session that goes on under a new id with an empty conversation was cleared', () => {
  const c = new ClearedSessions();
  assert.deepStrictEqual(c.update([S('a', 'idle', { lastPromptAt: T - 5000 })], T), []);
  assert.deepStrictEqual(c.update([S('b')], T + 1500), [{ from: 'a', to: 'b' }]);
  assert.deepStrictEqual(c.update([S('b')], T + 3000), [], 'told once');
  assert.deepStrictEqual(c.update([S('c', 'busy', { lastPromptAt: T + 4000 })], T + 8000), [{ from: 'b', to: 'c' }], 'a prompt typed right after /clear');
});

test('another conversation in the same terminal (/resume, /branch), or one opened elsewhere, is not a cleared one', () => {
  const c = new ClearedSessions();
  c.update([S('a')], T);
  assert.deepStrictEqual(c.update([S('old', 'idle', { lastPromptAt: T - 60_000 })], T + 1500), []);
  c.update([S('x', 'idle', { control: null })], T + 3000);
  assert.deepStrictEqual(c.update([S('y', 'idle', { control: null })], T + 4500), [], 'no terminal of ours: unknown');
  assert.deepStrictEqual(c.update([S('new'), S('old', 'idle', { control: 'bg:job2' })], T + 6000), [], 'the old id is still in use');
});

test('the queue follows a cleared session, and a turn that ended just before /clear still counts', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-')), 'queue.json');
  const q = new CommandQueue(file);
  q.add('a', 'next task');
  q.due([S('a', 'busy')]);
  q.move('a', 'b');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { b: ['next task'] });
  assert.deepStrictEqual(q.due([S('b')]).map((x) => [x.id, x.text]), [['b', 'next task']]);
});

test('a /clear sent from the queue starts no turn: the command behind it goes out once the session is cleared', () => {
  const q = new CommandQueue(null);
  for (const t of ['/clear', 'next task', 'last task']) q.add('a', t);
  q.due([S('a', 'busy')]);
  assert.deepStrictEqual(q.due([S('a')]).map((x) => x.text), ['/clear']);
  assert.deepStrictEqual(q.due([S('a')]), [], 'not cleared yet');
  q.move('a', 'b');
  assert.deepStrictEqual(q.due([S('b')]).map((x) => x.text), ['next task']);
  assert.deepStrictEqual(q.due([S('b')]), [], 'one per finish');
  q.due([S('b', 'busy')]);
  assert.deepStrictEqual(q.due([S('b')]).map((x) => x.text), ['last task']);
});

test('a /clear typed by hand in an idle session keeps the queue but sends nothing by itself', () => {
  const q = new CommandQueue(null);
  q.add('a', 'next task');
  q.due([S('a')]);
  q.move('a', 'b');
  assert.deepStrictEqual(q.due([S('b')]), []);
  assert.deepStrictEqual(q.list('b'), ['next task']);
});

test('moveNote: the note goes along, but never over another one', () => {
  assert.deepStrictEqual(moveNote({ a: 'x', z: 'y' }, 'a', 'b'), { b: 'x', z: 'y' });
  assert.deepStrictEqual(moveNote({ a: 'x', b: 'mine' }, 'a', 'b'), { a: 'x', b: 'mine' });
  assert.deepStrictEqual(moveNote({ z: 'y' }, 'a', 'b'), { z: 'y' });
});
