// The XP ledger: every event that earned XP, kept in Agentinan's own data folder, so seasons, streaks and badges stay
// when Claude Code's transcripts are gone. One file per local month (<dir>/2026-12.jsonl), one event per line:
//   { id, type, ts, project, path? }   (path: only for a written file, which counts once a day)
// No chat text. Lines are only ever added: what is in a file, also a damaged line, stays as it is.
const fs = require('fs');
const path = require('path');
const { writeFileAtomic } = require('./atomic');

const TYPES = new Set(['task', 'commit', 'push', 'file', 'reply']);
const MONTH_FILE = /^\d{4}-\d{2}\.jsonl$/;
const MAX_TEXT = 4096; // of an id, a project or a path

const isText = (s) => typeof s === 'string' && s.length <= MAX_TEXT;

// The event as it is stored, or null when it isn't one. Used before writing and after reading, so nothing is written
// that would not be read back.
function clean(e) {
  if (!e || typeof e !== 'object') return null;
  const { id, type, ts, project = '', path: file } = e;
  if (!isText(id) || !id || !TYPES.has(type) || !isText(project)) return null;
  if (!Number.isFinite(ts) || ts <= 0 || new Date(ts).getFullYear() > 9999 || Number.isNaN(new Date(ts).getTime())) return null;
  if (type !== 'file') return { id, type, ts, project };
  return isText(file) && file ? { id, type, ts, project, path: file } : null;
}

function parse(buf) {
  const out = [];
  for (const line of buf.toString('utf8').split('\n')) {
    if (!line) continue;
    try {
      const e = clean(JSON.parse(line));
      if (e) out.push(e);
    } catch {}
  }
  return out;
}

const monthFile = (ts) => {
  const d = new Date(ts);
  return `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}.jsonl`;
};

class XpLedger {
  constructor(dir) {
    this.dir = dir;
    this.known = new Map(); // id → event: everything read or added
    this.pending = new Map(); // month file → events not on disk yet
    this.unread = null; // month files still to read; null: the folder wasn't listed yet
    this.failed = new Set(); // failures already reported
  }

  has(id) {
    return this.known.has(id);
  }

  events() {
    this.load();
    return [...this.known.values()];
  }

  // Reads what wasn't read yet. A file that can't be read is tried again on the next call. Returns whether events came in.
  load() {
    if (this.unread && !this.unread.size) return false;
    if (!this.unread) {
      try {
        this.unread = new Set(fs.readdirSync(this.dir).filter((f) => MONTH_FILE.test(f)).sort());
      } catch (err) {
        if (err.code !== 'ENOENT') return this.report('read', this.dir, err);
        this.unread = new Set();
      }
    }
    let came = false;
    for (const name of this.unread) {
      try {
        for (const e of parse(this.read(name))) {
          if (this.known.has(e.id)) continue;
          this.known.set(e.id, e);
          came = true;
        }
        this.unread.delete(name);
      } catch (err) {
        this.report('read', name, err);
      }
    }
    return came;
  }

  // a month's raw bytes; empty when there is no file yet, any other failure throws
  read(name) {
    try {
      return fs.readFileSync(path.join(this.dir, name));
    } catch (err) {
      if (err.code === 'ENOENT') return Buffer.alloc(0);
      throw err;
    }
  }

  // Remembers the events that aren't known yet and writes them down.
  add(events) {
    this.load();
    for (const raw of events) {
      const e = clean(raw);
      if (!e || this.known.has(e.id)) continue;
      this.known.set(e.id, e);
      const name = monthFile(e.ts);
      if (!this.pending.has(name)) this.pending.set(name, []);
      this.pending.get(name).push(e);
    }
    this.flush();
  }

  // Writes the pending events. The month is read again first and kept byte for byte; when that or the write fails, its
  // events stay pending for the next call.
  flush() {
    for (const [name, events] of this.pending) {
      try {
        const old = this.read(name);
        const there = new Set(parse(old).map((e) => e.id));
        const lines = events.filter((e) => !there.has(e.id)).map((e) => JSON.stringify(e) + '\n');
        if (lines.length) {
          fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
          const gap = old.length && old[old.length - 1] !== 10 ? '\n' : ''; // a last line that was cut off
          writeFileAtomic(path.join(this.dir, name), Buffer.concat([old, Buffer.from(gap + lines.join(''))]));
        }
        this.pending.delete(name);
      } catch (err) {
        this.report('write', name, err);
      }
    }
  }

  // each kind of failure is logged once: this runs every few seconds
  report(what, name, err) {
    const key = `${what}:${name}:${err.code || err.message}`;
    if (!this.failed.has(key)) console.error(`xp ledger: ${what} failed`, name, err.message);
    this.failed.add(key);
    return false;
  }
}

module.exports = { XpLedger };
