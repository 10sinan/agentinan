// Where the planets' names go on the map: beside, under or over the planet, wherever there is room. Only geometry, in
// pixels of the scene; orbit3d.js gives the sizes and moves the labels. Also used by the tests.
const GAP = 5; // px between a planet and its name
const SIDES = ['right', 'left', 'below', 'above'];

const spot = (o, side) => {
  if (side === 'right') return { left: o.x + o.rx + GAP, top: o.y - o.h / 2 };
  if (side === 'left') return { left: o.x - o.rx - GAP - o.w, top: o.y - o.h / 2 };
  return { left: o.x - o.w / 2, top: side === 'below' ? o.y + o.ry + GAP : o.y - o.ry - GAP - o.h };
};
const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const touches = (a, c) => {
  const dx = c.x - Math.max(a.left, Math.min(c.x, a.right));
  const dy = c.y - Math.max(a.top, Math.min(c.y, a.bottom));
  return dx * dx + dy * dy < c.r * c.r;
};

// items: [{ x, y, rx, ry, w, h, side, keep }], the most important first: the planet's centre and how far it reaches,
// the size of its name, the side the name was on last (it stays there while it can) and whether it must show.
// view: { left, top, right, bottom }; blocks: such boxes nothing may cover; discs: [{ x, y, r }], the bodies themselves.
// → for each item { side, left, top }, or null when there is no room for its name
export function placeLabels(items, view, blocks, discs) {
  const taken = [...blocks];
  return items.map((o) => {
    const box = (side) => {
      const { left, top } = spot(o, side);
      return { side, left, top, right: left + o.w, bottom: top + o.h };
    };
    const free = (b) =>
      b.left >= view.left && b.right <= view.right && b.top >= view.top && b.bottom <= view.bottom && !taken.some((q) => overlaps(b, q)) && !discs.some((c) => touches(b, c));
    const tries = (o.side ? [o.side, ...SIDES.filter((s) => s !== o.side)] : SIDES).map(box);
    const b = tries.find(free) || (o.keep ? tries[0] : null);
    if (!b) return null;
    taken.push(b);
    return { side: b.side, left: b.left, top: b.top };
  });
}
