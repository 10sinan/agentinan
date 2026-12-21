// Profiles: user-named groups of project folders. A session belongs to the first profile one of whose folders
// contains its cwd (the folder itself or anything below it); sessions that match none are in "genel".
// filterSnapshot gives the tabs a snapshot with only the active profile's sessions.
(function (root) {
  const GENEL = 'genel';
  const TUMU = 'tumu';

  const trim = (d) => (d.length > 1 ? d.replace(/\/+$/, '') : d);
  const inside = (cwd, dir) => {
    const d = trim(dir);
    return cwd === d || cwd.startsWith(d === '/' ? '/' : d + '/');
  };

  function profileOf(cwd, profiles) {
    if (!cwd || !Array.isArray(profiles)) return GENEL;
    for (const p of profiles) if ((p.dirs || []).some((d) => typeof d === 'string' && d && inside(cwd, d))) return p.id;
    return GENEL;
  }

  function filterSnapshot(snap, profiles, active) {
    const list = Array.isArray(profiles) ? profiles : [];
    if (!snap || !active || active === TUMU) return snap;
    if (active !== GENEL && !list.some((p) => p.id === active)) return snap;
    const sessions = (snap.sessions || []).filter((s) => profileOf(s.cwd, list) === active);
    const out = { ...snap, sessions };
    if (snap.links) {
      const keep = new Set(sessions.map((s) => s.id));
      out.links = {
        ...snap.links,
        project: (snap.links.project || []).filter(([a, b]) => keep.has(a) && keep.has(b)),
        conflicts: (snap.links.conflicts || []).filter((c) => keep.has(c.a) && keep.has(c.b)),
      };
    }
    return out;
  }

  const api = { profileOf, filterSnapshot, GENEL, TUMU };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.profiles = api;
})(typeof window !== 'undefined' ? window : globalThis);
