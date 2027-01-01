// "Bitince gönder": commands waiting for a session to finish what it is doing. When a session Agentinan drives goes
// from busy to its prompt, the first command in its queue is sent as a new prompt; the next one waits for the next finish.
// A session that stops to ask something (waiting) gets nothing: the question comes first. Nor does one the user stopped
// with Esc: its queue goes on after the next turn that ends by itself.
// While the plan's limit is used up nothing goes out; after the reset the sessions at their prompt get their next command.
// The queues are kept in a file, so they survive a restart of Agentinan (resumed sessions keep their id).
const fs = require('fs');
const { writeFileAtomic } = require('./atomic');
const { promptLine, MAX_PROMPT } = require('./promptline');
const { limitHeld } = require('./limits');

const MAX_ITEMS = 10; // per session
const MAX_LEN = MAX_PROMPT; // per command, like the command box
const MAX_SESSIONS = 50;
const MAX_TRIES = 2; // to type one command
const SETTLE_MS = 1000; // Claude Code writes the end of a turn (a limit error, an Esc) to the transcript just after the status

// Claude's turn is over and it can take a prompt. "shell" is Claude Code's status for a session whose turn has ended while
// a command it started in the background (a dev server, say) still runs; that may never end, so it can't be waited for.
const atPrompt = (status) => status === 'idle' || status === 'shell';

const CLEAR = /^\/(clear|new|reset)(\s|$)/; // starts a new conversation (src/cleared.js) but no turn

const cleanText = (t) => (typeof t === 'string' ? promptLine(t) : ''); // one line, no control characters
const validId = (id) => typeof id === 'string' && /^[\w.:-]{1,200}$/.test(id);

class CommandQueue {
  // file: where the queues are kept (null: only in memory, for the tests)
  constructor(file) {
    this.file = file;
    this.q = new Map(); // session id → [text]
    this.last = new Map(); // session id → status seen at the previous check
    this.turn = new Map(); // session id → lastPromptAt of the latest turn already dealt with
    this.owed = new Set(); // sessions to get their next command at the first check that allows it
    this.paused = new Set(); // sessions that were at their prompt while the plan's limit held them back
    this.tries = new Map(); // session id → failed tries to type the command at the front
    this.clearing = new Set(); // sessions whose latest queued command was /clear
    this.held = []; // ids of the sessions the plan's limit holds back, as of the latest due()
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

  // the session was deleted: nothing waits for it any more
  drop(id) {
    if (this.q.delete(id)) this.save();
  }

  // A command due() gave out could not be typed: back to the front. It is tried again at the next check, and after
  // MAX_TRIES failures at the session's next finish.
  putBack(id, text) {
    this.clearing.delete(id);
    this.q.set(id, [text, ...this.list(id)]);
    const n = (this.tries.get(id) || 0) + 1;
    if (n < MAX_TRIES) {
      this.tries.set(id, n);
      this.owed.add(id);
    } else this.tries.delete(id);
    this.save();
  }

  // The session goes on under a new id after /clear: everything known about it goes along. When the queue sent that
  // /clear itself, no finish will follow it, so the next command is due now.
  move(from, to) {
    for (const m of [this.q, this.last, this.turn, this.tries]) {
      if (m.has(from)) m.set(to, m.get(from));
      m.delete(from);
    }
    for (const set of [this.owed, this.paused]) if (set.delete(from)) set.add(to);
    if (this.clearing.delete(from)) this.owed.add(to);
    if (this.q.has(to)) this.save();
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
  // Agentinan can type into. `limits`: Limits.read(); a session the plan's limit holds back gets nothing, and its next
  // command once the limit is reset.
  due(sessions, limits, now = Date.now()) {
    const out = [];
    this.finished = [];
    this.held = limitHeld(limits, sessions || [], now);
    const held = new Set(this.held);
    for (const s of sessions || []) {
      const was = this.last.get(s.id);
      this.last.set(s.id, s.status);
      const missed = this.missedTurn(s, was);
      const done = (was === 'busy' && atPrompt(s.status)) || missed;
      if (done) {
        this.finished.push(s);
        this.tries.delete(s.id);
        this.clearing.delete(s.id);
      }
      const list = this.q.get(s.id);
      if (!list || !s.control || s.dormant || !atPrompt(s.status)) {
        this.owed.delete(s.id); // a session at work is served when it finishes
        this.paused.delete(s.id);
        continue;
      }
      if (held.has(s.id)) {
        this.paused.add(s.id);
        continue;
      }
      // limits no longer followed (or unreadable for a moment) is not a reset: wait for a finish, as without limits
      if (done || (limits?.enabled && this.paused.has(s.id))) this.owed.add(s.id);
      if (!this.owed.has(s.id)) continue;
      if (now - (s.statusSince || 0) < SETTLE_MS) continue; // look for a limit error or an Esc once more first
      this.owed.delete(s.id);
      this.paused.delete(s.id);
      if (s.unanswered) continue; // stopped with Esc
      const text = list.shift();
      if (CLEAR.test(text)) this.clearing.add(s.id);
      out.push({ id: s.id, control: s.control, text });
      if (!list.length) this.q.delete(s.id);
    }
    if (out.length) this.save();
    return out;
  }
}

module.exports = { CommandQueue, atPrompt, MAX_ITEMS, MAX_LEN };
