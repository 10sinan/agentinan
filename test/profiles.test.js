const test = require('node:test');
const assert = require('node:assert');
const { profileOf, filterSnapshot, GENEL, TUMU } = require('../renderer/profiles.js');

const P = [
  { id: 'okul', name: 'Okul', color: '#3366ff', dirs: ['/home/u/okul'] },
  { id: 'is', name: 'İş', color: '#ff6633', dirs: ['/home/u/is/', '/home/u/okul/ortak'] },
];

test('profileOf: the folder itself and anything below it belong to the profile', () => {
  assert.strictEqual(profileOf('/home/u/okul/odev1', P), 'okul');
  assert.strictEqual(profileOf('/home/u/okul', P), 'okul');
  assert.strictEqual(profileOf('/home/u/okul/.claude/worktrees/x', P), 'okul');
});

test('profileOf: a sibling folder with the same prefix does not match', () => {
  assert.strictEqual(profileOf('/home/u/okul2/x', P), GENEL);
});

test('profileOf: a saved folder with a trailing slash still matches', () => {
  assert.strictEqual(profileOf('/home/u/is/a', P), 'is');
  assert.strictEqual(profileOf('/home/u/is', P), 'is');
});

test('profileOf: the first matching profile wins', () => {
  assert.strictEqual(profileOf('/home/u/okul/ortak/a', P), 'okul');
});

test('profileOf: no cwd or no profiles → genel', () => {
  assert.strictEqual(profileOf('', P), GENEL);
  assert.strictEqual(profileOf(undefined, P), GENEL);
  assert.strictEqual(profileOf('/home/u/okul', []), GENEL);
  assert.strictEqual(profileOf('/home/u/okul', undefined), GENEL);
});

const snap = () => ({
  at: 1,
  claudeDir: '/home/u/.claude',
  today: { tokens: 5 },
  queue: { a: ['x'] },
  sessions: [
    { id: 'a', cwd: '/home/u/okul/p1' },
    { id: 'b', cwd: '/home/u/okul/p1' },
    { id: 'c', cwd: '/home/u/is/q' },
    { id: 'd', cwd: '/tmp/z' },
  ],
  links: {
    project: [['a', 'b'], ['c', 'd']],
    conflicts: [{ a: 'a', b: 'c', file: 'f', ts: 1 }, { a: 'a', b: 'b', file: 'g', ts: 2 }],
  },
});
const ids = (s) => s.sessions.map((x) => x.id);

test('filterSnapshot: a profile keeps only its sessions, genel only the unmatched ones', () => {
  assert.deepStrictEqual(ids(filterSnapshot(snap(), P, 'okul')), ['a', 'b']);
  assert.deepStrictEqual(ids(filterSnapshot(snap(), P, 'is')), ['c']);
  assert.deepStrictEqual(ids(filterSnapshot(snap(), P, GENEL)), ['d']);
});

test('filterSnapshot: tumu, nothing chosen or a deleted profile shows everything', () => {
  for (const a of [undefined, TUMU, 'silinmis']) assert.deepStrictEqual(ids(filterSnapshot(snap(), P, a)), ['a', 'b', 'c', 'd']);
  assert.deepStrictEqual(ids(filterSnapshot(snap(), [], 'okul')), ['a', 'b', 'c', 'd']);
});

test('filterSnapshot: links to hidden sessions are dropped, other keys kept', () => {
  const s = filterSnapshot(snap(), P, 'okul');
  assert.deepStrictEqual(s.links.project, [['a', 'b']]);
  assert.deepStrictEqual(s.links.conflicts, [{ a: 'a', b: 'b', file: 'g', ts: 2 }]);
  assert.strictEqual(s.claudeDir, '/home/u/.claude');
  assert.deepStrictEqual(s.today, { tokens: 5 });
  assert.deepStrictEqual(s.queue, { a: ['x'] });
});

test('filterSnapshot: a snapshot without links works', () => {
  const s = snap();
  delete s.links;
  const f = filterSnapshot(s, P, 'is');
  assert.deepStrictEqual(ids(f), ['c']);
  assert.strictEqual(f.links, undefined);
});

test('filterSnapshot: the input snapshot is not changed', () => {
  const s = snap();
  const before = JSON.stringify(s);
  filterSnapshot(s, P, 'okul');
  assert.strictEqual(JSON.stringify(s), before);
});

// ---------- settings schema ----------
const { sanitize } = require('../src/settings-schema');
const good = { id: 'okul', name: 'Okul', color: '#3366ff', dirs: ['/home/u/okul'] };

test('schema: a valid profile list and active profile are kept', () => {
  assert.deepStrictEqual(sanitize({ profiles: [good], profile: 'okul' }), { profiles: [good], profile: 'okul' });
  assert.deepStrictEqual(sanitize({ profile: 'tumu' }), { profile: 'tumu' });
  assert.deepStrictEqual(sanitize({ profiles: [] }), { profiles: [] });
});

test('schema: bad profiles are dropped', () => {
  for (const bad of [
    { ...good, id: 'Okul!' },
    { ...good, name: '' },
    { ...good, name: 'x'.repeat(41) },
    { ...good, color: 'red' },
    { ...good, dirs: ['okul'] },
    { ...good, dirs: Array(21).fill('/a') },
    { ...good, extra: 1 },
    { id: 'okul', name: 'Okul', color: '#3366ff' },
  ])
    assert.deepStrictEqual(sanitize({ profiles: [bad] }), {}, JSON.stringify(bad));
  assert.deepStrictEqual(sanitize({ profiles: Array(21).fill(good) }), {});
  assert.deepStrictEqual(sanitize({ profile: '../x' }), {});
});

test('schema: the profile list is copied, not shared', () => {
  const p = { ...good, dirs: ['/a'] };
  const out = sanitize({ profiles: [p] });
  p.dirs.push('/b');
  assert.deepStrictEqual(out.profiles[0].dirs, ['/a']);
});

test('sanitize drops reserved and repeated profile ids, keeping the first', () => {
  const p = (id) => ({ id, name: id, color: '#123456', dirs: [] });
  assert.deepStrictEqual(sanitize({ profiles: [p('okul'), p('tumu'), p('genel'), p('okul'), p('is')] }).profiles, [p('okul'), p('is')]);
});
