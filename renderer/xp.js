'use strict';
// The Sezon tab (the setting and the data are still called "xp"). The hero is a live sky: your level is a celestial
// body that changes with the rank (dust cloud → … → black hole) and grows with the level; a comet on its orbit shows the
// way to the next level. In an "usta" season it is a building instead (renderer/usta.js), and the comet runs on a ring on
// the ground around it. It sits on the left of a panel like the other tabs; on the right, in boxes: today's quests,
// the week as small bars, the earned badges (the rest behind "tümü"), the two badges closest to their goal, and the
// latest events, one row per project and hour (one by one behind "tümü"). A badge and the XP number explain themselves
// in a small card.
// Motion only says that something happened: XP that comes in counts up, flies as a comet from where the work was done
// (the session's planet on the map, the new log row here, the Git / Terminal tab elsewhere); a quest ring fills; a
// level-up shows a short notice at the top; a new badge's emblem flies to its place. Glow is kept for those two
// rewards. The first open in a run fades in once (250 ms); coming back to the tab plays nothing.
// The numbers come from src/xp.js through the main process. "Düşük kalite" and reduced motion keep it all still.
(() => {
  const api = window.agentinan;
  const D = window.dash;
  const $ = (id) => document.getElementById(id);
  const esc = D.esc;
  const icon = (n) => window.icon(n);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const calm = () => reducedMotion.matches || document.body.classList.contains('low');
  const fmt = (n) => Math.round(n).toLocaleString('tr-TR');
  const off = () => document.body.classList.contains('no-xp');

  const TYPES = {
    task: { label: 'Görev bitti', icon: 'check', cls: 't-task', home: 'terminal' },
    commit: { label: 'Commit', icon: 'branch', cls: 't-commit', home: 'git' },
    push: { label: 'Push / PR', icon: 'up', cls: 't-push', home: 'git' },
    file: { label: 'Dosya yazıldı', icon: 'file', cls: 't-file', home: 'terminal' },
    reply: { label: 'Hızlı cevap', icon: 'bell', cls: 't-reply', home: 'terminal' },
    streak: { label: 'Seri bonusu', icon: 'flame', cls: 't-streak', home: 'xp' },
    quest: { label: 'Günlük görev', icon: 'target', cls: 't-quest', home: 'xp' },
  };
  const TIERS = ['', 'Bronz', 'Gümüş', 'Altın', 'Efsane'];
  const DAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
  // what the person has already been shown, so a level-up or a badge is celebrated once
  const SEEN = 'xp.seen';
  let seen = null;
  try {
    seen = JSON.parse(localStorage.getItem(SEEN));
  } catch {}
  const saveSeen = () => {
    try {
      localStorage.setItem(SEEN, JSON.stringify(seen));
    } catch {}
  };

  let data = null;
  let built = false;
  let shownXp = 0;

  const V = window.xpView; // the decisions that need no page (renderer/xpview.js)
  const ranks = () => (data ? data.ranks : [{ level: 1, name: '', kind: 'dust' }]);
  const rankIndex = (level) => V.rankIndex(level, ranks());
  const kindOf = (level) => V.kindOf(level, ranks()); // what is drawn for a level
  const ustaStage = (kind) => (kind.startsWith('usta') ? Number(kind.slice(4)) : 0); // 1..8, or 0: a celestial body
  const bodyRadius = (level) => V.bodyRadius(level, ranks());
  const bestLevel = (x) => Math.max(x.season.level, (seen && seen.best) || 0);

  // the strange events of the highest ranks (renderer/strange.js); here the comet flies backwards or the name breaks up
  const S = window.strange;
  const odd = S.make();
  const oddOn = () => D.settings().oddEvents !== false && !calm() && !off();
  const oddKinds = () => (oddOn() && data ? S.unlocked(data.season.level, ranks()).filter((k) => k === 'rewind' || k === 'eye') : []);
  const GLITCH = 2.4; // seconds

  // ---------- colours ----------
  let C = {};
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const v = (n, d) => cs.getPropertyValue(n).trim() || d;
    C = { accent: v('--accent', '#8b95ff'), accent2: v('--accent-2', '#b4a2ff'), busy: v('--busy', '#f6b860'), idle: v('--idle', '#6cc8e6'), waiting: v('--waiting', '#ff6f86'), green: v('--green', '#6fdc9a'), text: v('--text', '#eef1f8') };
    C.type = { task: C.idle, commit: C.green, push: C.accent, file: C.accent2, reply: C.waiting, streak: C.busy, quest: '#f5c542' };
  }
  readColors();
  // ---------- celestial bodies (canvas 2D) ----------
  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // the fixed parts of each body (crater places, rock outline, star positions), made once
  const SHAPE = {};
  function shape(kind) {
    if (SHAPE[kind]) return SHAPE[kind];
    const R = rng(V.KINDS.indexOf(kind) * 7919 + 17);
    const sh = {};
    sh.craters = Array.from({ length: 9 }, () => ({ a: R() * Math.PI * 2, d: R() * 0.7, s: 0.08 + R() * 0.16 }));
    sh.rock = Array.from({ length: 15 }, () => 0.74 + R() * 0.3);
    sh.dots = Array.from({ length: kind === 'galaxy' ? 320 : 140 }, () => ({ a: R() * Math.PI * 2, d: Math.pow(R(), 0.7), s: 0.4 + R() * 1.3, k: R(), j: (R() - 0.5) * 0.5 }));
    return (SHAPE[kind] = sh);
  }
  const glow = (ctx, x, y, r, color, a) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, withAlpha(color, a));
    g.addColorStop(1, withAlpha(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  // any CSS colour with an alpha, through the canvas parser
  const alphaCache = new Map();
  function withAlpha(color, a) {
    let rgb = alphaCache.get(color);
    if (!rgb) {
      const c = document.createElement('canvas').getContext('2d');
      c.fillStyle = color;
      const hex = c.fillStyle; // "#rrggbb" or "rgba(...)"
      if (hex.startsWith('#')) rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');
      else rgb = hex.replace(/^rgba?\(|\)$/g, '').split(',').slice(0, 3).join(',');
      alphaCache.set(color, rgb);
    }
    return `rgba(${rgb},${Math.max(0, Math.min(1, a))})`;
  }

  // Draws one body centred on (x, y) with radius r at time t (seconds). Rings and disks are split around the body so
  // their front half passes in front of it.
  function drawBody(ctx, kind, x, y, r, t) {
    if (ustaStage(kind)) return window.usta.draw(ctx, ustaStage(kind), x, y, r);
    const sh = shape(kind);
    ctx.save();
    if (kind === 'dust') {
      glow(ctx, x, y, r * 1.9, C.accent2, 0.28);
      glow(ctx, x, y, r * 0.9, C.busy, 0.18);
      for (const p of sh.dots) {
        const a = p.a + t * 0.25 * (1.25 - p.d);
        const px = x + Math.cos(a) * p.d * r * 1.5;
        const py = y + Math.sin(a) * p.d * r * 0.85;
        ctx.fillStyle = withAlpha(p.k < 0.4 ? C.accent : p.k < 0.75 ? C.accent2 : C.busy, 0.35 + 0.5 * (1 - p.d));
        ctx.beginPath();
        ctx.arc(px, py, p.s, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'asteroid') {
      const rot = t * 0.18;
      ctx.beginPath();
      sh.rock.forEach((k, i) => {
        const a = rot + (i / sh.rock.length) * Math.PI * 2;
        const px = x + Math.cos(a) * r * k;
        const py = y + Math.sin(a) * r * k * 0.86;
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      });
      ctx.closePath();
      const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x, y, r * 1.1);
      g.addColorStop(0, '#b9ab9c');
      g.addColorStop(0.6, '#6d6158');
      g.addColorStop(1, '#2c2622');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.clip();
      for (const c of sh.craters.slice(0, 6)) {
        const a = c.a + rot;
        ctx.fillStyle = 'rgba(30,24,20,0.45)';
        ctx.beginPath();
        ctx.ellipse(x + Math.cos(a) * c.d * r, y + Math.sin(a) * c.d * r * 0.86, c.s * r, c.s * r * 0.7, a, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'moon') {
      glow(ctx, x, y, r * 1.5, '#e8e6e0', 0.12);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
      g.addColorStop(0, '#f1efe9');
      g.addColorStop(1, '#8a8782');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.clip();
      for (const c of sh.craters) {
        const a = c.a + t * 0.03;
        const cx = x + Math.cos(a) * c.d * r;
        const cy = y + Math.sin(a) * c.d * r;
        ctx.fillStyle = 'rgba(90,88,84,0.4)';
        ctx.beginPath();
        ctx.arc(cx, cy, c.s * r * 0.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx - 0.5, cy - 0.5, c.s * r * 0.8, Math.PI * 0.9, Math.PI * 1.6);
        ctx.stroke();
      }
      const sh2 = ctx.createLinearGradient(x - r, y, x + r, y);
      sh2.addColorStop(0.45, 'rgba(0,0,0,0)');
      sh2.addColorStop(1, 'rgba(0,0,0,0.6)');
      ctx.fillStyle = sh2;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    } else if (kind === 'planet') {
      const ring = (front) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(-0.32);
        ctx.strokeStyle = withAlpha(C.accent2, 0.55);
        ctx.lineWidth = r * 0.12;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.75, r * 0.42, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = withAlpha(C.busy, 0.35);
        ctx.lineWidth = r * 0.05;
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.5, r * 0.34, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      };
      ring(false);
      glow(ctx, x, y, r * 1.45, C.accent, 0.3);
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.clip();
      const bands = [C.accent, C.accent2, C.busy, C.accent, C.idle, C.accent2, C.accent];
      bands.forEach((c, i) => {
        const y0 = y - r + (i / bands.length) * r * 2 + Math.sin(t * 0.6 + i) * 1.5;
        ctx.fillStyle = withAlpha(c, 0.85);
        ctx.fillRect(x - r, y0, r * 2, (r * 2) / bands.length + 1);
      });
      const sh2 = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.2, x, y, r * 1.05);
      sh2.addColorStop(0, 'rgba(255,255,255,0.18)');
      sh2.addColorStop(0.7, 'rgba(0,0,0,0.1)');
      sh2.addColorStop(1, 'rgba(0,0,0,0.65)');
      ctx.fillStyle = sh2;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.restore();
      ring(true);
    } else if (kind === 'star' || kind === 'supernova') {
      const nova = kind === 'supernova';
      glow(ctx, x, y, r * (nova ? 3.2 : 2.6), C.busy, 0.35 + 0.05 * Math.sin(t * 2));
      if (nova)
        for (let i = 0; i < 3; i++) {
          const k = (t * 0.32 + i / 3) % 1;
          ctx.strokeStyle = withAlpha(i === 1 ? C.waiting : C.accent2, 0.55 * (1 - k));
          ctx.lineWidth = 2 + 4 * (1 - k);
          ctx.beginPath();
          ctx.arc(x, y, r * (0.8 + k * 2.2), 0, Math.PI * 2);
          ctx.stroke();
        }
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(t * 0.08);
      ctx.globalCompositeOperation = 'lighter';
      const rays = nova ? 16 : 12;
      for (let i = 0; i < rays; i++) {
        const len = r * (1.6 + 0.5 * Math.sin(t * 1.7 + i * 1.3)) * (i % 2 ? 0.75 : 1.1);
        ctx.rotate((Math.PI * 2) / rays);
        const g = ctx.createLinearGradient(0, 0, len, 0);
        g.addColorStop(0, withAlpha('#fff3c4', 0.5));
        g.addColorStop(1, withAlpha(C.busy, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.08);
        ctx.lineTo(len, 0);
        ctx.lineTo(0, r * 0.08);
        ctx.fill();
      }
      ctx.restore();
      const core = ctx.createRadialGradient(x, y, 0, x, y, r);
      core.addColorStop(0, '#ffffff');
      core.addColorStop(0.35, '#fff1c1');
      core.addColorStop(0.8, C.busy);
      core.addColorStop(1, withAlpha(C.busy, 0));
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(x, y, r * (nova ? 0.85 : 1), 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'galaxy') {
      glow(ctx, x, y, r * 2.2, C.accent, 0.22);
      ctx.globalCompositeOperation = 'lighter';
      for (const p of sh.dots) {
        const arm = p.k < 0.5 ? 0 : Math.PI;
        const a = arm + p.d * 4.4 + p.j + t * 0.1;
        const px = x + Math.cos(a) * p.d * r * 1.9;
        const py = y + Math.sin(a) * p.d * r * 0.75;
        ctx.fillStyle = withAlpha(p.d < 0.25 ? '#fff0c8' : p.d < 0.6 ? C.accent2 : C.accent, 0.8 - p.d * 0.45);
        ctx.beginPath();
        ctx.arc(px, py, p.s * (1.2 - p.d * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
      glow(ctx, x, y, r * 0.55, '#fff3d6', 0.9);
    } else if (kind === 'blackhole') {
      const disk = (front) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(-0.18);
        for (let i = 0; i < 5; i++) {
          const rr = r * (1.05 + i * 0.22);
          ctx.strokeStyle = withAlpha(i < 2 ? '#ffe2a6' : i < 4 ? C.busy : C.waiting, 0.75 - i * 0.12);
          ctx.lineWidth = r * 0.14;
          ctx.beginPath();
          ctx.ellipse(0, 0, rr, rr * 0.26, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(255,240,210,0.9)'; // clumps in the disk show its spin
        for (let i = 0; i < 10; i++) {
          const a = t * 0.9 + (i / 10) * Math.PI * 2;
          if (Math.sin(a) > 0 !== front) continue;
          const rr = r * (1.1 + (i % 4) * 0.22);
          ctx.beginPath();
          ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr * 0.26, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      };
      glow(ctx, x, y, r * 2.4, C.waiting, 0.18);
      disk(false);
      // the far side of the disk, bent over the top by gravity
      ctx.strokeStyle = withAlpha(C.busy, 0.55);
      ctx.lineWidth = r * 0.09;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 0.95, r * 0.95, 0, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = withAlpha('#fff3d6', 0.8);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.8, 0, Math.PI * 2);
      ctx.stroke();
      disk(true);
    } else {
      const blink = oddOn() ? Math.min(1, Math.abs((t % 7) - 6.8) / 0.12) : 1;
      window.strangeBodies[kind](ctx, x, y, r, t, { C, glow, withAlpha, dots: sh.dots, look, blink });
    }
    ctx.restore();
  }

  // where the eye of the last rank looks: toward the pointer, a little behind it
  const look = { x: 0, y: 0 };
  const pointer = { x: 0, y: 0 };
  window.addEventListener('pointermove', (e) => ((pointer.x = e.clientX), (pointer.y = e.clientY)), { passive: true });
  function moveLook(dt) {
    let to = { x: 0, y: 0 };
    if (oddOn() && kindOf(sky.level) === 'eye') {
      const b = sky.canvas.getBoundingClientRect();
      const dx = pointer.x - (b.left + b.width / 2);
      const dy = pointer.y - (b.top + b.height / 2);
      const d = Math.max(160, Math.hypot(dx, dy));
      to = { x: dx / d, y: dy / d };
    }
    const k = Math.min(1, dt * 6);
    look.x += (to.x - look.x) * k;
    look.y += (to.y - look.y) * k;
  }

  // The level orbit around a body (o.color, or the busy orange): dim all round, bright as far as `frac`, with a comet at its end. Drawn in two
  // passes (behind and in front of the body).
  function orbitPoint(o, a) {
    const px = Math.cos(a) * o.rx;
    const py = Math.sin(a) * o.ry;
    return { x: o.x + px * Math.cos(o.tilt) - py * Math.sin(o.tilt), y: o.y + px * Math.sin(o.tilt) + py * Math.cos(o.tilt), front: Math.sin(a) > 0 };
  }
  const ORBIT_START = Math.PI / 2; // the front, under the body
  // turn: how far the comet is off its place (a strange event sends it the wrong way round)
  function drawOrbit(ctx, o, frac, front, turn = 0) {
    const N = 160;
    const color = o.color || C.busy;
    ctx.lineCap = 'round';
    for (let i = 0; i < N; i++) {
      const a0 = ORBIT_START + (i / N) * Math.PI * 2;
      const a1 = ORBIT_START + ((i + 1) / N) * Math.PI * 2;
      const p0 = orbitPoint(o, a0);
      if (p0.front !== front) continue;
      const p1 = orbitPoint(o, a1);
      const lit = i / N < frac;
      ctx.strokeStyle = lit ? withAlpha(color, 0.85) : withAlpha(C.text, 0.12);
      ctx.lineWidth = lit ? 2.2 : 1;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    // the comet and its tail
    const head = ORBIT_START + frac * Math.PI * 2 + turn;
    const back = turn ? -1 : 1; // its tail is behind it, whichever way it flies
    if (orbitPoint(o, head).front !== front) return;
    for (let k = 24; k >= 0; k--) {
      const p = orbitPoint(o, head - back * k * 0.022);
      ctx.fillStyle = withAlpha(k ? color : '#ffffff', k ? 0.5 * (1 - k / 24) : 1);
      ctx.beginPath();
      ctx.arc(p.x, p.y, k ? 3.2 * (1 - k / 26) : 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
    const p = orbitPoint(o, head);
    if (!o.color) glow(ctx, p.x, p.y, 16, color, 0.55); // the usta seasons are matte
  }

  // ---------- the hero sky ----------
  const sky = { canvas: null, ctx: null, w: 0, h: 0, frac: 0, target: 0, level: 1, pulse: 0, intro: 1, raf: 0, last: 0, drawn: -1e9 };
  function skyGeom() {
    const r = bodyRadius(sky.level);
    const stage = ustaStage(kindOf(sky.level));
    if (stage) {
      const p = window.usta.place(stage, r, sky.w, sky.h);
      return { r: p.r, x: p.x, y: p.y, orbit: { ...p.ring, color: C.accent } };
    }
    const x = sky.w / 2;
    const y = sky.h / 2;
    const rx = Math.min(sky.w * 0.42, Math.max(r * 2.6, 120));
    return { r, x, y, orbit: { x, y, rx, ry: rx * 0.3, tilt: -0.16 } };
  }
  function skySize() {
    const c = sky.canvas;
    const b = c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    sky.w = b.width;
    sky.h = b.height;
    c.width = Math.max(1, Math.round(b.width * dpr));
    c.height = Math.max(1, Math.round(b.height * dpr));
    sky.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sky.drawn = -1e9; // the resize cleared the canvas: the next frame draws, whatever the frame cap says
  }
  function skyFrame(now) {
    sky.raf = 0;
    if (!sky.ctx || D.tab() !== 'xp' || document.hidden) return;
    // Only the slow spin left (no intro, comet or pulse moving): 30 fps is enough, like the map when idle. At the
    // screen's full rate the canvas cost a third of a core (scripts/measure.js).
    if (sky.intro >= 1 && sky.frac === sky.target && !sky.pulse && now - sky.drawn < 1000 / 30) return skyRun();
    sky.drawn = now;
    const t = now / 1000;
    const dt = Math.min(0.05, sky.last ? t - sky.last : 0.016);
    sky.last = t;
    // the comet moves toward the real progress; after a level-up it first closes the old orbit
    if (sky.frac < sky.target) sky.frac = Math.min(sky.target, sky.frac + Math.max(0.004, (sky.target - sky.frac) * 2.4 * dt));
    else sky.frac = sky.target;
    sky.pulse = Math.max(0, sky.pulse - dt * 1.6);
    sky.intro = Math.min(1, sky.intro + dt * 3.5); // ≈ 300 ms, first open only
    const was = odd.kind;
    S.step(odd, dt, oddKinds(), document.hasFocus());
    const turn = odd.kind === 'rewind' ? S.comet(S.progress(odd)) : 0;
    if (was === 'eye' || odd.kind === 'eye') breakName(now);
    moveLook(dt);
    const ctx = sky.ctx;
    ctx.clearRect(0, 0, sky.w, sky.h);
    const g = skyGeom();
    const e = 1 - Math.pow(1 - sky.intro, 3);
    const stage = ustaStage(kindOf(sky.level));
    const scale = (0.35 + 0.65 * e) * (1 + (stage ? 0.04 : 0.12) * Math.sin(sky.pulse * Math.PI));
    const lift = stage ? (window.usta.fit(stage, g.r).h * (1 - scale)) / 2 : 0; // a building grows from the ground, not around its middle
    ctx.save();
    ctx.globalAlpha = e;
    drawOrbit(ctx, g.orbit, sky.frac, false, turn);
    drawBody(ctx, kindOf(sky.level), g.x, g.y + lift, g.r * scale, calm() ? 0 : t);
    drawOrbit(ctx, g.orbit, sky.frac, true, turn);
    ctx.restore();
    // a building stands still: its next frame comes with the next change (skyRun)
    if ((!calm() && !stage) || sky.intro < 1 || sky.frac !== sky.target || sky.pulse) skyRun();
  }
  // the letters of the rank's name break up for a moment, then it is the plain name again
  let brokenAt = 0;
  function breakName(now) {
    const k = odd.kind === 'eye' ? odd.t / GLITCH : 1;
    if (!data || (k < 1 && now - brokenAt < 80)) return;
    if (k < 1) brokenAt = now;
    const name = S.glitch(data.season.rank, k);
    if ($('szRank').textContent !== name) $('szRank').textContent = name;
  }
  function skyRun() {
    if (!sky.raf && sky.ctx) sky.raf = requestAnimationFrame(skyFrame);
  }
  // the body's centre on the page, where XP comets land while this tab is open
  function bodyOnPage() {
    if (!sky.canvas || D.tab() !== 'xp') return null;
    const b = sky.canvas.getBoundingClientRect();
    const g = skyGeom();
    return { x: b.left + g.x, y: b.top + g.y };
  }

  // ---------- skeleton (built once; updates change values in place so only changed things move) ----------
  function build() {
    built = true;
    $('xpWrap').innerHTML = `
      <div class="panel glass-panel sz-panel">
        <aside class="sz-side">
          <canvas class="sz-sky" id="szSky"></canvas>
          <h2 class="sz-rank" id="szRank"></h2>
          <div class="sz-line" id="szLine"></div>
          <div class="sz-prog"><i id="szBar"></i></div>
          <dl class="sz-meta" id="szMeta"></dl>
          <h3 class="sz-ranks-head">Unvanlar</h3>
          <ol class="sz-ranks" id="szRanks"></ol>
        </aside>
        <div class="sz-main">
          <div class="sz-row">
            <section class="sz-box">
              <h3>Bugün <span id="szQuestsLeft"></span></h3>
              <div class="sz-quests" id="szQuests"></div>
            </section>
            <section class="sz-box">
              <h3><b id="szWeekName"></b> <span id="szWeekSum"></span><button class="sz-nav" id="szOlder" aria-label="Önceki sezon" title="Önceki sezon">‹</button><button class="sz-nav" id="szNewer" aria-label="Sonraki sezon" title="Sonraki sezon">›</button></h3>
              <div class="sz-week" id="szWeek"></div>
            </section>
          </div>
          <div class="sz-row">
            <section class="sz-box">
              <h3>Rozetler <span id="szBadgeCount"></span><button class="sz-all" id="szAll"></button></h3>
              <div class="sz-badges" id="szBadges"></div>
            </section>
            <section class="sz-box">
              <h3>Sıradaki rozetler</h3>
              <div class="sz-nexts" id="szNext"></div>
            </section>
          </div>
          <section class="sz-box sz-grow">
            <h3>Son olaylar <button class="sz-all" id="szLogAll"></button></h3>
            <div class="sz-log" id="szLog"></div>
          </section>
        </div>
      </div>`;
    $('szAll').addEventListener('click', () => {
      allBadges = !allBadges;
      badgeSig = '';
      renderBadges(data);
    });
    $('szOlder').addEventListener('click', () => turnWeek(1));
    $('szNewer').addEventListener('click', () => turnWeek(-1));
    $('szLogAll').addEventListener('click', () => {
      allLog = !allLog;
      renderLog(data, null);
      $('szLog').scrollTop = 0;
    });
    cardEvents();
    sky.canvas = $('szSky');
    sky.ctx = sky.canvas.getContext('2d');
    new ResizeObserver(() => {
      skySize();
      skyRun();
    }).observe(sky.canvas);
  }

  // ---------- updates ----------
  function countUp(el, from, to, ms = 900) {
    if (calm() || from === to) return void (el.textContent = fmt(to));
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      el.textContent = fmt(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  const day = (ms) => new Date(ms).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
  const seasonLeft = (s) => V.seasonLeft(s.end);
  const when = (ts) => V.when(ts);

  // a small still picture of a body, for the level-up notice
  function bodyIcon(kind, size, canvas) {
    const c = canvas || document.createElement('canvas');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.height = size * dpr;
    c.style.width = c.style.height = size + 'px';
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const r = ({ dust: 0.3, asteroid: 0.36, moon: 0.36, planet: 0.25, star: 0.24, supernova: 0.2, galaxy: 0.22, blackhole: 0.22, wormhole: 0.3, twin: 0.3, rewind: 0.36, eye: 0.36, usta8: 0.335 }[kind] || 0.385) * size;
    drawBody(ctx, kind, size / 2, size / 2, r, 1.3);
    return c;
  }

  // the hero: rank, level and XP, progress, one grey line
  function renderHero(x, prev) {
    const s = x.season;
    const left = Math.max(0, s.need - s.into);
    $('szRank').textContent = s.rank;
    const line = $('szLine');
    if (!line.firstChild) line.innerHTML = `Seviye <b id="szLevel"></b> · <button class="sz-xp" id="szXpHelp" aria-expanded="false" title="XP nasıl kazanılır?"><b id="szXp"></b> XP ${icon('info')}</button>`;
    $('szLevel').textContent = s.level;
    // the number counts up only when XP came in, not every time the tab is opened
    if (prev && prev.season.start === s.start && s.xp > shownXp) countUp($('szXp'), shownXp, s.xp);
    else $('szXp').textContent = fmt(s.xp);
    shownXp = s.xp;
    $('szBar').style.width = `${((s.need ? s.into / s.need : 0) * 100).toFixed(1)}%`;
    // a short list of facts under the body
    const st = x.streak;
    const l = x.lifetime || {};
    const rows = [
      ['Sonraki seviye', `${fmt(left)} XP kaldı`],
      ['Sonraki unvan', s.nextRank ? `${esc(V.rankName(x.ranks.find((r) => r.level === s.nextRank.level), bestLevel(x)))} · seviye ${s.nextRank.level}` : 'en yüksek unvan'],
      ['Seri', st.days ? `${st.days} gün${st.mult > 1 ? ` · XP ×${st.mult.toFixed(1)}` : ''}` : 'yok'],
      ['Sezon bitimine', `${seasonLeft(s)}`, `Sezon ${day(s.start)} – ${day(s.end - 1)}`],
      ['Toplam', `${fmt(l.xp || 0)} XP`, l.bestWeekLevel ? `En iyi sezon: seviye ${l.bestWeekLevel}` : ''],
    ];
    $('szMeta').innerHTML = rows.map(([k, v, tip]) => `<dt>${k}</dt><dd${tip ? ` title="${esc(tip)}"` : ''}>${v}</dd>`).join('');
  }

  // every rank with the level and the XP it starts at; the current one is marked, the passed ones ticked
  function renderRanks(x) {
    $('szRanks').innerHTML = V.ladder(x.season.level, x.ranks, bestLevel(x))
      .map(
        (r) => `<li class="${r.state}" style="--c:${r.accent}"${r.state === 'now' ? ' aria-current="step"' : ''}>
          <i>${r.state === 'done' ? icon('check') : ''}</i><b>${esc(r.name)}</b><span>Sv ${r.level}</span><em>${fmt(r.xp)} XP</em></li>`,
      )
      .join('');
  }

  // today's three quests, one per line; a small ring fills (CSS transition) when its count changes
  let questSig = '';
  function renderQuests(x) {
    const qs = x.quests || [];
    const left = Math.max(0, (x.questsEnd || 0) - Date.now());
    $('szQuestsLeft').textContent = `${qs.filter((q) => q.doneAt).length}/${qs.length}`;
    $('szQuestsLeft').title = `Yeni görevler ${Math.floor(left / 3600000)} sa ${Math.floor((left % 3600000) / 60000)} dk sonra`;
    const box = $('szQuests');
    const sig = qs.map((q) => q.id).join();
    if (sig !== questSig) {
      questSig = sig;
      box.innerHTML = qs
        .map(
          (q) => `<div class="sz-quest" data-q="${esc(q.id)}" title="+${q.xp} XP">
            <svg class="sz-ring" viewBox="0 0 20 20"><circle class="bg" cx="10" cy="10" r="8"/><circle class="fg" cx="10" cy="10" r="8" pathLength="1" style="stroke-dashoffset:1"/></svg>
            <span>${esc(q.text)}</span><b></b>
          </div>`,
        )
        .join('');
      void box.offsetWidth; // so the first fill below is a change
    }
    for (const q of qs) {
      const el = box.querySelector(`[data-q="${CSS.escape(q.id)}"]`);
      if (!el) continue;
      el.classList.toggle('done', !!q.doneAt);
      el.querySelector('.fg').style.strokeDashoffset = String(1 - Math.min(1, q.have / q.goal));
      el.querySelector('b').textContent = q.doneAt ? 'tamam' : `${q.have}/${q.goal}`;
    }
  }

  // the week as a small row of bars; heights change in place, so a bar grows when XP comes in. ‹ and › show a finished
  // season in the same box.
  let weekAt = null; // the start of the finished season shown, or null: this week
  const pastAt = () => (weekAt === null ? -1 : data.past.findIndex((p) => p.start === weekAt));
  function turnWeek(by) {
    const p = data.past[pastAt() + by];
    weekAt = p ? p.start : null;
    renderWeek(data);
  }
  function renderWeek(x) {
    const at = pastAt();
    const past = x.past[at];
    if (!past) weekAt = null;
    const days = past ? past.days : x.days;
    const max = Math.max(100, ...days.map((d) => d.xp));
    const todayIdx = days.findIndex((d) => d.start <= Date.now() && Date.now() < d.start + 86400000);
    const box = $('szWeek');
    if (!box.firstChild) box.innerHTML = DAYS.map((n) => `<div class="sz-day"><div class="sz-bar" style="height:0"></div><span>${n}</span></div>`).join('');
    [...box.children].forEach((el, i) => {
      const d = days[i];
      el.classList.toggle('today', i === todayIdx);
      el.classList.toggle('future', d.future);
      el.classList.toggle('has', d.xp > 0);
      el.querySelector('.sz-bar').style.height = d.xp ? `${Math.max(2, (d.xp / max) * 40)}px` : '0';
      el.title = d.future
        ? 'Henüz gelmedi'
        : `${new Date(d.start).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}: ${past && !d.xp ? 'kayıt yok' : `${fmt(d.xp)} XP`}` +
          (d.xp ? `\n${d.tasks} görev · ${d.commits} commit · ${d.pushes} push/PR · ${d.files} dosya · ${d.replies} hızlı cevap${d.bonus ? ` · seri +${fmt(d.bonus)}` : ''}${d.questXp ? ` · görev +${fmt(d.questXp)}` : ''}` : '');
    });
    // <em>: the end of the week, left out where the box is narrow
    $('szWeekName').innerHTML = past ? esc(V.weekSpan(past.start, 'short')).replace(/ – .+|–\d+/, '<em>$&</em>') : 'Bu hafta';
    $('szWeekSum').textContent = past ? `${fmt(past.xp)} XP · ${past.rank}` : `${fmt(x.season.xp)} XP`;
    $('szWeekSum').title = past ? `${V.weekSpan(past.start)}\n${past.rank} · seviye ${past.level} · ${fmt(past.xp)} XP\n${doneText(past.counts)}` : '';
    $('szOlder').hidden = $('szNewer').hidden = !x.past.length;
    $('szOlder').disabled = at === x.past.length - 1;
    $('szNewer').disabled = !past;
  }

  const evKey = V.evKey;
  let allLog = false; // every event on its own row, instead of one row per project and hour
  const rowKey = (e) => (allLog ? evKey(e) : V.groupKey(e)); // the row an event is in (cometsFor() starts there)
  function renderLog(x, prev) {
    $('szLogAll').textContent = allLog ? 'özet' : 'tümü';
    const old = new Set(prev && prev.season.start === x.season.start ? prev.feed.map(evKey) : []);
    const live = new Set(D.fullSnap().sessions.map((s) => s.project)); // every profile: a click switches to it
    const rows = allLog ? x.feed.map((e) => ({ ...e, key: evKey(e), files: e.file ? [e.file] : [], events: [e] })) : V.groupFeed(x.feed);
    $('szLog').innerHTML = rows.length
      ? rows
          .map((r) => {
            const t = TYPES[r.type] || TYPES.task;
            const onMap = r.project && live.has(r.project);
            const fresh = prev && r.events.some((e) => !old.has(evKey(e)));
            const who = r.quest ? 'Günlük görev' : r.project || '—';
            const what = r.quest || (allLog ? V.KIND[r.type] || r.type : V.groupText(r.counts));
            const files = r.files.length > 8 ? [...r.files.slice(0, 8), `+${r.files.length - 8} dosya`] : r.files;
            const tip = [[r.project, ...files].filter(Boolean).join(' · '), onMap ? 'Tıkla: haritada göster' : ''].filter(Boolean).join('\n');
            return `<div class="sz-ev ${t.cls}${new Set(r.events.map((e) => e.type)).size > 1 ? ' mix' : ''}${fresh ? ' fresh' : ''}${onMap ? ' link' : ''}" data-k="${esc(r.key)}" data-project="${esc(r.project || '')}" title="${esc(tip)}"><i></i><time>${when(r.ts)}</time><span class="w">${esc(who)}</span><span class="k">${esc(what)}</span><b>+${fmt(r.xp)}</b></div>`;
          })
          .join('')
      : `<div class="sz-empty">Bu sezon henüz XP yok.</div>`;
  }

  // badges: the earned ones, an emblem and a name each; "tümü" also shows the rest, dim
  let badgeSig = '';
  let allBadges = false;
  function renderBadges(x) {
    const fresh = new Set(seen && seen.badges ? x.badges.filter((b) => b.earnedAt && !seen.badges.includes(b.id)).map((b) => b.id) : []);
    const sig = JSON.stringify([x.badges.map((b) => [b.have, b.earnedAt]), [...fresh], allBadges]);
    if (sig === badgeSig) return;
    badgeSig = sig;
    const got = x.badges.filter((b) => b.earnedAt).length;
    $('szBadgeCount').textContent = `${got}/${x.badges.length}`;
    $('szAll').textContent = allBadges ? 'kazanılanlar' : 'tümü';
    const list = x.badges
      .filter((b) => allBadges || b.earnedAt)
      .sort((a, b) => (b.earnedAt ? 1 : 0) - (a.earnedAt ? 1 : 0) || (b.earnedAt || 0) - (a.earnedAt || 0) || b.have / b.goal - a.have / a.goal);
    const box = $('szBadges');
    const focused = box.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    card.quiet = true; // the old buttons go: that is no blur, and the focus put back below no new focus
    box.innerHTML = list.length
      ? list
          .map((b) => `<button class="sz-bdg tier${b.tier}${b.earnedAt ? ' on' : ''}${fresh.has(b.id) ? ' new' : ''}" data-id="${esc(b.id)}" aria-label="${esc(`${b.name}, ${TIERS[b.tier]}: ${b.desc}. ${badgeState(b)}`)}"><i>${icon(b.icon)}</i><span>${esc(b.name)}</span></button>`)
          .join('')
      : `<div class="sz-empty">Henüz rozet yok.</div>`;
    const next = V.nextBadges(x.badges);
    $('szNext').innerHTML = next.length
      ? next.map((b) => `<div class="sz-next"><i>${icon(b.icon)}</i><div><div><b>${esc(b.name)}</b><span>${fmt(b.have)}/${fmt(b.goal)}</span></div>${bar(b)}<small>${esc(b.desc)}</small></div></div>`).join('')
      : `<div class="sz-empty">Bütün rozetler sende.</div>`;
    // the buttons are new: the keyboard focus and an open card go on where they were
    const again = (id) => id && box.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (again(focused)) again(focused).focus({ preventScroll: true });
    card.quiet = false;
    if (card.id) again(card.id) ? showCard(again(card.id), card.pinned) : hideCard();
  }
  const badgeState = (b) => (b.earnedAt ? `Kazanıldı: ${new Date(b.earnedAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}` : `${fmt(b.have)}/${fmt(b.goal)}`);
  const bar = (b) => `<div class="sz-bprog"><i style="width:${((b.have / b.goal) * 100).toFixed(1)}%"></i></div>`;

  // ---------- the card: what a badge is, or how XP is earned ----------
  // One card for the page, put next to what it explains. It lives in <body>: the panel scrolls and would cut it off.
  // A badge shows it on hover and focus; a click keeps it open. The XP number shows it on a click.
  const card = { el: null, anchor: null, id: null, pinned: false, quiet: false };
  function badgeCard(b) {
    return `<header><b>${esc(b.name)}</b><span>${esc(TIERS[b.tier])}</span></header><p>${esc(b.desc)}</p>${b.earnedAt ? '' : bar(b)}<small>${esc(badgeState(b))}</small>`;
  }
  function xpCard(t) {
    const pct = (n) => `%${Math.round(n * 100)}`;
    const rows = [
      ['t-task', 'Görev <em>(Claude’un bitirdiği bir cevap turu)</em>', `+${t.task}`],
      ['t-commit', 'Commit', `+${t.commit}`],
      ['t-push', 'Push ya da PR', `+${t.push}`],
      ['t-file', `Yazılan dosya <em>(günde en çok ${t.fileCap})</em>`, `+${t.file}`],
      ['t-reply', 'Bir dakikada cevaplanan soru', `+${t.reply}`],
      ['t-quest', 'Günlük görev', `+${t.quest[0]}–${t.quest[1]}`],
      ['t-streak', 'Seri: üst üste her gün', `${pct(t.streakStep)}, en çok ${pct(t.streakMax)}`],
    ];
    return `<header><b>XP nasıl kazanılır?</b></header><ul>${rows.map(([c, k, v]) => `<li class="${c}"><i></i><span>${k}</span><b>${v}</b></li>`).join('')}</ul><small>XP ve seviye her pazartesi 00:00’da sıfırlanır, rozetler kalır.</small>`;
  }
  // anchor: a badge's button or the XP number
  function showCard(anchor, pinned) {
    if (!data) return;
    const b = data.badges.find((x) => x.id === anchor.dataset.id);
    if (!card.el) {
      card.el = document.createElement('div');
      card.el.id = 'szCard';
      document.body.appendChild(card.el);
    }
    card.el.className = `sz-card${b ? ` tier${b.tier}` : ' wide'}`;
    card.el.setAttribute('role', b ? 'tooltip' : 'note');
    card.el.innerHTML = b ? badgeCard(b) : xpCard(data.xpTable);
    Object.assign(card, { anchor, id: b ? b.id : null, pinned });
    const at = V.cardPlace(anchor.getBoundingClientRect(), card.el.getBoundingClientRect(), { width: innerWidth, height: innerHeight });
    card.el.style.left = at.left + 'px';
    card.el.style.top = at.top + 'px';
    $('szXpHelp').setAttribute('aria-expanded', String(!b));
    if (!b) anchor.setAttribute('aria-describedby', 'szCard'); // a badge's own label says it all
  }
  function hideCard() {
    if (!card.el) return;
    card.el.remove();
    Object.assign(card, { el: null, anchor: null, id: null, pinned: false });
    $('szXpHelp').setAttribute('aria-expanded', 'false');
    $('szXpHelp').removeAttribute('aria-describedby');
  }
  function cardEvents() {
    const box = $('szBadges');
    const badge = (e) => e.target.closest('.sz-bdg');
    box.addEventListener('mouseover', (e) => badge(e) && !card.pinned && showCard(badge(e), false));
    box.addEventListener('mouseout', (e) => badge(e) && !card.pinned && !badge(e).contains(e.relatedTarget) && hideCard());
    box.addEventListener('focusin', (e) => badge(e) && !card.quiet && badge(e).matches(':focus-visible') && showCard(badge(e), false));
    // a pinned card stays while its text is clicked, and goes when the focus moves on to something else
    box.addEventListener('focusout', (e) => !card.quiet && (!card.pinned || e.relatedTarget) && hideCard());
    document.addEventListener('click', (e) => {
      const a = e.target.closest('.sz-bdg, .sz-xp');
      if (a) return card.pinned && card.anchor === a ? hideCard() : showCard(a, true);
      if (card.el && !card.el.contains(e.target)) hideCard();
    });
    document.addEventListener('keydown', (e) => e.key === 'Escape' && hideCard());
    // Scrolling moves its anchor away and closes it, except when the keyboard moved to a badge out of view: the page
    // scrolls there by itself, and the card goes along.
    $('xpWrap').addEventListener(
      'scroll',
      (e) => {
        if (!card.anchor || !e.target.contains(card.anchor)) return;
        if (!card.pinned && card.anchor.matches(':focus-visible')) showCard(card.anchor, false);
        else hideCard();
      },
      true,
    );
    window.addEventListener('resize', hideCard);
    window.addEventListener('dash:tab', hideCard);
  }

  function render(x, prev) {
    if (!built) build();
    const s = x.season;
    const frac = s.need ? s.into / s.need : 0;
    if (sky.level !== s.level) {
      // a new level: the comet first closes the old orbit, then starts the new one
      if (prev && s.level > sky.level && !calm()) {
        sky.target = 1;
        setTimeout(() => {
          sky.level = s.level;
          sky.frac = 0;
          sky.target = frac;
          sky.pulse = 1;
          skyRun();
        }, 900);
      } else {
        sky.level = s.level;
        sky.frac = frac;
        sky.target = frac;
      }
    } else sky.target = frac;
    skyRun();
    renderHero(x, prev);
    renderRanks(x);
    renderQuests(x);
    renderWeek(x);
    renderLog(x, prev);
    renderBadges(x);
  }

  // ---------- flights: comets and emblems that travel across the window ----------
  const fly = { canvas: null, ctx: null, list: [], raf: 0 };
  function flyCanvas() {
    if (fly.canvas) return;
    fly.canvas = document.createElement('canvas');
    fly.canvas.className = 'sz-fly';
    document.body.appendChild(fly.canvas);
    fly.ctx = fly.canvas.getContext('2d');
    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      fly.canvas.width = innerWidth * dpr;
      fly.canvas.height = innerHeight * dpr;
      fly.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    window.addEventListener('resize', size);
  }
  const center = (el) => {
    const b = el.getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  };
  const railIcon = (tab) => {
    const el = document.querySelector(`.tab[data-tab="${tab}"] .ico`) || document.querySelector(`.tab[data-tab="${tab}"]`);
    return el && el.offsetParent ? center(el) : null;
  };
  // a comet from `a` to `b` on a curve; `label` rides along; onArrive runs when it lands
  function comet(a, b, color, label, onArrive, delay = 0) {
    flyCanvas();
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const bend = 0.28 * (Math.random() < 0.5 ? -1 : 1);
    fly.list.push({ a, b, c: { x: mx - dy * bend, y: my + dx * bend }, color, label, onArrive, t0: performance.now() + delay, dur: 900 + Math.min(700, Math.hypot(dx, dy) * 0.6) });
    flyRun();
  }
  const bez = (f, k) => {
    const u = 1 - k;
    return { x: u * u * f.a.x + 2 * u * k * f.c.x + k * k * f.b.x, y: u * u * f.a.y + 2 * u * k * f.c.y + k * k * f.b.y };
  };
  function flyFrame(now) {
    fly.raf = 0;
    const ctx = fly.ctx;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = fly.list.length - 1; i >= 0; i--) {
      const f = fly.list[i];
      const raw = (now - f.t0) / f.dur;
      if (raw < 0) continue;
      const k = Math.min(1, raw);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      for (let j = 20; j >= 0; j--) {
        const q = bez(f, Math.max(0, e - j * 0.012));
        ctx.fillStyle = withAlpha(j ? f.color : '#ffffff', j ? 0.55 * (1 - j / 21) : 1);
        ctx.beginPath();
        ctx.arc(q.x, q.y, j ? 3.4 * (1 - j / 23) : 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
      const h = bez(f, e);
      if (f.label) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.font = '600 12px "JetBrains Mono", monospace';
        ctx.fillStyle = withAlpha(f.color, Math.min(1, raw * 4));
        ctx.fillText(f.label, h.x + 10, h.y - 10);
        ctx.globalCompositeOperation = 'lighter';
      }
      if (k >= 1) {
        fly.list.splice(i, 1);
        f.onArrive && f.onArrive();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    if (fly.list.length) flyRun();
    else ctx.clearRect(0, 0, innerWidth, innerHeight); // the last comet landed: nothing may stay on the screen
  }
  function flyRun() {
    if (!fly.raf) fly.raf = requestAnimationFrame(flyFrame);
  }

  // the rail tab: its level chip pops and a "+XP" rises from it
  function railPing(text) {
    const tab = document.querySelector('.tab[data-tab="xp"]');
    if (!tab || off()) return;
    if (text) {
      const el = document.createElement('span');
      el.className = 'xp-gain';
      el.textContent = text;
      tab.appendChild(el);
      setTimeout(() => el.remove(), 1800);
    }
    tab.classList.remove('xp-ping');
    void tab.offsetWidth;
    tab.classList.add('xp-ping');
  }

  // XP that just came in: one comet per new log entry, from where the work happened to where you are
  function cometsFor(events, total) {
    if (off()) return;
    if (calm() || !events.length) return railPing(`+${fmt(total)} XP`);
    const tab = D.tab();
    const sessions = D.snap().sessions;
    events.slice(0, 6).forEach((e, i) => {
      const t = TYPES[e.type] || TYPES.task;
      const color = C.type[e.type] || C.busy;
      let from = null;
      let to = null;
      let land = () => railPing();
      if (tab === 'map' && window.orbitScreen) {
        // on the map: from the session's planet into the sun (you), which flares
        const s = sessions.find((x) => x.project === e.project);
        const p = s && window.orbitScreen.planet(s.id);
        const sun = window.orbitScreen.sun();
        if (p && sun) {
          from = p;
          to = sun;
          land = () => {
            window.orbitScreen.flare();
            railPing(i === 0 ? `+${fmt(total)} XP` : '');
          };
        }
      } else if (tab === 'xp') {
        // on this tab: from the new log row into your body, which pulses
        const row = document.querySelector(`.sz-ev[data-k="${CSS.escape(rowKey(e))}"]`);
        const body = bodyOnPage();
        if (row && body) {
          const b = row.getBoundingClientRect();
          from = { x: b.left + 22, y: b.top + b.height / 2 };
          to = body;
          land = () => {
            sky.pulse = 1;
            skyRun();
          };
        }
      }
      if (!from) {
        // elsewhere: out of the tab where this kind of work lives (Git for commits and pushes) into the Sezon tab
        from = railIcon(t.home) || railIcon('terminal');
        to = railIcon('xp');
        land = () => railPing(i === 0 ? `+${fmt(total)} XP` : '');
        if (from && to && Math.hypot(from.x - to.x, from.y - to.y) < 4) from = { x: to.x + 140, y: to.y - 60 };
      }
      if (!from || !to) return void (i === 0 && railPing(`+${fmt(total)} XP`));
      comet(from, to, color, `+${e.xp}`, land, i * 220);
    });
  }

  // the page's accent colour follows the rank (Settings → Renk unvanla değişsin); until the settings are here, the
  // colours of the last run stay
  function tint() {
    const on = D.settings().rankColors;
    if (on === false || off()) window.themes.tint(null);
    else if (on && data) window.themes.tint(V.rankTint(data.season.level, ranks()));
  }

  // a ring of light in the rank's colour that runs over the page once
  function wave() {
    if (calm() || document.hidden) return;
    const el = document.createElement('i');
    el.className = 'sz-wave';
    el.addEventListener('animationend', () => el.remove());
    document.body.appendChild(el);
  }

  // ---------- level up: a notice at the top that goes away by itself ----------
  // The small body in it changes from the old rank's to the new one's; it never covers the screen.
  function levelUp(from, to) {
    if (off()) return;
    document.querySelectorAll('.sz-lvl, .sz-wave').forEach((e) => e.remove());
    wave();
    const fromRank = ranks()[rankIndex(from.level)].name;
    const changed = fromRank !== to.rank;
    const event = ranks()[rankIndex(to.level)].odd;
    if (changed && event) S.soon(odd, event);
    const el = document.createElement('div');
    el.className = 'sz-lvl';
    el.innerHTML = `<canvas></canvas><div><b>Seviye ${to.level}</b><span>${changed ? `<s>${esc(fromRank)}</s> → ${esc(to.rank)}` : esc(to.rank)}${data ? ` · ${fmt(data.season.xp)} XP` : ''}</span></div>`;
    document.body.appendChild(el);
    const c = el.querySelector('canvas');
    const oldKind = kindOf(from.level);
    const newKind = kindOf(to.level);
    bodyIcon(oldKind, 52, c);
    if (changed && !calm()) setTimeout(() => bodyIcon(newKind, 52, c), 600);
    else bodyIcon(newKind, 52, c);
    const close = () => {
      if (el.classList.contains('out')) return;
      el.classList.add('out');
      setTimeout(() => el.remove(), 300);
      railPing();
      sky.pulse = 1;
      skyRun();
    };
    el.addEventListener('click', close);
    setTimeout(close, 3500);
  }

  // ---------- a season is over: its summary, until "Tamam" ----------
  const doneText = (c) => `${fmt(c.tasks)} görev · ${fmt(c.commits)} commit · ${fmt(c.pushes)} push/PR`;
  // the finished rank's body before a faint lattice of eight-pointed stars, which fades out around it
  function seasonPicture(c, kind, color) {
    const W = 340;
    const H = 142;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = W * dpr;
    c.height = H * dpr;
    const ctx = c.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.strokeStyle = withAlpha(color, 0.2);
    const step = 34;
    const side = 22;
    for (let y = 3 - step / 2; y < H + step; y += step) {
      for (let x = 0; x < W + step; x += step) {
        for (const turn of [0, Math.PI / 4]) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(turn);
          ctx.strokeRect(-side / 2, -side / 2, side, side);
          ctx.restore();
        }
      }
    }
    const fade = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, 120);
    fade.addColorStop(0, '#000');
    fade.addColorStop(1, 'transparent');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
    drawBody(ctx, kind, W / 2, H / 2, ustaStage(kind) ? 46 : 40, 1.3);
  }
  // p: the finished season (null: no card). In the way of nothing: it takes no focus and the page behind it stays usable.
  function closingCard(p) {
    const old = document.querySelector('.sz-over');
    const key = p && [p.start, p.xp, data.season.theme].join(); // what the card says
    if (old && old.dataset.key === key) return;
    if (old) old.remove();
    if (!p || off()) return;
    const el = document.createElement('div');
    el.className = 'sz-over';
    el.dataset.key = key;
    el.setAttribute('role', 'status');
    const color = V.rankTint(1, [{ level: 1, kind: p.kind }]).accent; // of the finished rank, whatever theme is on now
    el.style.setProperty('--c', color);
    const best = p.days.find((d) => d.start === p.bestDay);
    const bar = (d, i) => `
      <div class="${d === best ? 'best' : ''}"><em>${d === best ? fmt(d.xp) : ''}</em><i style="height:${d.xp ? Math.max(3, (d.xp / best.xp) * 34) : 2}px"></i><span>${DAYS[i]}</span></div>`;
    const count = (n, label) => `<div><b>${fmt(n)}</b><span>${label}</span></div>`;
    el.innerHTML = `
      <canvas class="sz-over-top"></canvas>
      <div class="sz-over-name"><span>Sezon bitti · ${esc(V.weekSpan(p.start))}</span><b>${esc(p.rank)}</b><p>Seviye ${p.level} · ${fmt(p.xp)} XP</p></div>
      <div class="sz-over-week" role="img" aria-label="En iyi gün: ${new Date(best.start).toLocaleDateString('tr-TR', { weekday: 'long' })}, ${fmt(best.xp)} XP">${p.days.map(bar).join('')}</div>
      <div class="sz-over-counts">${count(p.counts.tasks, 'görev')}${count(p.counts.commits, 'commit')}${count(p.counts.pushes, 'push/PR')}</div>
      <footer><canvas></canvas><div><span>Yeni sezon</span><b>${esc(data.season.theme)}</b></div><button class="btn">Tamam</button></footer>`;
    seasonPicture(el.querySelector('.sz-over-top'), p.kind, color);
    bodyIcon(kindOf(1), 38, el.querySelector('footer canvas'));
    el.querySelector('button').addEventListener('click', () => {
      V.closeSeason(seen, data);
      saveSeen();
      el.remove();
    });
    document.body.appendChild(el);
  }

  // ---------- new badge: a card, then the emblem flies to its place ----------
  const queue = [];
  function badgeToast(b) {
    queue.push(b);
    if (queue.length === 1) nextBadge();
  }
  function nextBadge() {
    const b = queue[0];
    if (!b) return;
    const el = document.createElement('div');
    el.className = `sz-unlock tier${b.tier}`;
    el.innerHTML = `<i class="sz-emb">${icon(b.icon)}</i><div><span>Yeni rozet · ${esc(TIERS[b.tier])}</span><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div>`;
    el.addEventListener('click', () => D.setTab('xp'));
    document.body.appendChild(el);
    const next = () => {
      queue.shift();
      nextBadge();
    };
    setTimeout(() => {
      const em = el.querySelector('.sz-emb');
      const slot = D.tab() === 'xp' ? document.querySelector(`.sz-bdg[data-id="${CSS.escape(b.id)}"] > i`) : null;
      const to = slot ? center(slot) : railIcon('xp');
      if (!to || calm()) {
        el.classList.add('out');
        return setTimeout(() => (el.remove(), next()), 400);
      }
      // the emblem leaves the card and lands in its place on the badge grid, or on the Sezon tab
      const from = center(em);
      const ghost = em.cloneNode(true);
      ghost.classList.add('sz-ghost', `tier${b.tier}`);
      Object.assign(ghost.style, { left: from.x - 18 + 'px', top: from.y - 18 + 'px' });
      document.body.appendChild(ghost);
      em.style.visibility = 'hidden';
      el.classList.add('out');
      ghost
        .animate([{ transform: 'translate(0,0)' }, { transform: `translate(${to.x - from.x}px, ${to.y - from.y}px) scale(${slot ? 0.85 : 0.5})` }], {
          duration: 700,
          easing: 'cubic-bezier(0.5, 0, 0.3, 1)',
          fill: 'forwards',
        })
        .finished.then(() => {
          ghost.remove();
          el.remove();
          if (slot) {
            const card = slot.closest('.sz-bdg');
            card.classList.remove('new');
            void card.offsetWidth;
            card.classList.add('new');
          } else railPing();
          next();
        });
    }, 3000);
  }

  // ---------- data in ----------
  function handle(x) {
    const prev = data;
    data = x;
    const lv = $('xpTabLv');
    if (!x) {
      lv.hidden = true;
      closingCard(null);
      window.xpLast = null;
      window.dispatchEvent(new CustomEvent('dash:xp', { detail: null }));
      return;
    }
    lv.hidden = false;
    lv.textContent = x.season.level;
    window.xpLast = x;
    window.dispatchEvent(new CustomEvent('dash:xp', { detail: x })); // the map's sun grows with the level

    tint();

    // a level or a badge is celebrated once (renderer/xpview.js celebrate())
    const c = V.celebrate(seen, x, prev);
    seen = c.seen;
    closingCard(c.closing);
    if (c.levelUp) levelUp(c.levelUp.from, c.levelUp.to);
    c.badges.forEach(badgeToast);
    saveSeen();

    if (D.tab() === 'xp' || built) render(x, prev);
    const fresh = V.newEvents(prev, x);
    if (fresh) cometsFor(fresh.events, fresh.total);
  }

  // badges shown in the tab for a few seconds stop being "new"
  let seenTimer = 0;
  function markSeenSoon() {
    clearTimeout(seenTimer);
    seenTimer = setTimeout(() => {
      if (D.tab() !== 'xp' || !data || !seen) return;
      seen.badges = data.badges.filter((b) => b.earnedAt).map((b) => b.id);
      saveSeen();
    }, 5000);
  }

  let introPlayed = false; // the fade-in plays once per run of the app, not on every return to the tab
  async function open() {
    if (!data) handle(await api.xp());
    if (!data) return;
    const first = !built;
    render(data, null);
    skySize();
    if (!introPlayed) {
      introPlayed = true;
      if (!calm()) {
        $('xpWrap').classList.add('sz-intro');
        sky.intro = 0;
        setTimeout(() => $('xpWrap').classList.remove('sz-intro'), 500);
      }
    }
    if (first) shownXp = data.season.xp;
    skyRun();
    markSeenSoon();
  }

  // a log row takes you to that project's planet on the map
  document.addEventListener('click', (e) => {
    const row = e.target.closest('.sz-ev.link');
    if (!row) return;
    const s = D.fullSnap().sessions.find((x) => x.project === row.dataset.project);
    if (!s) return;
    D.reveal(s.id); // switches to its profile if it is hidden
    D.select(s.id);
    D.setTab('map');
  });

  window.addEventListener('dash:tab', (e) => {
    if (e.detail === 'xp') open();
  });
  window.addEventListener('dash:theme', () => {
    readColors();
    alphaCache.clear();
    if (data && built) render(data, null);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && D.tab() === 'xp') skyRun();
  });
  setInterval(() => {
    if (data && built) {
      renderHero(data, null);
      renderQuests(data);
    }
  }, 60_000);

  api.onXp(handle);
  api.xp().then((x) => {
    if (!data) handle(x);
    if (D.tab() === 'xp') open();
  });
  window.addEventListener('dash:settings', () => {
    if (off()) handle(null);
    else if (!data) api.xp().then(handle);
    tint();
  });

  // for trying the effects by hand (and the screenshot test): xpDemo('levelup' | 'badge' | 'comet'),
  // xpDemo('have', { id, have }) (a badge's progress) and xpDemo('level', 37) until the next real XP, xpDemo('strange', 'rewind' | 'eye')
  // xpDemo('ranks', list) gives this season another theme's ranks (src/xp.js), until the next real XP too
  window.xpDemo = (what, arg) => {
    if (!data) return;
    if (what === 'ranks') {
      data = { ...data, ranks: arg };
      window.xpDemo('level', data.season.level);
    }
    if (what === 'strange') S.start(odd, arg);
    if (what === 'level') {
      const next = ranks().find((r) => r.level > arg);
      handle({ ...data, season: { ...data.season, level: arg, rank: ranks()[rankIndex(arg)].name, nextRank: next || null } });
    }
    if (what === 'over') closingCard(data.past[0]);
    if (what === 'have') handle({ ...data, badges: data.badges.map((b) => (b.id === arg.id ? { ...b, have: arg.have } : b)) });
    if (what === 'levelup') levelUp({ level: Math.max(1, data.season.level - 1), frac: 0.6 }, { level: data.season.level, rank: data.season.rank, frac: data.season.need ? data.season.into / data.season.need : 0 });
    if (what === 'badge') badgeToast(data.badges.find((b) => b.earnedAt) || data.badges[0]);
    if (what === 'comet') cometsFor(data.feed.slice(0, 3), data.feed.slice(0, 3).reduce((s, e) => s + e.xp, 0));
  };
})();
