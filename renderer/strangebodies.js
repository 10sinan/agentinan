// The Sezon bodies of the ranks above Kara Delik (canvas 2D, like the others in xp.js drawBody): each is centred on
// (x, y), at most about 1.5 r wide and 1.2 r high, at time t (seconds).
// h: { C: colours, glow, withAlpha, dots: fixed random points, look: { x, y } where the eye looks (-1..1), blink: 0..1 open }
(function () {
  const TAU = Math.PI * 2;

  // a tunnel of rings that run into a bright point: the other end
  function wormhole(ctx, x, y, r, t, { C, glow, withAlpha, dots }) {
    glow(ctx, x, y, r * 1.6, C.accent, 0.35);
    const N = 16;
    const at = (d) => ({ x: x + Math.sin(d * 3 + t * 0.5) * r * 0.2 * d, y: y + Math.cos(d * 2.4 + t * 0.4) * r * 0.14 * d });
    const rings = Array.from({ length: N }, (_, i) => ({ i, d: (i / N + t * 0.08) % 1 })).sort((a, b) => a.d - b.d);
    for (const { i, d } of rings) {
      const p = at(d);
      const R = r * (0.1 + 1.05 * (1 - d) ** 1.4);
      ctx.strokeStyle = withAlpha(i % 2 ? C.accent2 : C.accent, 0.85 * Math.min(1, d * 6, (1 - d) * 4));
      ctx.lineWidth = 0.8 + r * 0.06 * (1 - d);
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, R, R * 0.9, d * 2.5 + t * 0.3, 0, TAU);
      ctx.stroke();
    }
    for (const q of dots.slice(0, 80)) {
      const d = (q.d + t * 0.12) % 1;
      const p = at(d);
      const R = r * 1.15 * (1 - d);
      const a = q.a + t * 0.4 + d * 5; // falls in on a spiral
      ctx.fillStyle = withAlpha(q.k < 0.5 ? '#ffffff' : C.accent2, 0.75 * Math.min(1, d * 5));
      ctx.beginPath();
      ctx.arc(p.x + Math.cos(a) * R, p.y + Math.sin(a) * R * 0.9, q.s * (1.1 - d * 0.7), 0, TAU);
      ctx.fill();
    }
    const end = at(1);
    glow(ctx, end.x, end.y, r * 0.42, '#ffffff', 0.95);
  }

  // one star, split: the other half is its negative, and faint copies stand on both sides
  function twin(ctx, x, y, r, t, { C, glow, withAlpha }) {
    glow(ctx, x - r * 0.3, y, r * 1.5, '#ffb340', 0.3);
    glow(ctx, x + r * 0.3, y, r * 1.5, '#4c8dff', 0.35);
    for (const side of [-1, 1])
      for (let i = 1; i < 3; i++) {
        ctx.strokeStyle = withAlpha(side < 0 ? '#ffb340' : '#4c8dff', 0.4 / i);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x + side * i * r * (0.22 + 0.04 * Math.sin(t * 0.9 + i)), y, r * 0.92, 0, TAU);
        ctx.stroke();
      }
    const slip = r * 0.13 * Math.sin(t * 0.7);
    ctx.translate(x, y);
    ctx.rotate(0.3 * Math.sin(t * 0.35));
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(side < 0 ? -r * 1.2 : 0, -r * 1.3, r * 1.2, r * 2.6);
      ctx.clip();
      const g = ctx.createRadialGradient(0, side * slip, 0, 0, side * slip, r);
      if (side < 0) [[0, '#ffffff'], [0.4, '#fff1c1'], [0.85, '#ffb340'], [1, '#ff8a3a']].forEach((s) => g.addColorStop(...s));
      else [[0, '#000000'], [0.4, '#000e3e'], [0.85, '#0c4cbf'], [1, '#7ab8ff']].forEach((s) => g.addColorStop(...s));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, side * slip, r * 0.95, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.strokeStyle = withAlpha(C.text, 0.9);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.12);
    ctx.lineTo(0, r * 1.12);
    ctx.stroke();
  }

  // a clock face broken into pieces; every piece shows another time, and all of them run backwards
  const CUTS = [0, 0.75, 1.7, 2.5, 3.5, 4.25, 5.3];
  function rewind(ctx, x, y, r, t, { C, glow, withAlpha }) {
    glow(ctx, x, y, r * 1.5, C.accent2, 0.4);
    glow(ctx, x, y, r * 0.9, '#ffffff', 0.5); // shines through the cracks
    CUTS.forEach((a0, i) => {
      const a1 = CUTS[i + 1] ?? TAU;
      const mid = (a0 + a1) / 2;
      const off = r * (0.07 + 0.05 * Math.sin(t * 0.8 + i * 1.7));
      ctx.save();
      ctx.translate(x + Math.cos(mid) * off, y + Math.sin(mid) * off);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r * 0.95, a0, a1);
      ctx.closePath();
      ctx.clip();
      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0, 0, 0, r);
      g.addColorStop(0, '#3a3550');
      g.addColorStop(1, '#14121f');
      ctx.fillStyle = g;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.strokeStyle = withAlpha(C.accent, 0.95);
      ctx.lineWidth = r * 0.07;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.92, 0, TAU);
      ctx.stroke();
      ctx.lineCap = 'round';
      const hand = (a, from, to, w) => {
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * from, Math.sin(a) * from);
        ctx.lineTo(Math.cos(a) * to, Math.sin(a) * to);
        ctx.stroke();
      };
      for (let h = 0; h < 12; h++) hand((h / 12) * TAU, r * (h % 3 ? 0.76 : 0.68), r * 0.82, h % 3 ? 1.2 : 2.4);
      const time = -t * 0.9 - i * 0.22; // each piece a little earlier than its neighbour
      ctx.strokeStyle = C.text;
      hand(time, 0, r * 0.68, 2.2);
      hand(time / 12 - 1.2, 0, r * 0.46, 3.4);
      ctx.restore();
    });
  }

  // an eye that looks back
  function eye(ctx, x, y, r, t, { C, glow, withAlpha, look, blink }) {
    glow(ctx, x, y, r * 1.6, C.accent, 0.35);
    ctx.lineCap = 'round';
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * TAU + Math.sin(t * 0.3 + i) * 0.06;
      const len = r * (1.12 + 0.1 * Math.sin(t * 1.3 + i * 2.1));
      const bend = a + 0.16 * Math.sin(t * 0.9 + i);
      ctx.strokeStyle = withAlpha(i % 3 ? C.accent : C.accent2, 0.6);
      ctx.lineWidth = r * 0.035;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85);
      ctx.quadraticCurveTo(x + Math.cos(a) * r, y + Math.sin(a) * r, x + Math.cos(bend) * len, y + Math.sin(bend) * len);
      ctx.stroke();
    }
    const skin = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r * 0.95);
    skin.addColorStop(0, '#3b2148');
    skin.addColorStop(1, '#0d0714');
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.92, 0, TAU);
    ctx.fill();
    // the opening between the lids
    const w = r * 0.84;
    const h = r * 0.95 * blink; // a quadratic curve reaches half its control point
    ctx.beginPath();
    ctx.moveTo(x - w, y);
    ctx.quadraticCurveTo(x, y - h * 1.15, x + w, y);
    ctx.quadraticCurveTo(x, y + h * 1.15, x - w, y);
    ctx.closePath();
    ctx.strokeStyle = withAlpha(C.accent, 0.9);
    ctx.lineWidth = r * 0.05;
    ctx.stroke();
    if (blink < 0.05) return;
    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#f3ecf7';
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    const ix = x + look.x * r * 0.38;
    const iy = y + look.y * r * 0.2;
    const iris = ctx.createRadialGradient(ix, iy, r * 0.08, ix, iy, r * 0.4);
    iris.addColorStop(0, C.accent2);
    iris.addColorStop(0.7, C.accent);
    iris.addColorStop(1, '#2a0f33');
    ctx.fillStyle = iris;
    ctx.beginPath();
    ctx.arc(ix, iy, r * 0.4, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#050208';
    ctx.beginPath();
    ctx.ellipse(ix, iy, r * (0.08 + 0.02 * Math.sin(t * 1.1)), r * 0.31, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(ix - r * 0.13, iy - r * 0.15, r * 0.055, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  window.strangeBodies = { wormhole, twin, rewind, eye };
})();
