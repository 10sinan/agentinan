// Where the planets' names go (renderer/labels.mjs).
const test = require('node:test');
const assert = require('node:assert');

const view = { left: 0, top: 0, right: 1000, bottom: 600 };
const P = (x, y, o = {}) => ({ x, y, rx: 20, ry: 20, w: 80, h: 18, side: null, keep: false, ...o });
const disc = (p) => ({ x: p.x, y: p.y, r: 18 });
const load = () => import('../renderer/labels.mjs');
const sides = (r) => r.map((x) => x && x.side);

test('a name goes beside its planet, and to another side when that is taken', async () => {
  const { placeLabels } = await load();
  const a = P(300, 300);
  assert.deepEqual(placeLabels([a], view, [], [disc(a)]), [{ side: 'right', left: 325, top: 291 }]);
  const b = P(380, 300); // stands where the first name would go
  assert.deepEqual(sides(placeLabels([a, b], view, [], [a, b].map(disc))), ['left', 'right']);
  assert.deepEqual(sides(placeLabels([P(970, 300)], view, [], [])), ['left'], 'at the edge');
  const sun = { x: 360, y: 300, r: 60 };
  assert.deepEqual(sides(placeLabels([a], view, [], [disc(a), sun])), ['left'], 'never over the sun');
});

test('a name stays on its side while it can', async () => {
  const { placeLabels } = await load();
  assert.deepEqual(sides(placeLabels([P(300, 300, { side: 'below' })], view, [], [])), ['below']);
  const bar = { left: 0, top: 310, right: 1000, bottom: 600 };
  assert.deepEqual(sides(placeLabels([P(300, 280, { side: 'below' })], view, [bar], [])), ['right']);
});

test('without room a name is left out, unless it must show', async () => {
  const { placeLabels } = await load();
  const all = [{ left: 0, top: 0, right: 1000, bottom: 600 }];
  assert.deepEqual(sides(placeLabels([P(300, 300), P(500, 300, { keep: true })], view, all, [])), [null, 'right']);
});

test('names never cover each other, however crowded', async () => {
  const { placeLabels } = await load();
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 200; k++) {
    const list = Array.from({ length: 12 }, () => P(rnd() * 1000, rnd() * 600, { w: 50 + rnd() * 100 }));
    const at = placeLabels(list, view, [], list.map(disc)).map((r, i) => r && { ...r, right: r.left + list[i].w, bottom: r.top + 18 });
    at.forEach((a, i) => at.forEach((b, j) => j > i && a && b && assert.ok(a.left >= b.right || b.left >= a.right || a.top >= b.bottom || b.top >= a.bottom)));
  }
});
