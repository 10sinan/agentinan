'use strict';
// The Sohbet tab: every session you can type into, side by side, as a chat. Each card shows your latest prompts and
// Claude's answers and has its own reply box; the box at the bottom writes to all the chosen sessions at once.
// A session gets a message the way its planet card sends it: an idle one right away, a sleeping one is woken with it,
// a working one gets it in its queue (sent when Claude finishes). Sessions opened outside Agentinan can't be typed
// into, so they are left out. Threads come from the transcripts (src/collector.js chat()), asked for only when the
// snapshot says a conversation changed.
(() => {
  const api = window.agentinan;
  const D = window.dash;
  const $ = (id) => document.getElementById(id);
  const esc = D.esc;
  const icon = (n) => window.icon(n);

  const TURNS = 4; // prompt and reply pairs shown per card
  const grid = $('chGrid');
  const people = $('chPeople');
  const allText = $('chAllText');
  const allGo = $('chAllGo');
  const cards = new Map(); // session id → { el, rev, sig }

  // who is in the chat: everyone you can type into, minus the ones you took out (kept, so new sessions join)
  let out = new Set();
  try {
    out = new Set(JSON.parse(localStorage.getItem('chat.out') || '[]'));
  } catch {}
  const saveOut = () => {
    try {
      localStorage.setItem('chat.out', JSON.stringify([...out]));
    } catch {}
  };
  const targets = () => D.snap().sessions.filter((s) => s.control);
  const chosen = () => targets().filter((s) => !out.has(s.id));
  const working = (s) => (s.status === 'busy' || s.status === 'waiting') && !s.dormant;
  const statusWord = (s) => (s.dormant ? D.LABELS.sleeping : D.LABELS[s.status] || s.status);
  const statusKey = (s) => (s.dormant ? 'sleeping' : s.status);

  // a reply is markdown; shown as text with **bold** and `code`, line breaks kept
  function md(text) {
    return esc(text)
      .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
      .replace(/`([^`\n]+)`/g, '<code>$1</code>');
  }
  function hm(ts) {
    return ts ? new Date(ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '';
  }
  function since(ts) {
    const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    return s < 60 ? `${s} sn` : s < 3600 ? `${Math.floor(s / 60)} dk` : `${Math.floor(s / 3600)} sa`;
  }

  // ---------- the participants row ----------
  function renderPeople() {
    const ts = targets();
    const ro = D.snap().sessions.length - ts.length;
    people.innerHTML =
      ts
        .map(
          (s) =>
            `<button class="ch-person${out.has(s.id) ? '' : ' on'}" data-id="${esc(s.id)}" title="${out.has(s.id) ? 'Sohbete al' : 'Sohbetten çıkar'}"><i class="sdot ${esc(statusKey(s))}"></i>${esc(s.name)}</button>`,
        )
        .join('') + (ro ? `<span class="ch-ro" title="Agentinan dışında açılan oturumlara komut gönderilemez">+${ro} sadece izleme</span>` : '');
  }

  // ---------- one card per chosen session ----------
  function cardSkeleton(s) {
    const el = document.createElement('div');
    el.className = 'ch-card';
    el.dataset.id = s.id;
    el.innerHTML = `
      <div class="ch-head"><i class="sdot"></i><b class="ch-name"></b><span class="ch-proj"></span><span class="ch-st"></span>
        <button class="btn sm ghost icon-only" data-act="term" title="Terminalde aç">${icon('terminal')}</button></div>
      <div class="ch-thread"></div>
      <div class="ch-wait" hidden><span></span><button class="btn sm" data-act="term">${icon('terminal')}Terminalde cevapla</button></div>
      <form class="ch-reply"><input maxlength="4000" autocomplete="off" /><button class="btn sm primary icon-only" title="Gönder (Enter)">${icon('send')}</button></form>
      <div class="ch-queue" hidden></div>`;
    return el;
  }

  function renderHead(c, s) {
    const el = c.el;
    el.classList.toggle('busy', working(s));
    el.querySelector('.sdot').className = `sdot ${statusKey(s)}`;
    el.querySelector('.ch-name').textContent = s.name;
    el.querySelector('.ch-proj').textContent = s.project || '';
    const busyFor = s.status === 'busy' && !s.dormant && s.lastPromptAt ? ` · ${since(s.lastPromptAt)}` : '';
    el.querySelector('.ch-st').textContent = statusWord(s) + busyFor;
    el.querySelector('.ch-st').className = `ch-st st-${statusKey(s)}`;
    const wait = el.querySelector('.ch-wait');
    wait.hidden = !(s.status === 'waiting' && !s.dormant);
    if (!wait.hidden) wait.querySelector('span').textContent = s.waitingFor ? `Seni bekliyor: ${s.waitingFor}` : 'Seni bekliyor';
    const input = el.querySelector('.ch-reply input');
    input.placeholder = s.dormant ? 'Uyandırıp yaz…' : working(s) ? 'Bitince gönderilecek mesaj…' : `${s.name} oturumuna yaz…`;
    const q = (D.snap().queue && D.snap().queue[s.id]) || [];
    const qe = el.querySelector('.ch-queue');
    qe.hidden = !q.length;
    if (q.length) qe.innerHTML = `${icon('history')}Sırada ${q.length}: <span>${esc(q[0])}</span>`;
  }

  function renderThread(c, s, data) {
    const box = c.el.querySelector('.ch-thread');
    const turns = (data && data.turns) || [];
    const sig = JSON.stringify([turns.map((t) => [t.at, t.claudeAt, t.claude.length]), working(s)]);
    if (sig === c.sig) return;
    c.sig = sig;
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    const last = turns[turns.length - 1];
    box.innerHTML = turns.length
      ? turns
          .map(
            (t) =>
              (t.you ? `<div class="ch-msg you"><div>${esc(t.you)}</div><time>${hm(t.at)}</time></div>` : '') +
              (t.claude ? `<div class="ch-msg claude"><div>${md(t.claude)}</div><time>${hm(t.claudeAt)}</time></div>` : ''),
          )
          .join('') + (working(s) && last && (!last.claude || last.claudeAt < last.at) ? `<div class="ch-typing">Claude çalışıyor<i></i><i></i><i></i></div>` : '')
      : `<div class="ch-none">Bu oturumda henüz mesaj yok.</div>`;
    if (atBottom || !c.seen) box.scrollTop = box.scrollHeight;
    c.seen = true;
  }

  async function loadThread(c, s) {
    c.loading = true;
    const r = await api.chat(s.id, TURNS);
    c.loading = false;
    if (!r || r.error) {
      c.rev = s.chatRev;
      c.el.querySelector('.ch-thread').innerHTML = `<div class="ch-none">Sohbet okunamadı${r && r.error ? `: ${esc(r.error)}` : ''}</div>`;
      return;
    }
    c.rev = s.chatRev;
    c.data = r.data;
    renderThread(c, s, r.data);
  }

  function render() {
    if (D.tab() !== 'chat') return;
    renderPeople();
    const list = chosen();
    $('chEmpty').hidden = targets().length > 0;
    $('chAll').hidden = !targets().length;
    for (const [id, c] of cards) {
      if (!list.some((s) => s.id === id)) {
        c.el.remove();
        cards.delete(id);
      }
    }
    list.forEach((s, i) => {
      let c = cards.get(s.id);
      if (!c) {
        c = { el: cardSkeleton(s), rev: -1, sig: '' };
        cards.set(s.id, c);
      }
      if (grid.children[i] !== c.el) grid.insertBefore(c.el, grid.children[i] || null);
      renderHead(c, s);
      if (c.rev !== s.chatRev && !c.loading) loadThread(c, s);
      else if (c.data) renderThread(c, s, c.data); // the "çalışıyor" line follows the status
    });
    grid.dataset.n = String(Math.min(list.length, 6));
    $('chNone').hidden = !!list.length || !targets().length;
    updateAll();
  }

  // ---------- sending ----------
  async function sendTo(s, text) {
    if (s.dormant) {
      api.sendLine(s.control, text);
      return 'now';
    }
    const r = await api.queueAdd(s.id, text);
    if (r && r.error) throw new Error(`${s.name}: ${r.error}`);
    return r.data.sent ? 'now' : 'later';
  }

  function updateAll() {
    const n = chosen().length;
    allGo.disabled = !n || !allText.value.trim();
    allGo.innerHTML = `${icon('send')}${n > 1 ? `${n} oturuma gönder` : 'Gönder'}`;
    allText.placeholder = n ? `Seçili ${n} oturumun hepsine yaz… (Ctrl+Enter)` : 'Önce yukarıdan oturum seç';
  }

  async function sendAll() {
    const text = allText.value.trim();
    const list = chosen();
    if (!text || !list.length) return;
    allGo.disabled = true;
    let now = 0;
    let later = 0;
    const failed = [];
    for (const s of list) {
      try {
        if ((await sendTo(s, text)) === 'now') now++;
        else later++;
      } catch (e) {
        failed.push(e.message);
      }
    }
    if (failed.length) D.toast('Gönderilemedi · ' + failed.join(' · '));
    else allText.value = '';
    if (now || later) D.toast([now && `${now} oturuma gönderildi`, later && `${later} oturumda sırada, Claude bitirince gidecek`].filter(Boolean).join(' · '));
    updateAll();
  }

  // ---------- wiring ----------
  people.addEventListener('click', (e) => {
    const b = e.target.closest('.ch-person');
    if (!b) return;
    const id = b.dataset.id;
    if (out.has(id)) out.delete(id);
    else out.add(id);
    saveOut();
    render();
  });
  $('chPeopleAll').addEventListener('click', () => {
    const all = targets().every((s) => !out.has(s.id));
    out = all ? new Set(targets().map((s) => s.id)) : new Set();
    saveOut();
    render();
  });
  grid.addEventListener('submit', async (e) => {
    e.preventDefault();
    const card = e.target.closest('.ch-card');
    const input = e.target.querySelector('input');
    const s = D.snap().sessions.find((x) => x.id === card?.dataset.id);
    const text = input && input.value.trim();
    if (!s || !text) return;
    try {
      const how = await sendTo(s, text);
      input.value = '';
      if (how === 'later') D.toast(`${s.name}: sıraya eklendi, Claude bitirince gidecek`);
    } catch (err) {
      D.toast('Gönderilemedi · ' + err.message);
    }
  });
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act="term"]');
    if (!b) return;
    D.select(b.closest('.ch-card').dataset.id);
    D.setTab('terminal');
  });
  $('chAll').addEventListener('submit', (e) => {
    e.preventDefault();
    sendAll();
  });
  allText.addEventListener('input', updateAll);
  allText.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      sendAll();
    }
  });
  window.addEventListener('dash:snapshot', render);
  window.addEventListener('dash:tab', (e) => {
    if (e.detail !== 'chat') return;
    render();
    if (!document.activeElement || document.activeElement === document.body) allText.focus();
  });
  setInterval(() => {
    if (D.tab() !== 'chat') return;
    for (const s of chosen()) {
      const c = cards.get(s.id);
      if (c) renderHead(c, s); // the "çalışıyor · 42 sn" clock
    }
  }, 1000);
})();
