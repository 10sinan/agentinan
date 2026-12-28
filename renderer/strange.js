// The strange events of the ranks above Kara Delik, without any drawing: which are unlocked, when one starts, and how
// things move while it runs. Used by the map (orbit3d.js, strange3d.mjs), the Sezon tab (xp.js) and the tests.
// Each event ends with everything where it was, so nothing has to be put back.
(function (root) {
  const SECONDS = { wormhole: 6, twin: 10, rewind: 7, eye: 11 }; // how long each one lasts
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));

  // the events of the ranks reached so far (src/xp.js SECRET_RANKS)
  const unlocked = (level, ranks) => (ranks || []).filter((r) => r.odd && level >= r.level).map((r) => r.odd);

  // ---------- when: { kind, t } is the running event and its age; wait the seconds until the next ----------
  const make = () => ({ kind: null, t: 0, wait: 30 + Math.random() * 30, last: null, want: null });
  function start(st, kind) {
    Object.assign(st, { kind, t: 0, last: kind, want: null });
  }
  function stop(st, rnd = Math.random) {
    Object.assign(st, { kind: null, t: 0, wait: 120 + rnd() * 120 });
  }
  // a rank was just reached: its event comes next, in a few seconds
  function soon(st, kind) {
    st.want = kind;
    st.wait = Math.min(st.wait, 4);
  }
  // Moves on by dt seconds. kinds: the events that may run now (an event no longer in it ends at once); may: whether a
  // new one may start at this moment.
  function step(st, dt, kinds, may, rnd = Math.random) {
    if (st.kind) {
      st.t += dt;
      if (st.t >= SECONDS[st.kind] || !kinds.includes(st.kind)) stop(st, rnd);
      return;
    }
    if (!kinds.length) return;
    st.wait -= dt;
    if (st.wait > 0 || !may) return;
    const others = kinds.filter((k) => k !== st.last);
    const from = others.length ? others : kinds;
    start(st, kinds.includes(st.want) ? st.want : from[Math.floor(rnd() * from.length)]);
  }
  const progress = (st) => (st.kind ? clamp(st.t / SECONDS[st.kind]) : 0);

  // ---------- how: k runs from 0 to 1 over the event ----------
  // A planet falls into the sun, comes out on the other side and swings back. dist: share of its distance to the sun,
  // turn: angle around it, size: share of its own size.
  function wormhole(k) {
    if (k < 0.42) {
      const e = (k / 0.42) ** 2;
      return { dist: 1 - e, turn: e * 2.2, size: 1 - 0.85 * e };
    }
    if (k < 0.5) return { dist: 0, turn: Math.PI, size: 0.15 };
    const u = clamp((k - 0.5) / 0.5);
    const e = 1 - (1 - u) ** 3;
    return { dist: e, turn: Math.PI + Math.PI * smooth(u), size: 0.15 + 0.85 * Math.min(1, e * 1.3) };
  }
  // how far (radians, never positive) the planets are behind their place while time runs backwards
  const rewind = (k) => -1.1 * (k < 0.7 ? smooth((k - 0.08) / 0.54) : 1 - smooth((k - 0.7) / 0.3));
  // the Sezon comet flies one lap the wrong way
  const comet = (k) => -Math.PI * 2 * smooth(k);
  // in, stay, out
  const fade = (k) => smooth(Math.min(k, 1 - k) / 0.18);
  // how far the eye is open: it wakes, blinks once, then twice, and falls asleep
  const BLINKS = [0.36, 0.66, 0.71];
  function lid(k) {
    const open = smooth(Math.min(k, 1 - k) / 0.1);
    return open * BLINKS.reduce((o, b) => Math.min(o, smooth(Math.abs(k - b) / 0.018)), 1);
  }
  // the name with some of its letters replaced; plain at both ends
  const SIGNS = [...'#%&?!<>/=+*¤§¿¡'];
  const glitch = (name, k, rnd = Math.random) => {
    const share = Math.sin(clamp(k) * Math.PI) * 0.8;
    return [...name].map((c) => (c !== ' ' && share > 1e-9 && rnd() < share ? SIGNS[Math.floor(rnd() * SIGNS.length)] : c)).join('');
  };

  const api = { SECONDS, unlocked, make, start, stop, soon, step, progress, wormhole, rewind, comet, fade, lid, glitch };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.strange = api;
})(typeof window !== 'undefined' ? window : globalThis);
