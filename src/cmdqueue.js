// "Bitince gönder": commands waiting for a session to finish what it is doing. When a session Agentinan drives goes
// from busy to its prompt, the first command in its queue is sent as a new prompt; the next one waits for the next finish.
// A session that stops to ask something (waiting) gets nothing: the question comes first.
// The queues are kept in a file, so they survive a restart of Agentinan (resumed sessions keep their id).
const fs = require('fs');
const { writeFileAtomic } = require('./atomic');
const { promptLine, MAX_PROMPT } = require('./promptline');

const MAX_ITEMS = 10; // per session
const MAX_LEN = MAX_PROMPT; // per command, like the command box
const MAX_SESSIONS = 50;

// Claude's turn is over and it can take a prompt. "shell" is Claude Code's status for a session whose turn has ended while
// a command it started in the background (a dev server, say) still runs; that may never end, so it can't be waited for.
const atPrompt = (status) => status === 'idle' || status === 'shell';

const cleanText = (t) => (typeof t === 'string' ? promptLine(t) : ''); // one line, no control characters
const validId = (id) => typeof id === 'string' && /^[\w.:-]{1,200}$/.test(id);

class CommandQueue {
  // file: where the queues are kept (null: only in memory, for the tests)
  constructor(file) {
    this.file = file;
    this.q = new Map(); // session id → [text]
    this.last = new Map(); // session id → status seen at the previous check
    this.turn = new Map(); // session id → lastPromptAt of the latest turn already dealt with
    this.finished = []; // the sessions that had just finished at the latest due(), queue or not (the Ana agent sums them up)
    if (!file) return;
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const [id, list] of Object.entries(j || {}).slice(0, MAX_SESSIONS)) {
        const items = Array.isArray(list) ? list.map(cleanText).filter(Boolean).slice(0, MAX_ITEMS) : [];
        if (validId(id) && items.length) this.q.set(id, items);
      }
    } catch {}
  }

  save() {
    if (!this.file) return;
    try {
      writeFileAtomic(this.file, JSON.stringify(this.toJSON()), { json: true });
    } catch {}
  }

  // → true when the command was queued
  add(id, text) {
    const t = cleanText(text);
    if (!validId(id) || !t) return false;
    const list = this.q.get(id) || [];
    if (list.length >= MAX_ITEMS || (!this.q.has(id) && this.q.size >= MAX_SESSIONS)) return false;
    list.push(t);
    this.q.set(id, list);
    this.save();
    return true;
  }

  remove(id, index) {
    const list = this.q.get(id);
    if (!list || !Number.isInteger(index) || index < 0 || index >= list.length) return false;
    list.splice(index, 1);
    if (!list.length) this.q.delete(id);
    this.save();
    return true;
  }

  list(id) {
    return [...(this.q.get(id) || [])];
  }

  toJSON() {
    return Object.fromEntries(this.q);
  }

  // A turn can start and end between two checks (they are 5 s apart while the window is hidden), so "busy" is never
  // seen. The transcript still shows it: a prompt newer than the last known one, with a reply after it.
  missedTurn(s, was) {
    const prompt = s.lastPromptAt || 0;
    const known = this.turn.get(s.id);
    const quiet = known !== undefined && atPrompt(was) && atPrompt(s.status);
    if (quiet && prompt > known && !(s.lastReplyAt > prompt)) return false; // no reply yet: look again at the next check
    this.turn.set(s.id, prompt);
    return quiet && prompt > known;
  }

  // Called with each snapshot's sessions. Returns the commands to send now ([{ id, control, text }]) and takes them
  // off their queues: one per session that has just finished (busy → idle or shell, or a missed turn) and that
  // Agentinan can type into.
  due(sessions) {
    const out = [];
    this.finished = [];
    for (const s of sessions || []) {
      const was = this.last.get(s.id);
      this.last.set(s.id, s.status);
      const missed = this.missedTurn(s, was);
      const done = (was === 'busy' && atPrompt(s.status)) || missed;
      if (done) this.finished.push(s);
      const list = this.q.get(s.id);
      if (!list || !list.length || !s.control || s.dormant) continue;
      if (done) out.push({ id: s.id, control: s.control, text: list.shift() });
      if (!list.length) this.q.delete(s.id);
    }
    if (out.length) this.save();
    return out;
  }
}

module.exports = { CommandQueue, atPrompt, MAX_ITEMS, MAX_LEN };
