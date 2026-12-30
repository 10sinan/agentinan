const test = require('node:test');
const assert = require('node:assert');
const { projectRoot, groupSessions, clashes, folderState, parseClosed } = require('../renderer/termlist.js');

const s = (id, cwd, status = 'idle') => ({ id, name: 'n' + id, cwd, status });

test('projectRoot: a worktree belongs to its repository, other folders to themselves', () => {
  assert.strictEqual(projectRoot('/p/shop/.claude/worktrees/pay'), '/p/shop');
  assert.strictEqual(projectRoot('/p/shop/.claude/worktrees/pay/src'), '/p/shop');
  assert.strictEqual(projectRoot('/p/shop/'), '/p/shop');
  assert.strictEqual(projectRoot('/p/shop/api'), '/p/shop/api');
  assert.strictEqual(projectRoot('/'), '/');
  assert.strictEqual(projectRoot(undefined), '');
});

test('groupSessions: sorted by name, the sessions in the order they came', () => {
  const groups = groupSessions([s('1', '/p/shop'), s('2', '/p/blog'), s('3', '/p/shop/.claude/worktrees/pay')]);
  assert.deepStrictEqual(groups.map((g) => g.label), ['blog', 'shop']);
  assert.deepStrictEqual(groups[1].sessions.map((x) => x.id), ['1', '3']);
  assert.strictEqual(groups[1].root, '/p/shop');
});

test('groupSessions: a status does not move a folder', () => {
  const order = (a, b) => groupSessions([s('1', '/p/shop', a), s('2', '/p/blog', b)]).map((g) => g.label);
  assert.deepStrictEqual(order('idle', 'busy'), order('waiting', 'idle'));
});

test('groupSessions: Turkish letters sort the Turkish way', () => {
  const groups = groupSessions([s('1', '/p/zar'), s('2', '/p/çay'), s('3', '/p/dut'), s('4', '/p/cam')]);
  assert.deepStrictEqual(groups.map((g) => g.label), ['cam', 'çay', 'dut', 'zar']);
});

test('groupSessions: two projects with the same folder name stay apart', () => {
  const groups = groupSessions([s('1', '/b/api'), s('2', '/a/api'), s('3', '/a/web')]);
  assert.deepStrictEqual(groups.map((g) => g.label), ['a/api', 'b/api', 'web']);
});

test('groupSessions: no cwd is a group of its own', () => {
  const [g] = groupSessions([s('1', '')]);
  assert.strictEqual(g.root, '');
  assert.strictEqual(g.label, '(bilinmiyor)');
  assert.deepStrictEqual(groupSessions([]), []);
});

test('clashes: each side gets the file and the name of the other', () => {
  const list = [{ id: '1', name: 'kod' }, { id: '2', name: 'test' }];
  const map = clashes({ conflicts: [{ a: '1', b: '2', file: '/p/shop/src/orders.ts', ts: 5 }] }, list);
  assert.deepStrictEqual(map.get('1'), { file: 'orders.ts', other: 'test' });
  assert.deepStrictEqual(map.get('2'), { file: 'orders.ts', other: 'kod' });
});

test('clashes: the newest one per session; unknown sessions and missing data are skipped', () => {
  const list = [{ id: '1', name: 'kod' }, { id: '2', name: 'test' }, { id: '3', name: 'vs' }];
  const conflicts = [
    { a: '1', b: '3', file: '/p/new.ts', ts: 9 },
    { a: '1', b: '2', file: '/p/old.ts', ts: 5 },
    { a: '2', b: 'gone', file: '/p/x.ts', ts: 20 },
  ];
  const map = clashes({ conflicts }, list);
  assert.deepStrictEqual(map.get('1'), { file: 'new.ts', other: 'vs' });
  assert.deepStrictEqual(map.get('2'), { file: 'old.ts', other: 'kod' });
  assert.strictEqual(map.has('gone'), false);
  assert.strictEqual(clashes(undefined, []).size, 0);
});

test('folderState: what a closed folder must still show', () => {
  const g = groupSessions([s('1', '/p', 'waiting'), s('2', '/p', 'busy')])[0];
  assert.deepStrictEqual(folderState(g, new Map()), { waiting: true, clash: false, busy: true });
  assert.deepStrictEqual(folderState(g, new Map([['2', {}]])), { waiting: true, clash: true, busy: true });
  assert.deepStrictEqual(folderState({ sessions: [s('1', '/p')] }, new Map()), { waiting: false, clash: false, busy: false });
});

test('parseClosed: only a list of strings counts', () => {
  assert.strictEqual(parseClosed('{bad').size, 0);
  assert.strictEqual(parseClosed('{"a":1}').size, 0);
  assert.strictEqual(parseClosed(null).size, 0);
  assert.deepStrictEqual(parseClosed('["/p/shop",5]'), new Set(['/p/shop']));
  assert.strictEqual(parseClosed(JSON.stringify(Array.from({ length: 300 }, (_, i) => '/p/' + i))).size, 200);
});
