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
const { finish, build, cleanup, appEnv, SESSIONS, ROOT, PROJECTS, DATA, REPO, ELECTRON } = require('./sample-data');

const MAP = !process.argv.includes('--no-map');
const TIMEOUT = 120_000;

// Runs in the page. Returns [{ name, error }], error being null for a check that passed.
async function checks({ map, sessions }) {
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

  await check("a planet's bar: one line, the whole answer, a command that is not lost, the rest under Ayrıntılar", async () => {
    tab('map');
    const bar = $('mapCard');
    const by = (f) => D.snap().sessions.find(f);
    const idle = by((s) => s.status === 'idle' && s.control && s.lastText);
    const busy = by((s) => s.status === 'busy' && s.control);
    const open = async (s) => {
      D.select(s.id);
      await until(() => visible(bar) && bar.querySelector('.mc-name').textContent === s.name, `the bar of ${s.name}`);
    };
    await open(idle);
    equal(bar.querySelector('.mc-say').textContent, window.mapBar.firstSentence(idle.lastText), 'the line of an idle session');
    equal(visible(document.querySelector('.legend')), false, 'the legend next to the bar');
    if (Math.abs(bar.getBoundingClientRect().left - bar.parentElement.getBoundingClientRect().left - (bar.parentElement.clientWidth - bar.offsetWidth) / 2) > 1) throw new Error('the bar is not in the middle');
    bar.querySelector('[data-act="answer"]').click();
    await until(() => bar.querySelector('.mc-full')?.textContent.startsWith(window.mapBar.firstSentence(idle.lastText)), 'the whole answer');
    // a passing minute must not take the text being read, or selected, away
    const [full, now] = [bar.querySelector('.mc-full'), Date.now];
    const since = bar.querySelector('.mc-meta').textContent;
    try {
      Date.now = () => now() + 7_200_000;
      D.select(idle.id);
    } finally {
      Date.now = now;
    }
    if (bar.querySelector('.mc-meta').textContent === since) throw new Error('the time since stands still');
    equal(bar.querySelector('.mc-full') === full, true, 'the same answer element two hours later');
    bar.querySelector('[data-act="answer"]').click();
    equal(bar.querySelector('.mc-full'), null, 'the answer after hiding it');

    const type = (text) => {
      const input = bar.querySelector('.mc-send input');
      input.focus();
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    await open(busy);
    type('yarım kalan komut');
    await open(idle);
    equal(bar.querySelector('.mc-send input').value, '', "another session's box");
    await open(busy);
    equal(bar.querySelector('.mc-send input').value, 'yarım kalan komut', 'the command being typed');
    bar.querySelector('[data-mode="queue"]').click();
    await until(() => bar.querySelector('.mc-queue li')?.textContent.includes('yarım kalan komut'), 'the command waits its turn');
    equal(bar.querySelector('.mc-send input').value, '', 'the box after queueing');
    bar.querySelector('[data-unqueue]').click();
    await until(() => !bar.querySelector('.mc-queue'), 'taken off the queue');

    // like a mouse click, with something new to draw at the same moment
    const press = async (q) => {
      const el = bar.querySelector(q);
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      by((s) => s.id === busy.id).toolCount += 1000;
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      el.click();
      await new Promise((r) => setTimeout(r, 50));
    };
    await press('summary');
    equal(bar.querySelector('.mc-more').open, true, 'Ayrıntılar after a click');
    for (const q of ['.model-pick', '.mc-stats', '[data-act="term"]', '[data-act="galaxy"]', '[data-act="open"]', '[data-act="note"]', '[data-act="resume"]', '[data-act="delete"]'])
      if (!visible(bar.querySelector(q))) throw new Error(`not under Ayrıntılar: ${q}`);
    await press('summary');
    equal(bar.querySelector('.mc-more').open, false, 'Ayrıntılar after a second click');
    $('dockBtn').click();
    await until(() => visible($('dock')) && bar.getBoundingClientRect().bottom <= $('dock').getBoundingClientRect().top + 1 && !visible($('mapRow')), 'the bar above the terminal drawer');
    $('dockBtn').click();
    await until(() => !visible($('dock')) && visible($('mapRow')) && bar.getBoundingClientRect().bottom <= $('mapRow').getBoundingClientRect().top, 'the bar back above the row');
    if (map) {
      await until(() => {
        const at = window.orbitScreen.planet(busy.id);
        return at && at.y < bar.getBoundingClientRect().top;
      }, 'the selected planet above the bar');
      $('replayBtn').click();
      await until(() => visible($('replayBar')), 'the replay');
      D.select(busy.id);
      equal(visible(bar), false, 'the bar during the replay');
      $('replayClose').click(); // lets go of the planet too
      await until(() => !visible($('replayBar')), 'back from the replay');
      await open(busy);
    }
    bar.querySelector('[data-act="close"]').click();
    equal(visible(bar), false, 'the bar after closing it');
  });

  await check('a session that finishes opens the bar by itself, until it is read', async () => {
    tab('map');
    const bar = $('mapCard');
    const one = D.snap().sessions.find((s) => s.name === 'mobile-app');
    const two = D.snap().sessions.find((s) => s.name === 'weather-app');
    const shown = () => visible(bar) && bar.querySelector('.mc-name').textContent;
    D.select(null);
    equal(shown(), false, 'the bar while everyone works');
    const end = (n) => window.agentinan.setSettings({ hogSecs: 700 + n }); // run() below ends a session's work at this signal
    await end(1);
    await until(() => shown() === one.name, 'the bar of the finished session');
    equal(D.selected(), null, 'the selection');
    if (!bar.querySelector('.mc-star') || !bar.querySelector('.mc-meta').textContent.startsWith('işini bitirdi')) throw new Error('the bar does not say it has finished');
    equal(bar.querySelector('.mc-say').textContent, 'Klavye açılınca kaybolan buton düzeltildi.', 'what it did');
    if (map) await until(() => window.orbitScreen.starred(one.id), 'the star around its planet');
    const input = bar.querySelector('.mc-send input');
    input.focus();
    input.value = 'şimdi de';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await end(2);
    await until(() => bar.querySelector('.mc-next')?.textContent === '1 biten daha', 'the second one announced');
    equal(shown(), one.name, 'the bar while you type');
    equal(`${document.activeElement === bar.querySelector('.mc-send input')} ${bar.querySelector('.mc-send input').value}`, 'true şimdi de', 'the command being typed');
    bar.querySelector('.mc-send input').value = '';
    bar.querySelector('[data-act="close"]').click();
    equal(shown(), two.name, 'the bar after reading the first');
    equal(D.isUnread(one.id), false, 'the first one unread');
    if (map) await until(() => !window.orbitScreen.starred(one.id), 'the star is gone');
    // its terminal in front of you counts as reading it
    const focused = document.hasFocus;
    document.hasFocus = () => true;
    try {
      D.select(two.id);
      equal(D.isUnread(two.id), true, 'the second one, only selected');
      tab('terminal');
      await until(() => !D.isUnread(two.id), 'read in the terminal');
    } finally {
      document.hasFocus = focused;
    }
    tab('map');
    D.select(null);
    equal(shown(), false, 'the bar after both are read');
  });

  await check('the row under the map: who does what, small approval buttons, the whole list', async () => {
    tab('map');
    D.select(null);
    const row = $('mapRow');
    const items = () => [...row.querySelectorAll('.mr-item[data-id]')];
    const w = D.snap().sessions.find((s) => s.status === 'waiting');
    await until(() => items().length === Math.min(sessions.length, 6), 'the sessions in the row');
    equal(items()[0].dataset.id, w.id, 'the first one');
    equal(row.querySelectorAll('.mr-acts').length, 1, 'sessions with approval buttons');
    if (visible(document.querySelector('.legend')) && document.querySelector('.legend').getBoundingClientRect().bottom > row.getBoundingClientRect().top) throw new Error('the legend is over the row');
    const other = items()[1].dataset.id;
    items()[1].querySelector('[data-r="go"]').click();
    equal(D.selected(), other, 'the session of the name clicked');
    equal(items().some((e) => e.dataset.id === other), false, 'the one in the bar also in the row');
    row.style.width = '300px';
    await until(() => row.querySelector('[data-r="all"]'), '+N in a narrow row');
    row.querySelector('[data-r="all"]').click();
    equal($('mapAll').querySelectorAll('.mr-item').length, D.snap().sessions.length, 'sessions in the whole list');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    equal(visible($('mapAll')), false, 'the list after Esc');
    equal(D.selected(), other, 'the selection after Esc');
    row.style.width = '';
    D.select(null);
    // one answer per question, shared with the Bekleyen panel
    items()[0].querySelector('[data-r="ok"]').click();
    equal(items()[0].querySelector('.mr-note')?.textContent, 'Gönderildi…', 'after Onayla');
    $('waitBtn').click();
    equal(document.querySelector('#waitPanel [data-a="approve"]'), null, 'a second Onayla in the Bekleyen panel');
    // the sample session keeps asking: after a while it can be answered again
    const now = Date.now;
    try {
      Date.now = () => now() + 11_000;
      $('waitBtn').click();
    } finally {
      Date.now = now;
    }
    D.select(null);
    equal(!!items()[0].querySelector('[data-r="ok"]'), true, 'Onayla again when nothing came of the answer');
  });

  await check("the planets' names never cover each other or what stands on the map", async () => {
    if (!map) return;
    tab('map');
    D.select(null);
    await new Promise((r) => setTimeout(r, 1000)); // the picture glides back
    const boxes = (q) => [...document.querySelectorAll(q)].filter((e) => visible(e) && !e.classList.contains('faded')).map((e) => ({ name: e.textContent, r: e.getBoundingClientRect() }));
    const over = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
    let seen = 0;
    for (let k = 0; k < 20; k++) {
      await new Promise((r) => setTimeout(r, 100));
      const names = boxes('.planet-label');
      seen += names.length;
      const fixed = boxes('#mapRow, .legend, .sun-label:not(.gx-label), #replayBtn');
      names.forEach((a, i) => {
        const b = [...names.slice(i + 1), ...fixed].find((x) => over(a.r, x.r));
        if (b) throw new Error(`"${a.name}" is over "${b.name.trim().slice(0, 40)}"`);
      });
    }
    if (seen < sessions.length * 10) throw new Error(`too few names: ${seen / 20} of ${sessions.length}`);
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
    equal(label.textContent, s.name, 'the label');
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

  // "shell": the status of a session with a command running in the background
  const blog = SESSIONS.find((s) => s.project === 'blog');
  blog.status = 'shell';
  fs.writeFileSync(blog.file, JSON.stringify({ ...JSON.parse(fs.readFileSync(blog.file, 'utf8')), status: 'shell' }));

  const sessions = SESSIONS.map((s) => ({ name: s.name || s.project, project: s.project, status: s.status, vscode: !!s.vscode }));
  const env = appEnv();
  Object.assign(env, {
    AGENTINAN_SHOT: process.env.UI_SHOT ? path.resolve(process.env.UI_SHOT) : path.join(ROOT, 'ui-test.png'),
    AGENTINAN_EVAL: `(${checks})(${JSON.stringify({ map: MAP, sessions })})`,
  });
  const child = spawn(ELECTRON, ['.'], { cwd: REPO, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  let late = false;
  // the page asks for a session to finish through a setting (it can't write the sample files itself)
  const endings = [
    ['mobile-app', 'Klavye açılınca kaybolan buton düzeltildi. Testler geçti.'],
    ['weather-app', 'Saatlik tahmin karta eklendi. Testler geçti.'],
  ];
  let ended = 0;
  const watch = setInterval(() => {
    let n = 0;
    try {
      n = JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'), 'utf8')).hogSecs - 700;
    } catch {}
    if (n === ended + 1 && endings[ended]) finish(...endings[ended++]);
  }, 200);
  const kill = setTimeout(() => {
    late = true;
    child.kill();
  }, TIMEOUT);
  const code = await new Promise((r) => {
    child.on('error', (e) => r(e.message));
    child.on('close', r);
  });
  clearTimeout(kill);
  clearInterval(watch);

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
