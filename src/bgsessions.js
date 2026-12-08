// The lists main.js keeps between runs, without Electron: the background sessions seen so far (bg-sessions.json, shown
// as sleeping when their process is gone), and what the last run left to restore (own-sessions.json, shells.json).
const fs = require('fs');
const path = require('path');

const BG_KEEP = 30; // background sessions remembered
const JOB_RE = /^[A-Za-z0-9_-]+$/;

// bg-sessions.json → Map jobId → { id, jobId, cwd, name, at }. Entries without a string jobId and id are dropped.
// Throws on text that is not JSON or not a list (the caller starts empty then).
function parseBgList(text) {
  const m = new Map();
  for (const e of JSON.parse(text)) if (e && typeof e.jobId === 'string' && typeof e.id === 'string') m.set(e.jobId, e);
  return m;
}

// what goes to bg-sessions.json: the newest `keep` entries, newest first
function bgListJson(known, keep = BG_KEEP) {
  return JSON.stringify([...known.values()].sort((a, b) => b.at - a.at).slice(0, keep));
}

// First run with the list: background sessions of the last few days from Claude Code's own records
// (<jobsDir>/<jobId>/state.json). Failed ones, old ones and records without a session id or folder are left out.
function seedBg(jobsDir, now = Date.now()) {
  const out = new Map();
  const since = now - 3 * 86400_000;
  let dirs = [];
  try {
    dirs = fs.readdirSync(jobsDir);
  } catch {}
  for (const jobId of dirs) {
    try {
      if (!JOB_RE.test(jobId)) continue;
      const st = JSON.parse(fs.readFileSync(path.join(jobsDir, jobId, 'state.json'), 'utf8'));
      const at = Date.parse(st.updatedAt);
      if (st.state === 'failed' || !(at > since) || typeof st.sessionId !== 'string' || typeof st.cwd !== 'string') continue;
      out.set(jobId, { id: st.sessionId, jobId, cwd: st.cwd, name: typeof st.name === 'string' ? st.name : '', at });
    } catch {}
  }
  return out;
}

// own-sessions.json → the sessions to resume (at most 20; each id and folder is checked again when it is resumed)
const ownRestoreList = (list) => (Array.isArray(list) ? list.slice(0, 20) : []);
// shells.json → the drawer terminals' folders to reopen (at most 10)
const shellRestoreList = (cwds) => (Array.isArray(cwds) ? cwds.filter((c) => typeof c === 'string').slice(0, 10) : []);

module.exports = { parseBgList, bgListJson, seedBg, ownRestoreList, shellRestoreList, BG_KEEP, JOB_RE };
