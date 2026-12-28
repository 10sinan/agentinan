// XP, levels and badges, worked out from Claude Code's own transcripts (~/.claude/projects/**/<session>.jsonl), so
// past days count too. The events found are also kept in Agentinan's own ledger (src/xpledger.js), because Claude Code
// deletes old transcripts. The week is a season: XP and the level start again every Monday; badges are for good.
//   task    a turn Claude finished (an assistant reply that ends with stop_reason "end_turn")       +10
//   commit  a `git commit` that succeeded                                                          +25
//   push    a `git push` or `gh pr create` that succeeded                                          +40
//   file    a file written (Edit / Write / …): each file once a day, at most FILE_CAP a day         +2
//   reply   a question (AskUserQuestion / ExitPlanMode) answered within a minute                   +5
// A day's XP grows by 10% for each day of an unbroken run of active days before it (at most +50%).
const fs = require('fs');
const path = require('path');

const XP = { task: 10, commit: 25, push: 40, file: 2, reply: 5 };
const FILE_CAP = 40;
const FEED_MIN = 300; // events in the log the page gets (it goes on to the end of a clock hour)
const REPLY_MS = 60_000;
const STREAK_STEP = 0.1;
const STREAK_MAX = 5; // steps: +50%
const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const ASK_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);
const CHUNK = 4 * 1024 * 1024;

// What a shell command does that earns XP: commit / push / pr, each only once per command.
function shellKinds(cmd) {
  if (typeof cmd !== 'string') return [];
  const parts = cmd.split(/&&|\|\||[;|\n]/);
  const has = (re) => parts.some((x) => re.test(x));
  const out = [];
  if (has(/^\s*git\b(\s+-\S+(\s+\S+)?)*\s+commit\b/)) out.push('commit');
  if (has(/^\s*git\b(\s+-\S+(\s+\S+)?)*\s+push\b/) || has(/^\s*gh\s+pr\s+create\b/)) out.push('push');
  return out;
}

// One transcript, read incrementally (only what was appended since the last update) into XP events.
class XpFile {
  constructor(file) {
    this.file = file;
    this.reset();
  }

  reset() {
    this.offset = 0;
    this.rest = Buffer.alloc(0);
    this.ino = null;
    this.cwd = '';
    this.events = []; // { id, type, ts, cwd, path? }
    this.open = new Map(); // tool_use id → { kinds, ts, path? } waiting for its result
  }

  update() {
    let st;
    try {
      st = fs.statSync(this.file);
    } catch {
      return false;
    }
    if (this.ino !== null && (st.ino !== this.ino || st.size < this.offset)) this.reset();
    this.ino = st.ino;
    if (st.size === this.offset) return false;
    const fd = fs.openSync(this.file, 'r');
    try {
      while (this.offset < st.size) {
        const len = Math.min(CHUNK, st.size - this.offset);
        const buf = Buffer.alloc(len);
        const n = fs.readSync(fd, buf, 0, len, this.offset);
        if (n <= 0) break;
        this.offset += n;
        const data = this.rest.length ? Buffer.concat([this.rest, buf.subarray(0, n)]) : buf.subarray(0, n);
        const nl = data.lastIndexOf(10);
        if (nl < 0) {
          this.rest = Buffer.from(data);
          continue;
        }
        this.rest = Buffer.from(data.subarray(nl + 1));
        for (const line of data.toString('utf8', 0, nl).split('\n')) this.line(line);
      }
    } finally {
      fs.closeSync(fd);
    }
    return true;
  }

  line(line) {
    // only the records that can hold XP: skip the big request dumps without parsing them
    if (!line || !(line.startsWith('{"type":"assistant') || line.startsWith('{"type":"user') || line.includes('"type":"assistant"') || line.includes('"type":"user"'))) return;
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      return;
    }
    // untrusted input: a record that isn't an object, or has odd fields, is skipped on its own
    if (!j || typeof j !== 'object' || Array.isArray(j)) return;
    try {
      this.record(j);
    } catch {}
  }

  record(j) {
    if (j.isSidechain) return; // a subagent's work counts through its parent's turn
    const ts = j.timestamp ? Date.parse(j.timestamp) : 0;
    if (!ts) return;
    if (typeof j.cwd === 'string' && j.cwd) this.cwd = j.cwd;
    const m = j.message || {};
    const content = Array.isArray(m.content) ? m.content : [];
    if (j.type === 'assistant') {
      if (m.stop_reason === 'end_turn' && m.id && m.model !== '<synthetic>') this.events.push({ id: `t:${m.id}`, type: 'task', ts, cwd: this.cwd });
      for (const c of content) {
        if (!c || c.type !== 'tool_use' || !c.id) continue;
        const input = c.input || {};
        if (c.name === 'Bash') {
          const kinds = shellKinds(input.command);
          if (kinds.length) this.open.set(c.id, { kinds, ts });
        } else if (WRITE_TOOLS.has(c.name)) {
          const p = input.file_path || input.notebook_path;
          if (typeof p === 'string') this.open.set(c.id, { kinds: ['file'], ts, path: p });
        } else if (ASK_TOOLS.has(c.name)) {
          this.open.set(c.id, { kinds: ['reply'], ts });
        }
      }
    } else if (j.type === 'user') {
      for (const c of content) {
        if (!c || c.type !== 'tool_result' || !c.tool_use_id) continue;
        const o = this.open.get(c.tool_use_id);
        if (!o) continue;
        this.open.delete(c.tool_use_id);
        if (c.is_error === true) continue; // failed, refused or cancelled: no XP
        for (const kind of o.kinds) {
          if (kind === 'reply' && ts - o.ts > REPLY_MS) continue;
          this.events.push({ id: `${kind}:${c.tool_use_id}`, type: kind, ts, cwd: this.cwd, ...(o.path ? { path: o.path } : {}) });
        }
      }
    }
  }
}

// ---- time ----
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const dayStart = (ms) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const addDays = (ms, n) => {
  const d = new Date(ms);
  d.setDate(d.getDate() + n);
  return d.getTime();
};
// Monday 00:00 of the week `ms` falls in (local time)
const weekStart = (ms) => {
  const d = new Date(dayStart(ms));
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dayStart(d.getTime()); // the day may begin at 01:00 (clock change), its Monday does not
};

// ---- levels ----
// Reaching level n+1 from n takes need(n) XP: each level costs 50 more than the last. The eighth rank (level 25) is at
// 15 000 XP, which a busy week reaches. The ranks above it are a secret until they are reached, and each brings a
// strange event to the map or the Sezon tab (renderer/strange.js).
const need = (n) => 50 * n;
const RANK_LEVELS = [1, 3, 5, 8, 12, 16, 20, 25];
// The names of those eight change with the season's theme, the levels never do. A rank's kind says what the page draws
// and which colour it takes (renderer/xpview.js): [name, kind].
const RANK_THEMES = {
  sky: [['Toz Bulutu', 'dust'], ['Asteroit', 'asteroid'], ['Ay', 'moon'], ['Gezegen', 'planet'], ['Yıldız', 'star'], ['Süpernova', 'supernova'], ['Galaksi', 'galaxy'], ['Kara Delik', 'blackhole']],
  usta: [['Çırak', 'usta1'], ['Kalfa', 'usta2'], ['Taşçı', 'usta3'], ['Nakkaş', 'usta4'], ['Çinici', 'usta5'], ['Usta', 'usta6'], ['Mimar', 'usta7'], ['Mimarbaşı', 'usta8']],
};
const THEME_NAMES = { sky: 'Gökyüzü', usta: 'Usta' };
// the same in every theme; the kind is the strange event too
const SECRET_RANKS = [
  [27, 'Solucan Deliği', 'wormhole'],
  [30, 'Paralel Evren', 'twin'],
  [33, 'Zaman Kırılması', 'rewind'],
  [37, 'Bilinmeyen', 'eye'],
];
// Which themes take turns, week by week, from a Monday on; before the first one every season is 'sky'. To add a theme,
// add a row with a coming Monday: changing an old row would rename seasons that are over.
const THEME_PLAN = [{ from: '2027-01-04', themes: ['usta', 'sky'] }];
function themeOf(seasonStart) {
  const day = dayKey(seasonStart);
  const plan = THEME_PLAN.filter((p) => p.from <= day).pop();
  if (!plan) return 'sky';
  const weeks = Math.round((Date.parse(day) - Date.parse(plan.from)) / (7 * 86400000)); // both as UTC dates: no DST
  return plan.themes[weeks % plan.themes.length];
}
// a theme's whole ladder, lowest first: { level, name, kind, odd }
const LADDERS = Object.fromEntries(
  Object.entries(RANK_THEMES).map(([theme, ranks]) => [
    theme,
    [...ranks.map(([name, kind], i) => ({ level: RANK_LEVELS[i], name, kind, odd: null })), ...SECRET_RANKS.map(([level, name, kind]) => ({ level, name, kind, odd: kind }))],
  ]),
);
// the XP at which `level` starts
function xpAt(level) {
  let xp = 0;
  for (let n = 1; n < level; n++) xp += need(n);
  return xp;
}
function levelOf(xp, theme = 'sky') {
  let level = 1;
  let rest = Math.max(0, Math.floor(xp));
  while (rest >= need(level)) {
    rest -= need(level);
    level++;
  }
  const ladder = LADDERS[theme];
  const next = ladder.find((r) => r.level > level);
  return { level, into: rest, need: need(level), rank: ladder.findLast((r) => r.level <= level).name, nextRank: next ? { level: next.level, name: next.name } : null };
}

// ---- badges ----
// tier: 1 bronze, 2 silver, 3 gold, 4 legendary. `goal` against a counter, or a custom test on the day / week.
const BADGES = [
  { id: 'first-task', name: 'İlk Kıvılcım', desc: 'İlk görevi bitir', icon: 'zap', tier: 1, stat: 'tasks', goal: 1 },
  { id: 'tasks-100', name: 'Yüz Görev', desc: '100 görev bitir', icon: 'check', tier: 2, stat: 'tasks', goal: 100 },
  { id: 'tasks-1000', name: 'Bin Görev', desc: '1000 görev bitir', icon: 'target', tier: 4, stat: 'tasks', goal: 1000 },
  { id: 'first-commit', name: 'İlk İmza', desc: 'İlk commit', icon: 'branch', tier: 1, stat: 'commits', goal: 1 },
  { id: 'commits-100', name: 'Commit Ustası', desc: '100 commit', icon: 'branch', tier: 3, stat: 'commits', goal: 100 },
  { id: 'first-push', name: 'Fırlatma', desc: 'İlk push ya da PR', icon: 'up', tier: 1, stat: 'pushes', goal: 1 },
  { id: 'pushes-25', name: 'Yörünge Trafiği', desc: '25 push ya da PR', icon: 'send', tier: 2, stat: 'pushes', goal: 25 },
  { id: 'replies-10', name: 'Hızlı Parmaklar', desc: '10 soruya bir dakikada cevap ver', icon: 'bell', tier: 2, stat: 'replies', goal: 10 },
  { id: 'streak-3', name: 'Isınma Turu', desc: '3 gün üst üste çalış', icon: 'flame', tier: 1, stat: 'bestStreak', goal: 3 },
  { id: 'streak-7', name: 'Alev Alev', desc: '7 gün üst üste çalış', icon: 'flame', tier: 3, stat: 'bestStreak', goal: 7 },
  { id: 'marathon', name: 'Maraton', desc: 'Bir günde 50 görev', icon: 'history', tier: 3, stat: 'bestDayTasks', goal: 50 },
  { id: 'files-40', name: 'Dosya Fırtınası', desc: 'Bir günde 40 farklı dosya yaz', icon: 'file', tier: 2, stat: 'bestDayFiles', goal: 40 },
  { id: 'multi', name: 'Çok Kollu', desc: 'Bir günde 4 farklı projede görev bitir', icon: 'grid', tier: 2, stat: 'bestDayProjects', goal: 4 },
  { id: 'night-owl', name: 'Gece Kuşu', desc: 'Gece 00:00 ile 05:00 arasında bir görev bitir', icon: 'orbit', tier: 1, stat: 'nightTasks', goal: 1 },
  { id: 'early-bird', name: 'Erkenci', desc: 'Sabah 05:00 ile 07:00 arasında bir görev bitir', icon: 'orbit', tier: 1, stat: 'earlyTasks', goal: 1 },
  { id: 'week-10', name: 'Haftanın Yıldızı', desc: 'Bir sezonda seviye 10', icon: 'target', tier: 3, stat: 'bestWeekLevel', goal: 10 },
  { id: 'week-20', name: 'Galaktik', desc: 'Bir sezonda seviye 20', icon: 'orbit', tier: 4, stat: 'bestWeekLevel', goal: 20 },
];

// ---- daily quests ----
// Three small goals a day, picked from this list by the date (the same three all day, on every computer). A quest
// done gives its XP once, on top of the day's XP (the streak doesn't multiply it). Goals start at 2, so a single
// event never finishes one by itself.
const QUESTS = [
  { id: 'tasks-5', text: '5 görev bitir', stat: 'tasks', goal: 5, xp: 30, icon: 'check' },
  { id: 'tasks-12', text: '12 görev bitir', stat: 'tasks', goal: 12, xp: 60, icon: 'check' },
  { id: 'commits-2', text: '2 commit at', stat: 'commits', goal: 2, xp: 40, icon: 'branch' },
  { id: 'commits-4', text: '4 commit at', stat: 'commits', goal: 4, xp: 70, icon: 'branch' },
  { id: 'pushes-2', text: '2 push ya da PR', stat: 'pushes', goal: 2, xp: 50, icon: 'up' },
  { id: 'files-10', text: '10 farklı dosya yaz', stat: 'files', goal: 10, xp: 30, icon: 'file' },
  { id: 'replies-3', text: '3 soruya bir dakikada cevap ver', stat: 'replies', goal: 3, xp: 35, icon: 'bell' },
  { id: 'projects-2', text: '2 farklı projede görev bitir', stat: 'projects', goal: 2, xp: 40, icon: 'grid' },
];
const hashStr = (str) => {
  let h = 2166136261;
  for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
};
// the day's three quests, each on a different counter
function questsFor(key) {
  let h = hashStr('quest:' + key);
  const pool = QUESTS.slice();
  const out = [];
  while (out.length < 3 && pool.length) {
    const q = pool.splice(h % pool.length, 1)[0];
    h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0;
    if (out.some((o) => o.stat === q.stat)) continue;
    out.push(q);
  }
  return out;
}
const questStat = (d, stat) => (stat === 'projects' ? d.projects.size : d[stat]);

const projectOf = (cwd) => {
  if (!cwd) return '';
  const m = /^(.*?)[\\/]\.claude[\\/]worktrees[\\/]/.exec(cwd);
  return path.basename(m ? m[1] : cwd);
};
// an event's project: a ledger event carries the name, one from a transcript the folder it happened in
const eventProject = (e) => (e.project === undefined ? projectOf(e.cwd) : e.project);

// The whole picture from a list of events (duplicates by id are counted once: a resumed conversation copies records).
function score(allEvents, now = Date.now()) {
  const byId = new Map();
  for (const e of allEvents) if (!byId.has(e.id)) byId.set(e.id, e);
  const events = [...byId.values()].sort((a, b) => a.ts - b.ts);

  // per day: counters and base XP; a file counts once a day, up to FILE_CAP
  const days = new Map(); // dayKey → day
  const dayOf = (ts) => {
    const k = dayKey(ts);
    let d = days.get(k);
    if (!d) days.set(k, (d = { key: k, start: dayStart(ts), base: 0, questXp: 0, tasks: 0, commits: 0, pushes: 0, files: 0, replies: 0, seen: new Set(), projects: new Set(), events: [], quests: questsFor(k).map((q) => ({ ...q, doneAt: null })) }));
    return d;
  };
  const stats = { tasks: 0, commits: 0, pushes: 0, replies: 0, nightTasks: 0, earlyTasks: 0, bestStreak: 0, bestDayTasks: 0, bestDayFiles: 0, bestDayProjects: 0, bestWeekLevel: 0 };
  const earned = new Map(); // badge id → time it was earned
  const check = (ts) => {
    for (const b of BADGES) if (!earned.has(b.id) && stats[b.stat] >= b.goal) earned.set(b.id, ts);
  };
  for (const e of events) {
    const d = dayOf(e.ts);
    let xp = 0;
    if (e.type === 'task') {
      d.tasks++;
      stats.tasks++;
      xp = XP.task;
      const h = new Date(e.ts).getHours();
      if (h < 5) stats.nightTasks++;
      else if (h < 7) stats.earlyTasks++;
      const p = eventProject(e);
      if (p) d.projects.add(p);
      stats.bestDayTasks = Math.max(stats.bestDayTasks, d.tasks);
      stats.bestDayProjects = Math.max(stats.bestDayProjects, d.projects.size);
    } else if (e.type === 'commit') {
      d.commits++;
      stats.commits++;
      xp = XP.commit;
    } else if (e.type === 'push') {
      d.pushes++;
      stats.pushes++;
      xp = XP.push;
    } else if (e.type === 'reply') {
      d.replies++;
      stats.replies++;
      xp = XP.reply;
    } else if (e.type === 'file') {
      if (d.seen.has(e.path) || d.files >= FILE_CAP) continue;
      d.seen.add(e.path);
      d.files++;
      stats.bestDayFiles = Math.max(stats.bestDayFiles, d.files);
      xp = XP.file;
    } else continue;
    d.base += xp;
    d.events.push({ type: e.type, ts: e.ts, xp, project: eventProject(e), file: e.path ? path.basename(e.path) : undefined });
    for (const q of d.quests) {
      if (q.doneAt || questStat(d, q.stat) < q.goal) continue;
      q.doneAt = e.ts;
      d.questXp += q.xp;
      d.events.push({ type: 'quest', ts: e.ts, xp: q.xp, quest: q.text });
    }
    check(e.ts);
  }

  // streaks: a day with at least one finished task is active; each active day before it in a row adds 10%
  const sorted = [...days.values()].sort((a, b) => a.start - b.start);
  let run = 0;
  let prevStart = null;
  for (const d of sorted) {
    const active = d.tasks > 0;
    if (active) run = prevStart !== null && addDays(prevStart, 1) === d.start && run > 0 ? run + 1 : 1;
    else run = 0;
    if (active) prevStart = d.start;
    d.streak = active ? run : 0;
    d.mult = 1 + STREAK_STEP * Math.min(Math.max(0, d.streak - 1), STREAK_MAX);
    d.bonus = Math.round(d.base * (d.mult - 1));
    d.xp = d.base + d.bonus + d.questXp;
    if (d.streak > stats.bestStreak) {
      stats.bestStreak = d.streak;
      check(d.events.length ? d.events[d.events.length - 1].ts : d.start);
    }
  }

  // weeks: XP adds up from Monday; the best level a season reached
  const weeks = new Map(); // week start → xp
  for (const d of sorted) {
    const w = weekStart(d.start);
    const xp = (weeks.get(w) || 0) + d.xp;
    weeks.set(w, xp);
    const lv = levelOf(xp).level;
    if (lv > stats.bestWeekLevel) {
      stats.bestWeekLevel = lv;
      check(d.events.length ? d.events[d.events.length - 1].ts : d.start);
    }
  }

  // the seven days of a season, and what was done in them
  const daysOf = (monday) => Array.from({ length: 7 }, (_, i) => {
    const start = addDays(monday, i);
    const d = days.get(dayKey(start));
    return {
      start,
      xp: d ? d.xp : 0,
      bonus: d ? d.bonus : 0,
      questXp: d ? d.questXp : 0,
      tasks: d ? d.tasks : 0,
      commits: d ? d.commits : 0,
      pushes: d ? d.pushes : 0,
      files: d ? d.files : 0,
      replies: d ? d.replies : 0,
      streak: d ? d.streak : 0,
      future: start > now,
    };
  });
  const countsOf = (week) => Object.fromEntries(['tasks', 'commits', 'pushes', 'files', 'replies'].map((k) => [k, week.reduce((s, d) => s + d[k], 0)]));

  // this season
  const ws = weekStart(now);
  const theme = themeOf(ws);
  const weekDays = daysOf(ws);
  const weekXp = weekDays.reduce((s, d) => s + d.xp, 0);
  const sum = (k) => weekDays.reduce((s, d) => s + d[k], 0);
  const sources = {
    task: sum('tasks') * XP.task,
    commit: sum('commits') * XP.commit,
    push: sum('pushes') * XP.push,
    file: sum('files') * XP.file,
    reply: sum('replies') * XP.reply,
    streak: sum('bonus'),
    quest: sum('questXp'),
  };
  const counts = countsOf(weekDays);

  // the run of active days still alive: it ends today, or yesterday if nothing was finished yet today
  const today = days.get(dayKey(now));
  const yesterday = days.get(dayKey(addDays(dayStart(now), -1)));
  const streak = today && today.streak ? today.streak : yesterday && yesterday.streak ? yesterday.streak : 0;
  const streakToday = !!(today && today.streak);

  // the latest things that earned XP this season, newest first. The page puts a project's events of one clock hour in one
  // row, so the log is only cut between two hours.
  const feed = [];
  const hour = (e) => new Date(e.ts).setMinutes(0, 0, 0);
  const full = (e) => feed.length >= FEED_MIN && hour(e) !== hour(feed[feed.length - 1]);
  for (let i = sorted.length - 1; i >= 0 && sorted[i].start >= ws; i--) {
    const list = sorted[i].events;
    let j = list.length - 1;
    while (j >= 0 && !full(list[j])) feed.push(list[j--]);
    if (j >= 0) break;
  }

  // the finished seasons, newest first. A week without records is left out: that is not the same as a week without work.
  const past = [...weeks]
    .filter(([start, xp]) => start < ws && xp > 0)
    .sort(([a], [b]) => b - a)
    .map(([start, xp]) => {
      const week = daysOf(start);
      const { level } = levelOf(xp);
      const { name, kind } = LADDERS[themeOf(start)].findLast((r) => r.level <= level);
      const best = week.reduce((a, d) => (d.xp > a.xp ? d : a));
      return { start, xp, level, rank: name, kind, counts: countsOf(week), bestDay: best.start, days: week };
    });

  return {
    at: now,
    season: { start: ws, end: addDays(ws, 7), xp: weekXp, theme: THEME_NAMES[theme], ...levelOf(weekXp, theme) },
    days: weekDays,
    sources,
    counts,
    streak: { days: streak, today: streakToday, best: stats.bestStreak, mult: 1 + STREAK_STEP * Math.min(Math.max(0, streak - 1), STREAK_MAX) },
    feed,
    past,
    lifetime: { xp: sorted.reduce((s, d) => s + d.xp, 0), tasks: stats.tasks, commits: stats.commits, pushes: stats.pushes, bestWeekLevel: stats.bestWeekLevel },
    badges: BADGES.map((b) => ({
      id: b.id,
      name: b.name,
      desc: b.desc,
      icon: b.icon,
      tier: b.tier,
      goal: b.goal,
      have: Math.min(stats[b.stat], b.goal),
      earnedAt: earned.get(b.id) || null,
    })),
    // the rules, for the page to explain (quest: the least and the most a daily quest gives)
    xpTable: { ...XP, fileCap: FILE_CAP, streakStep: STREAK_STEP, streakMax: STREAK_STEP * STREAK_MAX, quest: [Math.min(...QUESTS.map((q) => q.xp)), Math.max(...QUESTS.map((q) => q.xp))] },
    ranks: LADDERS[theme].map((r) => ({ ...r, xp: xpAt(r.level) })), // the ladder on the Sezon tab, lowest first
    // today's quests with their progress
    quests: (() => {
      const d = days.get(dayKey(now));
      return (d ? d.quests : questsFor(dayKey(now)).map((q) => ({ ...q, doneAt: null }))).map((q) => ({
        id: q.id,
        text: q.text,
        icon: q.icon,
        goal: q.goal,
        xp: q.xp,
        have: d ? Math.min(questStat(d, q.stat), q.goal) : 0,
        doneAt: q.doneAt,
      }));
    })(),
    questsEnd: addDays(dayStart(now), 1),
  };
}

// Keeps an XpFile per transcript and rescans only what changed. With a ledger (src/xpledger.js) the events are written
// down there too, and those whose transcript is gone still count; without one nothing is written.
class XpTracker {
  constructor(projDir, ledger = null) {
    this.dir = projDir;
    this.ledger = ledger;
    this.dirty = false; // events came in that the last picture doesn't have; stays set when a scan or score() throws
    this.files = new Map(); // path → XpFile
    this.last = null;
    this.lastKey = '';
  }

  list() {
    const out = [];
    const walk = (dir, depth) => {
      let ents = [];
      try {
        ents = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of ents) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (depth < 2 && e.name !== 'memory' && e.name !== 'subagents') walk(p, depth + 1);
        } else if (e.name.endsWith('.jsonl')) out.push(p);
      }
    };
    walk(this.dir, 0);
    return out;
  }

  // every event known: the ledger's, and those of the transcripts it doesn't have
  events() {
    const live = [...this.files.values()].flatMap((x) => x.events);
    if (!this.ledger) return live;
    this.ledger.add(live.filter((e) => !this.ledger.has(e.id)).map(({ cwd, ...e }) => ({ ...e, project: projectOf(cwd) })));
    return [...this.ledger.events(), ...live.filter((e) => !this.ledger.has(e.id))];
  }

  // Returns { data, changed, restored }: `changed` when the XP picture differs from the previous call, `restored` when
  // that is (also) because old events were read late from the ledger: nothing in it is news then.
  compute(now = Date.now()) {
    const seen = new Set();
    let restored = false;
    for (const f of this.list()) {
      seen.add(f);
      let x = this.files.get(f);
      if (!x) this.files.set(f, (x = new XpFile(f)));
      // most appended lines earn nothing: only events (or a file that began again) are worth working it all out again
      const { events } = x;
      const had = events.length;
      try {
        x.update();
      } finally {
        if (x.events !== events || events.length !== had) this.dirty = true;
      }
    }
    for (const f of this.files.keys()) if (!seen.has(f)) this.files.delete(f);
    // what the ledger couldn't read or write earlier is tried again, also when no transcript grew
    if (this.ledger) {
      if (this.ledger.load()) {
        this.dirty = true;
        restored = !!this.last;
      }
      this.ledger.flush();
    }
    const dayNow = dayKey(now);
    if (!this.dirty && this.last && this.lastDay === dayNow) return { data: this.last, changed: false, restored: false };
    const data = score(this.events(), now);
    this.dirty = false;
    const key = JSON.stringify([data.season.xp, data.lifetime.xp, data.feed.length && data.feed[0].ts, data.badges.map((b) => b.earnedAt), data.streak.days, dayNow]);
    const changed = key !== this.lastKey;
    this.last = data;
    this.lastKey = key;
    this.lastDay = dayNow;
    return { data, changed, restored };
  }
}

module.exports = { XpFile, XpTracker, score, levelOf, need, shellKinds, weekStart, themeOf, LADDERS, BADGES, XP, FILE_CAP, QUESTS, questsFor };
