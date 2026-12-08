// The lists main.js keeps between runs (src/bgsessions.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseBgList, bgListJson, seedBg, ownRestoreList, shellRestoreList, BG_KEEP } = require('../src/bgsessions');

test('parseBgList keeps entries with a string jobId and id, and throws on what is not a JSON list', () => {
  const m = parseBgList(JSON.stringify([{ jobId: 'j1', id: 's1', at: 1 }, null, { jobId: 2, id: 's2' }, { jobId: 'j3' }, 'x', { jobId: 'j1', id: 's9', at: 5 }]));
  assert.deepStrictEqual([...m.keys()], ['j1']);
  assert.strictEqual(m.get('j1').id, 's9', 'a later entry for the same job wins');
  assert.throws(() => parseBgList('not json'));
  assert.throws(() => parseBgList('{"jobId":"j"}'), 'an object is not a list');
  assert.strictEqual(parseBgList('[]').size, 0);
});

test('bgListJson writes the newest BG_KEEP entries, newest first', () => {
  const m = new Map();
  for (let i = 0; i < BG_KEEP + 5; i++) m.set(`j${i}`, { id: `s${i}`, jobId: `j${i}`, at: i });
  const list = JSON.parse(bgListJson(m));
  assert.strictEqual(list.length, BG_KEEP);
  assert.strictEqual(list[0].at, BG_KEEP + 4);
  assert.strictEqual(list[BG_KEEP - 1].at, 5);
  assert.strictEqual(bgListJson(new Map()), '[]');
  assert.deepStrictEqual(parseBgList(bgListJson(m)).size, BG_KEEP, 'what is written reads back');
});

test('seedBg picks recent, finished-or-running jobs with a session id and folder from ~/.claude/jobs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-jobs-'));
  const now = Date.parse('2026-12-08T12:00:00Z');
  const job = (id, st) => {
    fs.mkdirSync(path.join(dir, id), { recursive: true });
    fs.writeFileSync(path.join(dir, id, 'state.json'), typeof st === 'string' ? st : JSON.stringify(st));
  };
  const recent = new Date(now - 3600_000).toISOString();
  try {
    job('ok1', { state: 'running', updatedAt: recent, sessionId: 's1', cwd: '/w/a', name: 'api' });
    job('ok2', { state: 'done', updatedAt: recent, sessionId: 's2', cwd: '/w/b', name: 42 });
    job('failed', { state: 'failed', updatedAt: recent, sessionId: 's3', cwd: '/w/c' });
    job('old', { state: 'done', updatedAt: new Date(now - 4 * 86400_000).toISOString(), sessionId: 's4', cwd: '/w/d' });
    job('nodate', { state: 'done', sessionId: 's5', cwd: '/w/e' });
    job('noid', { state: 'done', updatedAt: recent, cwd: '/w/f' });
    job('nocwd', { state: 'done', updatedAt: recent, sessionId: 's7' });
    job('broken', '{not json');
    job('bad.name', { state: 'done', updatedAt: recent, sessionId: 's8', cwd: '/w/g' });
    fs.mkdirSync(path.join(dir, 'nostate'));
    const m = seedBg(dir, now);
    assert.deepStrictEqual([...m.keys()].sort(), ['ok1', 'ok2']);
    assert.deepStrictEqual(m.get('ok1'), { id: 's1', jobId: 'ok1', cwd: '/w/a', name: 'api', at: Date.parse(recent) });
    assert.strictEqual(m.get('ok2').name, '', 'a name that is not text is left out');
    assert.strictEqual(seedBg(path.join(dir, 'missing'), now).size, 0, 'no jobs folder');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('restore lists: at most 20 sessions and 10 terminal folders; anything but a list is nothing', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, cwd: '/w' }));
  assert.strictEqual(ownRestoreList(many).length, 20);
  assert.deepStrictEqual(ownRestoreList(many)[0], { id: 's0', cwd: '/w' });
  for (const bad of [null, {}, 'x', 5]) {
    assert.deepStrictEqual(ownRestoreList(bad), []);
    assert.deepStrictEqual(shellRestoreList(bad), []);
  }
  assert.deepStrictEqual(shellRestoreList(['/a', 3, null, '/b', { x: 1 }]), ['/a', '/b']);
  assert.strictEqual(shellRestoreList(Array.from({ length: 15 }, (_, i) => `/d${i}`)).length, 10);
});
