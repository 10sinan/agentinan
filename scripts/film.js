#!/usr/bin/env node
'use strict';
// Films the README's GIFs (docs/screenshots/*.gif) and theme pictures on the sample world (scripts/sample-data.js),
// never on your own ~/.claude or projects. The app runs once per film; the page is recorded over the DevTools protocol
// and ffmpeg puts the pictures together. Needs Node 22 (WebSocket), ffmpeg and a display; to keep the windows off your
// desktop on GNOME, run it in the headless mutter described in scripts/ui-test.js.
//   node scripts/film.js              every film
//   node scripts/film.js demo chat    only these
//   FILM_OUT=folder                   write somewhere else
const fs = require('fs');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { build, cleanup, appEnv, liveTick, SESSIONS, HOME, DATA, ROOT, REPO, ELECTRON } = require('./sample-data');

const OUT = process.env.FILM_OUT ? path.resolve(process.env.FILM_OUT) : path.join(REPO, 'docs', 'screenshots');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const session = (name) => SESSIONS.find((s) => (s.name || s.project) === name);
const setStatus = (name, status) => {
  const s = session(name);
  s.status = status;
  const o = JSON.parse(fs.readFileSync(s.file, 'utf8'));
  delete o.waitingFor;
  if (status === 'waiting') o.waitingFor = s.waitingFor;
  fs.writeFileSync(s.file, JSON.stringify({ ...o, status, statusUpdatedAt: Date.now() }));
};

// ---------------------------------------------------------------- in the page

// A pointer to follow, the sample folder shown as /home/demo, and no notices that have nothing to do with the film.
const PRELUDE = `(() => {
  const css = document.createElement('style');
  css.textContent = '#filmPtr{position:fixed;left:0;top:0;z-index:99999;width:26px;height:26px;pointer-events:none;transition:transform .7s cubic-bezier(.45,0,.2,1);transform:translate(640px,420px);opacity:0}#filmPtr.seen{opacity:1}#filmPtr.down svg{transform:scale(.8)}#filmPtr svg{transition:transform .12s;transform-origin:4px 3px;display:block}body:not(.film-notices) :is(.toast,.sz-lvl,.sz-unlock){display:none!important}';
  document.head.append(css);
  const p = document.createElement('div');
  p.id = 'filmPtr';
  p.innerHTML = '<svg viewBox="0 0 26 26"><path d="M4 3v18l5-4.6 3.2 7 3.3-1.5-3.2-6.8H19z" fill="#f2e8d8" stroke="#232220" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  document.body.append(p);
  const from = ${JSON.stringify(HOME)};
  const scrub = () => {
    const it = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = it.nextNode()); ) if (n.nodeValue.includes(from)) n.nodeValue = n.nodeValue.split(from).join('/home/demo');
  };
  new MutationObserver(scrub).observe(document.body, { subtree: true, childList: true, characterData: true });
  scrub();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  window.film = {
    sleep,
    async point(sel) {
      const r = document.querySelector(sel).getBoundingClientRect();
      p.classList.add('seen');
      p.style.transform = 'translate(' + (r.left + r.width / 2 - 4) + 'px,' + (r.top + r.height / 2 - 3) + 'px)';
      await sleep(800);
    },
    async click(sel) {
      await this.point(sel);
      p.classList.add('down');
      await sleep(130);
      p.classList.remove('down');
      document.querySelector(sel).click();
    },
    async type(sel, text) {
      const el = document.querySelector(sel);
      el.focus();
      for (const c of text) {
        el.value += c;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(38);
      }
    },
    async until(sel) {
      for (let i = 0; i < 150 && !document.querySelector(sel); i++) await sleep(100);
    },
    zoom(dy) {
      const el = document.querySelector('.sun-label').parentElement;
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true, clientX: 640, clientY: 400 }));
    },
  };
})()`;

// ---------------------------------------------------------------- the app and its recorder

let port = 9300 + (process.pid % 600);
async function open({ width, height }) {
  fs.rmSync(path.join(DATA, 'Local Storage'), { recursive: true, force: true }); // start on the map, not split
  port++;
  const child = spawn(ELECTRON, ['.', `--remote-debugging-port=${port}`], { cwd: REPO, env: appEnv(), stdio: 'ignore' });
  let page;
  for (let i = 0; i < 100 && !page; i++) {
    await wait(200);
    const list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json(), () => []);
    page = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
  }
  if (!page) {
    child.kill();
    throw new Error('the app did not open');
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
  let id = 0;
  const calls = new Map();
  let rec = null;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) {
      const c = calls.get(m.id);
      calls.delete(m.id);
      return m.error ? c.no(new Error(m.error.message)) : c.ok(m.result);
    }
    if (m.method !== 'Page.screencastFrame') return;
    send('Page.screencastFrameAck', { sessionId: m.params.sessionId });
    if (!rec) return;
    const file = path.join(rec.dir, `${String(rec.frames.length).padStart(5, '0')}.png`);
    fs.writeFileSync(file, Buffer.from(m.params.data, 'base64'));
    rec.frames.push({ file, at: m.params.metadata.timestamp });
  };
  const send = (method, params = {}) => new Promise((ok, no) => (calls.set(++id, { ok, no }), ws.send(JSON.stringify({ id, method, params }))));
  const run = async (js) => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${js} })()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await wait(3000);
  await send('Runtime.evaluate', { expression: PRELUDE });
  await run('document.body.classList.remove("unfocused")');
  return {
    run,
    async start() {
      const dir = fs.mkdtempSync(path.join(ROOT, 'film-'));
      rec = { dir, frames: [] };
      await send('Page.startScreencast', { format: 'png', everyNthFrame: 1, maxWidth: width, maxHeight: height });
      rec.t0 = Date.now() / 1000;
    },
    async stop() {
      await send('Page.stopScreencast');
      const done = { ...rec, t1: Date.now() / 1000 };
      rec = null;
      return done;
    },
    async mouse(x, y, click = true) {
      for (const type of click ? ['mouseMoved', 'mousePressed', 'mouseReleased'] : ['mouseMoved']) await send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
    },
    async still(file) {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    },
    async close() {
      const gone = new Promise((r) => child.on('exit', r));
      ws.close();
      child.kill();
      await gone;
    },
  };
}

// The page only sends a picture when something changed: each one stays until the next.
function gif({ frames, t0, t1 }, name, { width, fps = 15 }) {
  if (frames.length < 2) throw new Error(`${name}: nothing was filmed`);
  const list = frames.map((f, i) => `file '${f.file}'\nduration ${Math.max(0.001, (frames[i + 1]?.at ?? Math.max(t1, f.at + 0.05)) - (i ? f.at : Math.min(f.at, t0))).toFixed(4)}`);
  const txt = path.join(path.dirname(frames[0].file), 'list.txt');
  fs.writeFileSync(txt, `${list.join('\n')}\nfile '${frames.at(-1).file}'\n`);
  const out = path.join(OUT, `${name}.gif`);
  const vf = `fps=${fps},scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', txt, '-vf', vf, out]);
  console.log(`✓ ${name}.gif  ${(fs.statSync(out).size / 1e6).toFixed(1)} MB, ${(t1 - t0).toFixed(1)} s, ${frames.length} pictures`);
}

// ---------------------------------------------------------------- the films

const WIDE = { width: 1280, height: 720 };
const FILMS = {
  // a session starts to wait, the star shows it, a click opens its terminal, the answer sends it back to work
  async demo() {
    setStatus('shop-api', 'busy');
    const extra = session('harita-katmani').file; // with one planet fewer the names have room
    fs.renameSync(extra, extra + '.off');
    const app = await open(WIDE);
    await app.run(`dash.setTab('map'); await film.sleep(2500);
      // start when the planet the film is about has its name in sight, clear of the sun (40 s at most)
      const clear = () => {
        const e = [...document.querySelectorAll('.planet-label')].find((x) => x.textContent.includes('shop-api'));
        if (!e || getComputedStyle(e).opacity < 0.6) return false;
        const r = e.getBoundingClientRect();
        const s = document.querySelector('.sun-label').getBoundingClientRect();
        const cx = (s.left + s.right) / 2;
        return r.width > 0 && r.top > 90 && r.bottom < innerHeight - 90 && (r.right < cx - 130 || r.left > cx + 130 || r.top > s.bottom + 30);
      };
      for (let i = 0; i < 400 && !clear(); i++) await film.sleep(100);`);
    await app.start();
    await wait(300);
    setStatus('shop-api', 'waiting');
    await app.run('await film.until(".logo-dot[data-state=waiting].on"); await film.sleep(1500); await film.click("#logo"); await film.sleep(1500); await film.click("#conApprove")');
    setStatus('shop-api', 'busy');
    await app.run('for (let i = 0; i < 40 && document.querySelector(".logo-dot[data-state=waiting].on"); i++) await film.sleep(100); await film.sleep(500); dash.select(null); await film.click(".tab[data-tab=map]"); await film.sleep(1800)');
    gif(await app.stop(), 'demo', { width: 960 });
    await app.close();
    fs.renameSync(extra + '.off', extra);
  },
  // the star by itself, three moments
  async star() {
    for (const s of SESSIONS) setStatus(s.name || s.project, 'idle');
    const app = await open({ width: 260, height: 260 });
    // the button itself, as large as the window
    await app.run(`dash.setTab('git');
      const css = document.createElement('style');
      css.textContent = '#logo{position:fixed;inset:0;z-index:9999;width:100vw;height:100vh;margin:0;padding:24px;border-radius:0;background:var(--surface)}#logo svg{width:100%;height:100%}.rail{position:static!important}.sz-wave,.main{display:none!important}';
      document.head.append(css);
      document.body.append(document.getElementById('logo'));
      await film.sleep(2500)`);
    const look = { width: 260, fps: 25 };
    const each = async (name, act) => {
      await app.start();
      await wait(500);
      await act();
      await wait(1500);
      gif(await app.stop(), name, look);
    };
    await each('star-busy', async () => {
      for (const n of ['weather-app', 'mobile-app', 'api-testleri']) {
        setStatus(n, 'busy');
        await wait(1600);
      }
    });
    await each('star-waiting', async () => {
      setStatus('shop-api', 'waiting');
      await app.run('await film.until(".logo-dot[data-state=waiting].on"); await film.sleep(900)');
    });
    await each('star-level', () => app.run('xpDemo("level", xpLast.season.level + 1); await film.sleep(1200)'));
    await app.close();
  },
  // Tinan sums up, is asked for something, suggests a task, and the task is sent
  async chat() {
    const app = await open(WIDE);
    await app.run('dash.setTab("chat"); await film.sleep(2000)');
    await app.start();
    await app.run(`await film.sleep(500); await film.click('#maStart'); await film.until('#maThread .ch-msg.claude b'); await film.sleep(1300);
      await film.point('#maText'); await film.type('#maText', 'weather-app testleri çalıştırsın'); document.getElementById('maForm').requestSubmit();
      await film.until('.ma-task [data-act=send]'); await film.sleep(900); await film.click('.ma-task [data-act=send]'); await film.sleep(1800)`);
    gif(await app.stop(), 'chat', { width: 960, fps: 12 });
    await app.close();
  },
  // from the map into the branches of a repository; a click shows a branch's commits
  async galaxy() {
    const app = await open(WIDE);
    await app.run(`dash.setTab('map'); await film.sleep(2500)`);
    await app.start();
    await wait(600);
    await app.run(`window.dispatchEvent(new CustomEvent('dash:galaxy', { detail: { id: ${JSON.stringify(session('weather-app').id)} } })); await film.sleep(1500); film.zoom(-500); await film.sleep(1600)`);
    const at = await app.run(`const r = [...document.querySelectorAll('#scene *')].find((e) => !e.children.length && e.textContent.trim() === 'feature/dark-mode').getBoundingClientRect(); return [r.left + r.width / 2, r.top - 11]`); // the planet, above its name
    await app.mouse(...at);
    await wait(500);
    await app.mouse(900, 640, false);
    await wait(3200);
    gif(await app.stop(), 'galaxy', { width: 960 });
    await app.close();
  },
  async sezon() {
    const app = await open(WIDE);
    await app.run('dash.setTab("xp"); document.getElementById("filmPtr").remove(); await film.sleep(3000); document.body.classList.add("film-notices")');
    await app.start();
    await app.run('await film.sleep(600); xpDemo("levelup"); await film.sleep(5000)');
    gif(await app.stop(), 'sezon', { width: 960 });
    await app.close();
  },
  async themes() {
    const app = await open(WIDE);
    await app.run('document.getElementById("filmPtr").remove(); dash.setTab("terminal"); if (dash.settings().rankColors !== false) document.getElementById("rankColors").click(); await film.sleep(1500)');
    for (const id of ['agentinan', 'rose-pine', 'gruvbox', 'solarized']) {
      await app.run(`themes.apply(${JSON.stringify(id)}); await film.sleep(900)`);
      await app.still(path.join(OUT, `theme-${id}.png`));
    }
    await app.close();
  },
};

(async () => {
  let failed = 0;
  const tick = { k: 0 };
  const timer = setInterval(() => SESSIONS.some((s) => s.status === 'busy') && liveTick(tick.k++), 1300);
  try {
    build();
    fs.mkdirSync(OUT, { recursive: true });
    const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(FILMS);
    const first = SESSIONS.map((s) => s.status);
    for (const n of names) {
      if (!FILMS[n]) throw new Error(`no film "${n}" (choose from: ${Object.keys(FILMS).join(', ')})`);
      SESSIONS.forEach((s, i) => setStatus(s.name || s.project, first[i]));
      await FILMS[n]();
    }
  } catch (e) {
    failed = 1;
    console.error(e);
  } finally {
    clearInterval(timer);
    cleanup();
  }
  process.exit(failed);
})();
