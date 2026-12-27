'use strict';
// Tabs, top bar, the sessions grid, the map's info card and settings.
// The 3D map (orbit3d.js) and the terminal view (console.js) talk to this file through window.dash.

const api = window.agentinan;
// status colours follow the theme (themes.js)
const statusColors = () => {
  const t = window.themes.current();
  return { busy: t.busy, waiting: t.waiting, idle: t.idle };
};
const LABELS = { busy: 'Çalışıyor', waiting: 'Seni bekliyor', idle: 'Boşta', shell: 'Arka planda çalışıyor', sleeping: 'Uykuda' };
// A status as a CSS class. Claude Code can add new ones ("shell" was also the class of the page's frame, which tore the
// label off its planet), so only the ones with a style of their own pass; the others look idle.
const statusClass = (status) => (['busy', 'waiting', 'sleeping'].includes(status) ? status : 'idle');
const TITLES = { map: 'Harita', terminal: 'Terminal', chat: 'Sohbet', git: 'Git', xp: 'Sezon', settings: 'Ayarlar' };

let snap = { sessions: [], today: { tokens: 0, cost: 0, byModel: {} } };
let gotSnap = false; // no dash:snapshot from settings before the first real snapshot
let full = snap; // every session; snap holds only the active profile's (renderer/profiles.js)
let selected = null;
let tab = 'map';
let settings = { notifyWaiting: true, notifyDone: true, quality: 'high', theme: 'agentinan' };

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
const esc = window.chatText.esc; // renderer/chattext.js

function fmtTok(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 1 : 2) + 'M';
  if (n >= 1e3) return Math.round(n / 1e3) + 'K';
  return String(n);
}

// POSIX shell single quotes: nothing inside is expanded; an embedded ' becomes '\''
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

const fmtCost = (c) => '$' + (c >= 100 ? c.toFixed(0) : c.toFixed(2));

function ago(ms) {
  if (!ms) return '';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return s + ' sn';
  if (s < 3600) return Math.round(s / 60) + ' dk';
  if (s < 86400) return Math.floor(s / 3600) + ' sa ' + (Math.floor(s / 60) % 60) + ' dk';
  return Math.floor(s / 86400) + ' gün';
}

const ctxLimit = (s) => {
  if (s.context > 200_000) return 1_000_000;
  const m = /^(Opus|Sonnet|Haiku|Fable|Mythos) (\d+)\.?(\d*)/.exec(s.model || '');
  if (!m) return 200_000;
  const v = Number(m[2]) + Number(m[3] || 0) / 10;
  if (m[1] === 'Fable' || m[1] === 'Mythos') return 1_000_000;
  if (m[1] === 'Haiku') return v >= 5 ? 1_000_000 : 200_000;
  return v >= 4.6 ? 1_000_000 : 200_000; // Opus / Sonnet 4.6 and later
};

function toast(text) {
  let t = document.querySelector('.toast');
  if (!t) {
    t = document.createElement('div');
    t.className = 'toast';
    document.body.appendChild(t);
  }
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 1700);
}




// ---------- tabs ----------
// Split screen: the terminal stays on the right while the map, Git, Sezon or settings are on the left. Then "terminal"
// is never the tab itself: opening it only brings the right side forward (dash:term).
let split = false;
let leftTab = 'map';
const termShown = () => tab === 'terminal' || split;
function setTab(name) {
  if (!TITLES[name]) return;
  if (split && name === 'terminal') {
    window.dispatchEvent(new CustomEvent('dash:term'));
    return;
  }
  if (name !== 'terminal') leftTab = name;
  tab = name;
  document.body.dataset.tab = name;
  for (const b of document.querySelectorAll('.tab')) b.classList.toggle('active', b.dataset.tab === name || (split && b.dataset.tab === 'terminal'));
  $('viewTitle').textContent = TITLES[name];
  renderSub();
  try {
    localStorage.setItem('tab', name);
  } catch {}
  window.dispatchEvent(new CustomEvent('dash:tab', { detail: name }));
}
for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => setTab(b.dataset.tab));

const SPLIT_MIN = 360; // px, each side
function splitWidth(frac) {
  const w = $('views').clientWidth || innerWidth;
  return Math.round(Math.min(w - SPLIT_MIN, Math.max(SPLIT_MIN, w * frac)));
}
let splitFrac = 0.45;
function applySplitWidth() {
  if (split) document.body.style.setProperty('--split', splitWidth(splitFrac) + 'px');
}
function setSplit(on) {
  split = on;
  try {
    localStorage.setItem('split', on ? '1' : '');
  } catch {}
  document.body.classList.toggle('split', on);
  $('splitBtn').classList.toggle('on', on);
  applySplitWidth();
  setTab(tab === 'terminal' ? leftTab : tab); // redraws the rail; the terminal tab on its own makes room for the left one
  window.dispatchEvent(new CustomEvent('dash:term'));
}
$('splitBtn').addEventListener('click', () => setSplit(!split));
window.addEventListener('resize', applySplitWidth);
// the grip between the two sides: drag to resize, double click for half and half
{
  const grip = $('splitGrip');
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    document.body.classList.add('split-drag');
    const box = $('views').getBoundingClientRect();
    const move = (ev) => {
      splitFrac = (box.right - ev.clientX) / box.width;
      applySplitWidth();
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      document.body.classList.remove('split-drag');
      try {
        localStorage.setItem('splitFrac', String(splitFrac));
      } catch {}
      window.dispatchEvent(new CustomEvent('dash:term'));
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up, { once: true });
  });
  grip.addEventListener('dblclick', () => {
    splitFrac = 0.5;
    applySplitWidth();
    try {
      localStorage.setItem('splitFrac', '0.5');
    } catch {}
  });
}

function renderSub() {
  const n = snap.sessions.length;
  const w = snap.sessions.filter((s) => s.status === 'waiting').length;
  $('viewSub').textContent = n ? `${n} oturum${w ? ` · ${w} seni bekliyor` : ''}` : '';
}

// ---------- top bar ----------
function renderToday() {
  const t = snap.today;
  const models = Object.entries(t.byModel || {})
    .filter(([, v]) => v.tokens > 0 || v.output > 0)
    .sort((a, b) => b[1].cost - a[1].cost);
  $('today').innerHTML =
    `<span class="stat-chip lead" title="Bugün Claude'un yazdığı (çıkış) token'lar. Önbellekten okunanlarla birlikte toplam: ${fmtTok(t.tokens)}. Maliyet API liste fiyatıyla tahmindir; Pro/Max aboneliğinde bu tutarı ödemezsin.">bugün çıkış <b>${fmtTok(t.output || 0)}</b> <b class="cost">${fmtCost(t.cost)}</b></span>` +
    models.map(([m, v]) => `<span class="stat-chip" title="${esc(m)}: çıkış ${fmtTok(v.output || 0)}, önbellek dahil toplam ${fmtTok(v.tokens)}">${esc(m)} <b>${fmtTok(v.output || 0)}</b> ${fmtCost(v.cost)}</span>`).join('');
  fitToday();
}
// The chips that don't fit wrap to a hidden row, but the first one has nowhere to go: hide the row if it is cut.
function fitToday() {
  const el = $('today');
  const lead = el.firstElementChild;
  el.classList.toggle('cramped', !!lead && lead.offsetWidth > el.clientWidth);
}
new ResizeObserver(fitToday).observe($('today'));

// ---------- plan usage limits (top bar) ----------
function until(ms) {
  const s = Math.max(0, Math.round((ms - Date.now()) / 1000));
  if (s < 3600) return Math.ceil(s / 60) + ' dk';
  if (s < 86400) return Math.floor(s / 3600) + ' sa ' + (Math.floor(s / 60) % 60) + ' dk';
  return Math.floor(s / 86400) + ' gün ' + (Math.floor(s / 3600) % 24) + ' sa';
}

function limitGauge(label, l) {
  if (!l) return '';
  const pct = Math.max(0, Math.min(100, l.pct));
  const lvl = pct >= 95 ? 'crit' : pct >= 80 ? 'warn' : '';
  const reset = l.resetsAt ? until(l.resetsAt) : '?';
  const when = l.resetsAt ? new Date(l.resetsAt).toLocaleString('tr-TR', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  return `<span class="lim ${lvl}" title="${label} limit: %${pct.toFixed(1)} kullanıldı · ${when} sıfırlanır (${reset} sonra)">
    <span class="lim-k">${label}</span><i><b style="width:${pct}%"></b></i><span class="lim-v">${Math.round(pct)}%</span><span class="lim-r">${reset}</span>
  </span>`;
}

function renderLimits() {
  const L = snap.limits;
  const el = $('limits');
  if (!L) return void (el.innerHTML = '');
  $('limState').textContent = L.enabled
    ? L.at
      ? `açık · son bilgi ${ago(L.at)} önce`
      : 'açık · henüz bilgi gelmedi (terminalde çalışan bir Claude oturumu istek yapınca gelir)'
    : 'kapalı';
  $('limToggle').textContent = L.enabled ? 'Kaldır' : 'Etkinleştir';
  if (!L.enabled) {
    el.innerHTML = ''; // off: the switch lives in Ayarlar, no placeholder in the top bar
    return;
  }
  if (!L.fiveHour && !L.week) {
    el.innerHTML = `<span class="lim-wait" title="Terminalde çalışan bir Claude Code oturumu bir istek yapınca gelir">limit bilgisi bekleniyor…</span>`;
    return;
  }
  const stale = L.at && Date.now() - L.at > 30 * 60_000 ? `<span class="lim-age" title="Limitler en son ${ago(L.at)} önce güncellendi">${ago(L.at)} önce</span>` : '';
  el.innerHTML = limitGauge('5s', L.fiveHour) + limitGauge('hafta', L.week) + stale;
}

function openLimModal() {
  $('limErr').textContent = '';
  $('limModal').hidden = false;
}
$('limits').addEventListener('click', (e) => {
  if (e.target.closest('#limOpen')) openLimModal();
});
$('limCancel').onclick = () => ($('limModal').hidden = true);
$('limGo').onclick = async () => {
  const r = await api.enableLimits();
  if (r && r.error) return void ($('limErr').textContent = 'Olmadı: ' + r.error);
  $('limModal').hidden = true;
  toast('Limit takibi açıldı');
  api.refresh();
};
$('limToggle').onclick = async () => {
  if (!snap.limits?.enabled) return openLimModal();
  const r = await api.disableLimits();
  toast(r && r.error ? 'Olmadı: ' + r.error : 'Limit takibi kaldırıldı');
  api.refresh();
};
$('nLimits').onchange = () => saveSettings({ notifyLimits: $('nLimits').checked });

function renderBadges() {
  const waiting = full.sessions.filter((s) => s.status === 'waiting');
  const set = (el, n) => {
    el.hidden = !n;
    el.textContent = n;
  };
  set($('badgeTerminal'), waiting.filter((s) => s.control).length);
}

// ---------- waiting queue: every session that waits for you, answered from one place ----------
let waitOpen = false;
const answered = new Map(); // session id → when an answer was sent (until its status changes)
let waitHtml = '';

// Onayla / Reddet, from the Bekleyen panel or the row under the map: one answer per question
function answerWaiting(s, ok) {
  if (!s || !s.control || s.status !== 'waiting' || answered.has(s.id)) return;
  api.input(s.control, ok ? '\r' : '\x1b');
  answered.set(s.id, Date.now());
  toast(ok ? `${s.name}: onay gönderildi` : `${s.name}: reddedildi`);
  renderWaitQueue();
  renderMapRow();
}

function renderWaitQueue() {
  const list = full.sessions.filter((s) => s.status === 'waiting');
  for (const [id, at] of answered) {
    const s = list.find((x) => x.id === id);
    if (!s || Date.now() - at > 10_000) answered.delete(id);
  }
  $('waitBtn').hidden = !list.length;
  $('waitN').textContent = list.length;
  $('waitBtn').classList.toggle('open', waitOpen);
  if (!list.length) waitOpen = false;
  $('waitPanel').hidden = !waitOpen;
  if (!waitOpen) return;
  const html =
    `<div class="wq-head">${icon('bell')}<b>${list.length} oturum seni bekliyor</b><span class="spacer"></span><button class="btn sm ghost icon-only" data-a="close" title="Kapat (Esc)">${icon('x')}</button></div>` +
    list
      .map((s) => {
        const sent = answered.has(s.id);
        const acts = s.control
          ? `<button class="btn sm primary" data-a="approve" title="Enter gönderir: onay sorularında ilk seçenek (Evet)"${sent ? ' disabled' : ''}>${icon('check')}Onayla</button>` +
            `<button class="btn sm" data-a="deny" title="Esc gönderir: reddeder ya da durdurur"${sent ? ' disabled' : ''}>${icon('x')}Reddet</button>` +
            `<button class="btn sm ghost" data-a="term" title="Terminalinde cevap ver">${icon('terminal')}Terminal</button>`
          : `<button class="btn sm" data-a="map">${icon('target')}Haritada göster</button><span class="wq-note">Agentinan dışında açıldı; cevabı orada ver</span>`;
        return `<div class="wq-row${sent ? ' sent' : ''}" data-id="${esc(s.id)}">
          <div class="wq-top"><i class="sdot waiting"></i><b>${esc(s.name)}</b><span class="wq-proj">${esc(s.project || '')}</span><span class="spacer"></span><span class="wq-ago">${ago(s.statusSince)}</span></div>
          ${s.waitingFor ? `<div class="wq-what">${esc(s.waitingFor)}</div>` : ''}
          ${s.lastText ? `<div class="wq-text">${esc(s.lastText)}</div>` : ''}
          <div class="wq-actions">${sent ? '<span class="wq-note">Gönderildi, cevap bekleniyor…</span>' : acts}</div>
        </div>`;
      })
      .join('');
  if (html === waitHtml) return; // redrawing would swallow a click that is half done
  waitHtml = html;
  $('waitPanel').innerHTML = html;
}

function toggleWait(open = !waitOpen) {
  waitOpen = open;
  waitHtml = '';
  renderWaitQueue();
}
$('waitBtn').onclick = () => toggleWait();
$('waitPanel').addEventListener('click', (e) => {
  const a = e.target.closest('[data-a]')?.dataset.a;
  if (!a) return;
  if (a === 'close') return toggleWait(false);
  const s = full.sessions.find((x) => x.id === e.target.closest('.wq-row')?.dataset.id);
  if (!s) return;
  if (a === 'approve' || a === 'deny') return answerWaiting(s, a === 'approve');
  reveal(s.id);
  select(s.id, true);
  setTab(a === 'term' ? 'terminal' : 'map');
  toggleWait(false);
});
document.addEventListener('click', (e) => {
  if (waitOpen && !e.target.closest('#waitPanel, #waitBtn')) toggleWait(false);
});
document.addEventListener('keydown', (e) => e.key === 'Escape' && waitOpen && toggleWait(false));

// The session's branch galaxy, on the map (orbit3d.js draws it).
function openGalaxy(s) {
  select(s.id);
  setTab('map');
  window.dispatchEvent(new CustomEvent('dash:galaxy', { detail: { id: s.id } }));
}

// ---------- map info card ----------
// While Claude works: how long this turn has been running, what it has done so far and the step it is on now.
// The clock ticks every second; a new step slides in at the top.
const shownTools = new Map(); // session id → ids of the tool calls already on screen
function turnStart(s) {
  const t = s.lastPromptAt || 0;
  return t && t <= Date.now() ? t : s.statusSince || Date.now();
}
const clock = (ms) => {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const r = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};
function liveStrip(s) {
  const start = turnStart(s);
  const tools = s.recentTools.filter((t) => t.ts >= start - 1000);
  const files = (s.edits || []).filter((e) => e.ts >= start - 1000).length;
  const agents = s.subagents.filter((a) => a.active).length;
  const seen = shownTools.get(s.id) || new Set();
  const steps = tools
    .slice(-4)
    .reverse()
    .map((t, i) => `<li class="${i === 0 ? 'now' : ''}${seen.size && !seen.has(t.id) ? ' new' : ''}"><i></i><b>${esc(t.name)}</b><span title="${esc(t.brief)}">${esc(t.brief)}</span><small>${agoTime(t.ts)}</small></li>`)
    .join('');
  shownTools.set(s.id, new Set(tools.map((t) => t.id)));
  const facts = [`${s.toolCount && tools.length ? tools.length + (tools.length >= 8 ? '+' : '') : 0} adım`, files && `${files} dosya`, agents && `${agents} alt ajan`].filter(Boolean).join(' · ');
  return `<div class="mc-live">
    <div class="ml-head"><i class="ml-pulse"></i><b>Çalışıyor</b><time data-since="${start}">${clock(Date.now() - start)}</time><span>${facts}</span></div>
    <div class="ml-bar"><u></u></div>
    ${steps ? `<ol class="ml-steps">${steps}</ol>` : `<div class="ml-wait">Düşünüyor…</div>`}
  </div>`;
}
setInterval(() => {
  for (const t of document.querySelectorAll('.mc-live time[data-since]')) t.textContent = clock(Date.now() - Number(t.dataset.since));
}, 1000);
// body.unfocused while another window has focus: the endless CSS animations pause (css/chat.css, at the end)
const setUnfocused = (on) => document.body.classList.toggle('unfocused', on);
window.addEventListener('focus', () => setUnfocused(false));
window.addEventListener('blur', () => setUnfocused(true));
setUnfocused(!document.hasFocus());
// Notes: one per session, kept on this computer. Jot down the next steps while Claude works, then send a line
// (or all of it) as a command, or queue it for when Claude finishes.
let noteOpen = false;
const NOTES = 'notes';
const NL = window.notesLogic; // renderer/notes.js
const notes = () => NL.parseNotes(localStorage.getItem(NOTES));
const noteOf = (id) => notes()[id] || '';
function setNote(id, text) {
  const n = NL.withNote(notes(), id, text);
  try {
    localStorage.setItem(NOTES, JSON.stringify(n));
  } catch {}
}
function noteBox(s) {
  const can = !!s.control;
  return `<div class="mc-note">
    <textarea rows="4" maxlength="20000" placeholder="Sonraki adımlar, fikirler… (kendiliğinden kaydedilir)">${esc(noteOf(s.id))}</textarea>
    ${
      can
        ? `<div class="mc-note-act"><span>Seçim ya da imlecin satırı:</span><button class="btn sm" data-note="send" title="Seçili metni (seçim yoksa imlecin olduğu satırı) hemen gönder">${icon('send')}Gönder</button>${
            working(s) ? `<button class="btn sm" data-note="queue" title="Claude bitirince gönder">${icon('history')}Sıraya</button>` : ''
          }</div>`
        : ''
    }
  </div>`;
}
// the selected text, else the line the cursor is on; it leaves the note once sent
function takeNoteText(ta) {
  const { text, rest } = NL.takeLine(ta.value, ta.selectionStart, ta.selectionEnd);
  if (text) ta.value = rest;
  return text;
}
// The command box. While Claude is working, Enter puts the command in the queue ("Bitince gönder"): it goes out by
// itself when this turn is over. The arrow button still sends it right away.
const working = (s) => s.status === 'busy' || s.status === 'waiting';
function sendForm(s) {
  const later = working(s) && !s.dormant;
  const ph = s.dormant ? 'Uyandırıp komut ver…' : later ? 'Sıradaki komut…' : "Claude'a komut ver…";
  return `<form class="mc-send${later ? ' later' : ''}"><input maxlength="4000" placeholder="${ph}" autocomplete="off" />${
    later ? `<button class="btn primary sm" data-mode="queue" title="Claude bu işi bitirince gönder (Enter)">${icon('history')}Bitince</button><button class="btn sm icon-only" type="button" data-mode="now" title="Hemen gönder">${icon('send')}</button>` : `<button class="btn primary sm icon-only" title="Gönder (Enter)">${icon('send')}</button>`
  }</form>`;
}
// what waits for this session, in the order it will be sent
function queueList(s) {
  const q = (snap.queue && snap.queue[s.id]) || [];
  if (!q.length) return '';
  const held = !s.dormant && (snap.limitHeld || []).includes(s.id); // the plan's limit is used up (src/limits.js)
  return `<div class="mc-queue" title="Claude her işini bitirdiğinde sıradaki gönderilir"><span>${icon('history')}Sırada ${q.length}</span>${held ? '<p>Limit doldu, sıfırlanınca devam edecek</p>' : ''}<ol>${q
    .map((t, i) => `<li><em>${i + 1}</em><span title="${esc(t)}">${esc(t)}</span><button class="btn sm ghost icon-only" data-unqueue="${i}" title="Sıradan çıkar">${icon('x')}</button></li>`)
    .join('')}</ol></div>`;
}
async function queueCommand(s, text) {
  const r = await api.queueAdd(s.id, text);
  if (r && r.error) return void toast('Sıraya eklenemedi: ' + r.error);
  toast(r.data.sent ? 'Komut gönderildi' : `Sıraya eklendi · Claude bitirince gönderilecek (${r.data.queued}. sırada)`);
}
let moreOpen = false; // the card's "Ayrıntılar" stays open across redraws and sessions
document.addEventListener(
  'toggle',
  (e) => {
    if (e.target.matches?.('.mc-more')) moreOpen = e.target.open;
  },
  true,
);

// share of the prompt served from the cache: high is good (cheaper, faster)
function cacheHit(s) {
  const t = s.tokens;
  const prompt = t.input + t.cacheRead + t.cacheWrite5m + t.cacheWrite1h;
  return prompt ? Math.round((t.cacheRead / prompt) * 100) + '%' : '—';
}

// What the old Oturumlar tab showed under a row: last answer, recent tools, sub-agents, the token breakdown.
function cardDetail(s) {
  const tools = s.recentTools
    .slice(-6)
    .reverse()
    .map((t) => `<div><b>${esc(t.name)}</b><span>${esc(t.brief)}</span><small>${agoTime(t.ts)}</small></div>`)
    .join('');
  const agents = s.subagents.filter((a) => a.active);
  const t = s.tokens;
  return `
    ${s.lastText && working(s) ? `<div class="md-k">Son cevap</div><div class="md-text">${esc(s.lastText)}</div>` : ''}
    ${agents.length ? `<div class="md-k">Çalışan alt ajanlar</div><div class="md-text">${agents.map((a) => esc(a.desc || a.type)).join(', ')}</div>` : ''}
    ${tools ? `<div class="md-k">Son araçlar</div><div class="md-tools">${tools}</div>` : ''}
    <div class="md-k">Token</div>
    <div class="md-kv">
      <span>Giriş</span><b>${fmtTok(t.input)}</b>
      <span>Önbellek yazma</span><b>${fmtTok(t.cacheWrite5m + t.cacheWrite1h)}</b>
      <span>Önbellek okuma</span><b>${fmtTok(t.cacheRead)}</b>
      <span>Önbellek isabeti</span><b>${cacheHit(s)}</b>
      <span>Toplam</span><b>${fmtTok(t.total)}</b>
      <span>PID</span><b>${esc(s.pid) || '—'}</b>
    </div>
    <div class="md-path" title="${esc(s.cwd)}">${esc(s.cwd)}</div>`;
}

// The bar at the bottom of the map: who it is, one line about what it does or did, the whole answer on demand and a
// command box; the rest is under "Ayrıntılar".
const MB = window.mapBar; // renderer/mapbar.js
const drafts = new Map(); // session id → the command being typed for it
const answers = new Map(); // session id → { rev, text, error } of the last answer read in full
const seen = new Map(); // session id → the finish (snap.finished) whose answer has been read
const unread = () => MB.unread(snap, seen);
const isUnread = (id) => !!full.finished?.[id] && seen.get(id) !== full.finished[id];
const markRead = (id) => full.finished?.[id] && seen.set(id, full.finished[id]);
let answerOpen = null; // the session whose whole answer is shown
let answerLoading = null;
let cardSig = ''; // what the card shows: the same again is not redrawn, so a click or a selection in it survives
let cardPressed = false;

// the whole last answer, read when asked for (a snapshot only carries its beginning)
async function loadAnswer(s) {
  if (answerLoading === s.id) return;
  answerLoading = s.id;
  const rev = s.chatRev;
  const r = await api.chat(s.id, 12).catch((e) => ({ error: String((e && e.message) || e) }));
  answerLoading = null;
  // an interrupted turn has no reply: the answer is the newest turn that got one
  const turn = r && r.data && r.data.turns.findLast((x) => x.claude);
  answers.set(s.id, { rev, text: (turn && turn.claude) || '', error: r && r.data ? '' : (r && r.error) || 'bilinmeyen hata' });
  renderMapCard();
}
function answerBox(s) {
  const a = answers.get(s.id);
  if (!a || a.rev !== s.chatRev) loadAnswer(s);
  if (!a) return '<div class="mc-full">Okunuyor…</div>';
  return `<div class="mc-full" tabindex="0">${a.error ? `Cevap okunamadı: ${esc(a.error)}` : window.chatText.md(a.text || s.lastText)}</div>`;
}

// "4 dk": its own element, so a passing minute changes the text in place instead of redrawing the card
const agoTime = (ts) => `<time data-ago="${Number(ts) || 0}">${ago(ts)}</time>`;

// The bar shows the selected session. With none selected it opens by itself for one that has finished, and stays with
// it while others finish too.
let autoId = null;
function barSession() {
  if (selected) return snap.sessions.find((x) => x.id === selected);
  const typing = document.activeElement;
  if (autoId && $('mapCard').contains(typing) && typing.matches('input, textarea') && typing.value) {
    const s = snap.sessions.find((x) => x.id === autoId);
    if (s) return s; // it went back to work meanwhile: what you are typing stays in front of you
  }
  const list = unread();
  const s = list.find((x) => x.id === autoId) || list[0];
  autoId = s ? s.id : null;
  return s;
}
const shownSession = () => snap.sessions.find((x) => x.id === $('mapCard').dataset.id); // for the bar's own buttons
function closeBar() {
  if ($('mapCard').hidden) return;
  markRead($('mapCard').dataset.id);
  if (selected) select(null);
  else renderMapCard();
}
// An answer in front of you elsewhere counts as read: the session whose terminal shows, a card in view in Sohbet.
// Runs once every tab has drawn the change that called it.
function readElsewhere() {
  queueMicrotask(() => {
    if (!document.hasFocus()) return;
    const before = unread().length;
    if (termShown()) markRead($('tlist').querySelector('.titem.active')?.dataset.id);
    if (tab === 'chat')
      for (const el of document.querySelectorAll('.ch-card')) {
        const b = el.getBoundingClientRect();
        if (b.height && b.top >= 0 && b.bottom <= innerHeight) markRead(el.dataset.id);
      }
    if (unread().length !== before) renderMapCard();
  });
}
window.addEventListener('focus', readElsewhere);
window.addEventListener('dash:tab', readElsewhere);

const STAR = '<svg class="mc-star" viewBox="-12 -12 24 24" aria-hidden="true"><path d="M-8-8H8V8H-8Z"/><path d="M-8-8H8V8H-8Z" transform="rotate(45)"/></svg>';

function mapCardHtml(s) {
  const fresh = isUnread(s.id);
  const more = unread().filter((x) => x !== s);
  const hog = (snap.hogs || []).find((x) => x.sessionId === s.id);
  const pct = Math.min(100, (s.context / ctxLimit(s)) * 100);
  const readable = !working(s) && s.lastText;
  const say = MB.headline(s, turnStart(s) - 1000);
  return `
    <div class="mc-head">
      ${fresh ? STAR : `<i class="sdot ${statusClass(s.status)}"></i>`}
      <span class="mc-name" title="${esc(s.name)}">${esc(s.name)}</span>
      <button class="btn sm ghost icon-only mc-rename" data-act="rename" title="Sohbetin adını değiştir">${icon('pencil')}</button>
      <span class="mc-meta" title="${esc(s.cwd)}">${fresh ? 'işini bitirdi' : LABELS[s.status] || esc(s.status)} · ${agoTime(s.statusSince)}</span>
      ${more.length ? `<button class="btn sm ghost mc-next" data-act="next" title="${esc(more.map((x) => x.name).join(', '))}">${more.length} biten daha</button>` : ''}
      <button class="btn sm ghost icon-only" data-act="close" title="Kapat">${icon('x')}</button>
    </div>
    ${readable && answerOpen === s.id ? answerBox(s) : `<div class="mc-say" title="${esc(say)}">${esc(say)}</div>`}
    ${s.dormant && s.control ? `<div class="mc-sleep">${icon('terminal')}Bu oturum uykuda (bilgisayar kapandı ya da uzun süre boşta kaldı). Terminali açınca ya da komut yazınca kaldığı yerden uyanır.</div>` : ''}
    <div class="mc-do">
      ${readable ? `<button class="btn" data-act="answer" aria-expanded="${answerOpen === s.id}">${answerOpen === s.id ? 'Cevabı gizle' : 'Cevabı oku'}</button>` : ''}
      ${s.control ? sendForm(s) : `<span class="mc-out">Agentinan dışında açıldı: buradan komut verilemez.</span>${adoptButton(s, true)}`}
    </div>
    ${s.control ? queueList(s) : ''}
    <details class="mc-more"${moreOpen ? ' open' : ''}>
      <summary>${icon('chevron')}Ayrıntılar</summary>
      <div class="mc-more-body">
        <div class="mc-col">
          <div class="mc-chips">${modelPicker(s)}${hog ? `<span class="pill hot" title="${esc(hog.name)} · %${hog.cpu} işlemci">${icon('flame')}Yoruyor</span>` : ''}</div>
          <div class="mc-main">
            ${s.control ? `<button class="btn" data-act="term">${icon('terminal')}Terminal</button>` : ''}
            <button class="btn" data-act="galaxy" title="Bu oturumun deposundaki branch'ler (G)">${icon('branch')}Galaksi</button>
          </div>
          ${noteOpen ? noteBox(s) : ''}
          <div class="mc-foot">
            <button class="btn sm ghost" data-act="open" title="${esc(s.cwd)}">${icon('folder')}Klasör</button>
            <button class="btn sm ghost${noteOpen ? ' on' : ''}${noteOf(s.id) ? ' has-note' : ''}" data-act="note" title="Bu oturum için not: aklına gelen sonraki adımlar">${icon('pencil')}Not</button>
            <button class="btn sm ghost" data-act="resume" title="cd … && claude --resume komutunu kopyala">${icon('copy')}--resume</button>
            <span class="spacer"></span>
            ${delButton(s)}
          </div>
          ${s.lastPrompt ? `<div class="mc-prompt">› ${esc(s.lastPrompt)}</div>` : ''}
          <div class="mc-stats">
            <div class="mc-ctx" title="Bağlam: ${fmtTok(s.context)} / ${fmtTok(ctxLimit(s))} token dolu"><span>Bağlam</span><b>${fmtTok(s.context)}</b><i><em style="width:${pct.toFixed(1)}%"></em></i></div>
            <div title="Claude'un bu oturumda yazdığı token'lar"><span>Çıkış</span><b>${fmtTok(s.tokens.output)}</b></div>
            <div title="API liste fiyatıyla tahmin"><span>Maliyet*</span><b>${fmtCost(s.cost)}</b></div>
            <div><span>Araç</span><b>${s.toolCount}</b></div>
          </div>
          ${s.status === 'busy' ? liveStrip(s) : ''}
        </div>
        <div class="mc-col">${cardDetail(s)}</div>
      </div>
    </details>`;
}

function renderMapCard() {
  drawMapCard();
  renderMapRow(); // leaves out the session in the bar
}
function drawMapCard() {
  const el = $('mapCard');
  const s = barSession();
  document.body.classList.toggle('map-card-open', !!s);
  if (!s) {
    el.hidden = true;
    answerOpen = null;
    cardSig = '';
    return;
  }
  const same = el.dataset.id === s.id && !el.hidden;
  if (same && (cardPressed || pickerOpen(el) || document.activeElement?.matches?.('.mc-note textarea'))) return; // mid-click, or typing a note
  if (answerOpen && (answerOpen !== s.id || working(s))) answerOpen = null; // another session, or a new turn
  if (same) moreOpen = el.querySelector('.mc-more').open; // the toggle event of a click comes later than this redraw
  const html = mapCardHtml(s);
  const sig = html.replace(/(<time [^>]*>)[^<]*/g, '$1');
  if (same && sig === cardSig) {
    for (const x of el.querySelectorAll('time[data-ago]')) x.textContent = ago(Number(x.dataset.ago));
    return;
  }
  cardSig = sig;
  // what a redraw would lose: the focus and cursor, and how far the long parts are scrolled
  const act = same && el.contains(document.activeElement) ? document.activeElement : null;
  const back = act && (act.matches('.mc-send input') ? '.mc-send input' : act.dataset.act ? `[data-act="${act.dataset.act}"]` : act.matches('summary') ? 'summary' : act.matches('.mc-full') ? '.mc-full' : null);
  const cursor = back === '.mc-send input' ? [act.selectionStart, act.selectionEnd] : null;
  const scrolls = same ? ['.mc-full', '.mc-more-body'].map((q) => [q, el.querySelector(q)?.scrollTop || 0]) : [];
  el.dataset.id = s.id;
  el.hidden = false;
  el.innerHTML = html;
  const box = el.querySelector('.mc-send input');
  if (box) box.value = drafts.get(s.id) || '';
  const again = back && el.querySelector(back);
  if (again) {
    again.focus({ preventScroll: true });
    if (cursor) again.setSelectionRange(...cursor);
  }
  for (const [q, top] of scrolls) if (top && el.querySelector(q)) el.querySelector(q).scrollTop = top;
}
$('mapCard').addEventListener('pointerdown', (e) => (cardPressed = !e.target.closest('select'))); // an open menu may swallow the release
for (const ev of ['pointerup', 'pointercancel', 'blur'])
  window.addEventListener(ev, () => {
    if (!cardPressed) return;
    cardPressed = false;
    setTimeout(renderMapCard, 0); // after the click: catch up with what changed meanwhile
  });

// ---------- the row under the map: who does what ----------
// Up to six sessions, fewer in a narrow view; "+N oturum" opens the whole list. The one in the bar is left out, unless
// it waits: its Onayla / Reddet are here.
const ROW_MAX = 6;
const ROW_ITEM = 125; // px a session needs
let rowSig = '';
let rowPressed = false;
let allOpen = false;

function rowItem(s) {
  // its dot and buttons already say that it waits: the little room goes to what it asks
  const say = (s.status === 'waiting' && s.waitingFor) || MB.headline(s, turnStart(s) - 1000);
  const acts =
    s.status !== 'waiting'
      ? ''
      : !s.control
        ? '<span class="mr-note">cevabı açtığın yerde ver</span>'
        : answered.has(s.id)
          ? '<span class="mr-note">Gönderildi…</span>'
          : `<span class="mr-acts"><button class="btn" data-r="ok" title="Enter gönderir: onay sorularında ilk seçenek (Evet)">Onayla</button><button class="btn" data-r="no" title="Esc gönderir: reddeder ya da durdurur">Reddet</button></span>`;
  return `<div class="mr-item ${statusClass(s.status)}" data-id="${esc(s.id)}">
    <button class="mr-go" data-r="go" title="${esc(s.name)} · ${esc(say)}">${isUnread(s.id) ? STAR : `<i class="sdot ${statusClass(s.status)}"></i>`}<span class="mr-name"><b>${esc(s.name)}</b> ${agoTime(s.statusSince)}</span><span class="mr-say">${esc(say)}</span></button>${acts}
  </div>`;
}

function renderMapRow() {
  const row = $('mapRow');
  const all = $('mapAll');
  row.hidden = !snap.sessions.length;
  if (rowPressed) return; // mid-click
  const list = MB.rowOrder(snap.sessions, isUnread);
  const bar = $('mapCard').hidden ? null : $('mapCard').dataset.id;
  const rest = list.filter((s) => s.id !== bar || s.status === 'waiting');
  const fit = Math.max(1, Math.min(ROW_MAX, Math.floor((row.clientWidth || ROW_MAX * ROW_ITEM) / ROW_ITEM)));
  const shown = rest.length > fit ? rest.slice(0, Math.max(1, fit - 1)) : rest;
  const more = rest.length - shown.length;
  if (!more) allOpen = false;
  const html =
    shown.map(rowItem).join('') +
    (more ? `<div class="mr-item"><button class="mr-go" data-r="all" aria-expanded="${allOpen}"><i class="sdot mr-dim"></i><span class="mr-name"><b>+${more} oturum</b></span><span class="mr-say">hepsini gör</span></button></div>` : '');
  const allHtml = allOpen ? list.map(rowItem).join('') : '';
  all.hidden = !allOpen;
  const sig = (html + '\n' + allHtml).replace(/(<time [^>]*>)[^<]*/g, '$1');
  if (sig === rowSig) {
    for (const x of document.querySelectorAll('#mapRow time[data-ago], #mapAll time[data-ago]')) x.textContent = ago(Number(x.dataset.ago));
    return;
  }
  rowSig = sig;
  const top = all.scrollTop;
  row.innerHTML = html;
  all.innerHTML = allHtml;
  all.scrollTop = top;
}
function toggleAll(open) {
  allOpen = open;
  renderMapRow();
}
for (const id of ['mapRow', 'mapAll']) {
  $(id).addEventListener('pointerdown', () => (rowPressed = true));
  $(id).addEventListener('click', (e) => {
    const r = e.target.closest('[data-r]')?.dataset.r;
    if (!r) return;
    if (r === 'all') return toggleAll(!allOpen);
    const s = snap.sessions.find((x) => x.id === e.target.closest('.mr-item').dataset.id);
    if (!s) return;
    if (r !== 'go') return answerWaiting(s, r === 'ok');
    allOpen = false;
    select(s.id);
  });
}
for (const ev of ['pointerup', 'pointercancel', 'blur'])
  window.addEventListener(ev, () => {
    if (!rowPressed) return;
    rowPressed = false;
    setTimeout(renderMapRow, 0);
  });
// composedPath: the click may have redrawn the row, and its button is no longer in the page
document.addEventListener('click', (e) => allOpen && !e.composedPath().some((x) => x === $('mapAll') || x === $('mapRow')) && toggleAll(false));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !allOpen) return;
  e.stopImmediatePropagation(); // closes the list only, not the planet's bar too
  toggleAll(false);
});
new ResizeObserver(() => renderMapRow()).observe($('mapRow'));

// Model chip: shows the model a session is using; for sessions Agentinan controls it is a menu that sends /model.
// Claude Code's aliases always point at the family's newest model, so a new release needs no edit here. Fable has no
// alias, so its id is the one line to bump.
const MODELS = [
  ['Opus (en yeni)', 'opus'],
  ['Sonnet (en yeni)', 'sonnet'],
  ['Haiku (en yeni)', 'haiku'],
  ['Fable 5.2', 'claude-fable-5-2'],
];
function modelPicker(s) {
  if (!s.control) return `<span class="pill model-chip" title="Agentinan dışında açılan oturumun modeli buradan değiştirilemez">${esc(s.model || 'model yok')}</span>`;
  // the first option is the session's own model, so the closed menu always names it
  const opts = (s.model ? `<option value="" selected hidden>${esc(s.model)}</option>` : '') +
    MODELS.map(([n, id]) => `<option value="${id}">${n}</option>`).join('');
  return `<select class="model-pick" data-sid="${esc(s.id)}" title="Bu oturumun modelini değiştir (/model gönderir)">${opts}</select>`;
}
// a redraw would close an open menu
const pickerOpen = (el) => el && el.contains(document.activeElement) && document.activeElement.matches('.model-pick');
function changeModel(sid, modelId) {
  const s = snap.sessions.find((x) => x.id === sid);
  if (!s || !s.control || !modelId) return;
  api.sendLine(s.control, `/model ${modelId}`);
  toast(s.status === 'busy' ? 'Model değişikliği gönderildi; iş bitince uygulanır' : 'Model değişikliği gönderildi');
  document.activeElement?.blur();
}
document.addEventListener('change', (e) => {
  if (e.target.matches?.('.model-pick')) changeModel(e.target.dataset.sid, e.target.value);
});

// Deleting asks twice: the first press arms the button for a few seconds.
let delArmed = null;
let delTimer = null;
function delButton(s) {
  const on = delArmed === s.id;
  return `<button class="btn sm ${on ? 'danger' : 'ghost mc-del'}" data-act="delete" title="Oturumu kapatır ve sohbeti çöp kutusuna taşır">${icon('trash')}${on ? 'Emin misin? Tekrar bas' : 'Sil'}</button>`;
}
async function askDelete(s) {
  if (delArmed !== s.id) {
    delArmed = s.id;
    clearTimeout(delTimer);
    delTimer = setTimeout(() => {
      delArmed = null;
      renderMapCard();
    }, 3500);
    renderMapCard();
    return;
  }
  clearTimeout(delTimer);
  delArmed = null;
  const r = await api.deleteSession(s.id); // the main process shows the confirmation dialog
  if (r && r.error) toast('Silinemedi: ' + r.error);
  else if (r && r.data && r.data.cancelled) toast('Vazgeçildi');
  else {
    toast('Sohbet çöp kutusuna taşındı');
    if (selected === s.id) select(null);
  }
  api.refresh();
}

// A session opened in VS Code or another terminal: end it there and continue the same conversation here.
function adoptButton(s, big) {
  if (s.control || !s.pid) return '';
  const from = s.entrypoint === 'claude-vscode' ? "VS Code'daki bu sohbeti" : 'Bu sohbeti';
  return `<button class="btn ${big ? 'primary' : 'sm'}" data-act="adopt" title="${from} kapatıp Agentinan'da devam ettir">${icon('terminal')}Agentinan'a al</button>`;
}
async function adopt(s) {
  const r = await api.adoptSession(s.id); // the main process asks first
  if (!r || r.error) return void toast('Alınamadı: ' + ((r && r.error) || 'bilinmeyen hata'));
  if (r.data && r.data.cancelled) return void toast('Vazgeçildi');
  toast(r.data.note === 'copy' ? "Sohbet başka bir yerde yeniden açılmış; Agentinan'da bir kopyası başlatıldı" : "Sohbet Agentinan'a alındı");
  window.dispatchEvent(new CustomEvent('dash:opened', { detail: r.data.key }));
}

// ---------- drag & drop on the map: nothing happens without a button press here ----------
const dropModal = $('dropModal');
let dropCtx = null; // { a, b? } session ids
const closeDrop = () => {
  dropModal.hidden = true;
  dropCtx = null;
};
const oneLine = (t) => String(t || '').replace(/\s+/g, ' ').trim();

window.addEventListener('dash:drop', (e) => {
  const a = snap.sessions.find((s) => s.id === e.detail.id);
  if (!a) return;
  const box = $('dropBox');
  if (e.detail.target === 'sun') {
    dropCtx = { a: a.id };
    const off = !a.control;
    box.innerHTML = `
      <h2>${esc(a.name)} güneşe bırakıldı</h2>
      <p class="modal-sub">Bu oturumla ne yapılsın?</p>
      ${off ? `<p class="drop-note">${icon('eye')}Bu oturum Agentinan dışında açıldı; ona buradan komut gönderilemez.</p>` : ''}
      <div class="drop-choices">
        <button class="drop-choice" data-act="esc" ${off ? 'disabled' : ''}>${icon('minus')}<b>Durdur</b><span>Claude'a Esc gönderir: yaptığı işi keser, oturum açık kalır.</span></button>
        <button class="drop-choice danger" data-act="stop" ${off ? 'disabled' : ''}>${icon('power')}<b>Oturumu kapat</b><span>Oturum sonlanır. Sohbet silinmez; <code>claude --resume</code> ile devam edilebilir.</span></button>
      </div>
      <div class="modal-actions"><button class="btn ghost" data-act="cancel">İptal</button></div>`;
  } else {
    const b = snap.sessions.find((s) => s.id === e.detail.target);
    if (!b) return;
    dropCtx = { a: a.id, b: b.id };
    const text = a.lastText ? `"${oneLine(a.name)}" oturumunun son cevabı: ${oneLine(a.lastText)}` : '';
    box.innerHTML = `
      <h2>${esc(a.name)} <span class="drop-arrow">→</span> ${esc(b.name)}</h2>
      <p class="modal-sub">${esc(a.name)} oturumunun son cevabı ${esc(b.name)} oturumuna komut olarak gönderilecek. Göndermeden önce düzenleyebilirsin.</p>
      ${!b.control ? `<p class="drop-note">${icon('eye')}${esc(b.name)} Agentinan dışında açıldı; ona komut gönderilemez.</p>` : ''}
      ${!a.lastText ? `<p class="drop-note">${esc(a.name)} henüz bir cevap yazmadı; göndermek istediğini kendin yaz.</p>` : ''}
      <textarea id="dropText" rows="6" maxlength="4000" spellcheck="false">${esc(text)}</textarea>
      <div class="modal-actions">
        <button class="btn ghost" data-act="cancel">İptal</button>
        <button class="btn primary" data-act="send" ${b.control ? '' : 'disabled'}>${icon('send')}${esc(b.name)} oturumuna gönder</button>
      </div>`;
  }
  dropModal.hidden = false;
  (box.querySelector('textarea:not([disabled])') || box.querySelector('[data-act="cancel"]')).focus();
});

dropModal.addEventListener('click', (e) => {
  if (e.target === dropModal) return closeDrop();
  const act = e.target.closest('button')?.dataset.act;
  if (!act || !dropCtx) return;
  if (act === 'cancel') return closeDrop();
  const a = snap.sessions.find((s) => s.id === dropCtx.a);
  if (act === 'esc' && a?.control) {
    api.input(a.control, '\x1b');
    toast(`${a.name}: Esc gönderildi`);
  }
  if (act === 'stop' && a?.control) {
    api.stopSession(a.control);
    toast(`${a.name} kapatılıyor`);
  }
  if (act === 'send') {
    const b = snap.sessions.find((s) => s.id === dropCtx.b);
    const text = oneLine($('dropText').value); // one line: a newline would act as Enter half way through
    if (!b?.control || !text) return;
    api.sendLine(b.control, text);
    toast(`${b.name} oturumuna gönderildi`);
  }
  closeDrop();
});
document.addEventListener('keydown', (e) => e.key === 'Escape' && !dropModal.hidden && closeDrop());

// Rename dialog (window.prompt does not exist in Electron).
const renameModal = $('renameModal');
let renaming = null;
function openRename(s) {
  renaming = s;
  $('renameInput').value = s.name;
  $('renameErr').textContent = '';
  renameModal.hidden = false;
  $('renameInput').focus();
  $('renameInput').select();
}
$('renameCancel').onclick = () => (renameModal.hidden = true);
renameModal.addEventListener('click', (e) => e.target === renameModal && (renameModal.hidden = true));
document.addEventListener('keydown', (e) => e.key === 'Escape' && !renameModal.hidden && (renameModal.hidden = true));
$('renameForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!renaming) return;
  const r = await api.renameSession(renaming.id, $('renameInput').value);
  if (r && r.error) return void ($('renameErr').textContent = r.error);
  renameModal.hidden = true;
  toast('Ad değiştirildi');
  api.refresh();
});
$('mapCard').addEventListener('click', (e) => {
  const act = e.target.closest('button')?.dataset.act;
  const s = shownSession();
  if (act === 'answer' && s) {
    answerOpen = answerOpen === s.id ? null : s.id;
    renderMapCard();
  }
  if (act === 'term' && s) {
    if (selected !== s.id) select(s.id);
    setTab('terminal');
  }
  if (act === 'next' && unread().some((x) => x !== s)) select(unread().find((x) => x !== s).id);
  if (act === 'open' && s) api.openFolder(s.cwd);
  if (act === 'note') {
    noteOpen = !noteOpen;
    renderMapCard();
    if (noteOpen) $('mapCard').querySelector('.mc-note textarea')?.focus();
  }
  if (act === 'resume' && s) {
    api.copy(`cd ${shq(s.cwd)} && claude --resume ${s.id}`);
    toast('Devam komutu kopyalandı');
  }
  if (act === 'galaxy' && s) openGalaxy(s);
  if (act === 'close') closeBar();
  if (act === 'rename' && s) openRename(s);
  if (act === 'delete' && s) askDelete(s);
  if (act === 'adopt' && s) adopt(s);
});
// a command typed on the planet's card goes straight to that session
$('mapCard').addEventListener('submit', (e) => {
  e.preventDefault();
  const s = shownSession();
  const input = e.target.querySelector('input');
  if (!s || !s.control || !input || !input.value.trim()) return;
  const now = e.submitter?.dataset.mode === 'now';
  if (e.target.classList.contains('later') && !now) queueCommand(s, input.value);
  else {
    api.sendLine(s.control, input.value);
    toast('Komut gönderildi');
  }
  input.value = '';
  drafts.delete(s.id);
  markRead(s.id);
  renderMapCard();
});
$('mapCard').addEventListener('click', (e) => {
  const now = e.target.closest('[data-mode="now"]');
  const un = e.target.closest('[data-unqueue]');
  const s = shownSession();
  if (!s) return;
  if (now) {
    const input = now.form.querySelector('input');
    if (!input.value.trim()) return;
    api.sendLine(s.control, input.value);
    input.value = '';
    drafts.delete(s.id);
    toast('Komut hemen gönderildi');
  }
  if (un) api.queueRemove(s.id, Number(un.dataset.unqueue));
});

$('mapCard').addEventListener('input', (e) => {
  if (e.target.matches('.mc-send input')) drafts.set($('mapCard').dataset.id, e.target.value);
  if (!e.target.matches('.mc-note textarea')) return;
  setNote($('mapCard').dataset.id, e.target.value);
});
$('mapCard').addEventListener('focusout', (e) => {
  if (e.target.matches?.('.mc-note textarea')) setTimeout(renderMapCard, 0); // catch up with what changed meanwhile
});
$('mapCard').addEventListener('click', (e) => {
  const b = e.target.closest('[data-note]');
  const s = shownSession();
  if (!b || !s || !s.control) return;
  const ta = $('mapCard').querySelector('.mc-note textarea');
  const text = takeNoteText(ta);
  if (!text) return void toast('Göndermek için bir satır seç ya da imleci bir satıra koy');
  setNote(s.id, ta.value);
  if (b.dataset.note === 'queue') queueCommand(s, text);
  else {
    api.sendLine(s.control, text);
    toast('Nottan gönderildi');
  }
  ta.focus();
});

// ---------- profiles: the top bar picker shows one group of project folders at a time ----------
const PROF = window.profiles;
function refilter() {
  snap = PROF.filterSnapshot(full, settings.profiles || [], settings.profile);
  if (selected && !snap.sessions.some((x) => x.id === selected)) selected = null;
  renderSub();
  renderBadges();
  renderWaitQueue();
  readElsewhere();
  renderMapCard();
  if (gotSnap) window.dispatchEvent(new CustomEvent('dash:snapshot', { detail: snap }));
}
// A session another profile hides (a waiting one, a notification) switches the picker to its profile.
function reveal(id) {
  if (snap.sessions.some((x) => x.id === id)) return;
  const s = full.sessions.find((x) => x.id === id);
  if (s) showProfileOf(s.cwd);
}
function showProfileOf(dir) {
  settings = { ...settings, profile: PROF.profileOf(dir, settings.profiles || []) };
  renderProfilePick();
  refilter();
  api.setSettings({ profile: settings.profile });
}
function renderProfilePick() {
  const list = settings.profiles || [];
  const el = $('profilePick');
  el.hidden = !list.length;
  if (!list.length) return;
  const active = settings.profile === PROF.GENEL || list.some((p) => p.id === settings.profile) ? settings.profile : PROF.TUMU;
  const html =
    `<option value="${PROF.TUMU}">Tümü</option>` +
    list.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('') +
    `<option value="${PROF.GENEL}">Genel</option>`;
  if (el.dataset.html !== html) {
    el.innerHTML = html;
    el.dataset.html = html;
  }
  el.value = active;
  const p = list.find((x) => x.id === active);
  el.style.setProperty('--prof', p ? p.color : 'transparent');
}
$('profilePick').onchange = () => saveSettings({ profile: $('profilePick').value });
// Settings → Profiller: name, colour and folders of each profile
const PROF_COLORS = ['#4f8cff', '#ff7a45', '#3ecf8e', '#c678dd', '#f5c542', '#ff5c8a', '#2bc4c4', '#9aa5b1'];
function renderProfiles() {
  const list = settings.profiles || [];
  // a name being typed survives a rebuild (e.g. settings reloaded from the tray)
  const typing = document.activeElement?.closest?.('#profileList .prof-row') && document.activeElement.classList.contains('prof-name') ? document.activeElement : null;
  const keep = typing && { id: typing.closest('.prof-row').dataset.id, value: typing.value, a: typing.selectionStart, b: typing.selectionEnd };
  $('profileAdd').disabled = list.length >= 20;
  $('profileList').innerHTML = list
    .map(
      (p) => `<div class="set-row prof-row" data-id="${esc(p.id)}">
        <div>
          <div class="prof-head"><input type="color" class="prof-color" value="${esc(p.color)}" title="Renk"><input class="prof-name" value="${esc(p.name)}" maxlength="40" spellcheck="false"></div>
          <span class="prof-dirs">${p.dirs.map((d, i) => `<button class="ign-chip" data-dir="${i}" title="Klasörü çıkar">${esc(d)} ${icon('x')}</button>`).join('') || 'Henüz klasör yok'}</span>
        </div>
        <div class="prof-acts"><button class="btn sm" data-a="dir"${p.dirs.length >= 20 ? ' disabled' : ''}>${icon('folder')}Klasör ekle</button><button class="btn sm ghost" data-a="del" title="Profili sil (oturumlara dokunmaz)">${icon('trash')}Sil</button></div>
      </div>`,
    )
    .join('');
  const row = keep && [...$('profileList').querySelectorAll('.prof-row')].find((r) => r.dataset.id === keep.id);
  const input = row && row.querySelector('.prof-name');
  if (input) {
    input.value = keep.value;
    input.focus();
    input.setSelectionRange(keep.a, keep.b);
  }
}
function newProfileId(name, list) {
  const base = name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'profil';
  const taken = new Set([...list.map((p) => p.id), PROF.TUMU, PROF.GENEL]);
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}
function saveProfiles(list, extra = {}) {
  return saveSettings({ profiles: list, ...extra });
}
$('profileAdd').onclick = () => {
  const list = settings.profiles || [];
  const name = `Profil ${list.length + 1}`;
  saveProfiles([...list, { id: newProfileId(name, list), name, color: PROF_COLORS[list.length % PROF_COLORS.length], dirs: [] }]);
};
$('profileList').addEventListener('click', async (e) => {
  const row = e.target.closest('.prof-row');
  if (!row) return;
  const list = (settings.profiles || []).map((p) => ({ ...p, dirs: [...p.dirs] }));
  const p = list.find((x) => x.id === row.dataset.id);
  if (!p) return;
  const chip = e.target.closest('[data-dir]');
  if (chip) {
    p.dirs.splice(Number(chip.dataset.dir), 1);
    return saveProfiles(list);
  }
  const a = e.target.closest('[data-a]')?.dataset.a;
  if (a === 'del') return saveProfiles(list.filter((x) => x !== p), settings.profile === p.id ? { profile: PROF.TUMU } : {});
  if (a === 'dir') {
    const dir = await api.pickFolder('profile');
    if (!dir || p.dirs.includes(dir)) return;
    p.dirs.push(dir);
    saveProfiles(list);
  }
});
$('profileList').addEventListener('change', (e) => {
  const row = e.target.closest('.prof-row');
  const list = (settings.profiles || []).map((p) => ({ ...p }));
  const p = row && list.find((x) => x.id === row.dataset.id);
  if (!p) return;
  if (e.target.classList.contains('prof-name')) {
    const v = e.target.value.trim().slice(0, 40);
    if (!v) return renderProfiles();
    p.name = v;
  } else if (e.target.classList.contains('prof-color')) p.color = e.target.value.toLowerCase();
  else return;
  saveProfiles(list);
});
// the active profile's folders; none for Tümü and Genel
function profileDirs() {
  const p = (settings.profiles || []).find((x) => x.id === settings.profile);
  return p ? [...p.dirs] : [];
}
function profileDir() {
  return profileDirs()[0] || '';
}

// ---------- selection ----------
function select(id) {
  if (!id && selected && $('mapCard').getClientRects().length) markRead(selected); // let go of: its bar must not open again by itself
  selected = id;
  readElsewhere();
  renderMapCard();
  window.dispatchEvent(new CustomEvent('dash:select', { detail: id }));
}

// ---------- settings ----------
function applySettings() {
  $('nWaiting').checked = settings.notifyWaiting;
  $('nDone').checked = settings.notifyDone;
  $('trayKeep').checked = settings.trayKeep !== false;
  $('restoreOwn').checked = settings.restoreOwn !== false;
  $('restoreShells').checked = settings.restoreShells !== false;
  $('xpOn').checked = settings.xp !== false;
  $('nXp').checked = settings.notifyXp !== false;
  $('rankColors').checked = settings.rankColors !== false;
  $('oddEvents').checked = settings.oddEvents !== false;
  document.body.classList.toggle('no-xp', settings.xp === false);
  if (settings.xp === false && tab === 'xp') setTab('map');
  renderKeys();
  for (const b of document.querySelectorAll('#quality button')) b.classList.toggle('active', b.dataset.q === settings.quality);
  document.body.classList.toggle('low', settings.quality === 'low');
  if (settings.theme !== window.themes.current().id) window.themes.apply(settings.theme);
  try {
    localStorage.setItem('theme', settings.theme);
  } catch {}
  renderThemes();
  $('hogAlertSw').checked = settings.hogAlert;
  $('nLimits').checked = settings.notifyLimits !== false;
  for (const seg of document.querySelectorAll('.seg[data-setting]'))
    for (const b of seg.querySelectorAll('button')) b.classList.toggle('active', Number(b.dataset.v) === settings[seg.dataset.setting]);
  renderSteppers();
  const ign = settings.hogIgnore || [];
  $('hogIgnoreList').innerHTML = ign.length
    ? ign.map((n) => `<button class="ign-chip" data-n="${esc(n)}" title="Tekrar uyar">${esc(n)} ${icon('x')}</button>`).join('')
    : 'Yok';
  renderProfilePick();
  renderProfiles();
  refilter();
  window.dispatchEvent(new CustomEvent('dash:settings', { detail: settings }));
}
async function saveSettings(patch) {
  settings = await api.setSettings(patch);
  if (termPending !== null) settings = { ...settings, termFont: termPending }; // a terminal font not saved yet stays
  applySettings();
}
$('nWaiting').onchange = () => saveSettings({ notifyWaiting: $('nWaiting').checked });
$('nDone').onchange = () => saveSettings({ notifyDone: $('nDone').checked });
$('hogAlertSw').onchange = () => saveSettings({ hogAlert: $('hogAlertSw').checked });
for (const seg of document.querySelectorAll('.seg[data-setting]'))
  seg.addEventListener('click', (e) => {
    const v = e.target.closest('button')?.dataset.v;
    if (v) saveSettings({ [seg.dataset.setting]: Number(v) });
  });
$('hogIgnoreList').addEventListener('click', (e) => {
  const n = e.target.closest('.ign-chip')?.dataset.n;
  if (n) saveSettings({ hogIgnore: (settings.hogIgnore || []).filter((x) => x !== n) });
});
window.addEventListener('dash:settings-reload', async () => {
  settings = { ...settings, ...(await api.getSettings()) };
  applySettings();
});
api.onSettingsChanged(() => window.dispatchEvent(new Event('dash:settings-reload'))); // changed from the tray menu
// ---------- text size (fontsize.js) ----------
const FS = window.fontSize;
const uiScale = () => settings.uiScale || FS.UI_DEFAULT;
const termFont = () => settings.termFont || FS.TERM_DEFAULT;
function renderSteppers() {
  const vals = {
    uiScale: [uiScale(), '%' + uiScale(), uiScale() <= FS.UI_SCALES[0], uiScale() >= FS.UI_SCALES.at(-1)],
    termFont: [termFont(), termFont() + ' px', termFont() <= FS.TERM_MIN, termFont() >= FS.TERM_MAX],
  };
  for (const st of document.querySelectorAll('.stepper[data-step]')) {
    const [, label, atMin, atMax] = vals[st.dataset.step];
    st.querySelector('output').textContent = label;
    st.querySelector('[data-d="-1"]').disabled = atMin;
    st.querySelector('[data-d="1"]').disabled = atMax;
  }
}
// dir: +1 bigger, -1 smaller, 0 back to the default
function zoomUi(dir) {
  const v = dir === 0 ? FS.UI_DEFAULT : FS.stepUi(uiScale(), dir);
  if (v !== uiScale() || dir === 0) saveSettings({ uiScale: v });
  toast('Yazı boyutu %' + v);
}
// The terminal font changes on screen at once (a wheel gives many steps quickly); the save waits for a pause.
let termSave = null;
let termPending = null; // the terminal font on screen that isn't saved yet
function zoomTerm(dir) {
  const v = dir === 0 ? FS.TERM_DEFAULT : FS.stepTerm(termFont(), dir);
  if (v === termFont()) return;
  termPending = v;
  settings = { ...settings, termFont: v };
  applySettings();
  clearTimeout(termSave);
  termSave = setTimeout(() => {
    termPending = null;
    saveSettings({ termFont: v });
  }, 400);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.stepper[data-step] button');
  if (!b) return;
  const d = Number(b.dataset.d);
  b.closest('.stepper').dataset.step === 'uiScale' ? zoomUi(d) : zoomTerm(d);
});
// Ctrl + wheel over a terminal: its font (every terminal's), not a scroll
document.addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey || !e.deltaY || !e.target.closest('.term, #dockTerms')) return;
    e.preventDefault();
    e.stopPropagation();
    zoomTerm(e.deltaY < 0 ? 1 : -1);
  },
  { capture: true, passive: false },
);

$('restoreOwn').onchange = () => saveSettings({ restoreOwn: $('restoreOwn').checked });
$('restoreShells').onchange = () => saveSettings({ restoreShells: $('restoreShells').checked });
$('xpOn').onchange = () => saveSettings({ xp: $('xpOn').checked });
$('nXp').onchange = () => saveSettings({ notifyXp: $('nXp').checked });
$('rankColors').onchange = () => saveSettings({ rankColors: $('rankColors').checked });
$('oddEvents').onchange = () => saveSettings({ oddEvents: $('oddEvents').checked });

// ---------- keyboard shortcuts ----------
const KEY_DEFAULTS = { dock: 'Ctrl+Q', newSession: 'Ctrl+Shift+N' };
const KEY_ACTIONS = {
  dock: () => window.toggleDock && window.toggleDock(),
  newSession: () => window.openNewSession && window.openNewSession(),
};
const keyOf = (name) => (settings.keys && settings.keys[name]) || KEY_DEFAULTS[name];
// "Ctrl+Shift+N" for a key event; null for a bare modifier press
function comboOf(e) {
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'].includes(e.key)) return null;
  let k = e.code.startsWith('Key') ? e.code.slice(3) : e.code.startsWith('Digit') ? e.code.slice(5) : e.code === 'Backquote' ? '`' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (k === ' ') k = 'Space';
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta', k].filter(Boolean).join('+');
}
let capturing = null; // the action whose key is being picked
function renderKeys() {
  for (const b of document.querySelectorAll('.key-btn')) {
    const n = b.dataset.key;
    b.classList.toggle('capturing', capturing === n);
    b.textContent = capturing === n ? 'Tuşlara bas…' : keyOf(n);
  }
}
document.addEventListener(
  'keydown',
  (e) => {
    if (capturing) {
      e.preventDefault();
      e.stopPropagation();
      const n = capturing;
      if (e.key === 'Escape') capturing = null;
      else {
        const c = comboOf(e);
        if (!c) return;
        if (!/^(Ctrl|Alt|Meta)\+/.test(c) && !/^F\d+$/.test(c)) return toast('Ctrl, Alt ya da Meta ile birlikte bir tuş seç (ya da F1–F12)');
        const other = Object.keys(KEY_DEFAULTS).find((x) => x !== n && keyOf(x) === c);
        if (other) return toast('Bu kısayol başka bir işlemde kullanılıyor');
        capturing = null;
        saveSettings({ keys: { ...KEY_DEFAULTS, ...(settings.keys || {}), [n]: c } });
      }
      return renderKeys();
    }
    const c = comboOf(e);
    if (!c) return;
    const n = Object.keys(KEY_ACTIONS).find((x) => keyOf(x) === c);
    if (!n) {
      const z = FS.zoomKey(e); // Ctrl + / Ctrl - / Ctrl 0: the whole window's text size
      if (z === null) return;
      e.preventDefault();
      e.stopPropagation();
      return zoomUi(z);
    }
    e.preventDefault();
    e.stopPropagation(); // a terminal would otherwise take the key
    KEY_ACTIONS[n]();
  },
  true,
);
document.addEventListener('click', (e) => {
  const b = e.target.closest('.key-btn');
  const reset = e.target.closest('[data-key-reset]');
  if (b) capturing = capturing === b.dataset.key ? null : b.dataset.key;
  else if (reset) saveSettings({ keys: { ...KEY_DEFAULTS, ...(settings.keys || {}), [reset.dataset.keyReset]: KEY_DEFAULTS[reset.dataset.keyReset] } });
  else if (capturing) capturing = null;
  else return;
  renderKeys();
});
$('trayKeep').onchange = () => saveSettings({ trayKeep: $('trayKeep').checked });
$('quality').addEventListener('click', (e) => {
  const q = e.target.closest('button')?.dataset.q;
  if (q) saveSettings({ quality: q });
});

function renderThemes() {
  $('themeGrid').innerHTML = window.themes.list
    .map((t) => {
      const sw = [t.accent, t.accent2, t.busy, t.waiting, t.idle, t.term.green].map((c) => `<i style="background:${c}"></i>`).join('');
      return `<button class="theme-card${t.id === settings.theme ? ' active' : ''}" data-theme="${t.id}" style="--tb:${t.bg};--ts:${t.surface};--tt:${t.text};--ta:${t.accent}">
        <span class="tc-preview"><span class="tc-bar"></span><span class="tc-line"></span><span class="tc-line short"></span><span class="tc-sun"></span></span>
        <span class="tc-name">${esc(t.name)}</span>
        <span class="tc-sw">${sw}</span>
      </button>`;
    })
    .join('');
}
$('themeGrid').addEventListener('click', (e) => {
  const id = e.target.closest('.theme-card')?.dataset.theme;
  if (id && id !== settings.theme) {
    window.themes.apply(id); // instantly, before the save round-trip
    saveSettings({ theme: id });
  }
});

// ---------- shared with orbit3d.js and console.js ----------
window.dash = {
  get COLORS() {
    return statusColors();
  },
  LABELS,
  statusClass,
  esc,
  modelPicker,
  pickerOpen,
  fmtTok,
  fmtCost,
  ctxLimit,
  ago,
  toast,
  snap: () => snap,
  fullSnap: () => full,
  reveal,
  showProfileOf,
  profileDir,
  profileDirs,
  hogs: () => snap.hogs || [],
  selected: () => selected,
  select,
  isUnread,
  closeBar,
  tab: () => tab,
  termShown,
  setTab,
  settings: () => settings,
};

// ---------- wiring ----------
api.onSnapshot((s) => {
  full = s;
  gotSnap = true;
  renderToday();
  renderLimits();
  $('claudeDir').textContent = s.claudeDir || '—';
  refilter();
});
api.onSelect((id) => {
  reveal(id);
  select(id, true);
  const s = snap.sessions.find((x) => x.id === id);
  setTab(s && s.control ? 'terminal' : 'map');
});

(async () => {
  settings = { ...settings, ...(await api.getSettings()) };
  applySettings();
})();

let startTab = 'map';
try {
  startTab = localStorage.getItem('tab') || 'map';
} catch {}
if (!TITLES[startTab]) startTab = 'map'; // e.g. the Oturumlar tab, which is gone
setTab(startTab);
try {
  splitFrac = Math.min(0.8, Math.max(0.2, Number(localStorage.getItem('splitFrac')) || 0.45));
  if (localStorage.getItem('split') === '1') setSplit(true);
} catch {}
