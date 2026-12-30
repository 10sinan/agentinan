#!/usr/bin/env node
'use strict';
// Measures Agentinan's CPU and memory on sample data (the world scripts/sample-data.js builds: sample projects,
// sessions, transcripts and a stand-in `claude`), never on your own ~/.claude.
//   node scripts/measure.js                 both scenarios: no sessions ("boş") and 5 sessions, 8 s per state
//   node scripts/measure.js --secs 15       longer samples
//   node scripts/measure.js --only 5        one scenario (boş | 5)
//   node scripts/measure.js --json out.json also write the raw numbers
//   node scripts/measure.js --tabs map,chat only these tabs (map, chat, terminal, git, xp)
//   node scripts/measure.js --css '.x{animation:none!important}'   A/B: the same run with a style added to the page
//   node scripts/measure.js --wayland       native Wayland instead of X11 through XWayland (see below)
//   node scripts/measure.js --long 60       memory over time instead: every minute for 60 min per tab (default tabs:
//                                           map,chat; 5 sessions), after a garbage collection, to see whether it keeps growing
//   MEASURE_DEBUG=1 node scripts/measure.js also print the CSS animations running in each state
// For each tab (Harita, Sohbet, Terminal, Git, Sezon) and window state (visible, hidden, minimized) it reports the
// CPU of the main, renderer and GPU processes (from /proc; 100 = one core) and their memory, plus the frames the page
// got in a second (fps), its DOM size and running CSS animations, the time one snapshot takes in the main process and
// the snapshot bytes sent to the page per second.
// With 5 sessions a busy one keeps getting new transcript lines (like a working Claude), as in the screenshots.
// The app runs in a window on your screen while it measures; the numbers are noisy if the computer is busy. A
// "visible" row with fps near 0 was not drawn (the window was not on screen): run again with it uncovered.
const fs = require('fs');
const path = require('path');

const TABS = [
  ['map', 'Harita'],
  ['chat', 'Sohbet'],
  ['terminal', 'Terminal'],
  ['git', 'Git'],
  ['xp', 'Sezon'],
];
const STATES = ['görünür', 'gizli', 'küçültülmüş'];

if (process.versions.electron && process.type === 'browser') driver();
else orchestrate();

// ---------------------------------------------------------------- inside Electron: drive the app and sample it
function driver() {
  const { app, BrowserWindow } = require('electron');
  const secs = Number(process.env.MEASURE_SECS) || 8;
  const out = process.env.MEASURE_OUT;
  const long = Number(process.env.MEASURE_LONG) || 0; // minutes per tab, for the memory-over-time run
  // "visible" must mean drawn even when other windows cover it on your desktop while it measures
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  // the memory run collects garbage before each sample (window.gc in the page, gc here), so only memory still held counts
  let gc = () => {};
  if (long) {
    app.commandLine.appendSwitch('js-flags', '--expose-gc');
    app.commandLine.appendSwitch('enable-precise-memory-info'); // performance.memory unrounded
    require('v8').setFlagsFromString('--expose-gc');
    gc = require('vm').runInNewContext('gc');
  }

  // time the main process's own work without touching the app's code
  const timed = (proto, name, key) => {
    const fn = proto[name];
    proto[name] = function (...a) {
      const t = process.hrtime.bigint();
      try {
        return fn.apply(this, a);
      } finally {
        const ms = Number(process.hrtime.bigint() - t) / 1e6;
        stats[key].n++;
        stats[key].ms += ms;
      }
    };
  };
  const stats = { snapshot: { n: 0, ms: 0 }, xp: { n: 0, ms: 0 }, sent: { n: 0, bytes: 0 } };
  timed(require('../src/collector').Collector.prototype, 'snapshot', 'snapshot');
  timed(require('../src/xp').XpTracker.prototype, 'compute', 'xp');
  app.on('browser-window-created', (_e, w) => {
    const send = w.webContents.send.bind(w.webContents);
    w.webContents.send = (ch, payload) => {
      if (ch === 'snapshot' || ch === 'xp') {
        stats.sent.n++;
        stats.sent.bytes += Buffer.byteLength(JSON.stringify(payload) || '');
      }
      return send(ch, payload);
    };
  });
  require('../src/main.js');

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const reset = () => {
    for (const k of Object.keys(stats)) for (const f of Object.keys(stats[k])) stats[k][f] = 0;
  };
  // CPU time from /proc (utime + stime, in clock ticks of 1/100 s): steadier than percentCPUUsage
  const ticks = (pid) => {
    try {
      const f = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
      return Number(f[11]) + Number(f[12]);
    } catch {
      return 0;
    }
  };
  const cpuStart = () => new Map(app.getAppMetrics().map((p) => [p.pid, ticks(p.pid)]));
  const byType = (metrics, start, ms) => {
    const m = { main: { cpu: 0, mem: 0 }, renderer: { cpu: 0, mem: 0 }, gpu: { cpu: 0, mem: 0 }, other: { cpu: 0, mem: 0 } };
    for (const p of metrics) {
      const k = p.type === 'Browser' ? 'main' : p.type === 'Tab' ? 'renderer' : p.type === 'GPU' ? 'gpu' : 'other';
      m[k].cpu += start.has(p.pid) ? ((ticks(p.pid) - start.get(p.pid)) * 10 * 100) / ms : 0; // % of one core
      m[k].mem += p.memory.workingSetSize / 1024; // MB
    }
    return m;
  };

  app.whenReady().then(async () => {
    while (!BrowserWindow.getAllWindows().length) await wait(100);
    const win = BrowserWindow.getAllWindows()[0];
    const page = (js) => win.webContents.executeJavaScript(js).catch(() => null);
    await wait(8000); // start-up, first snapshots, first XP picture
    if (process.env.MEASURE_CSS) await win.webContents.insertCSS(process.env.MEASURE_CSS); // A/B: try a style change without editing the app
    const rows = [];
    const onlyTabs = (process.env.MEASURE_TABS || '').split(',').filter(Boolean);
    if (long) {
      for (const [tab, label] of TABS.filter(([t]) => (onlyTabs.length ? onlyTabs : ['map', 'chat']).includes(t))) {
        win.show();
        await page(`window.dash.setTab(${JSON.stringify(tab)})`);
        for (let min = 0; min <= long; min++) {
          if (min) await wait(60_000);
          gc();
          const dom = await page(
            `(() => { if (window.gc) window.gc(); return { nodes: document.getElementsByTagName('*').length, heap: performance.memory.usedJSHeapSize / 1048576 }; })()`,
          );
          const metrics = app.getAppMetrics();
          const m = byType(metrics, new Map(), 1);
          // where resident memory sits (/proc/<pid>/status): anonymous (malloc, V8) or shared (GPU and compositor buffers)
          const rss = (type, field) =>
            metrics
              .filter((p) => p.type === type)
              .reduce((s, p) => {
                try {
                  return s + Number(fs.readFileSync(`/proc/${p.pid}/status`, 'utf8').match(new RegExp(`${field}:\\s+(\\d+)`))[1]) / 1024;
                } catch {
                  return s;
                }
              }, 0);
          const mu = process.memoryUsage();
          rows.push({
            tab: label,
            min,
            main: m.main.mem,
            renderer: m.renderer.mem,
            gpu: m.gpu.mem,
            mainAnon: rss('Browser', 'RssAnon'),
            rendererAnon: rss('Tab', 'RssAnon'),
            rendererShmem: rss('Tab', 'RssShmem'),
            mainHeap: mu.heapUsed / 1048576,
            mainExternal: (mu.external + mu.arrayBuffers) / 1048576,
            pageHeap: dom && dom.heap,
            nodes: dom && dom.nodes,
          });
          fs.writeFileSync(out, JSON.stringify(rows)); // kept so far, should the app or the display die mid-run
          if (min % 10 === 0) console.error(`  ${label} · ${min}. dk`);
        }
      }
      fs.writeFileSync(out, JSON.stringify(rows));
      app.exit(0);
      return;
    }
    for (const [tab, label] of TABS.filter(([t]) => !onlyTabs.length || onlyTabs.includes(t))) {
      for (const state of STATES) {
        win.show();
        if (win.isMinimized()) win.restore();
        await page(`window.dash.setTab(${JSON.stringify(tab)})`);
        if (state === 'gizli') win.hide();
        if (state === 'küçültülmüş') win.minimize();
        await wait(3000); // let it settle
        const start = cpuStart();
        const t0 = Date.now();
        reset();
        await wait(secs * 1000);
        const m = byType(app.getAppMetrics(), start, Date.now() - t0);
        // frames the page got in one second, after the sample (a counter during it would itself ask for frames): about 0
        // means the window was not on screen and the "visible" numbers don't count
        const fps = await page('new Promise((r) => { let n = 0; const t = performance.now(); const f = () => (performance.now() - t < 1000 ? (n++, requestAnimationFrame(f)) : r(n)); requestAnimationFrame(f); setTimeout(() => r(n), 1500); })');
        const dom = await page(
          `({ nodes: document.getElementsByTagName('*').length, heap: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : 0, vis: document.visibilityState, anims: document.getAnimations().filter((a) => a.playState === 'running').length, animNames: document.getAnimations().filter((a) => a.playState === 'running').map((a) => (a.animationName || '?') + ' @' + (a.effect.target.className.baseVal ?? a.effect.target.className)) })`,
        );
        rows.push({
          tab: label,
          state,
          minimized: win.isMinimized(),
          visible: win.isVisible(),
          ...m,
          dom,
          fps,
          snapshotMs: stats.snapshot.n ? stats.snapshot.ms / stats.snapshot.n : 0,
          snapshots: stats.snapshot.n,
          xpMs: stats.xp.n ? stats.xp.ms / stats.xp.n : 0,
          sentKBs: stats.sent.bytes / 1024 / secs,
        });
        console.error(`  ${label} · ${state}`, process.env.MEASURE_DEBUG ? JSON.stringify(dom && dom.animNames) : '');
      }
    }
    win.show();
    fs.writeFileSync(out, JSON.stringify(rows));
    app.exit(0);
  });
}

// ---------------------------------------------------------------- outside: build the sample world, run, print
function orchestrate() {
  const { spawn } = require('child_process');
  const arg = (name) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : null;
  };
  const secs = Number(arg('--secs')) || 8;
  const only = arg('--only');
  const jsonOut = arg('--json');
  const long = Number(arg('--long')) || 0;
  const longTabs = (arg('--tabs') || 'map,chat').split(',').filter(Boolean).length;
  const W = require('./sample-data');

  // 5 sessions: the sample's own ones minus the VS Code one and the second one in weather-app
  const extra = W.SESSIONS.filter((s) => s.vscode || s.name === 'harita-katmani');
  const SCEN = [
    { name: 'boş', off: W.SESSIONS },
    { name: '5', off: extra, live: true },
  ].filter((s) => (long ? s.name === '5' : !only || s.name === only || (only === 'bos' && s.name === 'boş')));

  async function run(sc) {
    for (const s of sc.off) fs.renameSync(s.file, s.file + '.off');
    fs.rmSync(path.join(W.DATA, 'Local Storage'), { recursive: true, force: true }); // default tab, not split
    const file = path.join(W.ROOT, `measure-${Date.now()}.json`);
    const env = {
      ...process.env,
      HOME: W.HOME,
      CLAUDE_CONFIG_DIR: W.CLAUDE,
      XDG_CONFIG_HOME: W.CONFIG,
      XDG_CACHE_HOME: path.join(W.ROOT, 'cache'),
      MEASURE_OUT: file,
      MEASURE_SECS: String(secs),
      MEASURE_TABS: arg('--tabs') || '',
      MEASURE_CSS: arg('--css') || '',
      MEASURE_LONG: String(long),
    };
    env.XDG_DATA_HOME = process.env.XDG_DATA_HOME || path.join(require('os').homedir(), '.local', 'share');
    delete env.ELECTRON_RUN_AS_NODE;
    console.error(`senaryo: ${sc.name === 'boş' ? 'oturum yok' : `${W.SESSIONS.length - sc.off.length} oturum`}`);
    // X11 (through XWayland) by default: Wayland stops drawing a window that is covered or on another workspace, so the
    // "visible" numbers would depend on what else is on your screen. --wayland measures the native way.
    // A memory run needs no drawing: it runs native, so a restart of XWayland can't end it.
    const x11 = !long && !process.argv.includes('--wayland') && process.env.DISPLAY ? ['--ozone-platform=x11'] : [];
    const child = spawn(W.ELECTRON, [...x11, path.join(__dirname, 'measure.js')], { cwd: W.REPO, env, stdio: ['ignore', 'ignore', 'inherit'] });
    let k = 0;
    const tick = sc.live ? setInterval(() => W.liveTick(k++), 1300) : null;
    const kill = setTimeout(() => child.kill(), (long ? longTabs * (long + 2) * 60 : TABS.length * STATES.length * (secs + 6)) * 1000 + 60_000);
    await new Promise((r) => child.on('exit', r));
    clearInterval(tick);
    clearTimeout(kill);
    for (const s of sc.off) fs.renameSync(s.file + '.off', s.file);
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  }

  const f1 = (n) => (n || 0).toFixed(1);
  const f0 = (n) => Math.round(n || 0);
  function table(name, rows) {
    const lines = [
      `### ${name === 'boş' ? 'Oturum yok' : '5 oturum'} (${secs} sn örnek; CPU %, 100 = bir çekirdek; bellek MB)`,
      '',
      '| Sekme | Pencere | Sayfa | Ana CPU | Renderer CPU | GPU CPU | Toplam CPU | fps | Ana MB | Renderer MB | GPU MB | DOM düğümü | Animasyon | Snapshot ms | Sayfaya KB/sn |',
      '|---|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|',
    ];
    for (const r of rows) {
      const total = r.main.cpu + r.renderer.cpu + r.gpu.cpu + r.other.cpu;
      const st = r.state === 'küçültülmüş' && !r.minimized ? 'küçültülmüş?' : r.state;
      lines.push(
        `| ${r.tab} | ${st} | ${r.dom ? r.dom.vis : '—'} | ${f1(r.main.cpu)} | ${f1(r.renderer.cpu)} | ${f1(r.gpu.cpu)} | ${f1(total)} | ${r.fps ?? '—'} | ${f0(r.main.mem)} | ${f0(r.renderer.mem)} | ${f0(r.gpu.mem)} | ${r.dom ? r.dom.nodes : '—'} | ${r.dom ? r.dom.anims : '—'} | ${f1(r.snapshotMs)} | ${f1(r.sentKBs)} |`,
      );
    }
    return lines.join('\n');
  }
  const COL_NAMES = {
    main: 'Ana MB',
    renderer: 'Renderer MB',
    gpu: 'GPU MB',
    mainAnon: 'Ana anon MB',
    rendererAnon: 'Renderer anon MB',
    rendererShmem: 'Renderer paylaşımlı MB',
    mainHeap: 'Ana heap MB',
    mainExternal: 'Ana Buffer MB',
    pageHeap: 'Sayfa heap MB',
    nodes: 'DOM düğümü',
  };
  // memory over time: some of the samples, and the growth per hour after the first minutes of warming up
  function longTable(rows) {
    const out = [];
    for (const tab of [...new Set(rows.map((r) => r.tab))]) {
      const rs = rows.filter((r) => r.tab === tab);
      const base = rs.find((r) => r.min === (long >= 20 ? 5 : 1)) || rs[0]; // after warming up
      const last = rs[rs.length - 1];
      const step = Math.max(1, Math.round(long / 6));
      const shown = rs.filter((r) => r.min === 0 || r.min === base.min || r.min % step === 0 || r === last);
      const cols = ['main', 'renderer', 'gpu', 'mainAnon', 'rendererAnon', 'rendererShmem', 'mainHeap', 'mainExternal', 'pageHeap', 'nodes'].filter((k) => k in rs[0]);
      out.push(
        `### ${tab} · ${long} dk, 5 oturum (MB; heap'ler çöp toplamadan sonra)`,
        '',
        `| Dakika | ${cols.map((k) => COL_NAMES[k]).join(' | ')} |`,
        `|--:|${cols.map(() => '--:').join('|')}|`,
        ...shown.map((r) => `| ${r.min} | ${cols.map((k) => (k === 'nodes' ? f0(r[k]) : f1(r[k]))).join(' | ')} |`),
        `| **${base.min}. dk sonrası, saatte** | ${cols
          .map((k) => {
            const d = ((last[k] - base[k]) * 60) / Math.max(1, last.min - base.min);
            return `${d >= 0 ? '+' : ''}${k === 'nodes' ? f0(d) : f1(d)}`;
          })
          .join(' | ')} |`,
        '',
      );
    }
    return out.join('\n');
  }

  (async () => {
    const all = {};
    try {
      W.build();
      for (const sc of SCEN) all[sc.name] = await run(sc);
    } finally {
      for (const p of W.sleepers) p.kill();
      fs.rmSync(W.ROOT, { recursive: true, force: true });
    }
    for (const [name, rows] of Object.entries(all)) console.log(rows ? (long ? longTable(rows) : table(name, rows) + '\n') : `### ${name}: ölçüm alınamadı\n`);
    if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(all, null, 2));
    process.exitCode = Object.values(all).every(Boolean) ? 0 : 1;
  })();
}
