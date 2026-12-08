// Session notes (renderer/notes.js) and the command queue's edges (src/cmdqueue.js).
const test = require('node:test');
const assert = require('node:assert');
const { parseNotes, withNote, takeLine, MAX_NOTE } = require('../renderer/notes.js');
const { CommandQueue, MAX_ITEMS, MAX_LEN } = require('../src/cmdqueue');

test('parseNotes: only an object of notes counts', () => {
  assert.deepStrictEqual(parseNotes('{"a":"x"}'), { a: 'x' });
  for (const bad of [null, '', 'not json', '[1,2]', '"text"', '42', 'null']) assert.deepStrictEqual(parseNotes(bad), {}, String(bad));
});

test('withNote: blank text removes the note, long text is cut', () => {
  assert.deepStrictEqual(withNote({ a: 'x' }, 'a', '  \n\t '), {});
  assert.deepStrictEqual(withNote({}, 'b', ' keep spaces '), { b: ' keep spaces ' }, 'what was typed is kept as is');
  assert.strictEqual(withNote({}, 'c', 'y'.repeat(MAX_NOTE + 10)).c.length, MAX_NOTE);
});

// the cursor in a note: v with "|" where it stands
const cursor = (v) => {
  const i = v.indexOf('|');
  return takeLine(v.replace('|', ''), i, i);
};

test('takeLine without a selection takes the line the cursor is on', () => {
  // the taken line goes with its line break: no empty line is left in its place
  assert.deepStrictEqual(cursor('first\nsec|ond\nthird'), { text: 'second', rest: 'first\nthird' });
  assert.deepStrictEqual(cursor('|first\nsecond'), { text: 'first', rest: 'second' }, 'at the very start');
  assert.deepStrictEqual(cursor('first\nsecond|'), { text: 'second', rest: 'first' }, 'at the very end');
  assert.deepStrictEqual(cursor('first\n|second'), { text: 'second', rest: 'first' }, 'at the start of a line');
  assert.deepStrictEqual(cursor('only|'), { text: 'only', rest: '' });
});

test('takeLine: sending a list line by line leaves no gaps', () => {
  let v = 'one\ntwo\nthree\nfour';
  const sent = [];
  for (const at of [4, 4, 0, 0]) {
    const r = takeLine(v, at, at); // the cursor on "two", then "three", then the first line twice
    sent.push(r.text);
    v = r.rest;
  }
  assert.deepStrictEqual(sent, ['two', 'three', 'one', 'four']);
  assert.strictEqual(v, '');
});

test('takeLine on an empty or blank line sends nothing and leaves the note alone', () => {
  assert.deepStrictEqual(cursor('a\n|\nb'), { text: '', rest: 'a\n\nb' });
  assert.deepStrictEqual(cursor('|\nb'), { text: '', rest: '\nb' });
  assert.deepStrictEqual(cursor('a\n   |  \nb'), { text: '', rest: 'a\n     \nb' });
  assert.deepStrictEqual(cursor('|'), { text: '', rest: '' });
});

test('takeLine: what is left closes up blank lines and loses leading ones', () => {
  assert.deepStrictEqual(cursor('a\n\n|b\n\n\nc'), { text: 'b', rest: 'a\n\nc' });
  assert.deepStrictEqual(cursor('|a\n\n\nb'), { text: 'a', rest: 'b' });
});

test('takeLine with a selection takes exactly the selection, over several lines too', () => {
  const v = 'one two\nthree\nfour';
  assert.deepStrictEqual(takeLine(v, 4, 7), { text: 'two', rest: 'one \nthree\nfour' }, 'the rest of the line stays');
  assert.deepStrictEqual(takeLine(v, 8, 13), { text: 'three', rest: 'one two\nfour' }, 'a whole line selected goes with its break');
  assert.deepStrictEqual(takeLine('  x\ny', 2, 3), { text: 'x', rest: 'y' }, 'a line left with only blanks goes too');
  // several lines come out as they are: the line breaks are made spaces where the text is typed (PR #45, promptline)
  assert.deepStrictEqual(takeLine(v, 0, 13), { text: 'one two\nthree', rest: 'four' });
  assert.deepStrictEqual(takeLine(v, 7, 8), { text: '', rest: v }, 'only a line break selected');
});

test('takeLine keeps control characters in the text it hands over (the sending side must clean them)', () => {
  assert.strictEqual(cursor('run\x1b[Z|').text, 'run\x1b[Z');
});

test('command queue: blank and non-text commands are refused, long ones cut, a full queue refuses more', () => {
  const q = new CommandQueue(null);
  assert.strictEqual(q.add('abc', '   \n  '), false);
  assert.strictEqual(q.add('abc', 42), false);
  assert.strictEqual(q.add('abc', null), false);
  assert.ok(q.add('abc', '  padded  '));
  assert.deepStrictEqual(q.list('abc'), ['padded']);
  assert.ok(q.add('abc', 'x'.repeat(MAX_LEN + 100)));
  assert.strictEqual(q.list('abc')[1].length, MAX_LEN);
  for (let i = q.list('abc').length; i < MAX_ITEMS; i++) assert.ok(q.add('abc', `c${i}`));
  assert.strictEqual(q.add('abc', 'one too many'), false);
  assert.strictEqual(q.list('abc').length, MAX_ITEMS);
});

test('command queue: odd session ids and indexes are refused', () => {
  const q = new CommandQueue(null);
  for (const id of ['', 'a b', 'x'.repeat(201), '../x', null, 5]) assert.strictEqual(q.add(id, 'cmd'), false, String(id));
  q.add('abc', 'cmd');
  for (const i of [-1, 1, 0.5, '0', NaN]) assert.strictEqual(q.remove('abc', i), false, String(i));
  assert.strictEqual(q.remove('nope', 0), false);
  assert.strictEqual(q.remove('abc', 0), true);
  assert.deepStrictEqual(q.toJSON(), {}, 'an emptied queue is gone');
});
