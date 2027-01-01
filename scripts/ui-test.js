#!/usr/bin/env node
'use strict';
// Smoke test of the page: opens the app once on the sample world (scripts/sample-data.js, never your own ~/.claude) and
// clicks through it. It needs a display (CI: xvfb-run) and opens a window there. To keep it off your desktop on GNOME:
//   env -u DISPLAY dbus-run-session -- mutter --headless --wayland --no-x11 --wayland-display=agentinan-test \
//     --virtual-monitor=1600x1000 -- npm run test:ui
//   npm run test:ui
//   npm run test:ui -- --no-map     skip the 3D map's checks (a machine without WebGL)
//   UI_SHOT=out.png npm run test:ui  keep the final screenshot
//   KEEP=1 npm run test:ui           keep the sample folder (its path is printed)
const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { build, cleanup, appEnv, SESSIONS, ROOT, HOME, CLAUDE, PROJECTS, DATA, REPO, ELECTRON } = require('./sample-data');
const { score } = require('../src/xp');

const MAP = !process.argv.includes('--no-map');
const TIMEOUT = 120_000;

// Runs in the page. Returns [{ name, error }], error being null for a check that passed.
async function checks({ map, sessions, usta }) {
  const D = window.dash;
  const $ = (id) => document.getElementById(id);
  const names = (list) => list.map((s) => s.name).sort().join(', ');
  const texts = (sel) => [...document.querySelectorAll(sel)].map((e) => e.textContent.trim()).sort().join(', ');
  const visible = (el) => !!el && el.getClientRects().length > 0;
  const equal = (got, want, what) => {
    if (got !== want) throw new Error(`${what}: expected "${want}", got "${got}"`);
  };
  // the page follows a 1.5 s poll: wait for a state instead of a fixed time
  const until = async (fn, what) => {
    for (const end = Date.now() + 8000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (fn()) return;
    throw new Error(`timed out: ${what}`);
  };
  const results = [];
  const check = async (name, fn) => {
    try {
      await fn();
      results.push({ name, error: null });
    } catch (e) {
      results.push({ name, error: String((e && e.message) || e) });
    }
  };
  const pick = (id) => {
    $('profilePick').value = id;
    $('profilePick').dispatchEvent(new Event('change'));
  };
  const tab = (t) => document.querySelector(`.tab[data-tab="${t}"]`).click();
  const all = names(sessions);
  const web = names(sessions.filter((s) => s.project === 'weather-app'));
  const waiting = sessions.find((s) => s.status === 'waiting');
  const chatNames = names(sessions.filter((s) => !s.vscode)); // Sohbet only has the sessions Agentinan can write to

  await check('sample sessions are read', () => until(() => names(D.fullSnap().sessions) === all, 'all sample sessions in the snapshot'));

  const content = {
    map: () => !map || document.querySelectorAll('.planet-label').length >= sessions.length,
    terminal: () => document.querySelectorAll('.titem[data-id]').length > 0,
    chat: () => texts('.ch-card .ch-name') === chatNames,
    git: () => $('gRepo')?.options.length > 0,
    xp: () => document.querySelector('.view[data-view="xp"]').textContent.trim().length > 0,
    settings: () => visible($('profileAdd')),
  };
  for (const b of document.querySelectorAll('.tab[data-tab]')) {
    const t = b.dataset.tab;
    await check(`tab opens: ${t}`, async () => {
      if (!content[t]) throw new Error('no check for this tab: add one to scripts/ui-test.js');
      b.click();
      equal(D.tab(), t, 'active tab');
      await until(() => visible(document.querySelector(`.view[data-view="${t}"]`)), 'the view is visible');
      await until(content[t], 'the view has its content');
    });
  }

  await check('Terminal: sessions of a project share a folder', async () => {
    // opening the tab focuses the terminal in the next frame, which can be late: let that pass before focusing a button
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 0);
    tab('terminal');
    window.requestAnimationFrame = raf;
    await until(() => document.activeElement.closest('.term'), 'the terminal has the keyboard');
    const head = () => document.querySelector('.tf-head');
    const rows = () => [...document.querySelectorAll('.tf-kids .titem[data-id]')].map((e) => e.querySelector('b').textContent).sort().join(', ');
    const redraw = () => window.dispatchEvent(new CustomEvent('dash:snapshot', { detail: D.snap() }));
    const height = () => document.querySelector('.term').getBoundingClientRect().height;
    const byName = (n) => D.fullSnap().sessions.find((s) => s.name === n);
    await until(() => head() && height() > 0, 'a folder in the list');
    equal(document.querySelectorAll('.tf-head').length, 1, 'folders: only the project with two sessions');
    equal(head().querySelector('b').textContent, 'weather-app', 'name of the folder');
    equal(rows(), web, 'sessions in the folder');
    equal(document.querySelectorAll('#tlist .titem[data-id]').length, sessions.filter((s) => !s.vscode).length, 'sessions in the list');

    D.select(byName('blog').id);
    const tall = height();
    head().focus();
    head().click();
    equal(rows(), '', 'sessions of the closed folder');
    equal(head().getAttribute('aria-expanded'), 'false', 'aria-expanded');
    equal(document.activeElement, head(), 'the focused button after closing');
    equal(height(), tall, 'height of the terminal');
    await new Promise((r) => setTimeout(r, 1800)); // a poll later
    equal(rows(), '', 'the folder after a poll');
    equal(document.activeElement, head(), 'the focused button after a poll');
    D.select(D.fullSnap().sessions.find((s) => !s.control).id);
    equal(rows(), '', 'the folder after choosing a session that is not in the list');
    equal(localStorage.getItem('term.closed'), JSON.stringify([byName('weather-app').cwd]), 'the remembered folder');

    // a closed folder shows what needs you; the keyboard stays on the button through the redraw
    const s = byName('harita-katmani');
    const { conflicts } = D.fullSnap().links;
    const add = () => head().parentElement.querySelector('.tf-add');
    add().focus();
    s.status = 'waiting';
    D.fullSnap().links.conflicts = [{ a: s.id, b: byName('weather-app').id, file: '/x/orders.ts', ts: Date.now() }];
    const old = head();
    redraw();
    if (head() === old) throw new Error('the list was not redrawn');
    equal(document.activeElement, add(), 'the focused button after a redraw');
    equal(head().querySelectorAll('.tf-chip').length, 1, 'bekliyor on the closed folder');
    equal(head().querySelectorAll('.tf-warn').length, 1, 'warning sign on the closed folder');

    // choosing a session opens its folder; the clash is named without changing the size of the terminal
    D.select(s.id);
    equal(rows(), web, 'the folder after choosing a session in it');
    equal(document.querySelector('.titem.active').dataset.id, s.id, 'the active row');
    equal($('conNote').textContent, 'orders.ts dosyasına iki oturum yazdı (diğeri: weather-app)', 'the note');
    equal(height(), tall, 'height of the terminal with a clash');

    // the list never takes the keyboard from the terminal
    const typing = [...document.querySelectorAll('.term .xterm-helper-textarea')].find(visible);
    typing.focus();
    D.fullSnap().links.conflicts = conflicts;
    s.status = 'idle';
    redraw();
    equal(document.activeElement, typing, 'focus after a redraw');

    // a narrow panel: the note stays on one line, short or long
    const panel = document.querySelector('.term-panel');
    try {
      panel.style.width = '560px';
      $('conNote').textContent = 'kısa';
      const short = height();
      $('conNote').textContent = 'uzun bir not '.repeat(30);
      equal(height(), short, 'height of the terminal with a long note');
    } finally {
      panel.style.width = '';
      redraw();
    }

    add().click();
    equal(visible($('newModal')), true, 'the new session dialog');
    equal($('newCwd').value, s.cwd, 'its folder');
    $('newCancel').click();
    equal(visible($('newModal')), false, 'the dialog after Vazgeç');
    D.select(null);
  });

  await check('Sohbet: the Ana agent on the left, a task it suggests waits for Gönder', async () => {
    tab('chat');
    const box = (sel) => document.querySelector(sel).getBoundingClientRect();
    if (box('.ma').right > box('.ch-side').left + 1) throw new Error('the two halves are not side by side');
    if (Math.abs(box('.ma').width - box('.ch-side').width) > 2) throw new Error('the two halves are not the same width');
    await until(() => document.querySelectorAll('#maNow .ma-row b').length >= sessions.filter((s) => s.status === 'busy' || s.status === 'waiting').length, 'the working sessions under Şu an');
    if (texts('#maNow .ma-row b').includes('docs-site')) throw new Error('a session idle for long is listed');
    equal(visible($('maForm')), false, 'the message box before Başlat');
    $('maStart').click();
    await until(() => document.querySelector('#maThread .ch-typing'), 'the first overview is being written');
    for (const end = Date.now() + 1900; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) equal(names(D.fullSnap().sessions), all, 'sessions while the Ana agent runs');
    await until(() => document.querySelector('#maThread .ch-msg.claude b'), 'the overview');
    equal(document.querySelectorAll('.ma-task').length, 0, 'tasks nobody asked for');
    $('maText').value = 'weather-app testleri çalıştırsın';
    $('maForm').requestSubmit();
    await until(() => document.querySelector('.ma-task [data-act="send"]'), 'the suggested task');
    const target = D.fullSnap().sessions.find((s) => s.name === 'weather-app').id;
    const queued = () => ((D.fullSnap().queue || {})[target] || []).join();
    await new Promise((r) => setTimeout(r, 1800)); // a poll later still nothing went out
    equal(queued(), '', 'commands sent without approval');
    document.querySelector('.ma-task [data-act="edit"]').click();
    const area = document.querySelector('.ma-task textarea');
    area.value = 'düzenlenmiş görev';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    area.setSelectionRange(3, 3);
    const before = document.querySelectorAll('#maThread .ch-msg.claude').length;
    window.agentinan.mainAgent.ask('kim ne yapıyor?');
    await until(() => document.querySelectorAll('#maThread .ch-msg.claude').length > before, 'an answer that comes while a task is edited');
    const now = document.activeElement;
    equal(`${now.closest('.ma-task') && now.value} ${now.selectionStart}`, 'düzenlenmiş görev 3', 'the text and cursor being edited');
    now.closest('.ma-task').querySelector('[data-act="send"]').click();
    await until(() => queued() === 'düzenlenmiş görev', 'the edited task waits for the busy session');
    equal(document.querySelectorAll('.ma-task.done [data-act]').length, 0, 'buttons on an answered task');
    await window.agentinan.queueRemove(target, 0);
    $('maStop').click();
    await until(() => visible($('maOff')) && !visible($('maForm')), 'switched off');
  });

  await check('the star shows every session and opens the one that waits', async () => {
    const dots = () => [...document.querySelectorAll('#logo .logo-dot.on')].map((d) => d.dataset.state);
    const count = (list, state) => list.filter((x) => x === state).length;
    const redraw = () => window.dispatchEvent(new CustomEvent('dash:snapshot', { detail: D.snap() }));
    equal(dots().length, Math.min(8, sessions.length), 'dots');
    equal(dots()[0], 'waiting', 'the first dot');
    equal(count(dots(), 'waiting'), count(sessions.map((s) => s.status), 'waiting'), 'waiting dots');
    equal(count(dots(), 'busy'), sessions.filter((s) => s.status === 'busy' || s.status === 'shell').length, 'working dots');
    if (!$('logo').title.includes('1 seni bekliyor')) throw new Error(`the title says "${$('logo').title}"`);
    const endless = document.getAnimations().filter((a) => $('logo').contains(a.effect.target) && a.effect.getTiming().iterations === Infinity);
    equal(endless.length, 0, 'endless animations on the star');

    D.select(null);
    tab('git');
    $('logo').click();
    const s = D.fullSnap().sessions.find((x) => x.name === waiting.name);
    equal(D.selected(), s.id, 'the selected session');
    equal(D.tab(), s.control ? 'terminal' : 'map', 'the tab of the waiting session');

    // nobody waits: the map. Then it starts to wait again: one pulse
    s.status = 'idle';
    redraw();
    equal(count(dots(), 'waiting'), 0, 'waiting dots when nobody waits');
    tab('git');
    $('logo').click();
    equal(D.tab(), 'map', 'the tab when nobody waits');
    s.status = 'waiting';
    redraw();
    const pulses = document.querySelector('#logo .logo-dot').getAnimations().filter((a) => !(a instanceof CSSTransition));
    equal(pulses.length, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1, 'pulses');
    D.select(null);
  });

  await check('a status that is also a class name of the page keeps its look', async () => {
    const s = sessions.find((x) => x.status === 'shell');
    for (const t of ['terminal', 'chat', 'map']) {
      tab(t);
      await new Promise((r) => setTimeout(r, 300));
      equal(document.querySelectorAll('.shell').length, 1, `elements with the class of the page's frame (${t})`);
    }
    if (!map) return;
    const label = [...document.querySelectorAll('.planet-label')].find((e) => e.querySelector('b').textContent.endsWith(s.name));
    if (!label.textContent.includes('Arka planda çalışıyor')) throw new Error(`label says "${label.textContent}"`);
    if (label.offsetWidth > innerWidth / 2) throw new Error('the label is stretched over the window');
  });

  await check('the page takes the colour of the rank, and a level-up sends one wave', async () => {
    const accent = () => document.documentElement.style.getPropertyValue('--accent');
    const theme = window.themes.list.find((t) => t.id === D.settings().theme).accent;
    await until(() => window.xpLast, 'the XP data');
    const x = window.xpLast;
    equal(accent(), window.xpView.rankTint(x.season.level, x.ranks).accent, 'accent with rank colours');
    if (accent() === theme) throw new Error('the rank has the colour of the theme');
    $('rankColors').click();
    await until(() => accent() === theme, "the theme's own colour with rank colours off");
    $('rankColors').click();
    await until(() => accent() !== theme, 'the rank colour again');
    window.xpDemo('levelup');
    equal(document.querySelectorAll('.sz-wave').length, 1, 'waves');
    await until(() => !document.querySelector('.sz-wave'), 'the wave is gone');
  });

  await check('Sezon lists every rank and marks the one you are in', async () => {
    tab('xp');
    const x = window.xpLast;
    await until(() => document.querySelectorAll('#szRanks li').length === x.ranks.length, 'every rank');
    const now = document.querySelectorAll('#szRanks li.now');
    equal(now.length, 1, 'marked ranks');
    equal(now[0].querySelector('b').textContent, x.season.rank, 'the marked rank');
    equal(document.querySelector('.sz-prog').offsetHeight, 6, 'height of the progress bar above the list');
    equal(document.querySelectorAll('#szRanks li.done').length, x.ranks.filter((r) => r.level < x.season.level && r.name !== x.season.rank).length, 'passed ranks');
  });

  await check('a badge explains itself on hover, focus and click; Esc and a click elsewhere close it', async () => {
    const x = window.xpLast;
    const cards = () => [...document.querySelectorAll('.sz-card')];
    const first = document.querySelector('.sz-bdg');
    const b = x.badges.find((y) => y.id === first.dataset.id);
    const shows = (what) => {
      equal(cards().length, 1, `cards (${what})`);
      for (const t of [b.name, b.desc, 'Kazanıldı']) if (!cards()[0].textContent.includes(t)) throw new Error(`${what}: the card lacks "${t}"`);
      const r = cards()[0].getBoundingClientRect();
      if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) throw new Error(`${what}: the card is cut off`);
    };
    const over = (el, type) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: document.body }));
    over(first, 'mouseover');
    shows('hover');
    over(first, 'mouseout');
    equal(cards().length, 0, 'cards after the pointer left');
    first.click();
    over(first, 'mouseout');
    shows('click');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    equal(cards().length, 0, 'cards after Esc');
    first.click();
    $('szWeek').click();
    equal(cards().length, 0, 'cards after a click elsewhere');
    // all of them: the ones not earned yet show how far they are
    equal(document.querySelectorAll('.sz-bdg').length, x.badges.filter((y) => y.earnedAt).length, 'earned badges');
    $('szAll').click();
    equal(document.querySelectorAll('.sz-bdg').length, x.badges.length, 'all badges');
    document.querySelector('.sz-bdg:not(.on)').click();
    equal(cards()[0].querySelectorAll('.sz-bprog').length, 1, 'progress bars in the card of an unearned badge');
    $('szAll').click();
    equal(document.querySelectorAll('.sz-next').length, Math.min(2, x.badges.filter((y) => !y.earnedAt).length), 'badges shown as next');
    // new data rebuilds the badges: an open card and the keyboard focus stay with their badge
    const open = x.badges.find((y) => !y.earnedAt);
    const update = (have) => window.xpDemo('have', { id: open.id, have });
    const again = () => document.querySelector(`.sz-bdg[data-id="${b.id}"]`);
    again().click();
    const old = again();
    update(open.have + 0.5);
    if (again() === old) throw new Error('the badges were not rebuilt');
    shows('pinned, after new data');
    again().click();
    equal(cards().length, 0, 'cards after a second click on the rebuilt badge');
    // a window without the keyboard focus gets no focus events: nothing to check there
    if (document.hasFocus()) {
      again().focus({ focusVisible: true });
      shows('focus');
      update(open.have);
      shows('focus, after new data');
      equal(document.activeElement, again(), 'the focused badge after new data');
      // down in a small panel: the page scrolls to the badge, and the card goes along
      again().closest('.sz-main').dispatchEvent(new Event('scroll'));
      shows('focus, after a scroll');
      again().blur();
      equal(cards().length, 0, 'cards after blur');
    }
    update(open.have);
  });

  await check('the XP number explains the rules; the log groups, and shows every event behind "tümü"', async () => {
    const x = window.xpLast;
    $('szXpHelp').click();
    const text = document.querySelector('.sz-card').textContent;
    for (const n of [x.xpTable.task, x.xpTable.commit, x.xpTable.push]) if (!text.includes(`+${n}`)) throw new Error(`the rules lack +${n}`);
    $('szXpHelp').click();
    equal(document.querySelectorAll('.sz-card').length, 0, 'cards after a second click');
    const total = () => [...document.querySelectorAll('.sz-ev > b')].reduce((s, e) => s + Number(e.textContent.replace(/\D/g, '')), 0);
    const rows = document.querySelectorAll('.sz-ev').length;
    const sum = total();
    $('szLogAll').click();
    equal(document.querySelectorAll('.sz-ev').length, x.feed.length, 'rows one by one');
    if (rows >= x.feed.length) throw new Error('nothing was grouped');
    equal(total(), sum, 'XP in the log, grouped and one by one');
    $('szLogAll').click();
    equal(document.querySelectorAll('.sz-ev').length, rows, 'rows grouped again');
    // a click on a project's row still opens its planet
    document.querySelector('.sz-ev.link').click();
    equal(D.tab(), 'map', 'the tab after a click on a row');
    tab('xp');
  });

  await check('Bu hafta: turns to the finished seasons and back, in a box of the same size', async () => {
    const x = window.xpLast;
    const box = $('szWeek').closest('.sz-box');
    const size = () => { const r = box.getBoundingClientRect(); return `${r.width}x${r.height}`; };
    const before = size();
    const sum = $('szWeekSum').textContent;
    equal($('szNewer').disabled, true, 'nothing newer than this week');
    for (const p of x.past) {
      $('szOlder').click();
      equal($('szWeekName').textContent, window.xpView.weekSpan(p.start, 'short'), 'the week shown');
      if (!$('szWeekSum').textContent.includes(p.rank)) throw new Error(`the rank of ${p.rank} is missing`);
      equal(size(), before, 'size of the box');
      equal(document.querySelectorAll('.sz-day.has').length, p.days.filter((d) => d.xp > 0).length, 'days with XP');
    }
    equal($('szOlder').disabled, true, 'the oldest season');
    const shown = $('szWeekName').textContent;
    window.xpDemo('have', { id: x.badges[0].id, have: x.badges[0].have }); // a new picture comes in
    equal($('szWeekName').textContent, shown, 'the week stays after an update');
    x.past.forEach(() => $('szNewer').click());
    equal($('szWeekName').textContent, 'Bu hafta', 'back');
    equal($('szWeekSum').textContent, sum, 'the XP of this week');
  });

  await check('the closing card of a season: takes no focus, stays through an update, goes with Tamam', async () => {
    equal(document.querySelectorAll('.sz-over').length, 0, 'none on the first run');
    const p = window.xpLast.past[0];
    const focus = document.activeElement;
    window.xpDemo('over');
    const card = document.querySelector('.sz-over');
    for (const text of [p.rank, window.xpView.weekSpan(p.start), window.xpLast.season.theme, `Seviye ${p.level}`]) if (!card.textContent.includes(text)) throw new Error(`"${text}" is not on the card`);
    equal(document.activeElement, focus, 'focus');
    window.xpDemo('over');
    equal(document.querySelector('.sz-over'), card, 'the same card, not a new one');
    const best = p.days.find((d) => d.start === p.bestDay);
    equal(card.querySelector('.best em').textContent, best.xp.toLocaleString('tr-TR'), 'the XP of the best day');
    const bars = [...card.querySelectorAll('.sz-over-week i')].map((i) => i.getBoundingClientRect().height);
    equal(bars.length, 7, 'days');
    equal(bars.indexOf(Math.max(...bars)), p.days.indexOf(best), 'the best day has the tallest bar');
    for (const c of card.querySelectorAll('canvas')) {
      const copy = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d', { willReadFrequently: true });
      copy.drawImage(c, 0, 0);
      if (!copy.getImageData(c.width / 2 - 5, c.height / 2 - 5, 10, 10).data.some(Boolean)) throw new Error('a picture on the card is empty');
    }
    const box = card.getBoundingClientRect();
    if (box.height > 540) throw new Error(`the card is ${box.height} px high: too much for a window of 560`);
    $('newModal').hidden = false;
    const covered = getComputedStyle(card).visibility;
    $('newModal').hidden = true;
    equal(covered, 'hidden', 'the card while a dialog is open');
    equal(getComputedStyle(card).visibility, 'visible', 'the card after the dialog');
    p.xp += 1; // records read late change the season the card is about
    window.xpDemo('over');
    p.xp -= 1;
    equal(document.querySelectorAll('.sz-over').length, 1, 'one card after a change');
    const text = document.querySelector('.sz-over-name p').textContent;
    if (!text.includes((p.xp + 1).toLocaleString('tr-TR'))) throw new Error(`the card still says "${text}"`);
    document.querySelector('.sz-over button').click();
    equal(document.querySelectorAll('.sz-over').length, 0, 'gone after Tamam');
  });

  await check('an usta season: the names, a building that grows, whole in its picture, and the sky again after it', async () => {
    const real = window.xpLast;
    const raf = [window.requestAnimationFrame, window.cancelAnimationFrame];
    window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);
    window.cancelAnimationFrame = clearTimeout;
    const c = $('szSky');
    // rows of the picture with something in them (the first and the last must stay free)
    const rows = () => {
      const { width, height } = c;
      const copy = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true });
      copy.drawImage(c, 0, 0);
      const { data } = copy.getImageData(0, 0, width, height);
      return Array.from({ length: height }, (_, y) => data.subarray(y * width * 4, (y + 1) * width * 4).some((v, i) => i % 4 === 3 && v > 40));
    };
    try {
      window.xpDemo('ranks', usta);
      for (const r of usta.slice(0, 8)) {
        window.xpDemo('level', r.level);
        equal($('szRank').textContent, r.name, `rank at level ${r.level}`);
        await new Promise((ok) => setTimeout(ok, 300));
        const seen = rows();
        if (!seen.some(Boolean)) throw new Error(`${r.name}: nothing is drawn`);
        if (seen[0] || seen[seen.length - 1]) throw new Error(`${r.name}: the picture is cut off`);
      }
      equal([...document.querySelectorAll('#szRanks li b')].slice(0, 8).map((b) => b.textContent).join(), usta.slice(0, 8).map((r) => r.name).join(), 'the ladder');
      window.xpDemo('levelup');
      equal(document.querySelectorAll('.sz-lvl canvas').length, 1, 'the level-up notice');
    } finally {
      window.xpDemo('ranks', real.ranks);
      window.xpDemo('level', real.season.level);
      [window.requestAnimationFrame, window.cancelAnimationFrame] = raf;
    }
    equal($('szRank').textContent, real.season.rank, 'the real rank again');
  });

  await check('the strange ranks: a secret until reached, their events run, end and can be switched off', async () => {
    const real = window.xpLast;
    const secrets = () => [...document.querySelectorAll('#szRanks li b')].filter((b) => b.textContent === '???').length;
    equal(secrets(), 4, 'secret ranks');
    // a window that is not on a screen may get no frames: a timer drives them here
    const raf = [window.requestAnimationFrame, window.cancelAnimationFrame];
    window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 16);
    window.cancelAnimationFrame = clearTimeout;
    const wide = [...document.querySelectorAll('#szRanks li')].map((li) => li.offsetHeight);
    try {
      window.xpDemo('level', 40);
      equal(secrets(), 0, 'secret ranks at the top');
      equal($('szRank').textContent, 'Bilinmeyen', 'the top rank');
      const tall = [...document.querySelectorAll('#szRanks li')].map((li) => li.offsetHeight);
      equal(tall.join(), wide.join(), 'heights of the rows with the long names');
      tab('chat');
      tab('xp');
      window.xpDemo('strange', 'eye');
      await until(() => $('szRank').textContent !== 'Bilinmeyen', 'the name breaks up');
      await until(() => $('szRank').textContent === 'Bilinmeyen', 'the name is whole again');
      if (!map) return;
      tab('map');
      const now = () => window.orbitScreen.strangeNow();
      const seen = { wormhole: () => now().id, twin: () => now().twin, rewind: () => now().turn < -0.05, eye: () => now().eye };
      for (const kind of Object.keys(seen)) {
        window.orbitScreen.strange(kind);
        await until(seen[kind], `${kind} is seen`);
        if (kind === 'wormhole') equal(sessions.find((s) => s.id === now().id)?.status === 'waiting', false, 'a waiting planet flies');
        $('oddEvents').click();
        await until(() => !now().kind && !now().id && !now().twin && !now().eye && !now().turn, `${kind} ends when switched off`);
        $('oddEvents').click();
        await until(() => D.settings().oddEvents, 'switched on again');
      }
    } finally {
      [window.requestAnimationFrame, window.cancelAnimationFrame] = raf;
      window.xpDemo('level', real.season.level);
    }
  });

  await check('a profile filters the sessions', async () => {
    tab('chat');
    pick('web');
    await until(() => names(D.snap().sessions) === web, 'only the profile\'s session in the snapshot');
    await until(() => texts('.ch-card .ch-name') === web, 'only the profile\'s session in Sohbet');
  });
  await check('Git lists the repositories of the profile, with or without a session', async () => {
    const listed = () => [...((visible($('gRepo')) && $('gRepo').options) || [])].map((o) => o.value.split('/').pop()).filter((v) => v && v !== '+add').sort().join(', ');
    tab('git');
    await until(() => listed() === 'no-session, weather-app', "the profile's repositories");
    pick('shop');
    await until(() => listed() === 'shop-api', "the other profile's repository");
    await until(() => $('gRepo').value.endsWith('/shop-api'), 'it is the chosen one');
    // a commit ends in the repository it began in, also when another profile is picked right after the click
    await until(() => !$('gCommit').disabled, 'shop-api has changes to commit');
    $('gMsg').value = 'ui-test commit';
    $('gCommit').click();
    pick('web');
    await until(() => $('gMsg').value === '', 'the commit is done');
    const subjects = async (name) => {
      const root = (await window.agentinan.git.repos()).data.find((r) => r.name === name).root;
      return ((await window.agentinan.git.log(root)).data || []).map((c) => c.subject);
    };
    if (!(await subjects('shop-api')).includes('ui-test commit')) throw new Error('the commit is not in shop-api');
    if ((await subjects('weather-app')).includes('ui-test commit')) throw new Error('the commit went to the other repository');
    pick('empty');
    await until(() => visible($('gEmpty')) && $('gEmpty').textContent.includes('Bu profilde depo yok'), 'the note for a profile without repositories');
    pick('web');
    await until(() => listed() === 'no-session, weather-app', 'back again');
  });
  await check('a waiting session in another profile stays reachable', async () => {
    equal(D.settings().profile, 'web', 'active profile');
    if (D.snap().sessions.some((s) => s.name === waiting.name)) throw new Error('the waiting session is not in another profile');
    if (!visible($('waitBtn'))) throw new Error('the Bekleyen button is hidden');
    equal($('waitN').textContent, '1', 'waiting count');
    $('waitBtn').click();
    await until(() => texts('#waitPanel .wq-top b') === waiting.name, 'the waiting session in the panel');
    document.querySelector('#waitPanel [data-a="term"]').click();
    await until(() => D.settings().profile === 'shop', 'the picker switches to its profile');
    equal(D.tab(), 'terminal', 'active tab');
    equal(D.snap().sessions.find((s) => s.id === D.selected())?.name, waiting.name, 'selected session');
  });
  await check('Tümü shows every session again', async () => {
    pick('tumu');
    await until(() => names(D.snap().sessions) === all, 'all sessions in the snapshot');
  });
  await check('an old chat is found, and goes on in the Terminal', async () => {
    const rows = () => [...document.querySelectorAll('#chatsList .old-chat')];
    const open = async () => {
      window.openNewSession();
      $('newOld').click();
      await until(() => rows().length, 'the list of old chats');
    };
    const search = (q) => {
      $('chatsFind').value = q;
      $('chatsFind').dispatchEvent(new Event('input'));
    };
    await open();
    equal(visible($('newModal')), false, 'the new session dialog');
    equal(document.activeElement, $('chatsFind'), 'the keyboard is in the search');
    const openNames = new Set(D.fullSnap().sessions.map((s) => s.id));
    if (rows().some((r) => openNames.has(r.dataset.id))) throw new Error('an open session is listed as an old chat');
    search('<b>ESKI');
    equal(texts('#chatsList .oc-top b'), '<b>Eski</b> sohbet', 'found by its name, which is shown as text');
    search('silinen');
    equal(rows().length === 1 && rows()[0].disabled, true, 'a chat whose folder is gone is off');
    document.querySelector('#chatsList .oc-del').click(); // run() answers the question with its last button
    await until(() => rows().length === 0, 'the chat is deleted');
    equal($('chatsErr').textContent, '', 'the error line');
    if ((await window.agentinan.closedChats()).data.some((c) => c.name === 'Taslak')) throw new Error('the deleted chat is still on disk');
    search('böyle bir sohbet yok');
    equal(rows().length, 0, 'rows');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    equal(visible($('chatsModal')), false, 'the dialog after Esc');

    pick('shop');
    await until(() => D.settings().profile === 'shop', 'the profile');
    await open();
    search('eski');
    equal(rows().length, 0, "another profile's chats");
    $('chatsCancel').click();
    pick('tumu');
    await until(() => D.settings().profile === 'tumu', 'Tümü');

    await open();
    search('eski');
    rows()[0].click();
    await until(() => !visible($('chatsModal')), 'the dialog closes');
    equal(D.tab(), 'terminal', 'active tab');
    await until(() => D.fullSnap().sessions.find((s) => s.id === D.selected())?.name === '<b>Eski</b> sohbet', 'the chat is open and selected');
    await open();
    search('eski');
    equal(rows().length, 0, 'an open chat in the list');
    $('chatsCancel').click();
  });
  // last: the made-up session stays in the list as "Yeni oturum"
  await check('Terminal: Onayla is off while a new folder\'s trust question is open', async () => {
    window.dispatchEvent(new CustomEvent('dash:opened', { detail: 'own:1' }));
    equal(visible($('conApprove')), true, 'the button is shown');
    equal($('conApprove').disabled, true, 'Onayla off');
    equal($('conReject').disabled, false, 'Reddet off');
    D.select(D.snap().sessions.find((s) => s.name === waiting.name).id);
    equal($('conApprove').disabled, false, 'Onayla off for a session that asks for permission');
  });
  return results;
}

async function run() {
  build();
  execFileSync('git', ['init', '-q', path.join(PROJECTS, 'no-session')]);
  for (const [k, v] of [['user.name', 'Demo'], ['user.email', 'demo@example.com']]) execFileSync('git', ['-C', path.join(PROJECTS, 'shop-api'), 'config', k, v]); // it gets a commit
  const file = path.join(DATA, 'settings.json');
  const profiles = [
    { id: 'web', name: 'Web', color: '#4fa3ff', dirs: [path.join(PROJECTS, 'weather-app'), path.join(PROJECTS, 'no-session')] },
    { id: 'shop', name: 'Mağaza', color: '#ff9f43', dirs: [path.join(PROJECTS, 'shop-api')] },
    { id: 'empty', name: 'Boş', color: '#9aa5b1', dirs: [path.join(PROJECTS, 'nothing-here')] },
  ];
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), profiles, profile: 'tumu' }));

  // two closed chats: one that can go on, one whose folder is gone
  const weather = path.join(PROJECTS, 'weather-app');
  fs.writeFileSync(path.join(HOME, '.claude.json'), JSON.stringify({ projects: { [weather]: { hasTrustDialogAccepted: true } } }));
  for (const [id, cwd, customTitle] of [['01dcha70-0000', weather, '<b>Eski</b> sohbet'], ['601e0000-0000', path.join(PROJECTS, 'silinen'), 'Taslak']]) {
    const dir = path.join(CLAUDE, 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'));
    fs.mkdirSync(dir, { recursive: true });
    const records = [{ type: 'user', cwd, entrypoint: 'cli', timestamp: new Date(Date.now() - 86_400_000).toISOString(), message: { role: 'user', content: 'rüzgâr hızını ekle' } }, { type: 'custom-title', customTitle }];
    fs.writeFileSync(path.join(dir, `${id}.jsonl`), records.map((r) => JSON.stringify(r)).join('\n') + '\n');
  }

  // "shell": the status of a session with a command running in the background
  const blog = SESSIONS.find((s) => s.project === 'blog');
  blog.status = 'shell';
  fs.writeFileSync(blog.file, JSON.stringify({ ...JSON.parse(fs.readFileSync(blog.file, 'utf8')), status: 'shell' }));

  const sessions = SESSIONS.map((s) => ({ name: s.name || s.project, project: s.project, status: s.status, vscode: !!s.vscode }));
  const usta = score([], new Date(2027, 0, 5).getTime()).ranks; // the ranks of an usta season
  const env = appEnv();
  Object.assign(env, {
    AGENTINAN_SHOT: process.env.UI_SHOT ? path.resolve(process.env.UI_SHOT) : path.join(ROOT, 'ui-test.png'),
    AGENTINAN_EVAL: `(${checks})(${JSON.stringify({ map: MAP, sessions, usta })})`,
  });
  // a native dialog can't be clicked from the page
  const answers = path.join(ROOT, 'answers.js');
  fs.writeFileSync(answers, "require('electron').dialog.showMessageBox = async (_w, o) => ({ response: o.buttons.length - 1 });");
  const child = spawn(ELECTRON, ['-r', answers, '.'], { cwd: REPO, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  let late = false;
  const kill = setTimeout(() => {
    late = true;
    child.kill();
  }, TIMEOUT);
  const code = await new Promise((r) => {
    child.on('error', (e) => r(e.message));
    child.on('close', r);
  });
  clearTimeout(kill);

  const line = out.split('\n').find((l) => l.startsWith('[{'));
  const results = line ? JSON.parse(line) : [];
  let pageErrors = err.split('\n').filter((l) => l.startsWith('[page]'));
  if (!MAP) pageErrors = pageErrors.filter((l) => !/WebGL/i.test(l));
  results.push({ name: 'no errors in the page', error: pageErrors.join('\n') || null });
  if (!line || code !== 0) results.push({ name: 'the app ran to the end', error: `${late ? 'timed out' : `exit code ${code}`}\n${err.slice(-3000)}` });

  for (const r of results) console.log(r.error ? `✗ ${r.name}\n    ${r.error.replace(/\n/g, '\n    ')}` : `✓ ${r.name}`);
  const failed = results.filter((r) => r.error).length;
  console.log(failed ? `${failed} of ${results.length} checks failed` : `${results.length} checks passed`);
  return failed ? 1 : 0;
}

run()
  .catch((e) => {
    console.error(e);
    return 1;
  })
  .then((code) => {
    cleanup();
    process.exitCode = code;
  });
