// Where each session's planet belongs on the orbit map: sessions that work (or wait for you) keep an inner orbit of
// their own, the others are parked on one shared outer ring, where they stand still. Kept free of rendering code
// (like physics.mjs) so it can be tested on its own.

const TAU = Math.PI * 2;
const norm = (a) => ((a % TAU) + TAU) % TAU; // → [0, 2π)
export const turn = (from, to) => norm(to - from + Math.PI) - Math.PI; // the short way round, [-π, π)

export const INNER = 120; // the closest orbit
export const GAP = 62; // between two neighbouring orbits
export const RING = INNER + 3 * GAP; // the outer ring: clear of 3 inner orbits, small enough to stay (almost) in view
const RING_ROOM = 20; // extra radius per parked planet, once there are too many for that ring

export const isParked = (status) => status !== 'busy' && status !== 'waiting';

// A place on the ring for a newcomer that would like to stand at `angle`: the middle of the widest gap (the nearest
// one when several are as wide). Those already parked never have to move for it.
export function freeSlot(taken, angle) {
  if (!taken.length) return norm(angle);
  const s = taken.map(norm).sort((a, b) => a - b);
  let best = null;
  s.forEach((a, i) => {
    const gap = (i + 1 < s.length ? s[i + 1] : s[0] + TAU) - a;
    const slot = norm(a + gap / 2);
    const away = Math.abs(turn(angle, slot));
    if (!best || gap > best.gap + 1e-6 || (gap > best.gap - 1e-6 && away < best.away)) best = { gap, slot, away };
  });
  return best.slot;
}

// items: [{ id, status, slot, angle }], slot = its place on the ring so far (null when it was not parked)
// → { ring, places: Map id → { radius, slot } }, slot null on an inner orbit
// The ring only grows when more than 3 sessions work or more than 15 are parked: otherwise nothing on it ever moves.
export function orbitLayout(items) {
  const parked = items.filter((x) => isParked(x.status)).length;
  const ring = Math.max(RING, INNER + (items.length - parked) * GAP, parked * RING_ROOM);
  const taken = items.filter((x) => isParked(x.status) && x.slot != null).map((x) => x.slot);
  const places = new Map();
  let i = 0;
  for (const x of items) {
    if (!isParked(x.status)) {
      places.set(x.id, { radius: INNER + i++ * GAP, slot: null });
      continue;
    }
    let slot = x.slot;
    if (slot == null) taken.push((slot = freeSlot(taken, x.angle)));
    places.set(x.id, { radius: ring, slot });
  }
  return { ring, places };
}
