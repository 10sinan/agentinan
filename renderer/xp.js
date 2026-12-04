'use strict';
// The Sezon tab (the setting and the data are still called "xp"): this week's season drawn as a sky. Your level is a
// celestial body that changes with the rank (dust cloud → asteroid → moon → planet → star → supernova → galaxy →
// black hole) and grows with the level; the orbit around it is the way to the next level, a comet on it shows how far
// you are. The week is a row of planets, past seasons a constellation, badges stars that light up.
// Every animation points at where things came from or go to:
//   XP comes in      a comet flies from the session's planet into the sun on the map, from the new log row into your
//                    body on this tab, or from the Git / Terminal tab elsewhere, and lands on the Sezon tab
//   level up         the comet closes the orbit, the old body becomes the new one (old rank → new rank), then it
//                    flies back into the Sezon tab
//   new badge        the emblem lights up on a card, then flies to its place on the badge wall (or to the Sezon tab)
// The numbers come from src/xp.js through the main process. "Düşük kalite" and reduced motion keep it all still.
(() => {
  const api = window.agentinan;
  const D = window.dash;
  const $ = (id) => document.getElementById(id);
  const esc = D.esc;
  const icon = (n) => window.icon(n);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const calm = () => reducedMotion || document.body.classList.contains('low');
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
  // body kinds in rank order (src/xp.js RANKS); used when the data has no ranks list yet
  const KINDS = ['dust', 'asteroid', 'moon', 'planet', 'star', 'supernova', 'galaxy', 'blackhole'];
  const DEFAULT_RANKS = [1, 3, 5, 8, 12, 16, 20, 25].map((level, i) => ({ level, name: ['Toz Bulutu', 'Asteroit', 'Ay', 'Gezegen', 'Yıldız', 'Süpernova', 'Galaksi', 'Kara Delik'][i] }));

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

  const ranks = () => (data && data.ranks) || DEFAULT_RANKS;
  const rankIndex = (level) => {
    const r = ranks();
    let i = 0;
    r.forEach((x, k) => level >= x.level && (i = k));
    return i;
  };
  // the body's radius: bigger with every rank and, a little, with every level inside it
  const bodyRadius = (level) => {
    const i = rankIndex(level);
    const r = ranks();
    const inRank = level - r[i].level;
    const span = (r[i + 1] ? r[i + 1].level : r[i].level + 5) - r[i].level;
    return 30 + i * 5 + Math.min(1, inRank / Math.max(1, span)) * 8;
  };

  // ---------- colours ----------
  let C = {};
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const v = (n, d) => cs.getPropertyValue(n).trim() || d;
    C = { accent: v('--accent', '#8b95ff'), accent2: v('--accent-2', '#b4a2ff'), busy: v('--busy', '#f6b860'), idle: v('--idle', '#6cc8e6'), waiting: v('--waiting', '#ff6f86'), green: v('--green', '#6fdc9a'), text: v('--text', '#eef1f8') };
    C.type = { task: C.idle, commit: C.green, push: C.accent, file: C.accent2, reply: C.waiting, streak: C.busy, quest: '#f5c542' };
  }
  readColors();
  // a project's colour: the same hue its planets have on the map
  function projectColor(project) {
    const s = D.snap().sessions.find((x) => x.project === project);
    if (s && window.orbitScreen) return window.orbitScreen.projectColor(s.cwd);
    let h = 2166136261;
    for (const ch of project || '') h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    return `hsl(${(h >>> 0) % 360} 70% 62%)`;
  }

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
    const R = rng(KINDS.indexOf(kind) * 7919 + 17);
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
    }
    ctx.restore();
  }

  // The level orbit around a body: dim all round, bright as far as `frac`, with a comet at its end. Drawn in two
  // passes (behind and in front of the body).
  function orbitPoint(o, a) {
    const px = Math.cos(a) * o.rx;
    const py = Math.sin(a) * o.ry;
    return { x: o.x + px * Math.cos(o.tilt) - py * Math.sin(o.tilt), y: o.y + px * Math.sin(o.tilt) + py * Math.cos(o.tilt), front: Math.sin(a) > 0 };
  }
  const ORBIT_START = Math.PI / 2; // the front, under the body
  function drawOrbit(ctx, o, frac, front) {
    const N = 160;
    ctx.lineCap = 'round';
    for (let i = 0; i < N; i++) {
      const a0 = ORBIT_START + (i / N) * Math.PI * 2;
      const a1 = ORBIT_START + ((i + 1) / N) * Math.PI * 2;
      const p0 = orbitPoint(o, a0);
      if (p0.front !== front) continue;
      const p1 = orbitPoint(o, a1);
      const lit = i / N < frac;
      ctx.strokeStyle = lit ? withAlpha(C.busy, 0.85) : withAlpha(C.text, 0.12);
      ctx.lineWidth = lit ? 2.2 : 1;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    // the comet and its tail
    const head = ORBIT_START + frac * Math.PI * 2;
    if (orbitPoint(o, head).front !== front) return;
    for (let k = 24; k >= 0; k--) {
      const p = orbitPoint(o, head - k * 0.022);
      ctx.fillStyle = withAlpha(k ? C.busy : '#ffffff', k ? 0.5 * (1 - k / 24) : 1);
      ctx.beginPath();
      ctx.arc(p.x, p.y, k ? 3.2 * (1 - k / 26) : 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
    const p = orbitPoint(o, head);
    glow(ctx, p.x, p.y, 16, C.busy, 0.55);
  }

  // stars that twinkle behind a sky
  function makeStars(n, seed) {
    const R = rng(seed);
    return Array.from({ length: n }, () => ({ x: R(), y: R(), s: 0.3 + R() * 1.2, p: R() * 6.28, f: 0.5 + R() * 1.5 }));
  }
  function drawStars(ctx, stars, w, h, t) {
    for (const s of stars) {
      ctx.fillStyle = withAlpha(C.text, (0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * s.f + s.p))) * (s.s > 1 ? 1 : 0.7));
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.s, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ---------- the hero sky ----------
  const sky = { canvas: null, ctx: null, w: 0, h: 0, frac: 0, target: 0, level: 1, pulse: 0, intro: 0, stars: makeStars(90, 7), raf: 0, last: 0 };
  function skyGeom() {
    const r = bodyRadius(sky.level);
    const x = sky.w * 0.7;
    const y = sky.h * 0.52;
    const rx = Math.min(sky.w * 0.26, Math.max(r * 3, 150));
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
  }
  function skyFrame(now) {
    sky.raf = 0;
    if (!sky.ctx || D.tab() !== 'xp' || document.hidden) return;
    const t = now / 1000;
    const dt = Math.min(0.05, sky.last ? t - sky.last : 0.016);
    sky.last = t;
    // the comet moves toward the real progress; after a level-up it first closes the old orbit
    if (sky.frac < sky.target) sky.frac = Math.min(sky.target, sky.frac + Math.max(0.004, (sky.target - sky.frac) * 2.4 * dt));
    else sky.frac = sky.target;
    sky.pulse = Math.max(0, sky.pulse - dt * 1.6);
    sky.intro = Math.min(1, sky.intro + dt * 1.4);
    const ctx = sky.ctx;
    ctx.clearRect(0, 0, sky.w, sky.h);
    drawStars(ctx, sky.stars, sky.w, sky.h, calm() ? 0 : t);
    const g = skyGeom();
    const e = 1 - Math.pow(1 - sky.intro, 3);
    const scale = (0.35 + 0.65 * e) * (1 + 0.12 * Math.sin(sky.pulse * Math.PI));
    ctx.save();
    ctx.globalAlpha = e;
    drawOrbit(ctx, g.orbit, sky.frac, false);
    drawBody(ctx, KINDS[rankIndex(sky.level)], g.x, g.y, g.r * scale, calm() ? 0 : t);
    drawOrbit(ctx, g.orbit, sky.frac, true);
    ctx.restore();
    if (!calm() || sky.intro < 1 || sky.frac !== sky.target || sky.pulse) skyRun();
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

  // ---------- skeleton (built once; updates change values in place) ----------
  function build() {
    built = true;
    $('xpWrap').innerHTML = `
      <div class="sz-hero sz-rise" style="--d:0">
        <canvas class="sz-sky" id="szSky"></canvas>
        <div class="sz-hero-l">
          <div class="sz-season"><span>SEZON</span><em id="szSeason"></em></div>
          <h2 class="sz-rank" id="szRank"></h2>
          <div class="sz-lv">Seviye <b id="szLevel">1</b><i>·</i><b id="szXp">0</b> XP</div>
          <div class="sz-next" id="szNext"></div>
          <div class="sz-ladder" id="szLadder"></div>
        </div>
        <div class="sz-streak" id="szStreak" title="Her gün en az bir görev bitirince seri sürer; seri günlerinde XP artar">
          <div class="sz-pulsar"><i></i><i></i><i></i><b id="szStreakDays">0</b></div>
          <span>günlük seri</span>
          <em id="szMult"></em>
          <small id="szStreakNote"></small>
        </div>
      </div>

      <div class="sz-card sz-quests-card sz-rise" style="--d:1">
        <h3>${icon('target')}Bugünün görevleri <small id="szQuestsLeft"></small></h3>
        <div class="sz-quests" id="szQuests"></div>
      </div>

      <div class="sz-row">
        <div class="sz-card sz-rise" style="--d:1">
          <h3>${icon('orbit')}Bu haftanın yörüngesi</h3>
          <svg class="sz-week" id="szWeek" viewBox="0 0 700 190" preserveAspectRatio="xMidYMid meet"></svg>
        </div>
        <div class="sz-card sz-rise" style="--d:2">
          <h3>${icon('zap')}Yakıt <small>XP nereden geldi</small></h3>
          <div class="sz-sources" id="szSources"></div>
        </div>
      </div>

      <div class="sz-row">
        <div class="sz-card sz-rise" style="--d:3">
          <h3>${icon('history')}Seyir defteri <small>tıkla: haritada göster</small></h3>
          <div class="sz-log" id="szLog"></div>
        </div>
        <div class="sz-card sz-rise" style="--d:4">
          <h3>${icon('star')}Geçmiş sezonlar</h3>
          <svg class="sz-const" id="szConst" viewBox="0 0 640 170" preserveAspectRatio="xMidYMid meet"></svg>
          <div class="sz-life" id="szLife"></div>
        </div>
      </div>

      <div class="sz-card sz-rise" style="--d:5">
        <h3>${icon('trophy')}Rozetler <span class="sz-count" id="szBadgeCount"></span></h3>
        <div class="sz-badges" id="szBadges"></div>
      </div>`;
    sky.canvas = $('szSky');
    sky.ctx = sky.canvas.getContext('2d');
    new ResizeObserver(() => {
      skySize();
      skyRun();
    }).observe(sky.canvas);
  }

  // ---------- updates ----------
  function countUp(el, from, to, ms = 1200) {
    if (calm() || from === to) return void (el.textContent = fmt(to));
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      el.textContent = fmt(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function seasonText(s) {
    const left = Math.max(0, s.end - Date.now());
    const d = Math.floor(left / 86400000);
    const h = Math.floor((left % 86400000) / 3600000);
    const day = (ms) => new Date(ms).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
    return `${day(s.start)} – ${day(s.end - 1)} · bitmesine ${d ? `${d} gün ` : ''}${h} saat`;
  }

  function when(ts) {
    const d = new Date(ts);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const hm = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    if (ts >= today.getTime()) return hm;
    if (ts >= today.getTime() - 86400000) return `dün ${hm}`;
    return `${DAYS[(d.getDay() + 6) % 7]} ${hm}`;
  }

  // a small still picture of a body, for the rank ladder
  function bodyIcon(kind, size) {
    const c = document.createElement('canvas');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = c.height = size * dpr;
    c.style.width = c.style.height = size + 'px';
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = { dust: 0.3, asteroid: 0.36, moon: 0.36, planet: 0.25, star: 0.24, supernova: 0.2, galaxy: 0.22, blackhole: 0.22 }[kind] * size;
    drawBody(ctx, kind, size / 2, size / 2, r, 1.3);
    return c;
  }
  let ladderSig = '';
  function renderLadder(level) {
    const r = ranks();
    const cur = rankIndex(level);
    const sig = JSON.stringify([cur, r.length, C.accent]);
    if (sig === ladderSig) return;
    ladderSig = sig;
    const el = $('szLadder');
    el.innerHTML = '';
    r.forEach((x, i) => {
      const step = document.createElement('div');
      step.className = `sz-step${i < cur ? ' done' : ''}${i === cur ? ' now' : ''}`;
      step.style.setProperty('--i', i);
      step.title = `${x.name} · Seviye ${x.level}${i < cur ? ' · geçtin' : i === cur ? ' · şu an' : ''}`;
      step.appendChild(bodyIcon(KINDS[i] || 'blackhole', 30));
      el.appendChild(step);
    });
  }

  function renderWeek(x) {
    const max = Math.max(150, ...x.days.map((d) => d.xp));
    const todayIdx = x.days.findIndex((d) => d.start <= Date.now() && Date.now() < d.start + 86400000);
    const pos = (i) => ({ x: 60 + i * 96.6, y: 100 - Math.sin((i / 6) * Math.PI) * 34 });
    const path = x.days.map((_, i) => pos(i)).map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    // a day's planet takes the colour of where most of its XP came from
    const main = (d) => {
      const by = [
        ['task', d.tasks * x.xpTable.task],
        ['commit', d.commits * x.xpTable.commit],
        ['push', d.pushes * x.xpTable.push],
        ['file', d.files * x.xpTable.file],
        ['reply', d.replies * x.xpTable.reply],
      ].sort((a, b) => b[1] - a[1]);
      return by[0][0];
    };
    const defs = Object.entries(C.type)
      .map(([k, c]) => `<radialGradient id="szg-${k}" cx="35%" cy="32%" r="75%"><stop offset="0" stop-color="#fff" stop-opacity="0.9"/><stop offset="0.35" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity="0.35"/></radialGradient>`)
      .join('');
    const planets = x.days
      .map((d, i) => {
        const p = pos(i);
        const r = d.xp ? 7 + 21 * Math.sqrt(d.xp / max) : 0;
        const title = d.future
          ? 'Henüz gelmedi'
          : `${new Date(d.start).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })} · ${fmt(d.xp)} XP` +
            (d.xp ? `\n${d.tasks} görev · ${d.commits} commit · ${d.pushes} push/PR · ${d.files} dosya · ${d.replies} hızlı cevap${d.bonus ? `\nseri bonusu +${fmt(d.bonus)}` : ''}` : '');
        const body = d.future
          ? `<circle class="fut" cx="${p.x}" cy="${p.y}" r="6"/>`
          : d.xp
            ? `<circle class="halo" cx="${p.x}" cy="${p.y}" r="${(r * 1.6).toFixed(1)}" fill="url(#szg-${main(d)})"/><circle class="pl" cx="${p.x}" cy="${p.y}" r="${r.toFixed(1)}" fill="url(#szg-${main(d)})"/>`
            : `<circle class="none" cx="${p.x}" cy="${p.y}" r="3"/>`;
        return `<g class="sz-wd${i === todayIdx ? ' today' : ''}" style="--i:${i}"><title>${esc(title)}</title>
          ${i === todayIdx ? `<circle class="ring" cx="${p.x}" cy="${p.y}" r="${Math.max(14, r + 7).toFixed(1)}"/>` : ''}
          ${body}
          ${d.xp ? `<text class="v" x="${p.x}" y="${(p.y - Math.max(r, 6) - 10).toFixed(1)}">${fmt(d.xp)}</text>` : ''}
          <text class="n" x="${p.x}" y="176">${DAYS[i]}</text>
        </g>`;
      })
      .join('');
    $('szWeek').innerHTML = `<defs>${defs}</defs><path class="sz-path" d="${path}" pathLength="1"/>${planets}`;
  }

  // today's three quests; one just finished flashes
  function renderQuests(x, prev) {
    const qs = x.quests || [];
    const before = new Set(prev && prev.questsEnd === x.questsEnd ? (prev.quests || []).filter((q) => q.doneAt).map((q) => q.id) : qs.filter((q) => q.doneAt).map((q) => q.id));
    const left = Math.max(0, (x.questsEnd || 0) - Date.now());
    const done = qs.filter((q) => q.doneAt).length;
    $('szQuestsLeft').textContent = `${done} / ${qs.length} · yenilerine ${Math.floor(left / 3600000)} sa ${Math.floor((left % 3600000) / 60000)} dk`;
    $('szQuests').innerHTML = qs
      .map((q, i) => {
        const k = q.have / q.goal;
        return `<div class="sz-quest${q.doneAt ? ' done' : ''}${q.doneAt && !before.has(q.id) ? ' just' : ''}" style="--i:${i}">
          <i class="sz-orb">${icon(q.doneAt ? 'check' : q.icon)}</i>
          <div><b>${esc(q.text)}</b><div class="sz-qbar"><u style="width:${(k * 100).toFixed(1)}%"></u></div></div>
          <span>${fmt(q.have)} / ${fmt(q.goal)}</span>
          <em>+${q.xp}</em>
        </div>`;
      })
      .join('');
  }

  function renderSources(x) {
    const src = [
      ['task', x.counts.tasks, x.xpTable.task],
      ['commit', x.counts.commits, x.xpTable.commit],
      ['push', x.counts.pushes, x.xpTable.push],
      ['file', x.counts.files, x.xpTable.file],
      ['reply', x.counts.replies, x.xpTable.reply],
      ['streak', null, null],
      ['quest', null, null],
    ];
    const total = Math.max(1, x.season.xp);
    $('szSources').innerHTML = src
      .map(([k, n, per]) => {
        const xp = x.sources[k] || 0;
        const t = TYPES[k];
        const tip = per ? ` · her biri +${per} XP` : k === 'quest' ? ' · her gün üç küçük hedef' : " · seri günlerinde günün XP'sine eklenir";
        return `<div class="sz-src ${t.cls}" title="${esc(t.label)}${tip}">
          <i class="sz-orb">${icon(t.icon)}</i>
          <b>${esc(t.label)}</b>
          <span>${k === 'quest' ? `${(x.quests || []).filter((q) => q.doneAt).length} bugün` : n === null ? `×${x.streak.mult.toFixed(1)}` : `${fmt(n)} × ${per}`}</span>
          <em>+${fmt(xp)}</em>
          <u style="width:${((xp / total) * 100).toFixed(1)}%"></u>
        </div>`;
      })
      .join('');
  }

  const evKey = (e) => `${e.type}:${e.ts}:${e.file || ''}`;
  function renderLog(x, prev) {
    const old = new Set(prev && prev.season.start === x.season.start ? prev.feed.map(evKey) : []);
    const live = new Set(D.snap().sessions.map((s) => s.project));
    $('szLog').innerHTML = x.feed.length
      ? x.feed
          .slice(0, 30)
          .map((e) => {
            const t = TYPES[e.type] || TYPES.task;
            const onMap = e.project && live.has(e.project);
            return `<div class="sz-ev ${t.cls}${prev && !old.has(evKey(e)) ? ' fresh' : ''}${onMap ? ' link' : ''}" data-k="${esc(evKey(e))}" data-project="${esc(e.project || '')}"${onMap ? ' title="Bu projenin gezegenini haritada göster"' : ''}>
              <i class="sz-orb">${icon(t.icon)}</i>
              <div><b>${esc(t.label)}</b><span>${e.quest ? esc(e.quest) : e.project ? `<i class="pdot" style="--p:${esc(projectColor(e.project))}"></i>${esc(e.project)}` : '—'}${e.file ? ` · ${esc(e.file)}` : ''}</span></div>
              <time>${when(e.ts)}</time>
              <em>+${e.xp}</em>
            </div>`;
          })
          .join('')
      : `<div class="sz-empty">${icon('zap')}Bu sezon henüz XP yok. Claude'a bir görev ver!</div>`;
  }

  function renderConstellation(x) {
    const weeks = [...x.past, { start: x.season.start, xp: x.season.xp, level: x.season.level, now: true }];
    const best = Math.max(1, ...weeks.map((w) => (w.xp ? w.level : 0)));
    const n = weeks.length;
    const pt = (w, i) => ({ x: 40 + (i * 560) / Math.max(1, n - 1), y: w.xp ? 120 - (w.level / best) * 88 : 132 });
    const pts = weeks.map(pt);
    let line = '';
    for (let i = 1; i < n; i++) if (weeks[i].xp && weeks[i - 1].xp) line += `<line x1="${pts[i - 1].x}" y1="${pts[i - 1].y}" x2="${pts[i].x}" y2="${pts[i].y}" pathLength="1" style="--i:${i}"/>`;
    const stars = weeks
      .map((w, i) => {
        const p = pts[i];
        const day = new Date(w.start).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
        const r = w.xp ? 2.5 + (w.level / best) * 4.5 : 1.6;
        return `<g class="st${w.xp ? '' : ' none'}${w.xp && w.level === best ? ' best' : ''}${w.now ? ' now' : ''}" style="--i:${i}"><title>${w.now ? 'Bu sezon' : `${day} haftası`} · ${fmt(w.xp)} XP${w.xp ? ` · Seviye ${w.level}` : ''}</title>
          ${w.xp ? `<circle class="gl" cx="${p.x}" cy="${p.y}" r="${(r * 3).toFixed(1)}"/>` : ''}
          <circle class="c" cx="${p.x}" cy="${p.y}" r="${r.toFixed(1)}"/>
          ${w.xp ? `<text class="lv" x="${p.x}" y="${(p.y - r - 8).toFixed(1)}">${w.level}</text>` : ''}
          <text class="d" x="${p.x}" y="162">${w.now ? 'bu hafta' : day}</text>
        </g>`;
      })
      .join('');
    $('szConst').innerHTML = `<g class="ln">${line}</g>${stars}`;
    const l = x.lifetime;
    $('szLife').innerHTML = [
      ['Toplam XP', fmt(l.xp)],
      ['Görev', fmt(l.tasks)],
      ['Commit', fmt(l.commits)],
      ['Push / PR', fmt(l.pushes)],
      ['En iyi sezon', `Sv ${l.bestWeekLevel}`],
    ]
      .map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`)
      .join('');
  }

  let badgeSig = '';
  function renderBadges(x) {
    const fresh = new Set(seen && seen.badges ? x.badges.filter((b) => b.earnedAt && !seen.badges.includes(b.id)).map((b) => b.id) : []);
    const sig = JSON.stringify([x.badges.map((b) => [b.have, b.earnedAt]), [...fresh]]);
    if (sig === badgeSig) return;
    badgeSig = sig;
    const got = x.badges.filter((b) => b.earnedAt).length;
    $('szBadgeCount').textContent = `${got} / ${x.badges.length}`;
    const list = x.badges.slice().sort((a, b) => (b.earnedAt ? 1 : 0) - (a.earnedAt ? 1 : 0) || (b.earnedAt || 0) - (a.earnedAt || 0) || b.have / b.goal - a.have / a.goal);
    $('szBadges').innerHTML = list
      .map((b, i) => {
        const on = !!b.earnedAt;
        const k = Math.min(1, b.have / b.goal);
        return `<div class="sz-bdg tier${b.tier}${on ? ' on' : ''}${fresh.has(b.id) ? ' new' : ''}" data-id="${esc(b.id)}" style="--i:${i}" title="${esc(TIERS[b.tier])} rozet">
          ${fresh.has(b.id) ? '<span class="sz-new">YENİ</span>' : ''}
          <div class="sz-emblem">
            <svg viewBox="0 0 48 48"><circle class="bg" cx="24" cy="24" r="21"/><circle class="pg" cx="24" cy="24" r="21" pathLength="1" style="stroke-dashoffset:${(1 - k).toFixed(3)}"/></svg>
            <i>${icon(b.icon)}</i>
          </div>
          <b>${esc(b.name)}</b>
          <span>${esc(b.desc)}</span>
          <small>${on ? new Date(b.earnedAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }) : `${fmt(b.have)} / ${fmt(b.goal)}`}</small>
        </div>`;
      })
      .join('');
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
        sky.frac = Math.min(sky.frac, frac);
        sky.target = frac;
      }
    } else sky.target = frac;
    skyRun();
    $('szLevel').textContent = s.level;
    $('szRank').textContent = s.rank;
    $('szSeason').textContent = seasonText(s);
    countUp($('szXp'), shownXp, s.xp);
    shownXp = s.xp;
    $('szNext').innerHTML = `<b>${fmt(s.into)} / ${fmt(s.need)} XP</b> → Seviye ${s.level + 1}` + (s.nextRank ? ` · sonraki unvan <b>${esc(s.nextRank.name)}</b> (Seviye ${s.nextRank.level})` : ' · en yüksek unvan');
    renderLadder(s.level);

    const st = x.streak;
    const el = $('szStreak');
    el.classList.toggle('lit', st.days > 0);
    el.classList.toggle('cold', st.days > 0 && !st.today);
    el.style.setProperty('--heat', String(Math.min(1, st.days / 6)));
    $('szStreakDays').textContent = st.days;
    $('szMult').textContent = `×${st.mult.toFixed(1)} XP`;
    $('szStreakNote').textContent = !st.days ? 'Bir görev bitir, seri başlasın' : st.today ? `En iyi seri: ${st.best} gün` : 'Bugün bir görev bitir, seri sönmesin!';

    renderQuests(x, prev);
    renderWeek(x);
    renderSources(x);
    renderLog(x, prev);
    renderConstellation(x);
    renderBadges(x);
  }

  // ---------- flights: comets and emblems that travel across the window ----------
  const fly = { canvas: null, ctx: null, list: [], sparks: [], raf: 0 };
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
  function sparkle(p, color, n = 18) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 1 + Math.random() * 3;
      fly.sparks.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 30 + Math.random() * 25, color });
    }
  }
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
      glow(ctx, h.x, h.y, 18, f.color, 0.6);
      if (f.label) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.font = '800 12px "JetBrains Mono", monospace';
        ctx.fillStyle = withAlpha(f.color, Math.min(1, raw * 4));
        ctx.fillText(f.label, h.x + 10, h.y - 10);
        ctx.globalCompositeOperation = 'lighter';
      }
      if (k >= 1) {
        fly.list.splice(i, 1);
        sparkle(f.b, f.color);
        f.onArrive && f.onArrive();
      }
    }
    for (let i = fly.sparks.length - 1; i >= 0; i--) {
      const p = fly.sparks[i];
      p.life++;
      p.vx *= 0.93;
      p.vy *= 0.93;
      p.x += p.vx;
      p.y += p.vy;
      if (p.life > p.max) {
        fly.sparks.splice(i, 1);
        continue;
      }
      ctx.fillStyle = withAlpha(p.color, 1 - p.life / p.max);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    if (fly.list.length || fly.sparks.length) flyRun();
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
        const row = document.querySelector(`.sz-ev[data-k="${CSS.escape(evKey(e))}"]`);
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

  // ---------- level up: the old body closes its orbit and becomes the new one ----------
  function levelUp(from, to) {
    if (off()) return;
    let ov = $('szLevelUp');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'szLevelUp';
      ov.className = 'sz-lvlup';
      ov.innerHTML = `<div class="sz-lu-stage"><canvas></canvas><div class="sz-shock"></div></div>
        <div class="sz-lu-tx"><span>SEVİYE ATLADIN</span><div class="sz-lu-num"><s></s><b></b></div><div class="sz-lu-rank"><s></s><em></em></div><small>tıkla ve devam et</small></div>`;
      ov.addEventListener('click', () => finish());
      document.body.appendChild(ov);
    }
    const fromRank = ranks()[rankIndex(from.level)].name;
    const changed = fromRank !== to.rank;
    ov.querySelector('.sz-lu-num s').textContent = from.level;
    ov.querySelector('.sz-lu-num b').textContent = to.level;
    ov.querySelector('.sz-lu-rank s').textContent = changed ? fromRank : '';
    ov.querySelector('.sz-lu-rank em').textContent = to.rank;
    ov.classList.toggle('morph', changed);
    ov.hidden = false;
    ov.className = 'sz-lvlup' + (changed ? ' morph' : '');
    void ov.offsetWidth;
    ov.classList.add('go');

    const canvas = ov.querySelector('canvas');
    const S = 420;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = canvas.height = S * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const stars = makeStars(50, 3);
    const t0 = performance.now();
    const oldKind = KINDS[rankIndex(from.level)];
    const newKind = KINDS[rankIndex(to.level)];
    const r0 = bodyRadius(from.level) * 1.6;
    const r1 = bodyRadius(to.level) * 1.6;
    const orbit = { x: S / 2, y: S / 2, rx: 170, ry: 52, tilt: -0.16 };
    let done = false;
    let raf = 0;
    const SWAP = calm() ? 0 : 1300; // the comet closes the orbit, then the body changes
    const step = (now) => {
      const ms = now - t0;
      const t = now / 1000;
      ctx.clearRect(0, 0, S, S);
      drawStars(ctx, stars, S, S, t);
      const before = ms < SWAP;
      const frac = before ? (from.frac || 0.7) + (1 - (from.frac || 0.7)) * Math.min(1, ms / SWAP) : Math.min(to.frac || 0, ((ms - SWAP) / 1400) * (to.frac || 0));
      const pop = before ? 1 : 1 + 0.25 * Math.max(0, 1 - (ms - SWAP) / 500) * Math.sin(Math.min(1, (ms - SWAP) / 500) * Math.PI);
      drawOrbit(ctx, orbit, frac, false);
      drawBody(ctx, before ? oldKind : newKind, S / 2, S / 2, (before ? r0 : r1) * pop, t);
      drawOrbit(ctx, orbit, frac, true);
      if (!before && ms - SWAP < 260) {
        ctx.fillStyle = `rgba(255,255,255,${0.85 * (1 - (ms - SWAP) / 260)})`;
        ctx.fillRect(0, 0, S, S);
      }
      if (!done) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    setTimeout(() => ov.classList.add('swap'), SWAP);
    clearTimeout(levelUp.t);
    levelUp.t = setTimeout(finish, calm() ? 2600 : 4600);

    // the new body goes back where it lives: the Sezon tab (or into the sky on it)
    function finish() {
      if (done) return;
      clearTimeout(levelUp.t);
      const stage = ov.querySelector('.sz-lu-stage');
      const target = D.tab() === 'xp' ? bodyOnPage() : railIcon('xp');
      if (target && !calm()) {
        const b = stage.getBoundingClientRect();
        stage.style.transition = 'transform 0.7s cubic-bezier(0.55, 0, 0.3, 1), opacity 0.7s';
        stage.style.transform = `translate(${target.x - (b.left + b.width / 2)}px, ${target.y - (b.top + b.height / 2)}px) scale(0.08)`;
        stage.style.opacity = '0.2';
      }
      ov.classList.add('out');
      setTimeout(() => {
        done = true;
        cancelAnimationFrame(raf);
        ov.hidden = true;
        stage.style.transition = stage.style.transform = stage.style.opacity = '';
        ov.className = 'sz-lvlup';
        railPing();
        sky.pulse = 1;
        skyRun();
      }, 720);
    }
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
    el.innerHTML = `<div class="sz-emblem"><svg viewBox="0 0 48 48"><circle class="bg" cx="24" cy="24" r="21"/><circle class="pg" cx="24" cy="24" r="21" pathLength="1"/></svg><i>${icon(b.icon)}</i></div><div><span>ROZET AÇILDI · ${esc(TIERS[b.tier])}</span><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div>`;
    el.addEventListener('click', () => D.setTab('xp'));
    document.body.appendChild(el);
    const next = () => {
      queue.shift();
      nextBadge();
    };
    setTimeout(() => {
      const em = el.querySelector('.sz-emblem');
      const slot = D.tab() === 'xp' ? document.querySelector(`.sz-bdg[data-id="${CSS.escape(b.id)}"] .sz-emblem`) : null;
      const to = slot ? center(slot) : railIcon('xp');
      if (!to || calm()) {
        el.classList.add('out');
        return setTimeout(() => (el.remove(), next()), 450);
      }
      // the emblem leaves the card and lands in its place on the badge wall, or on the Sezon tab
      const from = center(em);
      const ghost = em.cloneNode(true);
      ghost.classList.add('sz-ghost', `tier${b.tier}`);
      Object.assign(ghost.style, { left: from.x - 24 + 'px', top: from.y - 24 + 'px' });
      document.body.appendChild(ghost);
      em.style.visibility = 'hidden';
      el.classList.add('out');
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      ghost
        .animate(
          [
            { transform: 'translate(0,0) scale(1)' },
            { transform: `translate(${dx * 0.5 - dy * 0.25}px, ${dy * 0.5 + dx * 0.15 - 60}px) scale(1.25)`, offset: 0.45 },
            { transform: `translate(${dx}px, ${dy}px) scale(${slot ? 1 : 0.4})` },
          ],
          { duration: 1000, easing: 'cubic-bezier(0.5, 0, 0.3, 1)', fill: 'forwards' },
        )
        .finished.then(() => {
          ghost.remove();
          el.remove();
          flyCanvas();
          sparkle(to, b.tier === 4 ? '#ff5ec4' : b.tier === 3 ? '#f5c542' : C.accent2, 28);
          flyRun();
          if (slot) {
            const card = slot.closest('.sz-bdg');
            card.classList.remove('ignite');
            void card.offsetWidth;
            card.classList.add('ignite');
          } else railPing();
          next();
        });
    }, 3400);
  }

  // ---------- background: slow stars behind the tab ----------
  const bg = { canvas: null, ctx: null, stars: makeStars(160, 11), w: 0, h: 0, raf: 0, shoot: null };
  function bgSize() {
    const b = bg.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    bg.w = b.width;
    bg.h = b.height;
    bg.canvas.width = Math.max(1, Math.round(b.width * dpr));
    bg.canvas.height = Math.max(1, Math.round(b.height * dpr));
    bg.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function bgFrame(now) {
    bg.raf = 0;
    if (D.tab() !== 'xp' || document.hidden) return;
    const t = now / 1000;
    const ctx = bg.ctx;
    ctx.clearRect(0, 0, bg.w, bg.h);
    drawStars(ctx, bg.stars, bg.w, bg.h, calm() ? 0 : t * 0.6);
    if (!calm()) {
      if (!bg.shoot && Math.random() < 0.004) bg.shoot = { x: Math.random() * bg.w, y: Math.random() * bg.h * 0.5, life: 0 };
      if (bg.shoot) {
        const s = bg.shoot;
        s.life++;
        const g = ctx.createLinearGradient(s.x + s.life * 9, s.y + s.life * 3.5, s.x + s.life * 9 - 90, s.y + s.life * 3.5 - 35);
        g.addColorStop(0, withAlpha(C.text, 0.8 * (1 - s.life / 45)));
        g.addColorStop(1, withAlpha(C.text, 0));
        ctx.strokeStyle = g;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(s.x + s.life * 9, s.y + s.life * 3.5);
        ctx.lineTo(s.x + s.life * 9 - 90, s.y + s.life * 3.5 - 35);
        ctx.stroke();
        if (s.life > 45) bg.shoot = null;
      }
      bg.raf = requestAnimationFrame(bgFrame);
    }
  }

  // ---------- data in ----------
  function handle(x) {
    const prev = data;
    data = x;
    const lv = $('xpTabLv');
    if (!x) {
      lv.hidden = true;
      window.xpLast = null;
      window.dispatchEvent(new CustomEvent('dash:xp', { detail: null }));
      return;
    }
    lv.hidden = false;
    lv.textContent = x.season.level;
    window.xpLast = x;
    window.dispatchEvent(new CustomEvent('dash:xp', { detail: x })); // the map's sun grows with the level

    if (!seen || typeof seen !== 'object') {
      // first run: what was earned before counts as already announced (the badge wall still marks it new)
      seen = { season: x.season.start, level: x.season.level, announced: x.badges.filter((b) => b.earnedAt).map((b) => b.id), badges: [] };
      saveSeen();
    } else {
      if (seen.season !== x.season.start) {
        if (prev) D.toast(`Yeni sezon başladı! Seviye ${x.season.level}'den yeniden tırman`);
        seen.season = x.season.start;
        seen.level = x.season.level;
      } else if (x.season.level > seen.level) {
        const from = { level: seen.level, frac: prev && prev.season.level === seen.level && prev.season.need ? prev.season.into / prev.season.need : 0.7 };
        seen.level = x.season.level;
        levelUp(from, { level: x.season.level, rank: x.season.rank, frac: x.season.need ? x.season.into / x.season.need : 0 });
      }
      const announced = new Set(seen.announced || []);
      for (const b of x.badges) {
        if (!b.earnedAt || announced.has(b.id)) continue;
        announced.add(b.id);
        badgeToast(b);
      }
      seen.announced = [...announced];
      saveSeen();
    }

    if (D.tab() === 'xp' || built) render(x, prev);
    if (prev && prev.season.start === x.season.start && x.season.xp > prev.season.xp) {
      const old = new Set(prev.feed.map(evKey));
      cometsFor(
        x.feed.filter((e) => !old.has(evKey(e))),
        x.season.xp - prev.season.xp,
      );
    }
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

  async function open() {
    if (!bg.canvas) {
      bg.canvas = $('xpFx');
      bg.ctx = bg.canvas.getContext('2d');
    }
    bgSize();
    if (!bg.raf) bg.raf = requestAnimationFrame(bgFrame);
    if (!data) handle(await api.xp());
    if (!data) return;
    const first = !built;
    render(data, null);
    skySize();
    // opening the tab plays the climb again: the body grows in, the comet runs its orbit, the numbers count up
    const wrap = $('xpWrap');
    wrap.classList.remove('sz-intro');
    void wrap.offsetWidth;
    wrap.classList.add('sz-intro');
    if (!calm()) {
      sky.intro = 0;
      sky.frac = 0;
      countUp($('szXp'), 0, data.season.xp, 1400);
    } else sky.intro = 1;
    if (first) shownXp = data.season.xp;
    skyRun();
    markSeenSoon();
  }

  // a log row takes you to that project's planet on the map
  document.addEventListener('click', (e) => {
    const row = e.target.closest('.sz-ev.link');
    if (!row) return;
    const s = D.snap().sessions.find((x) => x.project === row.dataset.project);
    if (!s) return;
    D.select(s.id);
    D.setTab('map');
  });

  window.addEventListener('dash:tab', (e) => {
    if (e.detail === 'xp') open();
  });
  window.addEventListener('dash:theme', () => {
    readColors();
    alphaCache.clear();
    ladderSig = '';
    if (data && built) render(data, null);
  });
  window.addEventListener('resize', () => {
    if (bg.ctx && D.tab() === 'xp') bgSize();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && D.tab() === 'xp') {
      skyRun();
      if (!bg.raf && bg.ctx) bg.raf = requestAnimationFrame(bgFrame);
    }
  });
  setInterval(() => {
    if (data && built) {
      $('szSeason').textContent = seasonText(data.season);
      renderQuests(data, data);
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
  });

  // for trying the effects by hand (and the screenshot test): xpDemo('levelup' | 'badge' | 'comet')
  window.xpDemo = (what) => {
    if (!data) return;
    if (what === 'levelup') levelUp({ level: Math.max(1, data.season.level - 1), frac: 0.6 }, { level: data.season.level, rank: data.season.rank, frac: data.season.need ? data.season.into / data.season.need : 0 });
    if (what === 'badge') badgeToast(data.badges.find((b) => b.earnedAt) || data.badges[0]);
    if (what === 'comet') cometsFor(data.feed.slice(0, 3), data.feed.slice(0, 3).reduce((s, e) => s + e.xp, 0));
  };
})();
