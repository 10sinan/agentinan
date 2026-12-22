const test = require('node:test');
const assert = require('node:assert');

const load = () => import('../renderer/orbits.mjs');
const TAU = Math.PI * 2;
const item = (id, status, slot = null, angle = 0) => ({ id, status, slot, angle });

test('working and waiting sessions orbit inside the ring, the others are parked on it', async () => {
  const m = await load();
  const { ring, places } = m.orbitLayout([item('a', 'idle'), item('b', 'busy'), item('c', 'sleeping'), item('d', 'waiting')]);
  assert.strictEqual(places.get('b').radius, m.INNER); // the closest orbit, although an idle session is older
  assert.ok(places.get('d').radius > places.get('b').radius && places.get('d').radius < ring);
  for (const id of ['b', 'd']) assert.strictEqual(places.get(id).slot, null);
  for (const id of ['a', 'c']) {
    assert.strictEqual(places.get(id).radius, ring);
    assert.notStrictEqual(places.get(id).slot, null);
  }
});

test('a parked planet does not move when others start, stop or join the ring', async () => {
  const m = await load();
  const one = m.orbitLayout([item('a', 'idle', null, 1), item('b', 'busy'), item('c', 'busy')]);
  const slot = one.places.get('a').slot;
  const two = m.orbitLayout([item('a', 'idle', slot), item('b', 'idle', null, 1), item('c', 'idle', null, 1)]);
  assert.deepStrictEqual(two.places.get('a'), one.places.get('a'));
  assert.strictEqual(two.ring, one.ring);
});

test('parked planets keep their distance, even when all come from the same angle', async () => {
  const m = await load();
  for (const n of [2, 5, 12, 20]) {
    const { places } = m.orbitLayout(Array.from({ length: n }, (_, i) => item(`s${i}`, 'idle', null, 2)));
    const s = [...places.values()].map((p) => p.slot).sort((a, b) => a - b);
    const gaps = s.map((a, i) => (i + 1 < n ? s[i + 1] : s[0] + TAU) - a);
    assert.ok(Math.min(...gaps) >= TAU / (2 * n) - 1e-9, `${n} parked`);
  }
});

test('the ring keeps its size until the inner orbits or the parked planets need more room', async () => {
  const m = await load();
  const many = (n, status) => Array.from({ length: n }, (_, i) => item(`${status}${i}`, status));
  assert.strictEqual(m.orbitLayout([...many(3, 'busy'), ...many(15, 'idle')]).ring, m.RING);
  const { ring, places } = m.orbitLayout([...many(8, 'busy'), item('a', 'idle')]);
  assert.ok(ring >= places.get('busy7').radius + m.GAP);
  assert.ok(m.orbitLayout(many(30, 'idle')).ring > m.RING);
  assert.strictEqual(m.orbitLayout([]).places.size, 0);
});

test('turn takes the short way round', async () => {
  const { turn } = await load();
  assert.ok(Math.abs(turn(0.1, TAU - 0.1) + 0.2) < 1e-9);
  assert.ok(Math.abs(turn(TAU * 3 + 0.1, 0.3) - 0.2) < 1e-9);
});
