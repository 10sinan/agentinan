// The body of the "usta" seasons (src/xp.js RANK_THEMES): one Seljuk portal that grows over the eight ranks, from a raw
// stone to the gate with two minarets; the apprentice's stone ends as its threshold. Matte, flat colours of its own (the
// page's theme doesn't change stone and glaze), and it stands still: nothing here depends on the time.
// Building units: x = 0 is the door's axis, the ground is y = 0, up is negative.
(function (root) {
  const P = { hi: '#dcc9a3', st: '#c8b087', st2: '#bda47a', st3: '#b1976d', lo: '#8d7450', dk: '#5c4b35', in: '#211c19', in2: '#332b25', turq: '#2f8f8a', turq2: '#51aaa1', cob: '#29507d', cream: '#e8dcc0', brick: '#a8653f', brick2: '#8c5233', wood: '#6f4c30', wood2: '#8a6240' };
  // width and height the picture is fitted to, per stage
  const FRAME = [[3.3, 1.7], [6.3, 3.6], [7.2, 5.4], [6.6, 6.5], [6.6, 6.5], [6.6, 6.5], [8.4, 9.7], [8.4, 13.9]];
  const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const rect = (c, x, y, w, h, f) => { c.fillStyle = f; c.fillRect(x, y, w, h); };
  const poly = (c, pts, f) => { c.fillStyle = f; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill(); };
  // eight-pointed star: two squares, one turned by 45 degrees
  function star(c, x, y, R, turn = 0) {
    c.beginPath();
    for (let i = 0; i < 16; i++) { const a = turn + (i * Math.PI) / 8, d = i % 2 ? R * 0.7654 : R; c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
    c.closePath();
  }
  function carvedStar(c, x, y, R) {
    star(c, x + R * 0.06, y + R * 0.08, R); c.fillStyle = P.hi; c.fill();
    star(c, x, y, R); c.fillStyle = P.lo; c.fill();
    star(c, x, y, R * 0.68); c.fillStyle = P.st; c.fill();
    star(c, x, y, R * 0.3); c.fillStyle = P.lo; c.fill();
  }
  // dressed stone in courses; every block has one of three close tones
  function wall(c, x0, x1, bottom, top, h = 0.62, w = 1.15) {
    c.save(); c.beginPath(); c.rect(x0, -top, x1 - x0, top - bottom); c.clip();
    rect(c, x0, -top, x1 - x0, top - bottom, P.lo);
    const g = 0.045;
    for (let row = 0, y = bottom; y < top; row++, y += h)
      for (let i = Math.floor(x0 / w) - 1; i * w < x1 + w; i++) {
        const x = i * w + (row % 2) * w * 0.5;
        rect(c, x + g, -y - h + g, w - g * 2, h - g * 2, [P.st, P.st2, P.st3, P.st][Math.floor(hash(row, i) * 4)]);
      }
    c.restore();
  }
  // stars and crosses, the pattern of Seljuk tiled walls
  function pattern(c, x0, y0, x1, y1, R, tiled) {
    c.save(); c.beginPath(); c.rect(x0, y0, x1 - x0, y1 - y0); c.clip();
    rect(c, x0, y0, x1 - x0, y1 - y0, tiled ? P.turq : P.st3);
    const cx = (x0 + x1) / 2;
    for (let j = 0; y0 + R + j * 2 * R < y1 + R * 2; j++)
      for (let i = -12; i <= 12; i++) {
        const x = cx + i * 2 * R, y = y0 + R + j * 2 * R;
        if (x < x0 - R || x > x1 + R) continue;
        star(c, x, y, R * 1.0); c.fillStyle = tiled ? P.cream : P.dk; c.fill();
        star(c, x, y, R * 0.84); c.fillStyle = tiled ? P.cob : P.st; c.fill();
        star(c, x, y, R * 0.36); c.fillStyle = tiled ? P.turq2 : P.lo; c.fill();
      }
    c.restore();
  }
  // pointed arch: from (-w, spring) over the tip (0, tip) to (w, spring)
  function arch(c, w, bottom, spring, tip) {
    c.beginPath(); c.moveTo(-w, -bottom); c.lineTo(-w, -spring);
    c.bezierCurveTo(-w, -spring - (tip - spring) * 0.62, -w * 0.42, -tip + (tip - spring) * 0.16, 0, -tip);
    c.bezierCurveTo(w * 0.42, -tip + (tip - spring) * 0.16, w, -spring - (tip - spring) * 0.62, w, -spring);
    c.lineTo(w, -bottom); c.closePath();
  }
  const W = 1.45, SPR = 3.0, TIP = 5.0, BASE = 0.5;

  function threshold(c, carved) {
    rect(c, -1.75, -BASE, 3.5, BASE, P.lo);
    rect(c, -1.7, -BASE, 3.4, BASE - 0.09, P.st);
    rect(c, -1.7, -BASE, 3.4, 0.08, P.hi);
    if (carved) for (const x of [-1.05, 0, 1.05]) carvedStar(c, x, -0.24, 0.15);
  }
  function roughStone(c) {
    poly(c, [[-1.62, 0], [-1.7, -0.62], [-1.42, -1.16], [-0.5, -1.36], [0.62, -1.27], [1.46, -1.06], [1.68, -0.48], [1.58, 0]], P.st2);
    poly(c, [[-1.42, -1.16], [-0.5, -1.36], [0.62, -1.27], [1.46, -1.06], [0.86, -0.9], [-0.62, -0.96]], P.hi);
    poly(c, [[1.46, -1.06], [1.68, -0.48], [1.58, 0], [0.98, 0], [0.86, -0.9]], P.lo);
    poly(c, [[-1.62, 0], [-1.7, -0.62], [-1.42, -1.16], [-0.62, -0.96], [-1.0, -0.42], [-0.9, 0]], P.st);
    // the first chisel marks: half a star, still to be cut
    c.strokeStyle = P.dk; c.lineWidth = 0.05; c.lineCap = 'round';
    c.save(); c.beginPath(); c.rect(-0.7, -0.95, 0.82, 1); c.clip(); star(c, 0.08, -0.44, 0.36); c.stroke(); c.restore();
    for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(0.34 + i * 0.11, -0.7 + i * 0.02); c.lineTo(0.27 + i * 0.11, -0.54 + i * 0.02); c.stroke(); }
    // chips on the ground
    poly(c, [[1.86, 0], [1.94, -0.14], [2.1, -0.1], [2.16, 0]], P.st3); poly(c, [[-2.05, 0], [-1.98, -0.1], [-1.86, 0]], P.st3);
  }
  function footStones(c) {
    for (const s of [-1, 1]) {
      const x = s < 0 ? -3.05 : 1.45;
      rect(c, x, -2.9, 1.6, 2.9, P.lo);
      rect(c, x + 0.04, -0.85, 1.52, 0.81, P.st2); rect(c, x + 0.04, -2.35, 1.52, 1.45, P.st); rect(c, x + 0.04, -2.86, 1.52, 0.46, P.st2);
      rect(c, x + 0.04, -2.86, 1.52, 0.08, P.hi);
      carvedStar(c, x + 0.8, -1.62, 0.56);
    }
    // the mallet and the chisel, laid on the threshold
    c.save(); c.translate(0.1, -0.56);
    rect(c, -0.82, -0.2, 1.05, 0.13, P.wood2); rect(c, 0.2, -0.42, 0.62, 0.42, P.wood); rect(c, 0.2, -0.42, 0.62, 0.08, P.wood2);
    c.restore();
    c.save(); c.translate(-1.05, -0.5); c.rotate(-0.5); rect(c, 0, -0.09, 0.62, 0.09, '#8f979f'); rect(c, 0.6, -0.12, 0.3, 0.15, P.wood2); c.restore();
  }
  function scaffold(c) {
    c.lineCap = 'round';
    const line = (x0, y0, x1, y1, w, f) => { c.strokeStyle = f; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
    for (const x of [-3.35, 3.35]) line(x, 0, x, -5.1, 0.12, P.wood2);
    line(-3.35, -4.85, 3.35, -4.85, 0.12, P.wood); line(-3.6, -2.55, -2.6, -2.55, 0.12, P.wood); line(2.6, -2.55, 3.6, -2.55, 0.12, P.wood);
    line(0, -4.85, 0, -3.1, 0.05, P.cream);
    rect(c, -0.55, -3.1, 1.1, 0.6, P.lo); rect(c, -0.51, -3.06, 1.02, 0.5, P.st); // a block on its way up
    line(0, -3.42, -0.5, -3.06, 0.05, P.cream); line(0, -3.42, 0.5, -3.06, 0.05, P.cream);
  }
  function jambs(c, left, right) {
    wall(c, -3.05, -W, 0, left); wall(c, W, 3.05, 0, right);
    rect(c, -W - 0.12, -left, 0.12, left, P.lo); rect(c, W, -right, 0.1, right, P.hi);
  }
  // the inner portal; tiled: with glazed tiles, deep: with muqarnas, columns and a door
  function portal(c, { tiled = false, deep = false }) {
    wall(c, -3.05, 3.05, 0, 6.3);
    const fr = tiled ? P.cream : P.dk;
    // the field over the arch, and a panel on each side
    rect(c, -2.72, -6.02, 5.44, 3.02, fr); pattern(c, -2.64, -5.94, 2.64, -3.08, 0.33, tiled);
    for (const s of [-1, 1]) { const a = s < 0 ? -2.72 : 1.78; rect(c, a, -2.8, 0.94, 2.1, fr); pattern(c, a + 0.08, -2.72, a + 0.86, -0.78, 0.195, tiled); }
    // mouldings of the arch, then the niche
    arch(c, W + 0.3, 0, SPR, TIP + 0.42); c.fillStyle = P.dk; c.fill();
    arch(c, W + 0.24, 0, SPR, TIP + 0.34); c.fillStyle = P.hi; c.fill();
    arch(c, W + 0.1, 0, SPR, TIP + 0.15); c.fillStyle = tiled ? P.turq : P.st3; c.fill();
    c.save(); arch(c, W, 0, SPR, TIP); c.clip();
    rect(c, -W, -TIP, W * 2, TIP, P.in);
    rect(c, -W, -TIP, 0.3, TIP, P.in2);
    if (deep) {
      // the back wall with the door
      rect(c, -W, -3.0, W * 2, 3.0, P.st3); rect(c, -W, -3.0, 0.42, 3, P.dk); rect(c, 1.03, -3.0, 0.42, 3, P.lo);
      arch(c, 0.78, 0, 1.75, 2.35); c.fillStyle = P.cream; c.fill();
      arch(c, 0.68, 0, 1.72, 2.22); c.fillStyle = P.wood; c.fill();
      rect(c, -0.03, -2.2, 0.06, 2.2, P.in);
      for (const x of [-0.36, 0.36]) for (const y of [-0.95, -1.5]) { star(c, x, y, 0.2); c.fillStyle = P.wood2; c.fill(); }
      // muqarnas: rows of small niches, each row over the joints of the one below, narrowing to a shell at the tip
      const rows = [[7, 0.415], [6, 0.415], [5, 0.415], [4, 0.4], [3, 0.36]];
      let y = -2.86;
      rows.forEach(([n, w], k) => {
        const h = 0.46;
        rect(c, -W, y - h, W * 2, h + 0.02, k % 2 ? P.st3 : P.st2);
        for (let i = 0; i < n; i++) {
          const x = (i - (n - 1) / 2) * w;
          c.save(); c.translate(x, y);
          arch(c, w * 0.45, 0, h * 0.42, h * 0.98); c.fillStyle = P.hi; c.fill();
          arch(c, w * 0.34, 0, h * 0.38, h * 0.82); c.fillStyle = k % 2 ? P.cob : P.turq; c.fill();
          c.restore();
        }
        rect(c, -W, y - 0.03, W * 2, 0.06, P.dk);
        y -= h - 0.04;
      });
      poly(c, [[-0.5, y], [0, -TIP], [0.5, y]], P.cream);
    }
    c.restore();
    if (deep) for (const s of [-1, 1]) { // corner columns
      const x = s * (W + 0.06);
      rect(c, x - 0.11, -2.9, 0.22, 2.9, P.cream); rect(c, x + 0.03, -2.9, 0.08, 2.9, P.lo);
      rect(c, x - 0.18, -3.02, 0.36, 0.2, P.hi); rect(c, x - 0.18, -0.2, 0.36, 0.2, P.hi);
    }
  }
  // the outer frame: a broad band of stars around the portal, an inscription band and a crown of palmettes
  function crown(c) {
    wall(c, -4.1, 4.1, 0, 8.9);
    const R = 0.27, x = 3.58;
    rect(c, -3.95, -8.6, 7.9, 8.45, P.dk); rect(c, -3.88, -8.53, 7.76, 8.4, P.st);
    const band = (cx, cy) => { star(c, cx, cy, R); c.fillStyle = P.dk; c.fill(); star(c, cx, cy, R * 0.8); c.fillStyle = P.turq; c.fill(); star(c, cx, cy, R * 0.34); c.fillStyle = P.cream; c.fill(); };
    for (let y = -0.55; y > -8.4; y -= R * 2) { band(-x, y); band(x, y); }
    const n = 12; for (let i = 1; i <= n; i++) band(-x + (i * 2 * x) / (n + 1), -8.11);
    rect(c, -3.27, -7.72, 6.54, 7.72, P.dk); rect(c, -3.18, -7.64, 6.36, 7.64, P.st2);
    // a band of interlace on cobalt: two waves that pass over and under each other
    rect(c, -3.05, -7.5, 6.1, 1.0, P.cream); rect(c, -2.98, -7.43, 5.96, 0.86, P.cob);
    c.save(); c.beginPath(); c.rect(-2.98, -7.43, 5.96, 0.86); c.clip();
    const L = 0.745, mid = -7.0;
    const seg = (x0, up, w, f) => { c.strokeStyle = f; c.lineWidth = w; c.beginPath(); c.moveTo(x0, mid); c.bezierCurveTo(x0 + L * 0.3, mid - up * 0.4, x0 + L * 0.7, mid - up * 0.4, x0 + L, mid); c.stroke(); };
    c.lineCap = 'butt';
    for (let i = 0; i < 8; i++) for (const up of [1, -1]) { seg(-2.98 + i * L, up, 0.2, P.cob); seg(-2.98 + i * L, up, 0.12, P.cream); }
    for (let i = 0; i < 8; i++) { star(c, -2.98 + (i + 0.5) * L, mid, 0.13); c.fillStyle = P.turq2; c.fill(); }
    c.restore();
    for (let i = 0; i < 11; i++) { const X = -3.72 + i * 0.744; c.save(); c.translate(X, -8.85); arch(c, 0.3, 0, 0.3, 0.72); c.fillStyle = P.st; c.fill(); arch(c, 0.14, 0.08, 0.26, 0.5); c.fillStyle = P.lo; c.fill(); c.restore(); }
  }
  function minaret(c, x) {
    const w = 0.66, y0 = -8.9, H = 1.75;
    rect(c, x - 0.82, y0 - 0.9, 1.64, 0.9, P.st); rect(c, x + 0.5, y0 - 0.9, 0.32, 0.9, P.lo); rect(c, x - 0.82, y0 - 0.98, 1.64, 0.12, P.hi);
    star(c, x, y0 - 0.45, 0.28); c.fillStyle = P.turq; c.fill();
    // fluted brick shaft with glazed bands
    const top = y0 - 0.9 - H;
    [P.brick, P.brick2].forEach((f, k) => { for (let i = 0; i < 3; i++) rect(c, x - w + (i * 2 + k) * (w / 3), top, w / 3 + 0.01, H, f); });
    c.save(); c.beginPath(); c.rect(x - w, top, w * 2, H); c.clip();
    c.strokeStyle = P.turq2; c.lineWidth = 0.12;
    for (let y = y0 - 0.9; y > top - 1; y -= 0.62) { c.beginPath(); c.moveTo(x - w, y); c.lineTo(x, y - 0.34); c.lineTo(x + w, y); c.stroke(); }
    c.restore();
    // balcony on small niches, the upper shaft, the cone
    poly(c, [[x - w, top], [x + w, top], [x + 0.98, top - 0.42], [x - 0.98, top - 0.42]], P.st3);
    rect(c, x - 1.0, top - 0.74, 2.0, 0.34, P.cream); for (let i = 0; i < 5; i++) rect(c, x - 0.84 + i * 0.37, top - 0.67, 0.2, 0.2, P.turq);
    rect(c, x - 0.42, top - 1.45, 0.84, 0.72, P.brick); rect(c, x + 0.14, top - 1.45, 0.28, 0.72, P.brick2);
    poly(c, [[x - 0.55, top - 1.43], [x, top - 2.25], [x + 0.55, top - 1.43]], P.turq); poly(c, [[x + 0.12, top - 1.43], [x, top - 2.25], [x + 0.55, top - 1.43]], P.cob);
  }

  // the scale (px per building unit) and the size of a stage drawn with radius r; the minarets stand out above it
  function fit(stage, r) {
    const [w, h] = FRAME[stage - 1];
    const k = Math.min((2.4 * r) / w, ((stage === 8 ? 2.85 : 2.5) * r) / h);
    return { k, w: w * k, h: h * k };
  }

  // Where a stage goes in a picture of w × h: its centre and radius, and the ring on the ground around it that shows
  // the way to the next level. A tall building is made smaller rather than cut off.
  const RING = 22;
  function place(stage, radius, w, h) {
    const room = h - RING - 16; // the rest: under the ring, and over the building for the 4 % it grows when XP lands
    const r = Math.min(radius, radius * (room / fit(stage, radius).h));
    const tall = fit(stage, r).h;
    const y = Math.min(h / 2, h - RING - 5 - tall / 2);
    return { r, x: w / 2, y, ring: { x: w / 2, y: y + tall / 2 - 3, rx: Math.min(w * 0.42, 120), ry: RING, tilt: 0 } };
  }

  // Draws a stage (1..8) centred on (x, y).
  function draw(c, stage, x, y, r) {
    const { k, w, h } = fit(stage, r);
    c.save();
    c.translate(x, y + h / 2);
    c.scale(k, k);
    c.fillStyle = 'rgba(0,0,0,0.28)'; // a flat shadow on the ground
    c.beginPath();
    c.ellipse(0, 0.02, (w / k) * 0.54, (w / k) * 0.045, 0, 0, Math.PI * 2);
    c.fill();
    if (stage === 1) roughStone(c);
    if (stage === 2) footStones(c);
    if (stage === 3) {
      jambs(c, 4.34, 3.72);
      scaffold(c);
    }
    if (stage === 8) {
      minaret(c, -3.1);
      minaret(c, 3.1);
    }
    if (stage >= 7) crown(c);
    if (stage >= 4) portal(c, { tiled: stage >= 5, deep: stage >= 6 });
    if (stage >= 2) threshold(c, stage < 4);
    c.restore();
  }

  const api = { fit, place, draw };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.usta = api;
})(typeof window !== 'undefined' ? window : globalThis);
