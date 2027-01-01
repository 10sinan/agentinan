// The conversations that are no longer open anywhere, for "Eski sohbetten devam et". Claude Code keeps every conversation
// in projects/<dir>/<sessionId>.jsonl (30 days by default). These files can be very large, so only the start and the
// end of each is read: Claude Code repeats the title and the latest prompt near the end.
const fs = require('fs');
const path = require('path');
const { Transcript, projectName } = require('./collector');
const { isDirectory } = require('./safepath');

const HEAD = 64 * 1024;
const TAIL = 192 * 1024;
const MAX_CHATS = 200; // the newest files that are looked at
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;

const dirOf = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, '-'); // the folder's name under projects/

// The whole lines of the first and the last part of a file.
function endLines(file, size) {
  const fd = fs.openSync(file, 'r');
  try {
    const read = (from, length) => {
      const b = Buffer.alloc(length);
      return b.toString('utf8', 0, fs.readSync(fd, b, 0, length, from));
    };
    if (size <= HEAD + TAIL) return read(0, size).split('\n');
    return [...read(0, HEAD).split('\n').slice(0, -1), ...read(size - TAIL, TAIL).split('\n').slice(1)];
  } finally {
    fs.closeSync(fd);
  }
}

// → { id, name, project, cwd, lastPrompt, at }, or null for a file that isn't a conversation someone had:
// no prompt in it, or written by a program (`claude -p`, the SDK).
function readChat(file, size, mtime) {
  const t = new Transcript(file);
  const dir = path.basename(path.dirname(file));
  let cwd = null; // `claude --resume` finds a conversation only from the folder it is stored under
  let entry = '';
  for (const line of endLines(file, size)) {
    t.line(line);
    if (t.cwd && (!cwd || dirOf(cwd) !== dir)) cwd = t.cwd;
    entry = /"entrypoint":"([^"]*)"/.exec(line)?.[1] || entry;
  }
  if (!t.lastPrompt || !cwd || !path.isAbsolute(cwd) || entry.startsWith('sdk')) return null;
  const project = projectName(cwd);
  return { id: path.basename(file, '.jsonl'), name: t.customTitle || t.aiTitle || project, project, cwd, lastPrompt: t.lastPrompt, at: t.lastActivity || mtime };
}

class ClosedChats {
  constructor(projDir) {
    this.projDir = projDir;
    this.cache = new Map(); // file → { size, mtime, chat }
  }

  // Newest first, without the sessions in `open` (ids). `gone`: its folder was deleted, so it can't go on.
  list(open = new Set()) {
    const files = [];
    for (const d of this.dirs(this.projDir)) {
      if (!d.isDirectory()) continue;
      for (const e of this.dirs(path.join(this.projDir, d.name))) {
        if (!e.isFile() || !e.name.endsWith('.jsonl') || !ID_RE.test(e.name.slice(0, -6))) continue;
        const file = path.join(this.projDir, d.name, e.name);
        try {
          const st = fs.statSync(file);
          files.push({ file, size: st.size, mtime: st.mtimeMs });
        } catch {}
      }
    }
    files.sort((a, b) => b.mtime - a.mtime);
    const cache = new Map();
    for (const { file, size, mtime } of files.slice(0, MAX_CHATS)) {
      let c = this.cache.get(file);
      if (!c || c.size !== size || c.mtime !== mtime) {
        c = { size, mtime, chat: null };
        try {
          c.chat = readChat(file, size, mtime);
        } catch {}
      }
      cache.set(file, c);
    }
    this.cache = cache;
    return [...cache.values()]
      .filter((c) => c.chat && !open.has(c.chat.id))
      .map((c) => ({ ...c.chat, gone: !isDirectory(c.chat.cwd) }))
      .sort((a, b) => b.at - a.at);
  }

  dirs(dir) {
    try {
      return fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }
  }
}

module.exports = { ClosedChats };
