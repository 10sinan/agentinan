// The star at the top left, the app's icon come alive: the star is you, the eight dots around it are your sessions,
// the ones waiting for you first. Hovering sums them up; a click goes to the session that has waited longest.
// Nothing here moves on its own: a dot pulses once when its session starts to wait, the star turns once on a level-up.
// The page loads it after app.js; the tests load the functions at the top.
(function (root) {
  const MAX = 8;
  const ORDER = ['waiting', 'busy', 'idle', 'sleeping'];
  const WORDS = [['busy', 'çalışıyor'], ['waiting', 'seni bekliyor'], ['idle', 'boşta'], ['sleeping', 'uykuda']];
  const stateOf = (s) => (s.status === 'shell' ? 'busy' : ORDER.includes(s.status) ? s.status : 'idle');

  // Within a state the order is fixed (by id), so the dots don't trade places from one poll to the next.
  function sorted(sessions) {
    const wait = (s) => (s.status === 'waiting' ? s.statusSince || 0 : 0);
    return [...sessions].sort(
      (a, b) => ORDER.indexOf(stateOf(a)) - ORDER.indexOf(stateOf(b)) || wait(a) - wait(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  }
  const slots = (sessions) => sorted(sessions).slice(0, MAX).map((s) => ({ id: s.id, state: stateOf(s) }));

  function summary(sessions) {
    if (!sessions.length) return 'Açık oturum yok';
    const parts = WORDS.map(([state, word]) => [sessions.filter((s) => stateOf(s) === state).length, word])
      .filter(([n]) => n)
      .map(([n, word]) => `${n} ${word}`);
    if (sessions.length > MAX) parts.push(`${sessions.length - MAX} oturum simgeye sığmadı`);
    return parts.join(' · ');
  }

  const target = (sessions) => sorted(sessions).find((s) => s.status === 'waiting') || null;

  if (typeof module === 'object' && module.exports) {
    module.exports = { slots, summary, target };
    return;
  }

  const D = root.dash;
  const el = document.getElementById('logo');
  const at = (r, deg) => [r * Math.sin((deg * Math.PI) / 180), -r * Math.cos((deg * Math.PI) / 180)].map((v) => v.toFixed(1));
  // the shape of build/icon.svg
  const star = Array.from({ length: 16 }, (_, i) => at(i % 2 ? 26.9 : 35, i * 22.5).join()).join(' ');
  const dot = (i, cls, r) => {
    const [x, y] = at(43, i * 45 + 22.5);
    return `<circle class="${cls}" cx="${x}" cy="${y}" r="${r}"/>`;
  };
  el.innerHTML =
    `<svg viewBox="-52 -52 104 104" aria-hidden="true"><polygon class="logo-star" points="${star}"/><circle class="logo-core" r="11.3"/>` +
    Array.from({ length: MAX }, (_, i) => dot(i, 'logo-hole', 4) + dot(i, 'logo-dot', 8)).join('') +
    '</svg>';
  const svg = el.firstElementChild;
  const dots = [...el.querySelectorAll('.logo-dot')];
  const calm = root.matchMedia('(prefers-reduced-motion: reduce)');

  let shown = ''; // what the dots show now
  let waiting = null; // ids that waited at the last snapshot; null before the first one
  function render() {
    const { sessions } = D.fullSnap();
    const list = slots(sessions);
    const text = summary(sessions);
    const key = list.map((x) => x.state).join() + text;
    if (key !== shown) {
      shown = key;
      dots.forEach((d, i) => {
        // an emptied dot keeps its last colour while it shrinks
        if (list[i]) d.dataset.state = list[i].state;
        d.classList.toggle('on', !!list[i]);
      });
      el.title = text;
      el.setAttribute('aria-label', 'Agentinan: ' + text);
    }
    if (waiting && !calm.matches) {
      list.forEach((x, i) => {
        if (x.state !== 'waiting' || waiting.has(x.id)) return;
        dots[i].animate([{ transform: 'scale(1)' }, { transform: 'scale(1.6)' }, { transform: 'scale(1)' }], { duration: 700, easing: 'ease-in-out' });
      });
    }
    waiting = new Set(sessions.filter((s) => s.status === 'waiting').map((s) => s.id));
  }
  root.addEventListener('dash:snapshot', render);

  let level = 0;
  root.addEventListener('dash:xp', (e) => {
    const now = e.detail ? e.detail.season.level : 0;
    if (level && now > level && !calm.matches) {
      svg.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 1100, easing: 'cubic-bezier(0.5, 0, 0.2, 1)' });
    }
    level = now;
  });

  el.addEventListener('click', () => {
    const s = target(D.fullSnap().sessions);
    if (!s) return D.setTab('map');
    D.reveal(s.id);
    D.select(s.id, true);
    D.setTab(s.control ? 'terminal' : 'map');
  });
})(typeof window !== 'undefined' ? window : globalThis);
