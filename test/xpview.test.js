const test = require('node:test');
const assert = require('node:assert');
const V = require('../renderer/xpview.js');

const RANKS = [1, 3, 5, 8, 12, 16, 20, 25].map((level, i) => ({ level, name: `r${i}` }));

test('rankIndex: each rank starts at its own level, below the first is rank 0', () => {
  assert.strictEqual(V.rankIndex(0, RANKS), 0);
  assert.strictEqual(V.rankIndex(1, RANKS), 0);
  assert.strictEqual(V.rankIndex(2, RANKS), 0);
  assert.strictEqual(V.rankIndex(3, RANKS), 1, 'exactly on the threshold');
  assert.strictEqual(V.rankIndex(7, RANKS), 2);
  assert.strictEqual(V.rankIndex(8, RANKS), 3);
  assert.strictEqual(V.rankIndex(25, RANKS), 7);
  assert.strictEqual(V.rankIndex(999, RANKS), 7, 'past the top stays at the top');
});

test('bodyRadius: +5 per rank, and a little more inside a rank', () => {
  assert.strictEqual(V.bodyRadius(1, RANKS), 30);
  assert.strictEqual(V.bodyRadius(3, RANKS), 35, 'next rank: +5, progress starts again');
  assert.ok(V.bodyRadius(2, RANKS) > V.bodyRadius(1, RANKS));
  assert.strictEqual(V.bodyRadius(100, RANKS), V.bodyRadius(1000, RANKS), 'the top rank stops growing');
});

test('ladder: the ranks passed, the one you are in, and the ones to come', () => {
  const states = (level) => V.ladder(level, RANKS).map((r) => r.state).join(' ');
  assert.strictEqual(states(1), 'now next next next next next next next');
  assert.strictEqual(states(9), 'done done done now next next next next');
  assert.strictEqual(states(12), 'done done done done now next next next', 'exactly on the threshold');
  assert.strictEqual(states(99), 'done done done done done done done now');
  const [first] = V.ladder(1, RANKS);
  assert.deepStrictEqual([first.name, first.level, first.accent], ['r0', 1, V.rankTint(1, RANKS).accent]);
});

test('celebrate: remembers the highest level ever, also when its transcripts are gone', () => {
  const x = (level, best) => ({ ...xpOf({ level }), lifetime: { bestWeekLevel: best } });
  let { seen } = V.celebrate(null, x(3, 27), null);
  assert.strictEqual(seen.best, 27);
  ({ seen } = V.celebrate(seen, x(4, 0), null));
  assert.strictEqual(seen.best, 27, 'kept');
  ({ seen } = V.celebrate(seen, x(30, 0), null));
  assert.strictEqual(seen.best, 30);
  assert.strictEqual(V.celebrate({ season: 100, level: 1, best: 'x' }, x(2, 0), null).seen.best, 2, 'a broken record counts as nothing');
});

test('ladder and rankName: a strange rank is a secret until it was reached once, in any season', () => {
  const ranks = [{ level: 1, name: 'A' }, { level: 5, name: 'B', odd: 'x' }, { level: 9, name: 'C', odd: 'y' }];
  const names = (level, best) => V.ladder(level, ranks, best).map((r) => r.name).join(' ');
  assert.strictEqual(names(1), 'A ??? ???');
  assert.strictEqual(names(5), 'A B ???');
  assert.strictEqual(names(1, 5), 'A B ???', 'reached in an earlier season');
  assert.notStrictEqual(V.ladder(1, ranks)[1].accent, V.rankTint(5, ranks).accent, 'its colour is a secret too');
  assert.strictEqual(V.rankName(ranks[2], 8), '???');
  assert.strictEqual(V.rankName(ranks[2], 9), 'C');
});

test('rankTint: every rank of every theme has its own colours, also next to the other themes', () => {
  const ladders = Object.values(require('../src/xp').LADDERS);
  const all = ladders.flatMap((ranks, i) => (i ? ranks.slice(0, 8) : ranks).map((r) => V.rankTint(r.level, ranks)));
  assert.strictEqual(new Set(all.map((t) => t.accent)).size, all.length);
  for (const t of all) assert.ok(/^#[0-9a-f]{6}$/.test(t.accent) && /^#[0-9a-f]{6}$/.test(t.accent2));
  assert.deepStrictEqual(ladders[0].map((r) => r.kind), V.KINDS, 'the kinds the page assumes for ranks without one');
});

test('the usta portal: every stage fits its picture, with the ring around it, tall and short', () => {
  const U = require('../renderer/usta.js');
  const ranks = require('../src/xp').LADDERS.usta;
  let last = 0;
  for (let level = 1; level < 27; level++) {
    const stage = Number(V.kindOf(level, ranks).slice(4));
    assert.strictEqual(stage, V.rankIndex(level, ranks) + 1);
    for (const h of [220, 170]) {
      const p = U.place(stage, V.bodyRadius(level, ranks), 280, h);
      const size = U.fit(stage, p.r);
      assert.ok(p.y + size.h / 2 - size.h * 1.04 >= 1 && p.ring.y + p.ring.ry <= h - 3, `level ${level} in ${h} px, grown by an XP pulse: ${p.y + size.h / 2 - size.h * 1.04} to ${p.ring.y + p.ring.ry}`);
      assert.ok(size.w < p.ring.rx * 2, `level ${level}: narrower than its ring`);
      if (h === 220) {
        // the last level fills the picture already: it stays as tall
        assert.ok(level < 26 ? size.h > last : size.h >= last - 1e-9, `level ${level} is taller than the one before`);
        last = size.h;
      }
    }
  }
});

test('rankTint: every rank of the game has its own colours; the body stops growing before it leaves its picture', () => {
  const ranks = require('../src/xp').score([], Date.now()).ranks;
  assert.strictEqual(new Set(ranks.map((r) => V.rankTint(r.level, ranks).accent)).size, ranks.length);
  let last = 0;
  for (let l = 1; l < 60; l++) {
    const r = V.bodyRadius(l, ranks);
    assert.ok(r >= last && r <= 70, `level ${l}: ${r}`);
    last = r;
  }
});

test('rankTint: one colour pair per rank, the same inside a rank', () => {
  const tints = RANKS.map((x) => V.rankTint(x.level, RANKS));
  assert.strictEqual(new Set(tints.map((t) => t.accent)).size, RANKS.length);
  for (const t of tints) assert.ok(/^#[0-9a-f]{6}$/.test(t.accent) && /^#[0-9a-f]{6}$/.test(t.accent2));
  assert.strictEqual(V.rankTint(11, RANKS), V.rankTint(8, RANKS));
  assert.strictEqual(V.rankTint(99, RANKS), V.rankTint(25, RANKS));
});

test('bodyRadius never shrinks on a level-up, also when it reaches a new rank', () => {
  for (let l = 2; l <= 40; l++) assert.ok(V.bodyRadius(l, RANKS) > V.bodyRadius(l - 1, RANKS) || l > 30, `level ${l} is bigger than ${l - 1}`);
  assert.ok(V.bodyRadius(8, RANKS) > V.bodyRadius(7, RANKS), 'Gezegen is bigger than the last Ay level');
});

test('seasonLeft: days, then hours on the last day, never negative', () => {
  const H = 3600000;
  assert.strictEqual(V.seasonLeft(1000 + 3 * 24 * H + 5 * H, 1000), '3 gün');
  assert.strictEqual(V.seasonLeft(1000 + 24 * H, 1000), '1 gün');
  assert.strictEqual(V.seasonLeft(1000 + 24 * H - 1, 1000), '23 saat');
  assert.strictEqual(V.seasonLeft(1000 + H - 1, 1000), '0 saat');
  assert.strictEqual(V.seasonLeft(0, 1000), '0 saat', 'a season that already ended');
});

test('when: the clock today, "dün" yesterday, the weekday before that', () => {
  const now = new Date(2026, 11, 9, 15, 30).getTime(); // a Wednesday
  const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
  assert.match(V.when(at(9, 0, 0), now), /^00[:.]00$/, 'midnight today is today');
  assert.match(V.when(at(9, 14, 5), now), /^14[:.]05$/);
  assert.strictEqual(V.when(at(8, 23, 59), now), 'dün');
  assert.strictEqual(V.when(at(8, 0, 0), now), 'dün', 'midnight yesterday is yesterday');
  assert.strictEqual(V.when(at(7, 23, 59), now), 'Pzt');
  assert.strictEqual(V.when(at(6, 12), now), 'Paz', 'Sunday is the last day of the week');
});

const pic = (start, xp, feed, extra = {}) => ({ season: { start, xp, level: 1, into: 0, need: 60, rank: 'r0', ...extra }, feed, badges: [] });
const ev = (type, ts, file) => ({ type, ts, file, xp: 10 });

test('newEvents: only what was not in the last picture, and only when XP grew in the same season', () => {
  const a = pic(100, 20, [ev('task', 2), ev('task', 1)]);
  const b = pic(100, 32, [ev('file', 3, 'x.js'), ev('task', 2), ev('task', 1)]);
  assert.deepStrictEqual(V.newEvents(a, b), { events: [ev('file', 3, 'x.js')], total: 12 });
  assert.strictEqual(V.newEvents(null, b), null, 'no comets for the first picture');
  assert.strictEqual(V.newEvents(b, b), null, 'nothing grew');
  assert.strictEqual(V.newEvents(pic(50, 10, []), b), null, 'a new season is not a gain');
  assert.strictEqual(V.newEvents(pic(100, 40, []), b), null, 'XP went down (e.g. a transcript was deleted)');
});

test('evKey tells two files of the same second apart', () => {
  assert.notStrictEqual(V.evKey(ev('file', 3, 'a.js')), V.evKey(ev('file', 3, 'b.js')));
  assert.strictEqual(V.evKey(ev('task', 3)), 'task:3:');
});

const xpOf = ({ start = 100, level = 1, into = 0, need = 60, badges = [] } = {}) => ({ season: { start, xp: 0, level, into, need, rank: `r${level}` }, feed: [], badges });
const badge = (id, earnedAt = null) => ({ id, earnedAt });

test('celebrate: the first run announces nothing, but remembers what was already earned', () => {
  const r = V.celebrate(null, xpOf({ level: 4, badges: [badge('a', 5), badge('b')] }), null);
  assert.deepStrictEqual(r, { seen: { season: 100, level: 4, best: 4, announced: ['a'], badges: [], open: 100 }, closing: null, levelUp: null, badges: [] });
  assert.strictEqual(V.celebrate('junk', xpOf(), null).seen.season, 100, 'a non-object record starts again');
});

test('celebrate: a level-up is shown once, from the progress the last picture had', () => {
  const seen = { season: 100, level: 2, announced: [] };
  const prev = xpOf({ level: 2, into: 45, need: 60 });
  const r = V.celebrate(seen, xpOf({ level: 3, into: 6, need: 60 }), prev);
  assert.deepStrictEqual(r.levelUp, { from: { level: 2, frac: 0.75 }, to: { level: 3, rank: 'r3', frac: 0.1 } });
  assert.strictEqual(r.seen.level, 3);
  assert.strictEqual(V.celebrate(r.seen, xpOf({ level: 3, into: 20 }), null).levelUp, null, 'not again');
  // no previous picture of the same level (first picture of this run): the old bar is drawn at 70 %
  assert.deepStrictEqual(V.celebrate({ season: 100, level: 2 }, xpOf({ level: 5 }), null).levelUp.from, { level: 2, frac: 0.7 });
  // several levels at once: one notice, from the old level
  assert.strictEqual(V.celebrate({ season: 100, level: 2 }, xpOf({ level: 5 }), xpOf({ level: 4 })).levelUp.from.frac, 0.7);
  // need 0 must not divide by zero
  assert.strictEqual(V.celebrate({ season: 100, level: 1 }, xpOf({ level: 2, need: 0 }), null).levelUp.to.frac, 0);
});

test('celebrate: a new season (Monday) is not a level-up', () => {
  const seen = { season: 100, level: 9, announced: [] };
  const r = V.celebrate(seen, xpOf({ start: 200, level: 1 }), xpOf({ level: 9 }));
  assert.strictEqual(r.levelUp, null);
  assert.deepStrictEqual([r.seen.season, r.seen.level], [200, 1]);
  assert.strictEqual(V.celebrate({ season: 100, level: 1 }, xpOf({ start: 200, level: 4 }), null).levelUp, null, 'levels of a new season are not celebrated');
});

test('celebrate: each earned badge is announced once, unearned ones never', () => {
  const seen = { season: 100, level: 1, announced: ['a'] };
  const x = xpOf({ badges: [badge('a', 1), badge('b', 2), badge('c')] });
  const r = V.celebrate(seen, x, null);
  assert.deepStrictEqual(r.badges.map((b) => b.id), ['b']);
  assert.deepStrictEqual(r.seen.announced, ['a', 'b']);
  assert.deepStrictEqual(V.celebrate(r.seen, x, null).badges, []);
  assert.deepStrictEqual(V.celebrate({ season: 100, level: 1 }, x, null).badges.map((b) => b.id), ['a', 'b'], 'no list yet: all earned ones');
});

test('celebrate: a damaged record from localStorage does not stop the tab', () => {
  const x = xpOf({ level: 2, badges: [badge('a', 1)] });
  for (const bad of [[], { season: 100, level: 1, announced: 5 }, { season: 100, level: 1, announced: {} }, { season: 100, level: 1, announced: 'ab' }]) {
    let r;
    assert.doesNotThrow(() => (r = V.celebrate(bad, x, null)), JSON.stringify(bad));
    assert.ok(Array.isArray(r.seen.announced) && r.seen.announced.every((id) => typeof id === 'string'), JSON.stringify(bad));
  }
  // a string is not a list of ids: badge "a" is still announced
  assert.deepStrictEqual(V.celebrate({ season: 100, level: 2, announced: 'ab' }, x, null).badges.map((b) => b.id), ['a']);
});

const logEv = (type, ts, project, xp, more = {}) => ({ type, ts, project, xp, ...more });
const hm = (h, m = 0) => new Date(2026, 11, 28, h, m).getTime();

test('groupFeed: one row per project and clock hour, also when projects take turns; newest first', () => {
  const rows = V.groupFeed([
    logEv('file', hm(21, 5), 'web', 2, { file: 'a.js' }),
    logEv('task', hm(20, 50), 'api', 10),
    logEv('commit', hm(20, 40), 'web', 25),
    logEv('task', hm(20, 30), 'api', 10),
    logEv('task', hm(20, 0), 'web', 10),
    logEv('task', hm(19, 59), 'web', 10),
  ]);
  assert.deepStrictEqual(
    rows.map((r) => [r.project, r.ts, r.xp, r.counts]),
    [
      ['web', hm(21, 5), 2, { file: 1 }],
      ['api', hm(20, 50), 20, { task: 2 }],
      ['web', hm(20, 40), 35, { commit: 1, task: 1 }],
      ['web', hm(19, 59), 10, { task: 1 }],
    ],
  );
  assert.strictEqual(new Set(rows.map((r) => r.key)).size, rows.length);
});

test('groupFeed: a daily quest keeps its own row; no event is lost', () => {
  const feed = [logEv('quest', hm(20, 50), undefined, 30, { quest: '5 görev bitir' }), logEv('task', hm(20, 50), 'api', 10), logEv('quest', hm(20, 20), undefined, 40, { quest: '2 commit at' }), logEv('task', hm(20, 10), '', 10)];
  const rows = V.groupFeed(feed);
  assert.deepStrictEqual(rows.map((r) => r.quest), ['5 görev bitir', undefined, '2 commit at', undefined]);
  assert.strictEqual(rows.reduce((s, r) => s + r.xp, 0), 90);
  // the row of an event can be found again from the event alone (a comet starts there)
  for (const e of feed) assert.ok(rows.some((r) => r.key === V.groupKey(e)));
  assert.deepStrictEqual(V.groupFeed([]), []);
});

test('groupKey: two quests done by the same event are two rows', () => {
  const two = [logEv('quest', hm(9), undefined, 30, { quest: 'a' }), logEv('quest', hm(9), undefined, 40, { quest: 'b' })];
  assert.deepStrictEqual(V.groupFeed(two).map((r) => r.quest), ['a', 'b']);
});

test('groupText: what a row holds, in a fixed order', () => {
  assert.strictEqual(V.groupText({ file: 4, commit: 1, task: 2 }), '2 görev, 1 commit, 4 dosya');
  assert.strictEqual(V.groupText({ reply: 1, push: 3 }), '3 push/PR, 1 hızlı cevap');
});

test('nextBadges: the unearned ones closest to their goal; earned ones never', () => {
  const b = (id, have, goal, earnedAt = null) => ({ id, have, goal, earnedAt });
  const all = [b('done', 5, 5, 1), b('low', 1, 10), b('zero', 0, 1), b('high', 9, 10), b('mid', 50, 100)];
  assert.deepStrictEqual(V.nextBadges(all).map((x) => x.id), ['high', 'mid']);
  assert.deepStrictEqual(V.nextBadges(all, 9).map((x) => x.id), ['high', 'mid', 'low', 'zero']);
  assert.deepStrictEqual(V.nextBadges([b('done', 5, 5, 1)]), []);
  assert.strictEqual(all[0].id, 'done', 'the list itself keeps its order');
});

test('cardPlace: under its anchor, above it without room below, never out of the window', () => {
  const win = { width: 1000, height: 600 };
  const size = { width: 240, height: 100 };
  assert.deepStrictEqual(V.cardPlace({ left: 400, top: 100, right: 440, bottom: 140 }, size, win), { left: 300, top: 148 });
  assert.deepStrictEqual(V.cardPlace({ left: 400, top: 540, right: 440, bottom: 580 }, size, win), { left: 300, top: 432 });
  assert.strictEqual(V.cardPlace({ left: 0, top: 100, right: 40, bottom: 140 }, size, win).left, 8);
  assert.strictEqual(V.cardPlace({ left: 960, top: 100, right: 1000, bottom: 140 }, size, win).left, 752);
  assert.strictEqual(V.cardPlace({ left: 400, top: 60, right: 440, bottom: 90 }, size, { width: 1000, height: 150 }).top, 8, 'no room either way');
});

// a picture of the season that began on day `start`, with these finished seasons (newest first)
const DAY = 86400000;
const after = (start, ...past) => ({ ...xpOf({ start: start * DAY }), past: past.map((s) => ({ start: s * DAY, xp: 10 })) });
const reload = (seen) => JSON.parse(JSON.stringify(seen)); // what localStorage gives back
const closingOf = (seen, x, prev = null) => (V.celebrate(seen, x, prev).closing?.start ?? NaN) / DAY || null;

test('closing card: a season that ended is shown until it is acknowledged, also after a restart', () => {
  let { seen, closing } = V.celebrate(null, after(100, 50), null);
  assert.strictEqual(closing, null, 'first run: seasons from before are not news');
  assert.strictEqual(closingOf(seen, after(100, 50)), null, 'nothing ended yet');
  ({ seen, closing } = V.celebrate(reload(seen), after(200, 100, 50), null)); // the app was closed on Monday
  assert.strictEqual(closing.start, 100 * DAY);
  assert.strictEqual(closingOf(reload(seen), after(200, 100, 50), after(200, 100, 50)), 100, 'the next picture');
  assert.strictEqual(closingOf(reload(seen), after(300, 200, 100, 50)), 200, 'a week later still open: the newest one');
  V.closeSeason(seen, after(200, 100, 50));
  assert.strictEqual(closingOf(reload(seen), after(200, 100, 50)), null, 'acknowledged');
  assert.strictEqual(closingOf(reload(seen), after(300, 200, 100, 50)), 200, 'the next one is news again');
});

test('closing card: a season without XP has none; one whose records are read late still gets it', () => {
  const { seen } = V.celebrate({ season: 100 * DAY, level: 3, open: 100 * DAY }, after(200, 50), null);
  assert.strictEqual(closingOf(reload(seen), after(200, 50)), null);
  assert.strictEqual(closingOf(reload(seen), after(200, 100, 50)), 100);
});

test('closing card: a record from before the card, or a broken one', () => {
  assert.strictEqual(closingOf({ season: 100 * DAY, level: 3 }, after(200, 100, 50)), 100, 'an older version left it: the season it last showed');
  for (const open of ['x', null, NaN, {}]) assert.strictEqual(closingOf({ season: 100 * DAY, level: 3, open }, after(200, 100, 50)), 100, String(open));
  assert.strictEqual(closingOf({ season: 'x', level: 3 }, after(200, 100, 50)), null, 'nothing to go by: as on the first run');
  assert.strictEqual(closingOf({ season: 100 * DAY, level: 3 }, xpOf({ start: 200 * DAY })), null, 'a picture without past seasons');
});

test('closing card: the same Monday begins earlier further east; a clock that was ahead does not hold the card back', () => {
  const east = 6 / 24;
  assert.strictEqual(closingOf({ season: 100 * DAY, level: 1, open: 100 * DAY }, after(107 - east, 100 - east, 93 - east)), 100 - east, 'moved east in between');
  assert.strictEqual(closingOf({ season: 100 * DAY, level: 1, open: 100 * DAY }, after(100 - east, 93 - east)), null, 'moved east, the same season');
  const { seen } = V.celebrate({ season: 900 * DAY, level: 1, open: 900 * DAY }, after(100, 93), null);
  assert.strictEqual(closingOf(reload(seen), after(107, 100, 93)), 100);
});

test('weekSpan: Monday to Sunday by the calendar, the month once if both days are in it', () => {
  const at = (y, m, d) => new Date(y, m - 1, d).getTime();
  assert.strictEqual(V.weekSpan(at(2026, 12, 21)), '21–27 Aralık');
  assert.strictEqual(V.weekSpan(at(2026, 12, 21), 'short'), '21–27 Ara');
  assert.strictEqual(V.weekSpan(at(2026, 12, 28)), '28 Aralık – 3 Ocak');
  assert.strictEqual(V.weekSpan(at(2026, 12, 28), 'short'), '28 Ara – 3 Oca');
});
