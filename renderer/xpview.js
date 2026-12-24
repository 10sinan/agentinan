// The Sezon tab's decisions that need no page: which rank a level is in, how big the body is drawn, how a time is
// labelled, which feed events are new, and what to celebrate (once) when a new XP picture arrives.
// Loaded by the page (window.xpView, used by renderer/xp.js) and by the tests.
(function (root) {
  // ranks: [{ level, name }], lowest first. The index of the highest rank `level` has reached (0 below the first).
  function rankIndex(level, ranks) {
    let i = 0;
    ranks.forEach((x, k) => level >= x.level && (i = k));
    return i;
  }

  // The page's accent colours for each rank, lowest first (renderer/themes.js tint()). Kept away from the status
  // colours (busy orange, waiting red, idle blue), which stay the theme's.
  const RANK_TINTS = [
    { accent: '#9fb0cf', accent2: '#c3cde0' }, // Toz Bulutu: dusty blue-grey
    { accent: '#d99a6c', accent2: '#e8bd9a' }, // Asteroit: copper
    { accent: '#d5dbe8', accent2: '#aebbd6' }, // Ay: silver
    { accent: '#7fd069', accent2: '#b5e38f' }, // Gezegen: green
    { accent: '#f2d14e', accent2: '#ffe79a' }, // Yıldız: gold
    { accent: '#ff8fd6', accent2: '#ffb8e6' }, // Süpernova: pink
    { accent: '#b184ff', accent2: '#d3b5ff' }, // Galaksi: violet
    { accent: '#4ff0cf', accent2: '#c79bff' }, // Kara Delik: turquoise and violet
    { accent: '#7f8bff', accent2: '#8ff0ff' }, // Solucan Deliği: indigo and ice
    { accent: '#c8f760', accent2: '#ff7ad9' }, // Paralel Evren: lime and its opposite
    { accent: '#f0dcc0', accent2: '#b9a6ff' }, // Zaman Kırılması: old paper
    { accent: '#f25cff', accent2: '#8dffb0' }, // Bilinmeyen: magenta and a sick green
  ];
  const rankTint = (level, ranks) => RANK_TINTS[Math.min(rankIndex(level, ranks), RANK_TINTS.length - 1)];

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
  // picture of this run (`prev`). Returns { seen, toast, levelUp, badges }: the updated record, whether to say a new
  // season began, the level-up to show ({ from, to }) and the badges to announce. A level or badge is celebrated once.
  // seen.best is the highest level of any season, kept because Claude Code deletes old transcripts.
  function celebrate(seen, x, prev) {
    const best = Math.max(Number.isFinite(seen && seen.best) ? seen.best : 0, x.season.level, (x.lifetime && x.lifetime.bestWeekLevel) || 0);
    if (!seen || typeof seen !== 'object' || Array.isArray(seen)) {
      // first run: what was earned before counts as already announced (the badge wall still marks it new)
      return {
        seen: { season: x.season.start, level: x.season.level, best, announced: x.badges.filter((b) => b.earnedAt).map((b) => b.id), badges: [] },
        toast: false,
        levelUp: null,
        badges: [],
      };
    }
    let toast = false;
    let levelUp = null;
    seen.best = best;
    if (seen.season !== x.season.start) {
      toast = !!prev;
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
    return { seen, toast, levelUp, badges };
  }

  const api = { rankIndex, rankTint, rankName, ladder, bodyRadius, seasonLeft, when, evKey, newEvents, celebrate, DAYS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.xpView = api;
})(typeof window !== 'undefined' ? window : globalThis);
