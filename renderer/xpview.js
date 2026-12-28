// The Sezon tab's decisions that need no page: which rank a level is in, how big the body is drawn, how a time is
// labelled, how the feed is grouped, which feed events are new, which badges are next, and what to celebrate (once) when a new XP picture arrives.
// Loaded by the page (window.xpView, used by renderer/xp.js) and by the tests.
(function (root) {
  // ranks: [{ level, name }], lowest first. The index of the highest rank `level` has reached (0 below the first).
  function rankIndex(level, ranks) {
    let i = 0;
    ranks.forEach((x, k) => level >= x.level && (i = k));
    return i;
  }

  // The page's accent colours for each kind of rank (src/xp.js), lowest first (renderer/themes.js tint()). Kept away
  // from the status colours (busy orange, waiting red, idle blue), which stay the theme's.
  const TINTS = {
    dust: { accent: '#9fb0cf', accent2: '#c3cde0' }, // dusty blue-grey
    asteroid: { accent: '#d99a6c', accent2: '#e8bd9a' }, // copper
    moon: { accent: '#d5dbe8', accent2: '#aebbd6' }, // silver
    planet: { accent: '#7fd069', accent2: '#b5e38f' }, // green
    star: { accent: '#f2d14e', accent2: '#ffe79a' }, // gold
    supernova: { accent: '#ff8fd6', accent2: '#ffb8e6' }, // pink
    galaxy: { accent: '#b184ff', accent2: '#d3b5ff' }, // violet
    blackhole: { accent: '#4ff0cf', accent2: '#c79bff' }, // turquoise and violet
    wormhole: { accent: '#7f8bff', accent2: '#8ff0ff' }, // indigo and ice
    twin: { accent: '#c8f760', accent2: '#ff7ad9' }, // lime and its opposite
    rewind: { accent: '#f0dcc0', accent2: '#b9a6ff' }, // old paper
    eye: { accent: '#f25cff', accent2: '#8dffb0' }, // magenta and a sick green
    // the master builder's: matte stone and glaze
    usta1: { accent: '#b7ab94', accent2: '#d3cab8' }, // Çırak: raw stone
    usta2: { accent: '#cbb48a', accent2: '#e0d0b0' }, // Kalfa: sand
    usta3: { accent: '#cf9f66', accent2: '#e3c39b' }, // Taşçı: ochre
    usta4: { accent: '#c4805a', accent2: '#dcab8e' }, // Nakkaş: brick
    usta5: { accent: '#4fa7a0', accent2: '#8fcac4' }, // Çinici: turquoise glaze
    usta6: { accent: '#6f9f86', accent2: '#a3c4b2' }, // Usta: green glaze
    usta7: { accent: '#6b8fbd', accent2: '#a2b9d8' }, // Mimar: blue glaze
    usta8: { accent: '#d8b45c', accent2: '#ead39b' }, // Mimarbaşı: gilding
  };
  const KINDS = Object.keys(TINTS).slice(0, 12); // of a ladder without kinds: the sky's, in order
  const kindOf = (level, ranks) => {
    const i = rankIndex(level, ranks);
    return ranks[i].kind || KINDS[i];
  };
  const rankTint = (level, ranks) => TINTS[kindOf(level, ranks)];

  // The strange ranks (src/xp.js: odd) keep their name and colour to themselves until they were reached once.
  const SECRET = { name: '???', accent: '#7c8296' };
  const isSecret = (r, best) => !!r.odd && r.level > best;
  const rankName = (r, best) => (isSecret(r, best) ? SECRET.name : r.name);

  // The list of ranks on the Sezon tab: each with its colour and whether it is passed ('done'), the current one ('now')
  // or still to come ('next'). best: the highest level of any season.
  function ladder(level, ranks, best = level) {
    const at = rankIndex(level, ranks);
    return ranks.map((r, i) => ({ ...r, name: rankName(r, best), accent: isSecret(r, best) ? SECRET.accent : rankTint(r.level, ranks).accent, state: i < at ? 'done' : i === at ? 'now' : 'next' }));
  }

  // the body's radius: bigger with every rank and, a little, with every level inside it. The growth inside a rank
  // stays under the 5 px a new rank adds, so a level-up never makes the body smaller. At 70 px its picture is full.
  function bodyRadius(level, ranks) {
    const i = rankIndex(level, ranks);
    const inRank = level - ranks[i].level;
    const span = (ranks[i + 1] ? ranks[i + 1].level : ranks[i].level + 5) - ranks[i].level;
    return Math.min(70, 30 + i * 5 + Math.min(1, inRank / Math.max(1, span)) * 5);
  }

  // what is left of the season: "3 gün", or the hours on its last day
  function seasonLeft(end, now = Date.now()) {
    const left = Math.max(0, end - now);
    const d = Math.floor(left / 86400000);
    return d ? `${d} gün` : `${Math.floor(left / 3600000)} saat`;
  }

  const DAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
  // a feed row's time: the clock today, "dün" yesterday, the weekday before that
  function when(ts, now = Date.now()) {
    const d = new Date(ts);
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const hm = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    if (ts >= today.getTime()) return hm;
    if (ts >= today.getTime() - 86400000) return `dün`;
    return DAYS[(d.getDay() + 6) % 7];
  }

  const evKey = (e) => `${e.type}:${e.ts}:${e.file || ''}`;

  // The feed events that are in `x` and weren't in `prev`, when the season's XP grew: { events, total }, else null.
  function newEvents(prev, x) {
    if (!(prev && prev.season.start === x.season.start && x.season.xp > prev.season.xp)) return null;
    const old = new Set(prev.feed.map(evKey));
    return { events: x.feed.filter((e) => !old.has(evKey(e))), total: x.season.xp - prev.season.xp };
  }

  // What a new XP picture `x` brings, given what was already shown (`seen`, kept in localStorage) and the previous
  // picture of this run (`prev`). Returns { seen, closing, levelUp, badges }: the updated record, the finished season
  // whose closing card is due (or null), the level-up to show ({ from, to }) and the badges to
  // announce. A level or badge is celebrated once.
  // seen.open is the first season whose end the person hasn't acknowledged (closeSeason()): the card is due as long as a
  // season with XP from then on is over, whether the app was open on Monday or not.
  // seen.best is the highest level of any season, kept because Claude Code deletes old transcripts.
  function celebrate(seen, x, prev) {
    const best = Math.max(Number.isFinite(seen && seen.best) ? seen.best : 0, x.season.level, (x.lifetime && x.lifetime.bestWeekLevel) || 0);
    if (!seen || typeof seen !== 'object' || Array.isArray(seen)) {
      // first run: what was earned before counts as already announced (the badge wall still marks it new)
      return {
        seen: { season: x.season.start, level: x.season.level, best, announced: x.badges.filter((b) => b.earnedAt).map((b) => b.id), badges: [], open: x.season.start },
        closing: null,
        levelUp: null,
        badges: [],
      };
    }
    let levelUp = null;
    seen.best = best;
    // a record without it (an older version, or a damaged one) goes by the season it last showed
    if (!Number.isFinite(seen.open)) seen.open = Number.isFinite(seen.season) ? seen.season : x.season.start;
    seen.open = Math.min(seen.open, x.season.start); // the clock was ahead
    // newest first; three days of room, because the same Monday begins some hours earlier further east
    const closing = (x.past || []).find((p) => p.start > seen.open - 3 * 86400000) || null;
    if (seen.season !== x.season.start) {
      seen.season = x.season.start;
      seen.level = x.season.level;
    } else if (x.season.level > seen.level) {
      const from = { level: seen.level, frac: prev && prev.season.level === seen.level && prev.season.need ? prev.season.into / prev.season.need : 0.7 };
      seen.level = x.season.level;
      levelUp = { from, to: { level: x.season.level, rank: x.season.rank, frac: x.season.need ? x.season.into / x.season.need : 0 } };
    }
    // the record comes from localStorage: only a list of ids counts
    const announced = new Set(Array.isArray(seen.announced) ? seen.announced.filter((id) => typeof id === 'string') : []);
    const badges = [];
    for (const b of x.badges) {
      if (!b.earnedAt || announced.has(b.id)) continue;
      announced.add(b.id);
      badges.push(b);
    }
    seen.announced = [...announced];
    return { seen, closing, levelUp, badges };
  }
  // the person has read the closing card
  function closeSeason(seen, x) {
    seen.open = x.season.start;
  }

  // The days of a season that began on Monday `start`: "21–27 Aralık", "28 Aralık – 3 Ocak".
  function weekSpan(start, month = 'long') {
    const a = new Date(start);
    const b = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 6);
    const text = (d) => d.toLocaleDateString('tr-TR', { day: 'numeric', month });
    return a.getMonth() === b.getMonth() ? `${a.getDate()}–${text(b)}` : `${text(a)} – ${text(b)}`;
  }

  // ---- the feed, one row per project and clock hour ----
  // By the clock, not by the gap between two events: several sessions take turns in the feed, and a row must not change
  // what it holds when a new event comes in. A daily quest belongs to no project and keeps its own row.
  function groupKey(e) {
    if (e.type === 'quest') return `quest:${e.ts}:${e.quest || ''}`;
    return `hour:${new Date(e.ts).setMinutes(0, 0, 0)}:${e.project || ''}`;
  }
  // feed: newest first. Rows: { key, ts (of the newest event), type (of the newest), project, quest, xp, counts, files, events }
  function groupFeed(feed) {
    const rows = new Map();
    for (const e of feed) {
      const key = groupKey(e);
      let r = rows.get(key);
      if (!r) rows.set(key, (r = { key, ts: e.ts, type: e.type, project: e.project, quest: e.quest, xp: 0, counts: {}, files: [], events: [] }));
      r.xp += e.xp;
      r.counts[e.type] = (r.counts[e.type] || 0) + 1;
      if (e.file && !r.files.includes(e.file)) r.files.push(e.file);
      r.events.push(e);
    }
    return [...rows.values()];
  }
  const KIND = { task: 'görev', commit: 'commit', push: 'push/PR', file: 'dosya', reply: 'hızlı cevap', quest: 'günlük görev' };
  const groupText = (counts) =>
    Object.keys(KIND)
      .filter((k) => counts[k])
      .map((k) => `${counts[k]} ${KIND[k]}`)
      .join(', ');

  // the badges not earned yet that are closest to their goal
  const nextBadges = (badges, n = 2) =>
    badges
      .filter((b) => !b.earnedAt)
      .sort((a, b) => b.have / b.goal - a.have / a.goal)
      .slice(0, n);

  // Where a card of `size` goes: centred under `anchor` (a DOMRect), above it when there is no room below, inside `win`.
  function cardPlace(anchor, size, win, gap = 8) {
    const left = Math.max(gap, Math.min(win.width - size.width - gap, (anchor.left + anchor.right) / 2 - size.width / 2));
    const below = anchor.bottom + gap;
    const top = below + size.height + gap <= win.height ? below : Math.max(gap, anchor.top - gap - size.height);
    return { left: Math.round(left), top: Math.round(top) };
  }

  const api = { rankIndex, KINDS, kindOf, rankTint, rankName, ladder, bodyRadius, seasonLeft, when, evKey, newEvents, celebrate, closeSeason, weekSpan, groupKey, groupFeed, groupText, nextBadges, cardPlace, KIND, DAYS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.xpView = api;
})(typeof window !== 'undefined' ? window : globalThis);
