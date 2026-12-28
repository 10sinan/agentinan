// Edge values of the Sezon arithmetic (src/xp.js): thresholds, the Monday reset, streak steps, badge and quest
// boundaries, empty and odd input.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { XpFile, score, levelOf, need, weekStart, themeOf, LADDERS, XP, FILE_CAP, questsFor } = require('../src/xp');

const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const task = (id, ts, cwd = '/w/p') => ({ id, type: 'task', ts, cwd });
// XP at which level n starts
const startOf = (n) => {
  let xp = 0;
  for (let l = 1; l < n; l++) xp += need(l);
  return xp;
};

test('levelOf: exactly on a threshold is the next level, one below is not', () => {
  for (const n of [2, 3, 5, 8, 12, 25]) {
    assert.deepStrictEqual([levelOf(startOf(n)).level, levelOf(startOf(n)).into], [n, 0], `level ${n} starts at ${startOf(n)}`);
    assert.strictEqual(levelOf(startOf(n) - 1).level, n - 1);
    assert.strictEqual(levelOf(startOf(n) - 1).into, need(n - 1) - 1);
  }
  assert.deepStrictEqual([levelOf(-50).level, levelOf(-50).into], [1, 0], 'negative XP is level 1');
  assert.strictEqual(levelOf(startOf(3) + 0.9).into, 0, 'fractions are cut');
});

test('a good week reaches the top rank: 15 000 XP, and each level costs a little more than the last', () => {
  assert.strictEqual(startOf(25), 15000);
  for (let n = 1; n < 40; n++) assert.ok(need(n + 1) > need(n) && need(n + 1) - need(n) <= 50, `level ${n}`);
});

test('ranks change exactly at levels 3, 5, 8, 12, 16, 20, 25, 27, 30, 33 and 37', () => {
  const rankAt = (n) => levelOf(startOf(n)).rank;
  const pairs = [[1, 'Toz Bulutu'], [2, 'Toz Bulutu'], [3, 'Asteroit'], [4, 'Asteroit'], [5, 'Ay'], [7, 'Ay'], [8, 'Gezegen'], [12, 'Yıldız'], [16, 'Süpernova'], [20, 'Galaksi'], [24, 'Galaksi'], [25, 'Kara Delik'], [26, 'Kara Delik'], [27, 'Solucan Deliği'], [30, 'Paralel Evren'], [33, 'Zaman Kırılması'], [36, 'Zaman Kırılması'], [37, 'Bilinmeyen'], [60, 'Bilinmeyen']];
  for (const [n, name] of pairs) assert.strictEqual(rankAt(n), name, `level ${n}`);
  assert.deepStrictEqual(levelOf(startOf(7)).nextRank, { level: 8, name: 'Gezegen' });
  assert.deepStrictEqual([27, 30, 33, 37].map(startOf), [17550, 21750, 26400, 33300]);
  assert.strictEqual(levelOf(startOf(37)).nextRank, null, 'nothing above the top rank');
});

test('the season turns over at Monday 00:00: Sunday 23:59 is last week', () => {
  const sun = at(2026, 12, 6, 23, 59);
  const mon = at(2026, 12, 7, 0, 0);
  const x = score([task('a', sun), task('b', mon)], at(2026, 12, 7, 0, 30));
  assert.strictEqual(x.season.start, mon);
  assert.strictEqual(x.season.end, at(2026, 12, 14, 0, 0));
  assert.strictEqual(x.days[0].tasks, 1, 'only Monday in this season');
  assert.strictEqual(x.past[0].start, at(2026, 11, 30, 0, 0));
  assert.strictEqual(x.past[0].xp, XP.task, 'Sunday went to last season');
  assert.strictEqual(x.season.xp, Math.round(XP.task * 1.1), 'but the streak carries over the weekend');
  assert.strictEqual(weekStart(mon - 1), at(2026, 11, 30, 0, 0));
});

test('streak multiplier: +10 % per earlier day in the run, at most +50 %', () => {
  const mult = (n) => {
    const ev = [];
    for (let i = 0; i < n; i++) ev.push(task(`t${i}`, at(2026, 12, 1 + i, 12)));
    return score(ev, at(2026, 12, n, 18)).streak.mult;
  };
  assert.strictEqual(mult(1), 1);
  assert.strictEqual(mult(2), 1.1);
  assert.strictEqual(mult(6), 1.5);
  assert.strictEqual(mult(7), 1.5, 'capped');
  assert.strictEqual(mult(10), 1.5);
});

test('night owl before 05:00, early bird from 05:00 to before 07:00, nothing at 07:00', () => {
  const badge = (ts, id) => score([task('a', ts)], ts + 1000).badges.find((b) => b.id === id).earnedAt !== null;
  assert.ok(badge(at(2026, 12, 2, 0, 0), 'night-owl'));
  assert.ok(badge(at(2026, 12, 2, 4, 59), 'night-owl'));
  assert.ok(!badge(at(2026, 12, 2, 5, 0), 'night-owl'));
  assert.ok(badge(at(2026, 12, 2, 5, 0), 'early-bird'));
  assert.ok(badge(at(2026, 12, 2, 6, 59), 'early-bird'));
  assert.ok(!badge(at(2026, 12, 2, 7, 0), 'early-bird'));
  assert.ok(!badge(at(2026, 12, 2, 7, 0), 'night-owl'));
});

test('marathon needs 50 tasks in one day: 49 is not enough, 50 split over two days is not either', () => {
  const day = (n, d = 2) => Array.from({ length: n }, (_, i) => task(`d${d}-${i}`, at(2026, 12, d, 10) + i * 1000));
  const marathon = (ev) => score(ev, at(2026, 12, 4, 12)).badges.find((b) => b.id === 'marathon');
  assert.strictEqual(marathon(day(49)).earnedAt, null);
  assert.strictEqual(marathon(day(49)).have, 49);
  assert.strictEqual(marathon([...day(25, 2), ...day(25, 3)]).earnedAt, null);
  assert.strictEqual(marathon(day(50)).earnedAt, at(2026, 12, 2, 10) + 49 * 1000, 'at the 50th');
  assert.strictEqual(marathon(day(80)).have, 50, 'progress stops at the goal');
});

test('files: FILE_CAP files a day count, the same file twice a day counts once', () => {
  const t = at(2026, 12, 2, 10);
  const files = (n, same = false) => Array.from({ length: n }, (_, i) => ({ id: `f${i}`, type: 'file', ts: t + i, cwd: '/w/a', path: same ? '/w/a/x' : `/w/a/${i}` }));
  assert.strictEqual(score(files(FILE_CAP + 10), t + 1e6).days[2].files, FILE_CAP);
  assert.strictEqual(score(files(5, true), t + 1e6).days[2].files, 1);
});

test('a quest below its goal is not done; its progress is capped at the goal', () => {
  const t = at(2026, 12, 2, 10);
  const qs = questsFor('2026-12-02');
  const q = qs.find((x) => x.stat === 'tasks') || qs[0];
  const kind = { tasks: 'task', commits: 'commit', pushes: 'push', files: 'file', replies: 'reply', projects: 'task' }[q.stat];
  const ev = (n) =>
    Array.from({ length: n }, (_, i) => ({ id: `e${i}`, type: kind, ts: t + i, cwd: q.stat === 'projects' ? `/w/p${i}` : '/w/a', path: `/w/a/${i}` }));
  const quest = (n) => score(ev(n), at(2026, 12, 2, 20)).quests.find((x) => x.id === q.id);
  assert.deepStrictEqual([quest(q.goal - 1).doneAt, quest(q.goal - 1).have], [null, q.goal - 1]);
  assert.ok(quest(q.goal).doneAt);
  assert.strictEqual(quest(q.goal + 5).have, q.goal);
});

test('no events at all: level 1, nothing earned, three fresh quests', () => {
  const x = score([], at(2026, 12, 2, 12));
  assert.deepStrictEqual([x.season.xp, x.season.level, x.streak.days, x.feed.length, x.lifetime.xp], [0, 1, 0, 0, 0]);
  assert.ok(x.badges.every((b) => b.earnedAt === null && b.have === 0));
  assert.strictEqual(x.quests.length, 3);
  assert.ok(x.quests.every((q) => !q.doneAt && q.have === 0));
  assert.strictEqual(x.days.length, 7);
});

test('XpFile: a missing or empty file gives nothing; a half-written line waits for its end', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-xpb-'));
  try {
    const f = path.join(dir, 'a.jsonl');
    assert.strictEqual(new XpFile(f).update(), false, 'missing');
    fs.writeFileSync(f, '');
    const x = new XpFile(f);
    assert.strictEqual(x.update(), false, 'empty');
    const rec = JSON.stringify({ type: 'assistant', timestamp: new Date(at(2026, 12, 2)).toISOString(), message: { id: 'm1', model: 'm', stop_reason: 'end_turn', content: [] } });
    fs.writeFileSync(f, rec.slice(0, 30));
    x.update();
    assert.deepStrictEqual(x.events, [], 'half a record');
    fs.appendFileSync(f, rec.slice(30) + '\n');
    x.update();
    assert.deepStrictEqual(x.events.map((e) => e.type), ['task']);
    fs.writeFileSync(f, 'garbage\n{"type":"user", broken\n');
    x.update();
    assert.deepStrictEqual(x.events, [], 'a shorter file is read again from the start; broken lines are skipped');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the log holds whole clock hours: a cut never falls inside one, so grouped rows are complete', () => {
  const start = new Date(2026, 11, 2, 8).getTime(); // a Wednesday
  // one task a minute, 10 hours long
  const events = Array.from({ length: 600 }, (_, i) => ({ id: `t${i}`, type: 'task', ts: start + i * 60_000, cwd: '/w/p' }));
  const { feed } = score(events, start + 600 * 60_000);
  assert.ok(feed.length >= 300 && feed.length < 600, String(feed.length));
  assert.strictEqual(new Date(feed[feed.length - 1].ts).getMinutes(), 0);
});

test('xpTable carries every rule the page explains', () => {
  const t = score([], Date.now()).xpTable;
  assert.deepStrictEqual([t.task, t.commit, t.push, t.file, t.reply, t.fileCap], [10, 25, 40, 2, 5, FILE_CAP]);
  assert.deepStrictEqual([t.streakStep, t.streakMax], [0.1, 0.5]);
  assert.deepStrictEqual(t.quest, [30, 70]);
});

const monday = (y, m, d) => new Date(y, m - 1, d).getTime();

test('themes: the sky until 4 January 2027, then the master builder and the sky take turns', () => {
  assert.strictEqual(themeOf(monday(2026, 12, 21)), 'sky');
  assert.strictEqual(themeOf(monday(2026, 12, 28)), 'sky', 'the season that was running keeps its ranks');
  const seen = [];
  for (let i = 0, d = new Date(2027, 0, 4); i < 60; i++, d.setDate(d.getDate() + 7)) seen.push(themeOf(d.getTime()));
  assert.deepStrictEqual(seen, seen.map((_, i) => (i % 2 ? 'sky' : 'usta')), 'also across both clock changes');
});

test('themes: a clock change does not shift the turn', (t) => {
  const tz = process.env.TZ;
  t.after(() => (tz === undefined ? delete process.env.TZ : (process.env.TZ = tz)));
  for (const zone of ['America/New_York', 'Australia/Sydney', 'Asia/Tokyo']) {
    process.env.TZ = zone;
    for (let i = 0, d = new Date(2027, 0, 4); i < 53; i++, d.setDate(d.getDate() + 7)) assert.strictEqual(themeOf(d.getTime()), i % 2 ? 'sky' : 'usta', `${zone}, week ${i}`);
  }
});

test('themes: only the names of the first eight ranks differ; levels, XP and the secret ranks are the same', () => {
  const sky = score([], monday(2026, 12, 30));
  const usta = score([], new Date(2027, 0, 10, 23, 59).getTime()); // the last minute of the first usta season
  assert.strictEqual(sky.season.rank, 'Toz Bulutu');
  assert.strictEqual(usta.season.rank, 'Çırak');
  assert.deepStrictEqual(usta.season.nextRank, { level: 3, name: 'Kalfa' });
  assert.strictEqual(score([], monday(2027, 1, 11)).season.rank, 'Toz Bulutu', 'a minute later the sky is back');
  assert.deepStrictEqual(usta.ranks.map((r) => [r.level, r.xp, r.odd]), sky.ranks.map((r) => [r.level, r.xp, r.odd]));
  assert.deepStrictEqual(usta.ranks.slice(8), sky.ranks.slice(8));
  assert.strictEqual(usta.ranks[7].name, 'Mimarbaşı');
  assert.strictEqual(levelOf(startOf(16), 'usta').rank, 'Usta');
  const kinds = Object.values(LADDERS).flatMap((l) => l.slice(0, 8).map((r) => r.kind));
  assert.strictEqual(new Set(kinds).size, kinds.length, 'every rank of every theme has a picture of its own');
});

test('past seasons: every finished week with records, newest first, with its own ranks, counts and best day', () => {
  const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();
  let n = 0;
  const work = (type, ts, count = 1) => Array.from({ length: count }, () => ({ id: `e${n++}`, type, ts: ts + n, cwd: '/p' }));
  const events = [
    ...work('task', at(2026, 9, 9)), // long before the others: nothing in between is listed
    ...work('task', at(2026, 12, 29), 3), // a sky week
    ...work('task', at(2027, 1, 5), 2), // an usta week: Tuesday, and more on Sunday
    ...work('commit', at(2027, 1, 10), 20),
    ...work('push', at(2027, 1, 10), 1),
    ...work('task', at(2027, 1, 12)), // this week, the sky again
  ];
  const x = score(events, at(2027, 1, 13));
  assert.strictEqual(x.season.theme, 'Gökyüzü');
  assert.deepStrictEqual(x.past.map((p) => p.start), [monday(2027, 1, 4), monday(2026, 12, 28), monday(2026, 9, 7)]);
  const [usta, sky] = x.past;
  assert.deepStrictEqual([usta.counts.tasks, usta.counts.commits, usta.counts.pushes, usta.bestDay], [2, 20, 1, monday(2027, 1, 10)]);
  assert.strictEqual(usta.xp, usta.days.reduce((s, d) => s + d.xp, 0));
  assert.strictEqual(usta.days.length, 7);
  assert.strictEqual(usta.rank, LADDERS.usta.findLast((r) => r.level <= usta.level).name);
  assert.match(usta.kind, /^usta/, 'its picture is of its own theme too');
  assert.strictEqual(sky.rank, LADDERS.sky.findLast((r) => r.level <= sky.level).name);
  assert.strictEqual(score(events, at(2027, 1, 6)).season.theme, 'Usta');
  assert.deepStrictEqual(score([], at(2027, 1, 13)).past, []);
});

test('a week whose Sunday has no midnight (clock change) is one season', (t) => {
  const tz = process.env.TZ;
  t.after(() => (tz === undefined ? delete process.env.TZ : (process.env.TZ = tz)));
  process.env.TZ = 'America/Santiago'; // Sunday 6 September 2026 begins at 01:00
  const task = (id, d) => ({ id, type: 'task', ts: new Date(2026, 8, d, 12).getTime(), cwd: '/p' });
  const events = [task('a', 1), task('b', 6)];
  assert.strictEqual(score(events, new Date(2026, 8, 6, 13).getTime()).past.length, 0, 'the running week is not a finished one');
  const { past } = score(events, new Date(2026, 8, 9, 13).getTime());
  assert.deepStrictEqual(past.map((p) => p.counts.tasks), [2]);
  assert.strictEqual(past[0].xp, past[0].days.reduce((s, d) => s + d.xp, 0));
});
