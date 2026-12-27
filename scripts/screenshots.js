#!/usr/bin/env node
'use strict';
// Takes the README screenshots (docs/screenshots/*.png) from sample data, never from your own ~/.claude or projects.
// The app runs once per screenshot on the sample world of scripts/sample-data.js, through the development screenshot
// hooks (AGENTINAN_SHOT / AGENTINAN_EVAL, which a packaged app ignores).
//   node scripts/screenshots.js             all screenshots
//   node scripts/screenshots.js map chat    only these
//   KEEP=1 node scripts/screenshots.js      keep the sample folder (its path is printed)
// Nothing is sent anywhere and nothing outside the sample folder and docs/screenshots is written.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { finish, build, cleanup, appEnv, liveTick, SESSIONS, NOW, HOME, PROJECTS, DATA, REPO, ELECTRON } = require('./sample-data');

// SHOTS_OUT: write somewhere else (e.g. with AGENTINAN_SIZE=1000x640 for a narrow-window check)
const OUT = process.env.SHOTS_OUT ? path.resolve(process.env.SHOTS_OUT) : path.join(REPO, 'docs', 'screenshots');
const SHOWN_HOME = '/home/demo'; // what the screenshots show instead of the temporary folder

// ---------------------------------------------------------------- screenshots

const byProject = (p) => SESSIONS.find((s) => s.project === p && !s.vscode);
const PRELUDE = `
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn) => { for (let t = 0; t < 300 && !fn(); t++) await wait(100); };
  const quiet = () => document.querySelectorAll('.sz-lvl, .sz-unlock, .toast').forEach((e) => e.remove());
  // the temporary folder is shown as /home/demo, also in what the page draws again later
  const scrub = () => {
    const from = ${JSON.stringify(HOME)};
    const to = ${JSON.stringify(SHOWN_HOME)};
    const it = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = it.nextNode()); ) if (n.nodeValue.includes(from)) n.nodeValue = n.nodeValue.split(from).join(to);
  };
  new MutationObserver(scrub).observe(document.body, { subtree: true, childList: true, characterData: true });
  scrub();
  // zoom the map out a little (a wheel turn on the label layer, which the camera controls listen to)
  const zoomOut = async (dy) => {
    const el = document.querySelector('.sun-label').parentElement;
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    await wait(1500);
  };
  // The planets keep moving: wait (up to 80 s) for a moment when all count labels are on screen (left of right),
  // clear of each other and of the sun, then stop drawing so the screenshot shows that moment.
  const holdMap = async (right, count) => {
    const apart = (a, b, m) => a.right + m < b.left || b.right + m < a.left || a.bottom + m < b.top || b.bottom + m < a.top;
    const good = () => {
      const ls = [...document.querySelectorAll('.planet-label')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
      if (ls.length < count) return false;
      const sl = document.querySelector('.sun-label').getBoundingClientRect();
      const cx = (sl.left + sl.right) / 2;
      const sun = { left: cx - 90, right: cx + 90, top: sl.top - 140, bottom: sl.bottom + 6 };
      if (!ls.every((r) => r.left > 110 && r.right < right - 30 && r.top > 110 && r.bottom < innerHeight - 100 && apart(r, sun, 0))) return false;
      return ls.every((a, i) => ls.every((b, j) => j <= i || apart(a, b, 14)));
    };
    for (let t = 0; t < 1600 && !good(); t++) await wait(50);
    window.requestAnimationFrame = () => 0;
  };
`;
const SPLIT_HIDE = ['api-testleri', 'docs-site'];
const HIDE = { split: SPLIT_HIDE };
const SHOTS = {
  map: () => `(async () => {
    window.dash.setTab('map');
    await wait(3000);
    await zoomOut(350);
    await holdMap(innerWidth, ${SESSIONS.length});
    quiet(); scrub();
  })()`,
  chat: () => `(async () => { window.dash.setTab('chat'); document.getElementById('maStart').click(); await wait(5000); quiet(); scrub(); })()`,
  // the map on the left, a session's terminal on the right (with fewer planets: the map has half the room)
  split: () => `(async () => {
    // nothing selected: the terminal shows the first session (weather-app) and the camera stays where it is
    window.dash.setTab('map');
    document.getElementById('splitBtn').click();
    await wait(2500);
    await zoomOut(650);
    await holdMap(document.querySelector('.view[data-view="terminal"]').getBoundingClientRect().left, ${SESSIONS.length - SPLIT_HIDE.length});
    quiet(); scrub();
  })()`,
  git: () => `(async () => {
    window.dash.setTab('git');
    await wait(1500);
    const sel = document.getElementById('gRepo');
    const want = ${JSON.stringify(path.join(PROJECTS, 'weather-app'))};
    if (sel && [...sel.options].some((o) => o.value === want)) { sel.value = want; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    await wait(1000);
    document.querySelector('#gMode [data-m="history"]').click();
    await wait(2000); quiet(); scrub();
  })()`,
  sezon: () => `(async () => { window.dash.setTab('xp'); await wait(3000); quiet(); scrub(); })()`,
};
// only with SHOTS_OUT (not in the docs): the terminal tab, and the map with the shell drawer open
const EXTRA = {
  terminal: () => `(async () => { window.dash.setTab('terminal'); await wait(3000); quiet(); scrub(); })()`,
  dock: () => `(async () => { window.dash.setTab('map'); document.getElementById('dockBtn').click(); await wait(3000); quiet(); scrub(); })()`,
  // the terminal of a session that waits for you (the longest header), and the map with a planet's card open
  waiting: () => `(async () => { await wait(2000); window.dash.select(${JSON.stringify(byProject('shop-api').id)}); window.dash.setTab('terminal'); await wait(3000); quiet(); scrub(); })()`,
  card: () => `(async () => { window.dash.setTab('map'); await wait(1500); window.dash.select(${JSON.stringify(byProject('weather-app').id)}); await wait(3000); quiet(); scrub(); })()`,
  // the bar with the whole answer, and with everything under Ayrıntılar
  answer: () => `(async () => { window.dash.setTab('map'); await wait(1500); window.dash.select(${JSON.stringify(byProject('blog').id)}); await wait(500); document.querySelector('#mapCard [data-act="answer"]').click(); await wait(3000); quiet(); scrub(); })()`,
  details: () => `(async () => { window.dash.setTab('map'); await wait(1500); window.dash.select(${JSON.stringify(byProject('weather-app').id)}); await wait(500); document.querySelector('#mapCard summary').click(); await wait(3000); quiet(); scrub(); })()`,
  // a session finishes on its own while the map is open (shoot() ends its work after 5 s)
  finished: () => `(async () => { window.dash.setTab('map'); await waitFor(() => document.querySelector('.mc-star')); await wait(3000); quiet(); scrub(); })()`,
  row: () => `(async () => { window.dash.setTab('map'); await wait(4000); quiet(); scrub(); })()`,
  cardsplit: () => `(async () => { window.dash.setTab('map'); document.getElementById('splitBtn').click(); await wait(2500); window.dash.select(${JSON.stringify(byProject('blog').id)}); await wait(3000); quiet(); scrub(); })()`,
  carddock: () => `(async () => { window.dash.setTab('map'); window.dash.select(${JSON.stringify(byProject('blog').id)}); document.getElementById('dockBtn').click(); await wait(4000); quiet(); scrub(); })()`,
  // the top bar at its fullest: plan limits shown (the sample has none, so they are drawn here and kept)
  limits: () => `(async () => {
    window.dash.setTab('terminal');
    const el = document.getElementById('limits');
    const lim = (k, p, r) => '<span class="lim"><span class="lim-k">' + k + '</span><i><b style="width:' + p + '%"></b></i><span class="lim-v">' + p + '%</span><span class="lim-r">' + r + '</span></span>';
    el.innerHTML = lim('5s', 42, '2 sa 14 dk') + lim('hafta', 67, '3 gün 5 sa');
    Object.defineProperty(el, 'innerHTML', { set() {} });
    await wait(3000); quiet(); scrub();
  })()`,
};
if (process.env.SHOTS_OUT) Object.assign(SHOTS, EXTRA);

async function shoot(name) {
  fs.rmSync(path.join(DATA, 'Local Storage'), { recursive: true, force: true }); // start on the default tab, not split
  const hidden = SESSIONS.filter((s) => (HIDE[name] || []).includes(s.name || s.project));
  for (const s of hidden) fs.renameSync(s.file, s.file + '.off');
  const out = path.join(OUT, `${name}.png`);
  const env = appEnv();
  Object.assign(env, {
    AGENTINAN_SHOT: out,
    AGENTINAN_EVAL: PRELUDE + SHOTS[name](),
    AGENTINAN_WAIT: '500',
  });
  const child = spawn(ELECTRON, ['.'], {
    cwd: REPO,
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let err = '';
  child.stderr.on('data', (d) => (err = (err + d).slice(-20_000)));
  let k = 0;
  const tick = setInterval(() => liveTick(k++), 1300);
  const kill = setTimeout(() => child.kill(), 150_000);
  if (name === 'finished') setTimeout(() => finish('mobile-app', 'Klavye açılınca kaybolan buton düzeltildi. LoginScreen testleri geçti; gerçek telefonda denemedim.'), 5000);
  const code = await new Promise((r) => child.on('exit', r)); // 1 when the page script failed
  clearInterval(tick);
  clearTimeout(kill);
  for (const s of hidden) fs.renameSync(s.file + '.off', s.file);
  const ok = code === 0 && fs.existsSync(out) && fs.statSync(out).mtimeMs > NOW;
  console.log(`${ok ? '✓' : '✗'} ${path.relative(REPO, out)}`);
  if (!ok)
    console.log(
      err
        .split('\n')
        .filter((l) => l && !/Gtk|dbus|libva/i.test(l))
        .slice(-8)
        .join('\n'),
    );
  return ok;
}

let failed = 0;
(async () => {
  try {
    build();
    fs.mkdirSync(OUT, { recursive: true });
    const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SHOTS);
    for (const n of names) {
      if (!SHOTS[n]) {
        console.log(`? ${n} (choose from: ${Object.keys(SHOTS).join(', ')})`);
        failed++;
        continue;
      }
      if (!(await shoot(n))) failed++;
    }
  } finally {
    cleanup();
  }
  process.exitCode = failed ? 1 : 0;
})();
