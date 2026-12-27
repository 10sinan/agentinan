// The sessions whose work ended while Agentinan was open, and when, for the map's bar ("işini bitirdi"). Whether you
// have read the answer is the page's business (renderer/app.js); nothing is kept on disk, so a restart begins empty.
class Finished {
  constructor() {
    this.at = new Map(); // session id → when it was seen to finish
    this.pid = new Map(); // session id → its process at the previous check
    this.waited = new Map(); // session id → lastReplyAt while it waited for an answer (a permission, a question)
  }

  // done: the sessions that have just finished (CommandQueue.finished); goesOn(id): its next queued command follows by
  // itself, so it is not your turn yet. → { id: time } for the snapshot
  update(sessions, done, goesOn, now = Date.now()) {
    // one conversation can be open in two processes: at work in either is at work
    const working = new Set(sessions.filter((s) => s.status === 'busy' || s.status === 'waiting').map((s) => s.id));
    const ended = new Set(done.map((s) => s.id));
    const live = new Map();
    for (const s of sessions) {
      live.set(s.id, s);
      if (s.status === 'waiting') this.waited.set(s.id, s.lastReplyAt || 0);
      else if (s.status === 'busy') this.waited.delete(s.id);
      else if (this.waited.has(s.id) && (s.lastReplyAt || 0) > this.waited.get(s.id)) {
        // the rest of the turn, after your answer, fitted between two checks: "busy" was never seen
        this.waited.delete(s.id);
        ended.add(s.id);
      }
    }
    for (const id of ended) {
      const s = live.get(id);
      // another process under the same id: the one at work was closed and the conversation opened again
      if (s && this.pid.has(id) && this.pid.get(id) === s.pid && !goesOn(id)) this.at.set(id, now);
    }
    this.pid = new Map(sessions.map((s) => [s.id, s.pid]));
    for (const id of this.waited.keys()) if (!live.has(id)) this.waited.delete(id);
    const out = {};
    for (const [id, at] of this.at) {
      const s = live.get(id);
      if (!s || working.has(id)) this.at.delete(id); // closed, or at work again
      // No reply after the newest prompt: the turn was interrupted, or the transcript is not written to its end yet.
      // A turn the plan's limit stopped is not finished either.
      else if (!s.limitHit && (s.lastReplyAt || 0) > (s.lastPromptAt || 0)) out[id] = at;
    }
    return out;
  }
}

module.exports = { Finished };
