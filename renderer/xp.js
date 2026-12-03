'use strict';
// The XP tab: this week's season (level orb, streak flame, the week as crystal pillars, where the XP came from, the
// latest XP events, past seasons) and the badge wall. The numbers come from src/xp.js through the main process.
// Effects: a particle field behind the tab, "+XP" sparks on the rail when XP comes in, a full-screen burst on a
// level-up and a card for every new badge. "Düşük kalite" and reduced motion keep them small.
(() => {
  const api = window.agentinan;
  const D = window.dash;
  const $ = (id) => document.getElementById(id);
  const esc = D.esc;
  const icon = (n) => window.icon(n);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const calm = () => reducedMotion || document.body.classList.contains('low');
  const fmt = (n) => Math.round(n).toLocaleString('tr-TR');

  const TYPES = {
    task: { label: 'Görev bitti', icon: 'check', cls: 't-task' },
    commit: { label: 'Commit', icon: 'branch', cls: 't-commit' },
    push: { label: 'Push / PR', icon: 'up', cls: 't-push' },
    file: { label: 'Dosya yazıldı', icon: 'file', cls: 't-file' },
    reply: { label: 'Hızlı cevap', icon: 'bell', cls: 't-reply' },
    streak: { label: 'Seri bonusu', icon: 'flame', cls: 't-streak' },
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
  let shownXp = 0; // the number on screen, counted up toward the real one

  // ---------- skeleton (built once; updates change values in place so transitions play) ----------
  function build() {
    built = true;
    $('xpWrap').innerHTML = `
      <div class="xp-hero xp-card xp-rise" style="--d:0">
        <div class="xp-orb" id="xpOrb">
          <div class="xp-aura"></div>
          <div class="xp-orbit o1"><i></i></div>
          <div class="xp-orbit o2"><i></i></div>
          <div class="xp-orbit o3"><i></i></div>
          <svg class="xp-ring" viewBox="0 0 200 200" aria-hidden="true">
            <defs>
              <linearGradient id="xpGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" style="stop-color: var(--accent)" />
                <stop offset="0.55" style="stop-color: var(--accent-2)" />
                <stop offset="1" style="stop-color: var(--busy)" />
              </linearGradient>
            </defs>
            <circle class="xp-ring-bg" cx="100" cy="100" r="86" />
            <circle class="xp-ring-ticks" cx="100" cy="100" r="97" />
            <circle class="xp-ring-fg" id="xpRing" cx="100" cy="100" r="86" pathLength="1000" />
          </svg>
          <div class="xp-orb-core"><span>SEVİYE</span><b id="xpLevel">1</b></div>
        </div>
        <div class="xp-hero-info">
          <div class="xp-season"><i data-icon="history"></i><span id="xpSeason"></span></div>
          <h2 class="xp-rank" id="xpRank"></h2>
          <div class="xp-total"><b id="xpTotal">0</b><span>XP bu sezon</span></div>
          <div class="xp-bar"><i id="xpBar"></i><span id="xpBarText"></span></div>
          <div class="xp-next" id="xpNext"></div>
        </div>
        <div class="xp-streak" id="xpStreak">
          <div class="xp-flame">
            <svg viewBox="0 0 64 80" aria-hidden="true">
              <path class="f1" d="M32 4C36 18 52 26 52 48a20 20 0 0 1-40 0c0-10 5-16 9-20 0 8 4 12 8 12-4-14 0-26 3-36z" />
              <path class="f2" d="M32 30c2 8 11 12 11 22a11 11 0 0 1-22 0c0-6 3-9 5-11 0 4 2 6 4 6-2-7 0-12 2-17z" />
              <path class="f3" d="M32 50c1 4 5 6 5 10a5 5 0 0 1-10 0c0-3 2-5 3-6 0 2 1 3 2 3-1-3 0-5 0-7z" />
            </svg>
            <div class="xp-embers"><i></i><i></i><i></i><i></i><i></i></div>
          </div>
          <b id="xpStreakDays">0</b>
          <span class="xp-streak-lbl">günlük seri</span>
          <em class="xp-mult" id="xpMult"></em>
          <small id="xpStreakNote"></small>
        </div>
      </div>

      <div class="xp-grid2">
        <div class="xp-card xp-rise" style="--d:1">
          <h3>${icon('zap')}Bu hafta</h3>
          <div class="xp-week" id="xpWeek">
            ${DAYS.map((n, i) => `<div class="xp-day" data-i="${i}"><span class="xp-day-v"></span><div class="xp-pillar"><i></i></div><span class="xp-day-n">${n}</span></div>`).join('')}
          </div>
        </div>
        <div class="xp-card xp-rise" style="--d:2">
          <h3>${icon('star')}XP kaynakları</h3>
          <div class="xp-sources" id="xpSources"></div>
        </div>
      </div>

      <div class="xp-grid2">
        <div class="xp-card xp-rise" style="--d:3">
          <h3>${icon('history')}Son kazanılanlar</h3>
          <div class="xp-feed" id="xpFeed"></div>
        </div>
        <div class="xp-card xp-rise" style="--d:4">
          <h3>${icon('trophy')}Geçmiş sezonlar</h3>
          <div class="xp-past" id="xpPast"></div>
          <div class="xp-life" id="xpLife"></div>
        </div>
      </div>

      <div class="xp-card xp-rise" style="--d:5">
        <h3>${icon('trophy')}Rozetler <span class="xp-badge-count" id="xpBadgeCount"></span></h3>
        <div class="xp-badges" id="xpBadges"></div>
      </div>`;
    for (const el of $('xpWrap').querySelectorAll('[data-icon]')) el.innerHTML = icon(el.dataset.icon);
  }

  // ---------- updates ----------
  function countUp(el, from, to, ms = 1200) {
    if (calm() || from === to) {
      el.textContent = fmt(to);
      return;
    }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function seasonText(s) {
    const left = Math.max(0, s.end - Date.now());
    const d = Math.floor(left / 86400000);
    const h = Math.floor((left % 86400000) / 3600000);
    const range = `${new Date(s.start).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} – ${new Date(s.end - 1).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })}`;
    return `Sezon ${range} · yeni sezona ${d ? `${d} gün ` : ''}${h} saat`;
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

  function render(x, prev) {
    if (!built) build();
    const s = x.season;
    const frac = s.need ? s.into / s.need : 0;
    $('xpLevel').textContent = s.level;
    $('xpRing').style.strokeDashoffset = String(1000 * (1 - frac));
    $('xpRank').textContent = s.rank;
    $('xpRank').dataset.rank = s.rank;
    $('xpSeason').textContent = seasonText(s);
    countUp($('xpTotal'), shownXp, s.xp);
    shownXp = s.xp;
    $('xpBar').style.width = `${(frac * 100).toFixed(1)}%`;
    $('xpBarText').textContent = `${fmt(s.into)} / ${fmt(s.need)} XP → Seviye ${s.level + 1}`;
    $('xpNext').innerHTML = s.nextRank ? `Sonraki unvan <b>${esc(s.nextRank.name)}</b> · Seviye ${s.nextRank.level}` : '<b>En yüksek unvan</b> · bu sezonun efsanesisin';

    // streak
    const st = x.streak;
    $('xpStreak').classList.toggle('lit', st.days > 0);
    $('xpStreak').classList.toggle('cold', st.days > 0 && !st.today);
    $('xpStreak').style.setProperty('--heat', String(Math.min(1, st.days / 6)));
    $('xpStreakDays').textContent = st.days;
    $('xpMult').textContent = st.mult > 1 ? `×${st.mult.toFixed(1)} XP` : '×1.0';
    $('xpStreakNote').textContent = !st.days
      ? 'Bir görev bitir, seri başlasın'
      : st.today
        ? `En iyi seri: ${st.best} gün`
        : 'Bugün bir görev bitir, seri sönmesin!';

    // the week as pillars
    const max = Math.max(200, ...x.days.map((d) => d.xp));
    const todayIdx = x.days.findIndex((d) => d.start <= Date.now() && Date.now() < d.start + 86400000);
    for (const el of $('xpWeek').querySelectorAll('.xp-day')) {
      const d = x.days[Number(el.dataset.i)];
      el.classList.toggle('today', Number(el.dataset.i) === todayIdx);
      el.classList.toggle('future', d.future);
      el.classList.toggle('empty', !d.xp);
      el.querySelector('.xp-pillar i').style.height = `${Math.max(d.xp ? 6 : 0, (d.xp / max) * 100)}%`;
      el.querySelector('.xp-day-v').textContent = d.xp ? fmt(d.xp) : '';
      el.title = d.future
        ? 'Henüz gelmedi'
        : `${new Date(d.start).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}\n${fmt(d.xp)} XP` +
          (d.xp ? `\n${d.tasks} görev · ${d.commits} commit · ${d.pushes} push/PR · ${d.files} dosya · ${d.replies} hızlı cevap${d.bonus ? `\nseri bonusu +${fmt(d.bonus)}` : ''}` : '');
    }

    // where the XP came from
    const src = [
      ['task', x.counts.tasks, x.xpTable.task],
      ['commit', x.counts.commits, x.xpTable.commit],
      ['push', x.counts.pushes, x.xpTable.push],
      ['file', x.counts.files, x.xpTable.file],
      ['reply', x.counts.replies, x.xpTable.reply],
      ['streak', null, null],
    ];
    const total = Math.max(1, s.xp);
    $('xpSources').innerHTML = src
      .map(([k, n, per]) => {
        const xp = x.sources[k];
        const t = TYPES[k];
        return `<div class="xp-src ${t.cls}" title="${esc(t.label)}${per ? ` · her biri +${per} XP` : ' · seri günlerinde günün XP\'sine eklenir'}">
          <span class="xp-src-ic">${icon(t.icon)}</span>
          <div class="xp-src-tx"><b>${esc(t.label)}</b><span>${n === null ? `×${x.streak.mult.toFixed(1)}` : `${fmt(n)} × ${per}`}</span></div>
          <em>+${fmt(xp)}</em>
          <i class="xp-src-bar" style="width:${((xp / total) * 100).toFixed(1)}%"></i>
        </div>`;
      })
      .join('');

    // feed: only new rows get the entrance animation
    const key = (e) => `${e.type}:${e.ts}:${e.file || ''}`;
    const old = new Set(prev && prev.season.start === s.start ? prev.feed.map(key) : []);
    $('xpFeed').innerHTML = x.feed.length
      ? x.feed
          .slice(0, 24)
          .map((e) => {
            const t = TYPES[e.type] || TYPES.task;
            return `<div class="xp-ev ${t.cls}${prev && !old.has(key(e)) ? ' fresh' : ''}">
              <span class="xp-ev-ic">${icon(t.icon)}</span>
              <div class="xp-ev-tx"><b>${esc(t.label)}</b><span>${esc([e.project, e.file].filter(Boolean).join(' · ') || '—')}</span></div>
              <time>${when(e.ts)}</time>
              <em>+${e.xp}</em>
            </div>`;
          })
          .join('')
      : `<div class="xp-empty">${icon('zap')}Bu sezon henüz XP yok. Claude'a bir görev ver!</div>`;

    // past seasons as medals
    const best = Math.max(...x.past.map((p) => p.level), 1);
    $('xpPast').innerHTML = x.past
      .slice()
      .reverse()
      .map(
        (p) => `<div class="xp-medal${p.xp ? '' : ' none'}${p.xp && p.level === best ? ' best' : ''}" title="${new Date(p.start).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })} haftası · ${fmt(p.xp)} XP">
          <div class="xp-coin"><b>${p.xp ? p.level : '–'}</b></div>
          <span>${new Date(p.start).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })}</span>
        </div>`,
      )
      .join('');
    const l = x.lifetime;
    $('xpLife').innerHTML = [
      ['Toplam XP', fmt(l.xp)],
      ['Görev', fmt(l.tasks)],
      ['Commit', fmt(l.commits)],
      ['Push / PR', fmt(l.pushes)],
      ['En iyi sezon', `Sv ${l.bestWeekLevel}`],
    ]
      .map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`)
      .join('');

    renderBadges(x);
  }

  let badgeSig = '';
  function renderBadges(x) {
    const fresh = new Set(seen && seen.badges ? x.badges.filter((b) => b.earnedAt && !seen.badges.includes(b.id)).map((b) => b.id) : []);
    const sig = JSON.stringify([x.badges.map((b) => [b.have, b.earnedAt]), [...fresh]]);
    if (sig === badgeSig) return;
    badgeSig = sig;
    const got = x.badges.filter((b) => b.earnedAt).length;
    $('xpBadgeCount').textContent = `${got} / ${x.badges.length}`;
    // earned first (newest first), then the closest to being earned
    const list = x.badges.slice().sort((a, b) => (b.earnedAt ? 1 : 0) - (a.earnedAt ? 1 : 0) || (b.earnedAt || 0) - (a.earnedAt || 0) || b.have / b.goal - a.have / a.goal);
    $('xpBadges').innerHTML = list
      .map((b, i) => {
        const on = !!b.earnedAt;
        const pct = Math.round((b.have / b.goal) * 100);
        return `<div class="xp-bdg tier${b.tier}${on ? ' on' : ''}${fresh.has(b.id) ? ' new' : ''}" style="--i:${i}" title="${esc(TIERS[b.tier])} rozet">
          ${fresh.has(b.id) ? '<span class="xp-ribbon">YENİ</span>' : ''}
          <div class="xp-emblem"><div class="xp-emblem-in">${icon(b.icon)}</div></div>
          <b>${esc(b.name)}</b>
          <span class="xp-bdg-d">${esc(b.desc)}</span>
          ${
            on
              ? `<span class="xp-bdg-when">${new Date(b.earnedAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })}</span>`
              : `<div class="xp-bdg-prog"><i style="width:${pct}%"></i></div><span class="xp-bdg-when">${fmt(b.have)} / ${fmt(b.goal)}</span>`
          }
        </div>`;
      })
      .join('');
  }

  // ---------- particle field behind the tab ----------
  const fx = { canvas: null, ctx: null, parts: [], raf: 0, colors: ['#8b95ff', '#b4a2ff', '#f6b860'], w: 0, h: 0 };
  function fxColors() {
    const cs = getComputedStyle(document.documentElement);
    fx.colors = ['--accent', '--accent-2', '--busy', '--idle'].map((v) => cs.getPropertyValue(v).trim() || '#8b95ff');
  }
  function fxSize() {
    const c = fx.canvas;
    const r = c.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    fx.w = r.width;
    fx.h = r.height;
    c.width = Math.max(1, Math.round(r.width * dpr));
    c.height = Math.max(1, Math.round(r.height * dpr));
    fx.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function spawn(x, y, burst) {
    const a = burst ? Math.random() * Math.PI * 2 : -Math.PI / 2 + (Math.random() - 0.5) * 0.6;
    const v = burst ? 1.5 + Math.random() * 4.5 : 0.15 + Math.random() * 0.45;
    fx.parts.push({
      x,
      y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      r: burst ? 1.2 + Math.random() * 2.4 : 0.6 + Math.random() * 1.6,
      life: 0,
      max: burst ? 50 + Math.random() * 50 : 260 + Math.random() * 260,
      c: fx.colors[(Math.random() * fx.colors.length) | 0],
      tw: Math.random() * Math.PI * 2,
      burst,
    });
  }
  function burst(x, y, n = 60) {
    if (!fx.ctx) return;
    for (let i = 0; i < (calm() ? n / 4 : n); i++) spawn(x, y, true);
    run();
  }
  function frame() {
    fx.raf = 0;
    const visible = D.tab() === 'xp' && !document.hidden;
    if (!visible && !fx.parts.some((p) => p.burst)) {
      fx.parts.length = 0;
      fx.ctx.clearRect(0, 0, fx.w, fx.h);
      return;
    }
    const target = calm() ? 18 : 90;
    const ambient = fx.parts.filter((p) => !p.burst).length;
    if (visible && ambient < target && Math.random() < 0.5) spawn(Math.random() * fx.w, fx.h + 4, false);
    const ctx = fx.ctx;
    ctx.clearRect(0, 0, fx.w, fx.h);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = fx.parts.length - 1; i >= 0; i--) {
      const p = fx.parts[i];
      p.life++;
      if (p.burst) {
        p.vx *= 0.96;
        p.vy = p.vy * 0.96 + 0.04;
      } else p.vx += Math.sin((p.life + p.tw * 40) / 40) * 0.006;
      p.x += p.vx;
      p.y += p.vy;
      if (p.life > p.max || p.y < -10) {
        fx.parts.splice(i, 1);
        continue;
      }
      const fade = Math.min(1, p.life / 20) * (1 - p.life / p.max);
      const tw = p.burst ? 1 : 0.55 + 0.45 * Math.sin(p.life / 9 + p.tw);
      ctx.globalAlpha = Math.max(0, fade * tw);
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      if (p.r > 1.6) {
        ctx.globalAlpha *= 0.25;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    run();
  }
  function run() {
    if (!fx.raf && fx.ctx) fx.raf = requestAnimationFrame(frame);
  }
  function orbCenter() {
    const o = $('xpOrb');
    if (!o || !fx.canvas) return null;
    const a = o.getBoundingClientRect();
    const c = fx.canvas.getBoundingClientRect();
    return { x: a.left - c.left + a.width / 2, y: a.top - c.top + a.height / 2 };
  }

  // ---------- celebrations (shown over every tab) ----------
  function sparkOnRail(n) {
    const tab = document.querySelector('.tab[data-tab="xp"]');
    if (!tab || document.body.classList.contains('no-xp')) return;
    const el = document.createElement('span');
    el.className = 'xp-gain';
    el.textContent = `+${fmt(n)} XP`;
    tab.appendChild(el);
    setTimeout(() => el.remove(), 1800);
    tab.classList.remove('xp-ping');
    void tab.offsetWidth;
    tab.classList.add('xp-ping');
  }

  function levelUp(s) {
    if (document.body.classList.contains('no-xp')) return;
    let ov = $('xpLevelUp');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'xpLevelUp';
      ov.className = 'xp-lvlup';
      ov.innerHTML = `<canvas></canvas><div class="xp-shock"></div><div class="xp-shock s2"></div><div class="xp-lvlup-tx"><span>SEVİYE ATLADIN</span><b></b><em></em><small>tıkla ve devam et</small></div>`;
      ov.addEventListener('click', () => hide());
      document.body.appendChild(ov);
    }
    ov.querySelector('b').textContent = s.level;
    ov.querySelector('em').textContent = s.rank;
    ov.hidden = false;
    ov.classList.remove('go');
    void ov.offsetWidth;
    ov.classList.add('go');
    confetti(ov.querySelector('canvas'));
    clearTimeout(levelUp.t);
    levelUp.t = setTimeout(hide, 4200);
    function hide() {
      ov.classList.add('out');
      setTimeout(() => {
        ov.hidden = true;
        ov.classList.remove('out', 'go');
      }, 450);
    }
  }

  function confetti(canvas) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth;
    const H = window.innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fxColors();
    const cols = [...fx.colors, '#ffffff', '#ffd166'];
    const n = calm() ? 60 : 260;
    const ps = [];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 4 + Math.random() * 13;
      ps.push({ x: W / 2, y: H / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 4, w: 4 + Math.random() * 7, h: 3 + Math.random() * 5, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: cols[(Math.random() * cols.length) | 0], life: 0 });
    }
    const t0 = performance.now();
    const step = (t) => {
      ctx.clearRect(0, 0, W, H);
      let alive = false;
      for (const p of ps) {
        p.life++;
        p.vx *= 0.985;
        p.vy = p.vy * 0.985 + 0.22;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        if (p.y < H + 20) alive = true;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.globalAlpha = Math.max(0, 1 - p.life / 220);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.life / 6)));
        ctx.restore();
      }
      if (alive && t - t0 < 4500) requestAnimationFrame(step);
      else ctx.clearRect(0, 0, W, H);
    };
    requestAnimationFrame(step);
  }

  const toastQueue = [];
  function badgeToast(b) {
    toastQueue.push(b);
    if (toastQueue.length === 1) nextToast();
  }
  function nextToast() {
    const b = toastQueue[0];
    if (!b) return;
    const el = document.createElement('div');
    el.className = `xp-unlock tier${b.tier}`;
    el.innerHTML = `<div class="xp-emblem"><div class="xp-emblem-in">${icon(b.icon)}</div></div><div><span>ROZET AÇILDI · ${esc(TIERS[b.tier])}</span><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div>`;
    el.addEventListener('click', () => {
      D.setTab('xp');
      el.classList.add('out');
    });
    document.body.appendChild(el);
    setTimeout(() => el.classList.add('out'), 4200);
    setTimeout(() => {
      el.remove();
      toastQueue.shift();
      nextToast();
    }, 4700);
  }

  // ---------- data in ----------
  function handle(x) {
    const prev = data;
    data = x;
    const lv = $('xpTabLv');
    if (!x) {
      lv.hidden = true;
      return;
    }
    lv.hidden = false;
    lv.textContent = x.season.level;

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
        seen.level = x.season.level;
        levelUp(x.season);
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

    if (prev && prev.season.start === x.season.start && x.season.xp > prev.season.xp) {
      sparkOnRail(x.season.xp - prev.season.xp);
      if (D.tab() === 'xp') {
        const c = orbCenter();
        if (c) burst(c.x, c.y, 70);
        const orb = $('xpOrb');
        orb?.classList.remove('pulse');
        void orb?.offsetWidth;
        orb?.classList.add('pulse');
      }
    }
    if (D.tab() === 'xp' || built) render(x, prev);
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
    if (!fx.canvas) {
      fx.canvas = $('xpFx');
      fx.ctx = fx.canvas.getContext('2d');
      fxColors();
    }
    fxSize();
    if (!data) handle(await api.xp());
    if (data) {
      $('xpWrap').classList.toggle('xp-intro', !built);
      render(data, null);
      shownXp = data.season.xp;
      // count up from zero when the tab opens: the satisfying part
      if (!calm()) {
        countUp($('xpTotal'), 0, data.season.xp, 1500);
        const ring = $('xpRing');
        const bar = $('xpBar');
        const off = ring.style.strokeDashoffset;
        const w = bar.style.width;
        ring.style.transition = 'none';
        bar.style.transition = 'none';
        ring.style.strokeDashoffset = '1000';
        bar.style.width = '0%';
        void ring.getBoundingClientRect();
        ring.style.transition = '';
        bar.style.transition = '';
        requestAnimationFrame(() => {
          ring.style.strokeDashoffset = off;
          bar.style.width = w;
        });
      }
      markSeenSoon();
    }
    run();
  }

  window.addEventListener('dash:tab', (e) => {
    if (e.detail === 'xp') open();
  });
  window.addEventListener('dash:theme', fxColors);
  window.addEventListener('resize', () => {
    if (fx.ctx && D.tab() === 'xp') fxSize();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && D.tab() === 'xp') run();
  });
  setInterval(() => {
    if (data && built) $('xpSeason').textContent = seasonText(data.season);
  }, 60_000);

  api.onXp(handle);
  api.xp().then((x) => {
    if (!data) handle(x);
    if (D.tab() === 'xp') open();
  });
  window.addEventListener('dash:settings', () => {
    if (document.body.classList.contains('no-xp')) handle(null);
    else if (!data) api.xp().then(handle);
  });
})();
