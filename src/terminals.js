// Sessions Agentinan can talk to, each behind a pseudo-terminal (PTY):
//   bg:<jobId>   a Claude Code background session (`claude --bg`), shown through `claude attach <jobId>`.
//                Killing the attach process only detaches: the session keeps running after Agentinan quits.
//                `claude attach` also wakes a session whose process is gone (after a restart, or retired when idle).
//   own:<pid>    a plain interactive `claude` that Agentinan runs itself, used for a folder that hasn't been
//                trusted yet (background sessions refuse those). It ends when Agentinan quits; main.js
//                remembers those and resumes them (`claude --resume`) at the next start.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const pty = require('@lydell/node-pty');
const { withoutParentVars } = require('./childenv');
const { promptLine } = require('./promptline');
const { endPtys } = require('./ptyend');
const { CLAUDE_DIR } = require('./collector');
const { atPrompt } = require('./cmdqueue');

const MAX_BUFFER = 400 * 1024; // scrollback kept per terminal, replayed when the page reloads

function claudeBin() {
  const local = path.join(os.homedir(), '.local', 'bin', 'claude');
  if (fs.existsSync(local)) return local;
  for (const dir of (process.env.PATH || '').split(':')) {
    const f = path.join(dir, 'claude');
    if (dir && fs.existsSync(f)) return f;
  }
  return 'claude';
}

// Environment for child processes: a desktop launcher may lack ~/.local/bin on PATH, and variables inherited from
// VS Code or a parent Claude Code would change how claude starts.
function childEnv() {
  const env = { ...withoutParentVars(process.env), TERM: 'xterm-256color', COLORTERM: 'truecolor' };
  const local = path.join(os.homedir(), '.local', 'bin');
  if (!(env.PATH || '').split(':').includes(local)) env.PATH = `${local}:${env.PATH || '/usr/bin:/bin'}`;
  return env;
}

function isTrusted(cwd) {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8'));
    return !!cfg.projects?.[cwd]?.hasTrustDialogAccepted;
  } catch {
    return false;
  }
}

// Is the interactive claude with this pid waiting for a prompt? Claude Code writes sessions/<pid>.json only after the
// folder's trust question is answered, and its status is "waiting" while any other question is open.
function sessionReady(pid) {
  try {
    return atPrompt(JSON.parse(fs.readFileSync(path.join(CLAUDE_DIR, 'sessions', `${pid}.json`), 'utf8')).status);
  } catch {
    return false;
  }
}

class Terminals {
  constructor(send) {
    this.send = send; // (channel, payload) → renderer
    this.terms = new Map(); // key → { key, proc, buffer, kind, cols, rows }
    this.bin = claudeBin();
    this.ended = false; // set on quit: nothing may be opened any more
  }

  spawn(key, args, cwd, kind) {
    if (this.ended) throw new Error('Uygulama kapanıyor');
    const proc = pty.spawn(this.bin, args, { name: 'xterm-256color', cols: 100, rows: 30, cwd, env: childEnv() });
    const t = { key, proc, buffer: '', kind, cols: 100, rows: 30 };
    // t.key, not key: an Agentinan-owned session is renamed to own:<pid> once its pid is known
    proc.onData((d) => {
      t.buffer += d;
      if (t.buffer.length > MAX_BUFFER) t.buffer = t.buffer.slice(-MAX_BUFFER);
      this.send('term:data', { key: t.key, data: d });
    });
    proc.onExit(() => {
      t.exited = true;
      if (this.terms.get(t.key) === t) this.terms.delete(t.key);
      this.send('term:exit', { key: t.key });
    });
    this.terms.set(key, t);
    return t;
  }

  // Opens (or reuses) the terminal for a session and returns what it has shown so far.
  attach(key) {
    let t = this.terms.get(key);
    if (!t && key.startsWith('bg:')) {
      const job = key.slice(3);
      if (!/^[A-Za-z0-9_-]+$/.test(job)) throw new Error('bad job id');
      t = this.spawn(key, ['attach', job], os.homedir(), 'bg');
    }
    if (!t) return null;
    return { key, buffer: t.buffer, kind: t.kind };
  }

  write(key, data) {
    this.terms.get(key)?.proc.write(String(data));
  }

  // Typed text, then Enter a moment later so Claude Code reads it as typing and not as a pasted line.
  // A background session that isn't open yet (it may be asleep) is attached first and gets the text once it is ready.
  // The text is made one line of plain text first (src/promptline.js): it can't press Enter or Esc by itself.
  sendLine(key, text) {
    text = promptLine(text);
    if (!text) return false;
    let t = this.terms.get(key);
    if (!t && String(key).startsWith('bg:')) {
      try {
        this.attach(key);
      } catch {
        return false;
      }
      t = this.terms.get(key);
      if (t) this.queuePrompt(t, text, false);
      return !!t;
    }
    if (!t) return false;
    t.proc.write(text);
    setTimeout(() => {
      if (!t.exited) t.proc.write('\r');
    }, 120);
    return true;
  }

  resize(key, cols, rows) {
    const t = this.terms.get(key);
    if (!t || !(cols > 1 && rows > 1) || (t.cols === cols && t.rows === rows)) return;
    t.cols = cols;
    t.rows = rows;
    try {
      t.proc.resize(cols, rows);
    } catch {}
  }

  // pid of each Agentinan-owned interactive claude, so the snapshot can mark those sessions as controllable.
  ownPids() {
    const m = new Map();
    for (const t of this.terms.values()) if (t.kind === 'own') m.set(t.proc.pid, t.key);
    return m;
  }

  // The interactive claude processes Agentinan runs itself, with what is needed to resume them next time.
  ownTerms() {
    return [...this.terms.values()].filter((t) => t.kind === 'own').map((t) => ({ pid: t.proc.pid, resumeId: t.resumeId, cwd: t.cwd }));
  }

  // Starts a new session in `cwd`. Resolves to { key, kind }.
  start(cwd, name, prompt) {
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd) || !fs.statSync(cwd).isDirectory()) throw new Error('Klasör bulunamadı');
    const nameArgs = name ? ['-n', String(name).slice(0, 60)] : [];
    if (!isTrusted(cwd)) {
      // Background sessions need a trusted folder; run claude here so its trust question shows in our terminal.
      const t = this.spawn(null, nameArgs, cwd, 'own');
      t.cwd = cwd;
      const key = `own:${t.proc.pid}`;
      this.terms.delete(null);
      t.key = key;
      this.terms.set(key, t);
      if (prompt) this.queuePrompt(t, prompt, true);
      return Promise.resolve({ key, kind: 'own' });
    }
    return new Promise((resolve, reject) => {
      execFile(this.bin, ['--bg', ...nameArgs], { cwd, env: childEnv(), timeout: 60_000 }, (err, stdout, stderr) => {
        const out = `${stdout}\n${stderr}`;
        const m = out.match(/backgrounded\s*·\s*([A-Za-z0-9_-]+)/);
        if (!m || this.ended) return reject(new Error(out.trim().split('\n').pop() || String(err)));
        const key = `bg:${m[1]}`;
        const t = this.spawn(key, ['attach', m[1]], os.homedir(), 'bg');
        if (prompt) this.queuePrompt(t, prompt, false);
        resolve({ key, kind: 'bg' });
      });
    });
  }

  // Takes over a conversation that was running elsewhere (VS Code, another terminal) once that process has ended:
  // `claude --bg --resume <id>` continues it in the background under the same id. A folder that isn't trusted yet
  // gets a plain interactive `claude --resume` instead, like a new session there. Resolves to { key, kind, note }.
  adopt(id, cwd) {
    if (!/^[A-Za-z0-9_-]+$/.test(String(id)) || typeof cwd !== 'string' || !path.isAbsolute(cwd)) return Promise.reject(new Error('Geçersiz oturum'));
    if (!fs.statSync(cwd).isDirectory()) return Promise.reject(new Error('Klasör bulunamadı'));
    if (!isTrusted(cwd)) {
      const key = this.resume(id, cwd);
      return key ? Promise.resolve({ key, kind: 'own', note: null }) : Promise.reject(new Error('Oturum açılamadı'));
    }
    return new Promise((resolve, reject) => {
      execFile(this.bin, ['--bg', '--resume', String(id)], { cwd, env: childEnv(), timeout: 60_000 }, (err, stdout, stderr) => {
        const out = `${stdout}\n${stderr}`;
        const m = out.match(/backgrounded\s*·\s*([A-Za-z0-9_-]+)/);
        if (!m || this.ended) return reject(new Error(out.trim().split('\n').pop() || String(err)));
        const key = `bg:${m[1]}`;
        if (!this.terms.has(key)) this.spawn(key, ['attach', m[1]], os.homedir(), 'bg');
        // still running somewhere (e.g. VS Code started it again): Claude Code made a copy under a new id
        resolve({ key, kind: 'bg', note: /started a copy/i.test(out) ? 'copy' : null });
      });
    });
  }

  // Re-opens a session Agentinan ran itself in an earlier run: `claude --resume <id>` in its folder.
  resume(id, cwd) {
    if (!/^[A-Za-z0-9_-]+$/.test(String(id)) || typeof cwd !== 'string' || !path.isAbsolute(cwd)) return null;
    try {
      if (!fs.statSync(cwd).isDirectory()) return null;
    } catch {
      return null;
    }
    const t = this.spawn(null, ['--resume', String(id)], cwd, 'own');
    t.resumeId = String(id); // remembered until the session shows up in a snapshot under its (maybe new) id
    t.cwd = cwd;
    const key = `own:${t.proc.pid}`;
    this.terms.delete(null);
    t.key = key;
    this.terms.set(key, t);
    return key;
  }

  // Types the first prompt once Claude Code's input box has appeared (its "❯" marker), not before. The questions of a new
  // folder have that marker too, so there (needsTrust) the session itself has to be ready, for two checks in a row: the
  // input box is drawn just after the record. How long you take to answer doesn't count towards the time limit.
  queuePrompt(t, prompt, needsTrust) {
    let started = Date.now();
    let ready = !needsTrust;
    const tick = setInterval(() => {
      if (!this.terms.has(t.key)) return clearInterval(tick);
      if (needsTrust && !sessionReady(t.proc.pid)) {
        ready = false;
        started = Date.now();
        return;
      }
      if (Date.now() - started > 120_000) return clearInterval(tick);
      if (ready && /❯/.test(t.buffer.slice(-4000))) {
        clearInterval(tick);
        setTimeout(() => this.sendLine(t.key, prompt), 600);
      }
      ready = true;
    }, 500);
  }

  stop(key) {
    if (key.startsWith('bg:')) {
      const job = key.slice(3);
      if (!/^[A-Za-z0-9_-]+$/.test(job)) return;
      this.terms.get(key)?.proc.kill();
      execFile(this.bin, ['stop', job], { env: childEnv() }, () => {});
    } else {
      this.terms.get(key)?.proc.kill();
    }
  }

  // Detach from background sessions (they keep running) and end Agentinan's own ones. Resolves once all have ended.
  disposeAll(graceMs) {
    this.ended = true;
    return endPtys([...this.terms.values()].map((t) => t.proc), graceMs);
  }
}

module.exports = { Terminals, claudeBin, childEnv };
