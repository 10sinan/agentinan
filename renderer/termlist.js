// The Terminal tab's list: sessions grouped by project folder, and which of them clash with another session.
// Pure functions; console.js draws the result.
(function (root) {
  const UNKNOWN = '(bilinmiyor)';
  const CLOSED_MAX = 200;

  // The folder a session is listed under: a worktree Claude Code made belongs to its repository.
  function projectRoot(cwd) {
    if (typeof cwd !== 'string' || !cwd) return '';
    return cwd.replace(/\/\.claude\/worktrees\/.*$/, '').replace(/\/+$/, '') || '/';
  }

  const parts = (dir) => dir.split('/').filter(Boolean);

  // [{ root, label, sessions }] sorted by label, so nothing moves when a status changes
  function groupSessions(sessions) {
    const byRoot = new Map();
    for (const s of sessions) {
      const dir = projectRoot(s.cwd);
      if (!byRoot.has(dir)) byRoot.set(dir, { root: dir, label: parts(dir).pop() || dir || UNKNOWN, sessions: [] });
      byRoot.get(dir).sessions.push(s);
    }
    const groups = [...byRoot.values()];
    const count = new Map();
    for (const g of groups) count.set(g.label, (count.get(g.label) || 0) + 1);
    for (const g of groups) if (count.get(g.label) > 1) g.label = parts(g.root).slice(-2).join('/') || g.label;
    return groups.sort((a, b) => a.label.localeCompare(b.label, 'tr') || (a.root < b.root ? -1 : 1));
  }

  // id → { file, other }: the newest clash of each session (links.conflicts, src/links.js)
  function clashes(links, sessions) {
    const names = new Map(sessions.map((s) => [s.id, s.name]));
    const out = new Map();
    const newestFirst = [...((links && links.conflicts) || [])].sort((x, y) => y.ts - x.ts);
    for (const c of newestFirst) {
      if (!names.has(c.a) || !names.has(c.b)) continue;
      const file = parts(c.file).pop() || c.file;
      if (!out.has(c.a)) out.set(c.a, { file, other: names.get(c.b) });
      if (!out.has(c.b)) out.set(c.b, { file, other: names.get(c.a) });
    }
    return out;
  }

  // what a folder shows for the sessions in it
  const folderState = (group, clashMap) => ({
    waiting: group.sessions.some((s) => s.status === 'waiting'),
    clash: group.sessions.some((s) => clashMap.has(s.id)),
    busy: group.sessions.some((s) => s.status === 'busy'),
  });

  // the closed folders as saved in localStorage
  function parseClosed(json) {
    try {
      const list = JSON.parse(json);
      return new Set(Array.isArray(list) ? list.filter((d) => typeof d === 'string').slice(-CLOSED_MAX) : []);
    } catch {
      return new Set();
    }
  }

  const api = { projectRoot, groupSessions, clashes, folderState, parseClosed };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.termList = api;
})(typeof window !== 'undefined' ? window : globalThis);
