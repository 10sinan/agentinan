const { app, BrowserWindow, ipcMain, Notification, shell, clipboard, Menu, dialog, Tray, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const { Collector, CLAUDE_DIR } = require('./collector');
const { ClosedChats } = require('./closedchats');
const { SpendLog } = require('./spendlog');
const { XpTracker } = require('./xp');
const { XpLedger } = require('./xpledger');
const { Terminals, claudeBin, childEnv } = require('./terminals');
const { Shells } = require('./shells');
const { findLinks } = require('./links');
const { Git } = require('./git');
const { Monitor } = require('./monitor');
const { Limits } = require('./limits');
const { trayIcon } = require('./trayicon');
const { guardIpc } = require('./ipc-guard');
const { isDirectory } = require('./safepath');
const { sanitize } = require('./settings-schema');
const { writeFileAtomic } = require('./atomic');
const { ownSessionList } = require('./ownsessions');
const { CommandQueue, atPrompt } = require('./cmdqueue');
const { ClearedSessions } = require('./cleared');
const { parseBgList, bgListJson, seedBg, ownRestoreList, shellRestoreList } = require('./bgsessions');
const { promptLine } = require('./promptline');
const { MainAgent, recentSessions, runClaude } = require('./mainagent');

app.commandLine.appendSwitch('ozone-platform-hint', 'auto'); // native Wayland when available (Fedora's default session)
// One data folder (~/.config/agentinan) for both `npm start` and the packaged app, whose name is "Agentinan":
// otherwise switching to the package would start with empty settings.
app.setPath('userData', path.join(app.getPath('appData'), 'agentinan'));

const POLL_MS = 1500; // while the window is on screen
const POLL_HIDDEN_MS = 5000; // hidden to the tray or minimized: notifications and the tray still work, just a little later
const DEFAULTS = {
  notifyWaiting: true,
  notifyDone: true,
  quality: 'high',
  theme: 'agentinan',
  gitRepos: [],
  // a process "strains the PC" when it uses hogCpu % of a core for hogSecs seconds, or hogMem % of the RAM
  hogAlert: true,
  hogCpu: 90,
  hogSecs: 15,
  hogMem: 30,
  hogIgnore: [],
  notifyLimits: true, // when the 5-hour or weekly limit passes 80% and 95%
  trayKeep: true, // closing the window leaves Agentinan running in the tray
  restoreOwn: true, // resume the sessions Agentinan ran itself when it starts again
  restoreShells: true, // reopen the drawer's terminals (same folders, fresh shells) when it starts again
  xp: true, // the XP tab: weekly seasons, levels and badges worked out from the transcripts
  notifyXp: true, // a notification on a level-up or a new badge
  rankColors: true, // the page's accent colour follows the Sezon rank
  mainAgent: false, // the Ana agent in the Sohbet tab: it uses tokens, so it is switched on there
  oddEvents: true, // the strange events of the highest ranks, on the map and the Sezon tab
  keys: { dock: 'Ctrl+Q', newSession: 'Ctrl+Shift+N' }, // keyboard shortcuts, changeable in Settings
  uiScale: 100, // the whole window's text size, %
  termFont: 13, // the terminals' font, px
};

let win = null;
let settings = { ...DEFAULTS };
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

function loadSettings() {
  try {
    settings = { ...DEFAULTS, ...sanitize(JSON.parse(fs.readFileSync(settingsFile(), 'utf8')), { internal: true }) };
  } catch {}
}

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    writeFileAtomic(settingsFile(), JSON.stringify(settings, null, 2), { json: true });
  } catch {}
}

// The whole window's text size (Settings, or Ctrl + / Ctrl -): Chromium's page zoom, so everything scales together.
function applyZoom() {
  if (win && !win.isDestroyed()) win.webContents.setZoomFactor((settings.uiScale || 100) / 100);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 900,
    minHeight: 560,
    backgroundColor: '#070a14',
    title: 'Agentinan',
    icon: path.join(__dirname, '..', 'renderer', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // The page never navigates and never opens windows: whatever tries to is refused.
  win.webContents.on('did-finish-load', applyZoom);
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('will-redirect', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-attach-webview', (e) => e.preventDefault()); // no <webview> at all
  // The page asks for nothing (camera, location, notifications go through the main process): every request is refused.
  const ses = win.webContents.session;
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  win.webContents.on('console-message', (e) => {
    if (e.level === 'warning' || e.level === 'error') console.error(`[page] ${e.message} (${e.sourceId}:${e.lineNumber})`);
  });
  // with the tray on, closing the window only hides it: sessions are still watched and notifications still come
  win.on('close', (e) => {
    if (!quitting && tray && settings.trayKeep) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => (win = null));
  for (const ev of ['show', 'restore']) win.on(ev, () => lastSnap && poll()); // catch up at once when the window comes back
}

function showWindow(sessionId) {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (sessionId) win.webContents.send('select', sessionId);
}

// ---------- tray: a sun coloured by the sessions' state, with the sessions in its menu ----------
let tray = null;
let quitting = false;
let stopping = null; // set in will-quit: 'waiting' for the terminals to end, then 'done'
let traySig = '';
const STATE_LABEL = { waiting: 'seni bekliyor', busy: 'çalışıyor', idle: 'boşta', shell: 'arka planda çalışıyor', sleeping: 'uykuda' };
const STATE_DOT = { waiting: '●', busy: '◐', idle: '○', sleeping: '◌' };

function trayImage(state) {
  const img = nativeImage.createFromBuffer(trayIcon(state, 32));
  img.addRepresentation({ scaleFactor: 2, buffer: trayIcon(state, 64) });
  return img;
}

function createTray() {
  try {
    tray = new Tray(trayImage('idle'));
  } catch (e) {
    console.error('tray failed', e);
    tray = null;
    return;
  }
  tray.on('click', () => showWindow());
  updateTray(lastSnap, true);
}

function updateTray(snap, force) {
  if (!tray) return;
  const sessions = (snap && snap.sessions) || [];
  const waiting = sessions.filter((s) => s.status === 'waiting');
  const busy = sessions.filter((s) => s.status === 'busy');
  const state = waiting.length ? 'waiting' : busy.length ? 'busy' : 'idle';
  const cost = snap && snap.today ? `$${snap.today.cost.toFixed(2)}` : '';
  const sig = JSON.stringify([state, settings.trayKeep, cost, sessions.map((s) => [s.id, s.name, s.status])]);
  if (sig === traySig && !force) return;
  traySig = sig;
  tray.setImage(trayImage(state));
  const parts = [waiting.length && `${waiting.length} bekliyor`, busy.length && `${busy.length} çalışıyor`].filter(Boolean);
  tray.setToolTip(`Agentinan · ${parts.length ? parts.join(' · ') : 'hepsi boşta'}${cost ? ` · bugün ${cost}` : ''}`);
  // waiting sessions first: they are what the tray is for
  const rest = sessions.filter((s) => s.status !== 'waiting' && s.status !== 'busy');
  const order = [...waiting, ...busy, ...rest.filter((s) => !s.dormant), ...rest.filter((s) => s.dormant)]; // sleeping ones last
  const items = order.map((s) => ({
    label: `${STATE_DOT[s.status] || '○'}  ${s.name} — ${STATE_LABEL[s.status] || s.status}`,
    click: () => showWindow(s.id),
  }));
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Agentinan${cost ? ` · bugün ${cost}` : ''}`, enabled: false },
      { type: 'separator' },
      ...(items.length ? items : [{ label: 'Açık oturum yok', enabled: false }]),
      { type: 'separator' },
      { label: 'Pencereyi göster', click: () => showWindow() },
      {
        label: 'Kapatınca tepside kalsın',
        type: 'checkbox',
        checked: !!settings.trayKeep,
        click: (mi) => {
          settings.trayKeep = mi.checked;
          saveSettings();
          if (win && !win.isDestroyed()) win.webContents.send('settings-changed');
        },
      },
      {
        label: 'Çıkış',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}

function notify(title, body, sessionId) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: false });
  n.on('click', () => showWindow(sessionId));
  n.show();
}

const spendLog = new SpendLog(path.join(app.getPath('userData'), 'deleted-spend.json')); // what deleted conversations had cost
const collector = new Collector({ deletedSpend: () => spendLog.rows });
const closedChats = new ClosedChats(path.join(CLAUDE_DIR, 'projects'));
const toWindow = (ch, payload) => {
  if (win && !win.isDestroyed()) win.webContents.send(ch, payload);
};
const terminals = new Terminals(toWindow);
const shells = new Shells(toWindow); // the plain terminals in the bottom drawer

// Marks the sessions Agentinan can send commands to: background sessions, and the ones it runs itself.
function annotate(snap) {
  const own = terminals.ownPids();
  for (const s of snap.sessions) {
    if (s.kind === 'bg' && s.jobId) s.control = `bg:${s.jobId}`;
    else if (own.has(s.pid)) s.control = own.get(s.pid);
    else s.control = null;
  }
  return snap;
}
// Sessions Agentinan runs itself end with the app; remember them so the next start can resume them.
// Background sessions seen so far. Their process ends when the computer shuts down, and Claude Code retires one
// that sat idle for a long time; Agentinan keeps showing those as sleeping (`dormant`), and `claude attach <jobId>`
// wakes one up when its terminal is opened or a command is sent to it. Closing or deleting a session forgets it.
const bgFile = () => path.join(app.getPath('userData'), 'bg-sessions.json');
let bgKnown = null; // jobId → { id, jobId, cwd, name, at }
let bgSaved = '';
const bgForgotten = new Set(); // closed or deleted in this run: not remembered again while its process winds down
function loadBgKnown() {
  bgKnown = new Map();
  try {
    bgKnown = parseBgList(fs.readFileSync(bgFile(), 'utf8'));
  } catch (e) {
    // first run with this list: pick up the recent ones Claude Code still has (~/.claude/jobs/<jobId>/state.json)
    if (e.code === 'ENOENT') bgKnown = seedBg(path.join(CLAUDE_DIR, 'jobs'));
  }
  bgSaved = JSON.stringify([...bgKnown.values()]);
}
function forgetBg(jobId) {
  bgForgotten.add(jobId);
  if (bgKnown?.delete(jobId)) saveBgKnown();
}
function saveBgKnown() {
  const text = bgListJson(bgKnown);
  if (text === bgSaved) return;
  try {
    writeFileAtomic(bgFile(), text, { json: true });
    bgSaved = text;
  } catch (e) {
    console.error('background sessions not saved', e);
  }
}
const jobExists = (jobId) => /^[A-Za-z0-9_-]+$/.test(jobId) && fs.existsSync(path.join(CLAUDE_DIR, 'jobs', jobId, 'state.json'));
// Remembers the live background sessions and adds the sleeping ones to the snapshot.
function addDormant(snap) {
  if (!bgKnown) loadBgKnown();
  const now = Date.now();
  const live = new Set();
  for (const s of snap.sessions) {
    if (s.kind !== 'bg' || !s.jobId || bgForgotten.has(s.jobId)) continue;
    live.add(s.jobId);
    live.add(s.id);
    const prev = bgKnown.get(s.jobId);
    // `at` moves at most once a minute so the file isn't rewritten on every poll
    if (!prev || prev.id !== s.id || prev.cwd !== s.cwd || prev.name !== s.name || now - prev.at > 60_000) bgKnown.set(s.jobId, { id: s.id, jobId: s.jobId, cwd: s.cwd, name: s.name, at: now });
  }
  for (const [jobId, e] of bgKnown) {
    if (live.has(jobId) || live.has(e.id)) continue;
    if (!jobExists(jobId)) {
      bgKnown.delete(jobId); // removed with `claude rm`: nothing left to wake
      continue;
    }
    const d = collector.dormant(e);
    if (!d) continue;
    d.control = `bg:${jobId}`;
    snap.sessions.push(d);
  }
  saveBgKnown();
  return snap;
}
const ownFile = () => path.join(app.getPath('userData'), 'own-sessions.json');
const shellsFile = () => path.join(app.getPath('userData'), 'shells.json');
let pendingShells = []; // folders of the drawer's terminals from last time; the page asks for them once
let lastOwnJson = null;
// Writes the list of own sessions when it changed. Also called on every poll, so a crash, a kill or a logout that
// skips will-quit does not lose the sessions.
function persistOwnSessions() {
  const terms = terminals.ownTerms();
  if (!lastSnap && !terms.length) return; // nothing known yet: keep the saved list
  const json = JSON.stringify(ownSessionList(terms, lastSnap?.sessions));
  if (json === lastOwnJson) return;
  try {
    writeFileAtomic(ownFile(), json, { json: true });
    lastOwnJson = json;
  } catch (e) {
    console.error('own sessions not saved', e);
  }
}
function saveOwnSessions() {
  persistOwnSessions();
  try {
    // folders the page has not asked for yet (a quick quit after the start) are kept, not forgotten
    const cwds = shells.cwds();
    writeFileAtomic(shellsFile(), JSON.stringify(cwds.length ? cwds : pendingShells), { json: true });
  } catch (e) {
    console.error('terminals not saved', e);
  }
}
function restoreOwnSessions() {
  let list = [];
  try {
    list = JSON.parse(fs.readFileSync(ownFile(), 'utf8'));
    if (settings.restoreOwn === false) fs.unlinkSync(ownFile()); // otherwise it stays until a save replaces it
  } catch {}
  if (settings.restoreOwn !== false) for (const s of ownRestoreList(list)) terminals.resume(s?.id, s?.cwd);
  try {
    const cwds = JSON.parse(fs.readFileSync(shellsFile(), 'utf8'));
    fs.unlinkSync(shellsFile());
    if (settings.restoreShells !== false && Array.isArray(cwds)) pendingShells = shellRestoreList(cwds);
  } catch {}
}
let prev = null; // sessionId → status from the last poll
let lastSnap = null;
const gitApi = new Git();
const monitor = new Monitor();
let hogs = [];
let limits = null; // created once the app knows its data folder
let cmdQueue = null; // "Bitince gönder" commands (src/cmdqueue.js), created with the data folder too
const cleared = new ClearedSessions();
let mainAgent = null; // the Ana agent in the Sohbet tab (src/mainagent.js), created with the data folder too
let mainAgentDir = ''; // the empty folder its claude runs in
const limitNotified = new Map(); // window → { resetsAt, level } already announced

// XP: recomputed at most every few seconds (only appended transcript lines are read); the page gets it when it changed.
// The events are kept in <data folder>/xp as well, for when Claude Code deletes the transcripts.
const xpTracker = new XpTracker(path.join(CLAUDE_DIR, 'projects'), new XpLedger(path.join(app.getPath('userData'), 'xp')));
let xpAt = 0;
function pollXp(force) {
  if (settings.xp === false) return null;
  const now = Date.now();
  if (!force && now - xpAt < 4000) return xpTracker.last;
  xpAt = now;
  const prev = xpTracker.last;
  let r;
  try {
    r = xpTracker.compute(now);
  } catch (e) {
    console.error('xp failed', e);
    return prev;
  }
  if (!r.changed) return r.data;
  const x = r.data;
  if (prev && !r.restored && settings.notifyXp !== false) {
    if (prev.season.start === x.season.start && x.season.level > prev.season.level) notify(`Seviye ${x.season.level}! ${x.season.rank}`, `Bu sezon ${x.season.xp.toLocaleString('tr-TR')} XP`, null);
    const had = new Set(prev.badges.filter((b) => b.earnedAt).map((b) => b.id));
    for (const b of x.badges) if (b.earnedAt && !had.has(b.id)) notify(`Yeni rozet: ${b.name}`, b.desc, null);
    const doneBefore = new Set((prev.quests || []).filter((q) => q.doneAt).map((q) => q.id));
    if (prev.questsEnd === x.questsEnd)
      for (const q of x.quests || []) if (q.doneAt && !doneBefore.has(q.id)) notify(`Günlük görev tamam: ${q.text}`, `+${q.xp} XP`, null);
  }
  if (win && !win.isDestroyed()) win.webContents.send('xp', x);
  return x;
}

// the page sees a queue change at once, without waiting for the next snapshot
function resendQueue() {
  if (!lastSnap || !cmdQueue || !win || win.isDestroyed()) return;
  lastSnap.queue = cmdQueue.toJSON();
  win.webContents.send('snapshot', lastSnap);
}

function createMainAgent() {
  const dir = path.join(app.getPath('userData'), 'main-agent');
  try {
    fs.mkdirSync(dir, { recursive: true });
    mainAgentDir = fs.realpathSync(dir); // as Claude Code reports it
  } catch (e) {
    console.error('main agent folder not created', e);
  }
  mainAgent = new MainAgent({
    run: (prompt) => runClaude({ bin: claudeBin(), cwd: mainAgentDir, env: childEnv() }, prompt),
    sessions: () => lastSnap?.sessions || [],
    answerOf: (s) => collector.chat(s.id, s.cwd, 1).turns[0]?.claude,
    changed: (state) => toWindow('main-agent', state),
  });
  if (settings.mainAgent) mainAgent.start(false);
}

function poll() {
  if (stopping) return; // the terminals are going away: a poll would save an empty list of own sessions
  let snap;
  try {
    snap = collector.snapshot();
    // the Ana agent's own runs are registered like any session while they last (seconds): not one of the user's
    if (mainAgentDir) snap.sessions = snap.sessions.filter((s) => s.cwd !== mainAgentDir);
    addDormant(annotate(snap));
    snap.recent = recentSessions(snap.sessions).map((s) => s.id); // "Şu an" above the Ana agent
    snap.links = findLinks(snap.sessions);
    snap.cleared = cleared.update(snap.sessions); // the page moves their notes
    for (const { from, to } of snap.cleared) cmdQueue?.move(from, to);
  } catch (e) {
    console.error('snapshot failed', e);
    return;
  }
  const now = new Map(snap.sessions.map((s) => [s.id, s.status]));
  if (prev) {
    const focused = win && win.isFocused();
    for (const s of snap.sessions) {
      const was = prev.get(s.id);
      if (!was || was === s.status) continue;
      if (s.status === 'waiting' && settings.notifyWaiting) {
        notify(`${s.name} seni bekliyor`, s.waitingFor ? `Bekliyor: ${s.waitingFor}` : 'Onay ya da cevap gerekiyor', s.id);
      } else if (was === 'busy' && atPrompt(s.status) && settings.notifyDone && !focused) {
        notify(`${s.name} bitirdi`, s.lastText || 'Sıra sende', s.id);
      }
    }
  }
  prev = now;

  if (limits) snap.limits = limits.read();

  // "Bitince gönder": a session that has just finished gets the next command waiting for it
  if (cmdQueue) {
    const due = cmdQueue.due(snap.sessions, snap.limits);
    for (const s of cmdQueue.finished) mainAgent?.finished(s); // also turns too quick to be seen busy
    for (const c of due) {
      if (!terminals.sendLine(c.control, c.text)) {
        cmdQueue.putBack(c.id, c.text);
        continue;
      }
      const s = snap.sessions.find((x) => x.id === c.id);
      if (settings.notifyDone) notify(`${s ? s.name : 'Oturum'}: sıradaki komut gönderildi`, c.text, c.id);
    }
    snap.queue = cmdQueue.toJSON();
    snap.limitHeld = cmdQueue.held;
  }

  // Processes straining the computer, each tied to the session that started it when there is one.
  try {
    const byPid = new Map(snap.sessions.filter((s) => s.pid).map((s) => [s.pid, s]));
    hogs = settings.hogAlert && byPid.size // hogs only count when a session started them: no sessions, nothing to scan
      ? monitor.sample(new Set(byPid.keys()), { cpu: settings.hogCpu, cpuSecs: settings.hogSecs, memPct: settings.hogMem, ignore: settings.hogIgnore })
      : [];
    for (const h of hogs) {
      const s = byPid.get(h.sessionPid);
      h.sessionId = s ? s.id : null;
      h.sessionName = s ? s.name : null;
      if (h.fresh) {
        const what = h.reason === 'mem' ? `belleğin %${h.memPct}'ini kullanıyor` : `işlemciyi %${h.cpu} kullanıyor`;
        if (s) notify(`⚠ ${s.name}: ${h.name} bilgisayarı yoruyor`, what, s.id);
      }
      delete h.fresh;
    }
  } catch (e) {
    console.error('monitor failed', e);
  }
  hogs = hogs.filter((h) => h.sessionId); // only what Claude Code sessions started
  snap.hogs = hogs;

  // plan usage limits (5-hour and weekly window), with a notification at 80% and 95%
  if (snap.limits) {
    for (const [w, label] of [['fiveHour', '5 saatlik'], ['week', 'Haftalık']]) {
      const l = snap.limits[w];
      if (!l) continue;
      const level = l.pct >= 95 ? 95 : l.pct >= 80 ? 80 : 0;
      const seen = limitNotified.get(w);
      if (seen && seen.resetsAt !== l.resetsAt) limitNotified.delete(w); // a new window began
      const prevLevel = limitNotified.get(w)?.level || 0;
      if (level > prevLevel) {
        limitNotified.set(w, { resetsAt: l.resetsAt, level });
        if (settings.notifyLimits && lastSnap) notify(`${label} limitin %${Math.round(l.pct)} doldu`, level >= 95 ? 'Limit dolmak üzere' : 'Kullanımına dikkat', null);
      }
    }
  }
  lastSnap = snap;
  persistOwnSessions();
  pollXp();
  updateTray(snap);
  if (win && !win.isDestroyed()) win.webContents.send('snapshot', snap);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow()); // also brings back a window hidden in the tray

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    loadSettings();
    limits = new Limits(app.getPath('userData'));
    cmdQueue = new CommandQueue(path.join(app.getPath('userData'), 'queue.json'));
    createMainAgent();
    // every handler registered below (and later) only answers the app's own page
    guardIpc(ipcMain, path.join(__dirname, '..', 'renderer', 'index.html'), (ch, url) => console.error(`ipc '${ch}' refused from ${url}`));
    ipcMain.handle('settings:get', () => settings);
    ipcMain.handle('settings:set', (_e, patch) => {
      settings = { ...settings, ...sanitize(patch) }; // unknown keys and bad values are dropped (settings-schema.js)
      saveSettings();
      applyZoom();
      updateTray(lastSnap, true);
      return settings;
    });
    ipcMain.handle('open-folder', (_e, dir) => (isDirectory(dir) ? shell.openPath(dir) : 'bad path')); // only a real directory: openPath on a file would run it
    ipcMain.handle('copy', (_e, text) => clipboard.writeText(String(text)));
    ipcMain.handle('refresh', () => poll());
    ipcMain.handle('timeline', () => collector.timeline());
    ipcMain.handle('xp:get', () => pollXp(true) || null);
    ipcMain.handle('history', (_e, days) => collector.history(Math.max(1, Math.min(90, days | 0 || 30))));
    ipcMain.handle('pick-folder', async (_e, kind) => {
      const title = kind === 'profile' ? 'Profile hangi klasör eklensin?' : 'Claude hangi klasörde çalışsın?';
      const r = await dialog.showOpenDialog(win, { title, properties: ['openDirectory'] });
      if (r.canceled) return null;
      // the real path: sessions report theirs resolved, so a folder picked through a symlink would never match a profile
      try {
        return fs.realpathSync(r.filePaths[0]);
      } catch {
        return r.filePaths[0];
      }
    });
    ipcMain.handle('session:start', async (_e, { cwd, name, prompt }) => {
      try {
        const r = await terminals.start(cwd, name, prompt);
        setTimeout(poll, 800);
        return r;
      } catch (e) {
        return { error: e.message || String(e) };
      }
    });
    // Source Control: every call answers { data } or { error }.
    const wrap = (fn) => async (_e, ...args) => {
      try {
        return { data: await fn(...args) };
      } catch (e) {
        return { error: e.message || String(e) };
      }
    };
    // Queue a command for when the session finishes; one that is already at its prompt gets it right away.
    const queueCommand = (id, text) => {
      const s = lastSnap && lastSnap.sessions.find((x) => x.id === id);
      if (!s || !s.control) throw new Error('Bu oturuma komut gönderilemez');
      if (!promptLine(text)) throw new Error('Komut boş');
      // after an Esc the queue waits for a finished turn: this command starts one, so it goes ahead of the queue
      if (atPrompt(s.status) && !s.dormant && (s.unanswered || !cmdQueue.list(id).length)) {
        if (!terminals.sendLine(s.control, text)) throw new Error('Komut gönderilemedi');
        return { sent: true };
      }
      if (!cmdQueue.add(id, text)) throw new Error('Sıra dolu ya da komut boş');
      resendQueue();
      return { queued: cmdQueue.list(id).length };
    };
    ipcMain.handle('queue:add', wrap(queueCommand));
    // The Ana agent: switched on and off here only, so the setting always matches what runs.
    const switchMainAgent = (on) => {
      if (on) mainAgent.start(true);
      else mainAgent.stop();
      settings.mainAgent = on;
      saveSettings();
      return true;
    };
    ipcMain.handle('main-agent:get', () => mainAgent.state());
    ipcMain.handle('main-agent:start', wrap(() => switchMainAgent(true)));
    ipcMain.handle('main-agent:stop', wrap(() => switchMainAgent(false)));
    ipcMain.handle('main-agent:ask', wrap((text) => mainAgent.ask(String(text ?? ''))));
    // A task it suggested, answered by the user: this is the only way one reaches a session.
    ipcMain.handle(
      'main-agent:task',
      wrap((messageId, taskId, text) =>
        mainAgent.task(messageId, taskId, text === null ? null : String(text ?? ''), (id, line) => {
          const s = liveSession(id);
          if (!s.dormant || !s.control) return queueCommand(id, line).sent ? 'sent' : 'queued';
          if (!terminals.sendLine(s.control, line)) throw new Error('Oturum uyandırılamadı'); // sleeping: wakes up with it
          return 'sent';
        }),
      ),
    );
    ipcMain.handle(
      'queue:remove',
      wrap((id, index) => {
        cmdQueue.remove(String(id), index);
        resendQueue();
        return true;
      }),
    );
    ipcMain.handle('session:stop', (_e, key) => {
      key = String(key);
      if (key.startsWith('bg:')) forgetBg(key.slice(3)); // closed on purpose: don't keep it as sleeping
      terminals.stop(key);
      setTimeout(poll, 500);
    });
    const liveSession = (id) => {
      const s = lastSnap && lastSnap.sessions.find((x) => x.id === id);
      if (!s) throw new Error('Oturum bulunamadı');
      return s;
    };
    ipcMain.handle(
      'session:rename',
      wrap((id, title) => {
        const s = liveSession(String(id));
        const name = collector.rename(s.id, s.cwd, title);
        setTimeout(poll, 300);
        return name;
      }),
    );
    // The latest prompt and reply pairs of a session, for the Sohbet view.
    ipcMain.handle(
      'session:chat',
      wrap((id, n) => {
        const s = liveSession(String(id));
        return collector.chat(s.id, s.cwd, n);
      }),
    );
    // Deletes everything a closed session left. Returns the names of what could not be removed.
    const purge = (id, cwd, jobId) => {
      pollXp(true); // its last events go to the XP ledger first
      const spent = collector.spendOf(id, cwd);
      const left = collector.purgeSession(id, cwd, jobId);
      try {
        spendLog.add(spent); // after the delete: were it to fail, the history would count the conversation twice
      } catch (e) {
        console.error('spending of a deleted conversation not saved', e);
      }
      cmdQueue.drop(id);
      return left;
    };
    // "Oturumu kapat" and "Sil": closes the session and deletes everything it left, or keeps its conversation.
    // Asked here, in the main process, so the page can't skip it. → { cancelled } | { kept } | { deleted, left }
    ipcMain.handle(
      'session:delete',
      wrap(async (id) => {
        const s = liveSession(String(id));
        const { response } = await dialog.showMessageBox(win, {
          type: 'warning',
          title: 'Oturumu kapat',
          message: `"${s.name}" kapatılıp tamamen silinsin mi?`,
          detail:
            (s.status === 'busy' ? 'Claude şu an çalışıyor; yaptığı iş yarıda kalır.\n\n' : '') +
            'Sohbet, alt ajan kayıtları ve oturumun geçici dosyaları silinir. Çöp kutusuna gitmez, geri alınamaz.\n' +
            `Proje klasörüne dokunulmaz: ${s.cwd}`,
          buttons: ['Vazgeç', 'Kapat ama sakla', 'Kapat ve sil'],
          defaultId: 0,
          cancelId: 0,
        });
        if (response !== 1 && response !== 2) return { cancelled: true };
        if (s.jobId) forgetBg(s.jobId);
        if (s.control) terminals.stop(s.control);
        else if (s.pid) {
          try {
            process.kill(s.pid, 'SIGTERM');
          } catch {}
        }
        if (response === 1) {
          setTimeout(poll, 500);
          return { kept: true };
        }
        const alive = () => {
          if (!s.pid) return false; // a sleeping session has no process
          try {
            process.kill(s.pid, 0);
            return true;
          } catch {
            return false;
          }
        };
        for (let i = 0; i < 30 && alive(); i++) await new Promise((r) => setTimeout(r, 200)); // it would rewrite the file while it lives
        if (alive()) throw new Error('Oturum kapanmadı; hiçbir şey silinmedi');
        const left = purge(s.id, s.cwd, s.jobId);
        setTimeout(poll, 300);
        return { deleted: true, left };
      }),
    );
    // Moves a session opened outside Agentinan (VS Code, another terminal) here: its process is ended, then the
    // same conversation continues as a background session Agentinan can send commands to.
    ipcMain.handle(
      'session:adopt',
      wrap(async (id) => {
        const s = liveSession(String(id));
        if (s.control) throw new Error("Bu oturum zaten Agentinan'da");
        if (!s.pid) throw new Error('Oturumun süreci bulunamadı');
        const where = s.entrypoint === 'claude-vscode' ? "VS Code'daki" : 'Dışarıda açılan';
        const { response } = await dialog.showMessageBox(win, {
          type: s.status === 'busy' ? 'warning' : 'question',
          title: "Agentinan'a al",
          message: `${where} oturum kapatılıp sohbet Agentinan'da devam edecek`,
          detail:
            `Oturum: ${s.name}\nKlasör: ${s.cwd}\n\n` +
            (s.status === 'busy' ? 'Bu oturum şu an çalışıyor; yaptığı iş yarıda kalır.\n\n' : '') +
            "Konuşma kaybolmaz; Agentinan'da kaldığı yerden sürer ve Agentinan kapansa da arka planda çalışır.\n" +
            "Sonrasında bu sohbete VS Code'dan yazma: orada yeniden açılırsa sohbet ikiye ayrılır.",
          buttons: ['Vazgeç', "Agentinan'a al"],
          defaultId: 1,
          cancelId: 0,
        });
        if (response !== 1) return { cancelled: true };
        const alive = () => {
          try {
            process.kill(s.pid, 0);
            return true;
          } catch {
            return false;
          }
        };
        try {
          process.kill(s.pid, 'SIGTERM');
        } catch {}
        for (let i = 0; i < 40 && alive(); i++) await new Promise((r) => setTimeout(r, 200));
        if (alive()) throw new Error('Oturum kapanmadı; taşınmadı');
        const r = await terminals.adopt(s.id, s.cwd);
        setTimeout(poll, 800);
        return r;
      }),
    );
    // Conversations that are not open anywhere, and going on with one of them ("Eski sohbetten devam et").
    const openIds = () => new Set((lastSnap?.sessions || []).map((s) => s.id));
    ipcMain.handle(
      'chats:closed',
      wrap(() => {
        poll(); // a session closed a moment ago is already in the list
        return closedChats.list(openIds());
      }),
    );
    ipcMain.handle(
      'chats:resume',
      wrap(async (id) => {
        poll();
        if (openIds().has(String(id))) throw new Error('Bu sohbet zaten açık');
        const c = closedChats.list().find((x) => x.id === String(id)); // the folder comes from the transcript, not from the page
        if (!c) throw new Error('Sohbet bulunamadı');
        if (c.gone) throw new Error('Sohbetin klasörü silinmiş');
        const r = await terminals.adopt(c.id, c.cwd);
        if (r.kind === 'bg') bgForgotten.delete(r.key.slice(3)); // closed earlier in this run: it comes back under the same job id
        setTimeout(poll, 800);
        return r;
      }),
    );
    // Asks in the main process, like session:delete. → { cancelled } | { deleted, left }
    ipcMain.handle(
      'chats:delete',
      wrap(async (id) => {
        const find = () => {
          poll();
          if (openIds().has(String(id))) throw new Error('Bu sohbet açık; önce oturumu kapat');
          const c = closedChats.list().find((x) => x.id === String(id));
          if (!c) throw new Error('Sohbet bulunamadı');
          return c;
        };
        const c = find();
        const { response } = await dialog.showMessageBox(win, {
          type: 'warning',
          title: 'Sohbeti sil',
          message: `"${c.name}" tamamen silinsin mi?`,
          detail: `Sohbet, alt ajan kayıtları ve geçici dosyaları silinir. Çöp kutusuna gitmez, geri alınamaz.\nProje klasörüne dokunulmaz: ${c.cwd}`,
          buttons: ['Vazgeç', 'Sil'],
          defaultId: 0,
          cancelId: 0,
        });
        if (response !== 1) return { cancelled: true };
        find(); // it may have been opened while the question was on screen
        const openJobs = new Set(lastSnap.sessions.map((s) => s.jobId).filter(Boolean));
        return { deleted: true, left: purge(c.id, c.cwd, collector.jobOf(c.id, openJobs)) };
      }),
    );
    ipcMain.handle('term:attach', (_e, key) => {
      try {
        return terminals.attach(String(key));
      } catch (e) {
        return { error: e.message };
      }
    });
    ipcMain.handle(
      'git:repos',
      wrap(() =>
        gitApi.repos([
          ...(lastSnap ? lastSnap.sessions.map((s) => s.cwd) : []),
          ...(settings.profiles || []).flatMap((p) => p.dirs), // a profile's folders, also when no session is open there
          ...settings.gitRepos,
        ]),
      ),
    );
    ipcMain.handle(
      'git:add-repo',
      wrap(async () => {
        const r = await dialog.showOpenDialog(win, { title: 'Git deposu ekle', properties: ['openDirectory'] });
        if (r.canceled) return null;
        const dir = r.filePaths[0];
        const [repo] = await gitApi.repos([dir], true);
        if (!repo) throw new Error('Bu klasör bir git deposu değil');
        if (!settings.gitRepos.includes(repo.root)) {
          settings.gitRepos = [...settings.gitRepos, repo.root];
          saveSettings();
        }
        return repo.root;
      }),
    );
    ipcMain.handle('limits:enable', wrap(() => limits.enable()));
    ipcMain.handle('limits:disable', wrap(() => limits.disable()));
    ipcMain.handle('git:status', wrap((r) => gitApi.status(r)));
    ipcMain.handle('git:diff', wrap((r, file, kind) => gitApi.diff(r, file, kind)));
    ipcMain.handle('git:stage', wrap((r, files) => gitApi.stage(r, files)));
    ipcMain.handle('git:unstage', wrap((r, files) => gitApi.unstage(r, files)));
    ipcMain.handle('git:commit', wrap((r, msg) => gitApi.commit(r, msg)));
    ipcMain.handle('git:log', wrap((r) => gitApi.log(r)));
    ipcMain.handle('git:show', wrap((r, hash) => gitApi.show(r, hash)));
    // The map's branch galaxy: asked for by session id, so the page can't name an arbitrary folder.
    const sessionRepo = async (id) => {
      const s = liveSession(String(id));
      const [repo] = await gitApi.repos([s.cwd]);
      if (!repo) throw new Error('Bu oturumun klasörü bir git deposu değil');
      return repo.root;
    };
    ipcMain.handle(
      'git:branches',
      wrap(async (id) => gitApi.branches(await sessionRepo(id))),
    );
    // A branch's commits that main lacks: the moons around it in the galaxy. The name is checked against the refs.
    ipcMain.handle(
      'git:branch-commits',
      wrap(async (id, name) => gitApi.branchCommits(await sessionRepo(id), String(name))),
    );
    ipcMain.handle('git:push', wrap((r) => gitApi.push(r)));
    ipcMain.handle('git:pull', wrap((r) => gitApi.pull(r)));
    ipcMain.handle('git:fetch', wrap((r) => gitApi.fetch(r)));
    ipcMain.handle(
      'proc:kill',
      wrap((pid, key, force) => monitor.kill(Number(pid), String(key), !!force, hogs)),
    );
    ipcMain.handle(
      'proc:ignore',
      wrap((name) => {
        name = String(name).slice(0, 64);
        if (!settings.hogIgnore.includes(name)) settings.hogIgnore = [...settings.hogIgnore, name];
        saveSettings();
        return settings;
      }),
    );
    ipcMain.handle('shell:restore', () => pendingShells.splice(0));
    ipcMain.handle('shell:open', wrap((cwd) => shells.open(cwd)));
    ipcMain.on('shell:input', (_e, { id, data }) => shells.write(String(id), data));
    ipcMain.on('shell:resize', (_e, { id, cols, rows }) => shells.resize(String(id), cols | 0, rows | 0));
    ipcMain.on('shell:close', (_e, id) => shells.close(String(id)));
    ipcMain.on('term:input', (_e, { key, data }) => terminals.write(String(key), data));
    ipcMain.on('term:line', (_e, { key, text }) => terminals.sendLine(String(key), text));
    ipcMain.on('term:resize', (_e, { key, cols, rows }) => terminals.resize(String(key), cols | 0, rows | 0));
    restoreOwnSessions();
    createWindow();
    createTray();
    win.webContents.on('did-finish-load', poll);
    // A timer that re-arms itself, so the pace can follow the window: fast on screen, slow when nobody is looking.
    const pollLoop = () => {
      poll();
      const shown = win && !win.isDestroyed() && win.isVisible() && !win.isMinimized();
      setTimeout(pollLoop, shown ? POLL_MS : POLL_HIDDEN_MS);
    };
    setTimeout(pollLoop, POLL_MS);
    // AGENTINAN_SHOT=/path.png: save one screenshot after start-up and quit (for checking the UI). Development only:
    // AGENTINAN_EVAL runs arbitrary script in the page and AGENTINAN_SHOT writes a file, so a packaged app ignores them.
    // The script's value (if any) goes to stdout as JSON and page errors to stderr ("[page] …"); a script that throws
    // makes the app exit with code 1 (scripts/ui-test.js relies on all three).
    if (!app.isPackaged && process.env.AGENTINAN_SHOT) {
      win.webContents.on('console-message', (e) => {
        if (e.level === 'error') console.error(`[page] ${e.message} (${e.sourceId}:${e.lineNumber})`);
      });
      // AGENTINAN_SIZE=WxH: shoot at that content size (for checking narrow and short windows)
      const size = /^(\d+)x(\d+)$/.exec(process.env.AGENTINAN_SIZE || '');
      if (size) win.setContentSize(Number(size[1]), Number(size[2]));
      setTimeout(async () => {
        if (process.env.AGENTINAN_SELECT) win.webContents.send('select', process.env.AGENTINAN_SELECT);
        // AGENTINAN_EVAL: page script run before the screenshot, to drive the UI in a test.
        if (process.env.AGENTINAN_EVAL) {
          try {
            const value = await win.webContents.executeJavaScript(process.env.AGENTINAN_EVAL);
            if (value !== undefined) console.log(JSON.stringify(value));
          } catch (e) {
            console.error(e);
            app.on('will-quit', () => stopping === 'done' && app.exit(1)); // after the clean-up below
          }
        }
        if (process.env.AGENTINAN_WAIT) await new Promise((r) => setTimeout(r, Number(process.env.AGENTINAN_WAIT)));
        await new Promise((r) => setTimeout(r, 2500));
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.AGENTINAN_SHOT, img.toPNG());
        app.quit();
      }, 5000);
    }
  });

  app.on('before-quit', () => (quitting = true));
  app.on('window-all-closed', () => app.quit());
  // The app may only go once the terminals have ended (src/ptyend.js), so the first quit is held back until then.
  app.on('will-quit', (e) => {
    if (stopping === 'done') return;
    e.preventDefault();
    if (stopping) return;
    stopping = 'waiting';
    mainAgent?.stop(); // a run in progress would outlive the app
    saveOwnSessions();
    Promise.all([terminals.disposeAll(), shells.disposeAll()]).finally(() => {
      stopping = 'done';
      app.quit();
    });
  }); // background sessions keep running; we only detach
}
