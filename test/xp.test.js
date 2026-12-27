const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { XpFile, XpTracker, score, levelOf, need, shellKinds, weekStart, XP, FILE_CAP } = require('../src/xp');

const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const iso = (ms) => new Date(ms).toISOString();

// transcript records, as Claude Code writes them
const turnEnd = (id, ts, cwd = '/w/proj') => ({ type: 'assistant', timestamp: iso(ts), cwd, message: { id, model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'bitti' }] } });
const toolUse = (id, name, input, ts) => ({ type: 'assistant', timestamp: iso(ts), message: { id: `m-${id}`, model: 'claude-sonnet-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] } });
const toolResult = (id, ts, isError = false) => ({ type: 'user', timestamp: iso(ts), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: 'ok' }] } });

function fileWith(records) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-xp-'));
  const f = path.join(dir, 'a.jsonl');
  fs.writeFileSync(f, records.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const x = new XpFile(f);
  x.update();
  fs.rmSync(dir, { recursive: true, force: true });
  return x.events;
}

test('shell commands that earn XP: commit, push, gh pr create', () => {
  assert.deepStrictEqual(shellKinds('git add -A && git commit -m x'), ['commit']);
  assert.deepStrictEqual(shellKinds('git commit -q -F - && git push -u origin b'), ['commit', 'push']);
  assert.deepStrictEqual(shellKinds('gh pr create --title t'), ['push']);
  assert.deepStrictEqual(shellKinds('git -C repo push'), ['push']);
  assert.deepStrictEqual(shellKinds('echo git commit'), []);
  assert.deepStrictEqual(shellKinds('git log --grep commit'), []);
  assert.deepStrictEqual(shellKinds(undefined), []);
});

test('a transcript gives task, commit, push, file and quick-reply events; failures earn nothing', () => {
  const t = at(2026, 12, 2, 10);
  const ev = fileWith([
    turnEnd('m1', t),
    toolUse('c1', 'Bash', { command: 'git commit -m a && git push' }, t + 1000),
    toolResult('c1', t + 2000),
    toolUse('c2', 'Bash', { command: 'git commit -m nothing' }, t + 3000),
    toolResult('c2', t + 4000, true), // "nothing to commit": failed
    toolUse('e1', 'Edit', { file_path: '/w/proj/a.js' }, t + 5000),
    toolResult('e1', t + 6000),
    toolUse('q1', 'AskUserQuestion', { questions: [] }, t + 7000),
    toolResult('q1', t + 30_000), // answered in 23 s
    toolUse('q2', 'AskUserQuestion', { questions: [] }, t + 40_000),
    toolResult('q2', t + 400_000), // six minutes: too slow
    { ...turnEnd('m2', t + 500_000), isSidechain: true }, // a subagent's turn
  ]);
  const types = ev.map((e) => e.type).sort();
  assert.deepStrictEqual(types, ['commit', 'file', 'push', 'reply', 'task']);
  assert.strictEqual(ev.find((e) => e.type === 'file').path, '/w/proj/a.js');
});

test('a file counts once a day and at most FILE_CAP files a day', () => {
  const t = at(2026, 12, 2, 10);
  const events = [];
  for (let i = 0; i < FILE_CAP + 10; i++) events.push({ id: `f${i}`, type: 'file', ts: t + i, cwd: '/w/p', path: `/w/p/f${i}.js` });
  events.push({ id: 'dup', type: 'file', ts: t + 999, cwd: '/w/p', path: '/w/p/f0.js' });
  events.push({ id: 'next-day', type: 'file', ts: at(2026, 12, 3, 10), cwd: '/w/p', path: '/w/p/f0.js' });
  const x = score(events, at(2026, 12, 3, 20));
  assert.strictEqual(x.counts.files, FILE_CAP + 1);
  assert.strictEqual(x.season.xp - x.sources.quest, (FILE_CAP + 1) * XP.file);
});

test('duplicate events (a resumed conversation copies records) count once', () => {
  const t = at(2026, 12, 2, 10);
  const e = { id: 't:m1', type: 'task', ts: t, cwd: '/w/p' };
  assert.strictEqual(score([e, { ...e }], at(2026, 12, 2, 20)).season.xp, XP.task);
});

test('a streak adds 10% per day before it, capped at +50%, and the season starts again on Monday', () => {
  const events = [];
  // Wed 25 Nov … Thu 3 Dec 2026: nine days in a row, one task each
  for (let i = 0; i < 9; i++) events.push({ id: `t${i}`, type: 'task', ts: at(2026, 11, 25 + i, 12), cwd: '/w/p' });
  const now = at(2026, 12, 3, 18); // Thursday
  const x = score(events, now);
  assert.strictEqual(x.season.start, at(2026, 11, 30, 0)); // Monday
  assert.strictEqual(x.streak.days, 9);
  assert.strictEqual(x.streak.today, true);
  assert.strictEqual(x.streak.mult, 1.5);
  // this season: Mon (streak 6 → +50%), Tue, Wed, Thu (all capped) = 4 × 15
  assert.strictEqual(x.season.xp, 4 * 15);
  assert.strictEqual(x.days.length, 7);
  assert.strictEqual(x.days[4].future, true); // Friday
  // last week: Wed 10, Thu 11, Fri 12, Sat 13, Sun 14
  assert.strictEqual(x.past[0].xp, 10 + 11 + 12 + 13 + 14);
});

test('the streak is still alive (not lit) when today has nothing yet, and gone after a missed day', () => {
  const ev = [{ id: 'a', type: 'task', ts: at(2026, 12, 2, 12), cwd: '' }];
  assert.deepStrictEqual([score(ev, at(2026, 12, 3, 9)).streak.days, score(ev, at(2026, 12, 3, 9)).streak.today], [1, false]);
  assert.strictEqual(score(ev, at(2026, 12, 4, 9)).streak.days, 0);
});

test('levels: need() grows, levelOf() splits XP into level and progress', () => {
  assert.ok(need(1) > 0 && need(5) > need(4));
  assert.deepStrictEqual([levelOf(0).level, levelOf(0).into], [1, 0]);
  assert.strictEqual(levelOf(need(1)).level, 2);
  assert.strictEqual(levelOf(need(1) + need(2) - 1).level, 2);
  assert.ok(levelOf(1e9).level > 25);
  assert.strictEqual(typeof levelOf(500).rank, 'string');
});

test('badges are earned at the moment their goal is reached, and show progress until then', () => {
  const events = [
    { id: 'a', type: 'task', ts: at(2026, 12, 1, 2), cwd: '/w/a' }, // night owl
    { id: 'b', type: 'commit', ts: at(2026, 12, 1, 10), cwd: '/w/a' },
  ];
  const x = score(events, at(2026, 12, 2, 12));
  const b = (id) => x.badges.find((y) => y.id === id);
  assert.strictEqual(b('first-task').earnedAt, at(2026, 12, 1, 2));
  assert.strictEqual(b('night-owl').earnedAt, at(2026, 12, 1, 2));
  assert.strictEqual(b('first-commit').earnedAt, at(2026, 12, 1, 10));
  assert.strictEqual(b('tasks-100').earnedAt, null);
  assert.strictEqual(b('tasks-100').have, 1);
  assert.strictEqual(b('first-push').earnedAt, null);
});

test('weekStart is Monday 00:00 local time', () => {
  assert.strictEqual(weekStart(at(2026, 12, 6, 23)), at(2026, 11, 30, 0)); // Sunday → previous Monday
  assert.strictEqual(weekStart(at(2026, 11, 30, 0)), at(2026, 11, 30, 0));
});

test('the tracker reads only what was appended and says when the picture changed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-xpt-'));
  try {
    const proj = path.join(dir, '-w-p');
    fs.mkdirSync(path.join(proj, 'sid', 'subagents'), { recursive: true });
    const f = path.join(proj, 'sid.jsonl');
    const now = Date.now();
    fs.writeFileSync(f, JSON.stringify(turnEnd('m1', now - 1000)) + '\n');
    fs.writeFileSync(path.join(proj, 'sid', 'subagents', 'agent-1.jsonl'), JSON.stringify(turnEnd('s1', now - 900)) + '\n'); // not counted
    const tr = new XpTracker(dir);
    const a = tr.compute(now);
    assert.strictEqual(a.changed, true);
    assert.strictEqual(a.data.counts.tasks, 1);
    assert.strictEqual(tr.compute(now).changed, false);
    fs.appendFileSync(f, JSON.stringify(turnEnd('m2', now - 500)) + '\n');
    const b = tr.compute(now);
    assert.strictEqual(b.changed, true);
    assert.strictEqual(b.data.counts.tasks, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a badge stays earned when Claude Code deletes the transcript it came from', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-xpdir-'));
  try {
    const proj = path.join(dir, 'projects', '-w-proj');
    const kept = path.join(dir, 'badges.json');
    fs.mkdirSync(proj, { recursive: true });
    const f = path.join(proj, 's.jsonl');
    const earned = at(2026, 11, 20);
    const badge = (tr, now) => tr.compute(now).data.badges.find((b) => b.id === 'first-task');
    const tracker = () => new XpTracker(path.join(dir, 'projects'), kept);
    fs.writeFileSync(f, JSON.stringify(turnEnd('m1', earned)) + '\n');
    const running = tracker();
    assert.strictEqual(badge(running, earned + 1000).earnedAt, earned);

    fs.rmSync(f);
    const later = at(2026, 12, 28);
    assert.strictEqual(badge(running, later).earnedAt, earned, 'while Agentinan runs, on another day');
    const b = badge(tracker(), later);
    assert.deepStrictEqual([b.earnedAt, b.have], [earned, b.goal], 'after a restart');

    // reaching the goal again does not move the date
    fs.writeFileSync(f, JSON.stringify(turnEnd('m2', later - 1000)) + '\n');
    assert.strictEqual(badge(tracker(), later).earnedAt, earned);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the file of earned badges: odd content is ignored, never a crash', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-xpdir-'));
  try {
    const kept = path.join(dir, 'badges.json');
    const now = at(2026, 12, 28);
    for (const text of ['{', 'null', '[1]', '"x"', '{"first-task":"yesterday","tasks-100":-5,"marathon":null,"nope":1}']) {
      fs.writeFileSync(kept, text);
      const { data } = new XpTracker(path.join(dir, 'none'), kept).compute(now);
      assert.ok(data.badges.every((b) => b.earnedAt === null), text);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the rank ladder for the Sezon tab: lowest first, and the season rank is one of its names', () => {
  const x = score([], at(2026, 12, 3, 20));
  assert.ok(Array.isArray(x.ranks) && x.ranks.length >= 2);
  for (let i = 1; i < x.ranks.length; i++) assert.ok(x.ranks[i].level > x.ranks[i - 1].level);
  assert.strictEqual(x.ranks[0].level, 1);
  assert.ok(x.ranks.some((r) => r.name === x.season.rank));
  for (const xp of [0, 500, 5000, 50000]) assert.ok(x.ranks.some((r) => r.name === levelOf(xp).rank));
  const S = require('../renderer/strange.js');
  assert.deepStrictEqual(x.ranks.filter((r) => r.odd).map((r) => r.odd), Object.keys(S.SECONDS), 'every strange event belongs to a rank');
  for (const r of x.ranks) assert.deepStrictEqual([levelOf(r.xp).level, levelOf(r.xp).into], [r.level, 0], `${r.name} starts exactly at its XP`);
});

test('daily quests: three a day on different counters, the same all day; done once, XP on top of the day', () => {
  const { questsFor, QUESTS } = require('../src/xp');
  const a = questsFor('2026-12-02');
  assert.strictEqual(a.length, 3);
  assert.strictEqual(new Set(a.map((q) => q.stat)).size, 3);
  assert.deepStrictEqual(questsFor('2026-12-02'), a);
  assert.ok(QUESTS.every((q) => q.goal >= 2), 'a single event never finishes a quest');
  // a day with plenty of everything finishes all three
  const t = at(2026, 12, 2, 10);
  const ev = [];
  for (let i = 0; i < 15; i++) ev.push({ id: `t${i}`, type: 'task', ts: t + i, cwd: i % 2 ? '/w/a' : '/w/b' });
  for (let i = 0; i < 5; i++) ev.push({ id: `c${i}`, type: 'commit', ts: t + 100 + i, cwd: '/w/a' });
  for (let i = 0; i < 3; i++) ev.push({ id: `p${i}`, type: 'push', ts: t + 200 + i, cwd: '/w/a' });
  for (let i = 0; i < 12; i++) ev.push({ id: `f${i}`, type: 'file', ts: t + 300 + i, cwd: '/w/a', path: `/w/a/${i}` });
  for (let i = 0; i < 4; i++) ev.push({ id: `r${i}`, type: 'reply', ts: t + 400 + i, cwd: '/w/a' });
  const x = score(ev, at(2026, 12, 2, 20));
  assert.strictEqual(x.quests.length, 3);
  assert.ok(x.quests.every((q) => q.doneAt && q.have === q.goal));
  const questXp = x.quests.reduce((s, q) => s + q.xp, 0);
  assert.strictEqual(x.sources.quest, questXp);
  const base = 15 * XP.task + 5 * XP.commit + 3 * XP.push + 12 * XP.file + 4 * XP.reply;
  assert.strictEqual(x.season.xp, base + questXp);
  assert.strictEqual(x.feed.filter((e) => e.type === 'quest').length, 3);
  // a new day: fresh quests, nothing done
  const y = score(ev, at(2026, 12, 3, 9));
  assert.ok(y.quests.every((q) => !q.doneAt && q.have === 0));
});
