// Plain shells behind pseudo-terminals, for the drawer at the bottom of the window: run a project's dev server,
// tests, anything. Unlike terminals.js these have nothing to do with Claude Code sessions.
const fs = require('fs');
const os = require('os');
const path = require('path');
const pty = require('@lydell/node-pty');
const { withoutParentVars } = require('./childenv');
const { endPtys } = require('./ptyend');

// Where a new shell starts: the asked-for folder if it exists, otherwise the home directory.
function resolveCwd(cwd) {
  try {
    if (typeof cwd === 'string' && path.isAbsolute(cwd) && fs.statSync(cwd).isDirectory()) return cwd;
  } catch {}
  return os.homedir();
}

function shellBin() {
  const s = process.env.SHELL;
  if (s && path.isAbsolute(s) && fs.existsSync(s)) return s;
  return fs.existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh';
}

// Variables inherited from VS Code or a parent Claude Code would leak into the user's shell.
function shellEnv() {
  return { ...withoutParentVars(process.env), TERM: 'xterm-256color', COLORTERM: 'truecolor' };
}

class Shells {
  constructor(send) {
    this.send = send; // (channel, payload) → renderer
    this.shells = new Map(); // id → { proc, buffer, cwd }
    this.next = 1;
    this.ended = false; // set on quit: nothing may be opened any more
  }

  open(cwd) {
    if (this.ended) throw new Error('Uygulama kapanıyor');
    const dir = resolveCwd(cwd);
    const id = `sh:${this.next++}`;
    const proc = pty.spawn(shellBin(), [], { name: 'xterm-256color', cols: 100, rows: 12, cwd: dir, env: shellEnv() });
    this.shells.set(id, { proc, cwd: dir });
    proc.onData((data) => this.send('shell:data', { id, data }));
    proc.onExit(() => {
      this.shells.delete(id);
      this.send('shell:exit', { id });
    });
    return { id, cwd: dir, name: path.basename(dir) || dir };
  }

  // Folders of the open shells, saved on quit so the next start can reopen them.
  cwds() {
    return [...this.shells.values()].map((s) => s.cwd);
  }

  write(id, data) {
    this.shells.get(id)?.proc.write(String(data));
  }

  resize(id, cols, rows) {
    const s = this.shells.get(id);
    if (!s || !(cols > 1 && rows > 1)) return;
    try {
      s.proc.resize(cols, rows);
    } catch {}
  }

  close(id) {
    const s = this.shells.get(id);
    if (!s) return;
    try {
      s.proc.kill();
    } catch {}
  }

  // Ends every shell; resolves once all have ended.
  disposeAll(graceMs) {
    this.ended = true;
    return endPtys([...this.shells.values()].map((s) => s.proc), graceMs);
  }
}

module.exports = { Shells, resolveCwd };
