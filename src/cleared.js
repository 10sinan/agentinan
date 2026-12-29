// /clear starts a new conversation in the same Claude Code process: the session goes on in its terminal, under a new
// id. What Agentinan keeps per session id (the Bitince queue, the note) has to follow it, or nothing would show or
// send it any more.
class ClearedSessions {
  constructor() {
    this.seen = new Map(); // control key → { id, at }: the conversation last seen in that terminal
  }

  // Called with each snapshot's sessions; returns the ones cleared since the last call: [{ from, to }] (session ids).
  // A conversation with a prompt from before that call was opened with /resume or /branch: it is not a cleared one.
  update(sessions, now = Date.now()) {
    const out = [];
    for (const s of sessions) {
      if (!s.control) continue;
      const was = this.seen.get(s.control);
      this.seen.set(s.control, { id: s.id, at: now });
      if (!was || was.id === s.id || sessions.some((x) => x.id === was.id)) continue;
      if (!s.lastPromptAt || s.lastPromptAt >= was.at) out.push({ from: was.id, to: s.id });
    }
    return out;
  }
}

module.exports = { ClearedSessions };
