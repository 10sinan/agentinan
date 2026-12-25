'use strict';
// The left half of the Sohbet tab: the Ana agent (src/mainagent.js). On top, live and without any tokens, the sessions
// at work now or active in the last minute (of every profile); under it the talk with the agent and the tasks it
// suggests, which go to a session only from here, with the Gönder button.
(() => {
  const api = window.agentinan.mainAgent;
  const D = window.dash;
  const $ = (id) => document.getElementById(id);
  const esc = D.esc;
  const icon = (n) => window.icon(n);

  const thread = $('maThread');
  const input = $('maText');
  let state = { enabled: false, running: false, cost: 0, messages: [] };
  let sig = '';
  let nowHtml = '';
  const editing = new Map(); // "message:task" → the text being edited

  const hm = (ts) => new Date(ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

  // ---------- Şu an ----------
  function doing(s) {
    if (s.status === 'waiting') return s.waitingFor ? `seni bekliyor: ${s.waitingFor}` : 'seni bekliyor';
    if (s.status !== 'busy') return s.status === 'shell' ? 'bitirdi, arka planda komutu sürüyor' : 'bitirdi';
    const t = s.recentTools[s.recentTools.length - 1];
    return t && t.ts >= (s.lastPromptAt || 0) ? `${t.name} ${t.brief || ''}` : 'çalışıyor';
  }
  function renderNow() {
    const snap = D.fullSnap();
    const recent = new Set(snap.recent || []);
    const rank = (s) => (s.status === 'waiting' ? 0 : s.status === 'busy' ? 1 : 2);
    const list = snap.sessions.filter((s) => recent.has(s.id)).sort((a, b) => rank(a) - rank(b));
    const html = list.length
      ? list
          .map((s) => {
            const since = s.status === 'busy' ? s.lastPromptAt : s.status === 'waiting' ? s.statusSince : s.lastActivity;
            return `<div class="ma-row"><i class="sdot ${esc(D.statusClass(s.status))}"></i><b>${esc(s.name)}</b><span title="${esc(doing(s))}">${esc(doing(s))}</span><time>${esc(D.ago(since))}</time></div>`;
          })
          .join('')
      : '<div class="ma-row ma-quiet">Son 1 dakikada çalışan oturum yok.</div>';
    if (html !== nowHtml) $('maNow').innerHTML = nowHtml = html;
  }

  // ---------- the talk ----------
  const DONE = { sent: 'Gönderildi', queued: 'Sırada: oturum işini bitirince gidecek', dropped: 'Vazgeçildi' };
  function taskCard(m, t) {
    const key = `${m.id}:${t.id}`;
    const open = t.state === 'open';
    const edit = open && editing.has(key);
    return `<div class="ma-task${open ? '' : ' done'}" data-key="${key}">
      <span class="ma-task-to">Görev → ${esc(t.name)}${open ? '' : ` · ${DONE[t.state] || ''}`}</span>
      ${edit ? `<textarea rows="3" maxlength="4000">${esc(editing.get(key))}</textarea>` : `<p>${esc(t.text)}</p>`}
      ${open ? `<div class="ma-task-act"><button class="btn sm primary" data-act="send">${icon('send')}Gönder</button>${edit ? '' : '<button class="btn sm" data-act="edit">Düzenle</button>'}<button class="btn sm ghost" data-act="drop">Vazgeç</button></div>` : ''}
    </div>`;
  }
  function message(m) {
    const cls = m.role === 'you' ? 'you' : m.role === 'error' ? 'claude error' : 'claude';
    const text = m.role === 'agent' ? window.chatText.md(m.text) : esc(m.text);
    return `<div class="ch-msg ${cls}"><div>${text}</div><time>${hm(m.at)}</time></div>` + m.tasks.map((t) => taskCard(m, t)).join('');
  }
  function render() {
    $('maOff').hidden = state.enabled;
    thread.hidden = $('maForm').hidden = $('maStop').hidden = !state.enabled;
    $('maCost').textContent = state.cost ? `≈ ${D.fmtCost(state.cost)}` : '';
    const now = JSON.stringify([state.messages, state.running, [...editing.keys()]]);
    if (now === sig) return;
    sig = now;
    // a task being edited keeps the focus and the cursor when something new is drawn
    const area = thread.contains(document.activeElement) && document.activeElement.matches('textarea') ? document.activeElement : null;
    const cursor = area && [area.closest('.ma-task').dataset.key, area.selectionStart, area.selectionEnd];
    const atBottom = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 40;
    thread.innerHTML =
      state.messages.map(message).join('') + (state.running ? '<div class="ch-typing">Ana agent yazıyor<i></i><i></i><i></i></div>' : '') ||
      '<div class="ch-none">Bir oturum işini bitirince burada özetlenir.</div>';
    const again = cursor && thread.querySelector(`[data-key="${cursor[0]}"] textarea`);
    if (again) {
      again.focus({ preventScroll: true });
      again.setSelectionRange(cursor[1], cursor[2]);
    }
    if (atBottom) thread.scrollTop = thread.scrollHeight;
  }

  // ---------- wiring ----------
  const failed = (r) => {
    if (r && r.error) D.toast(r.error);
    return !!(r && r.error);
  };
  $('maStart').addEventListener('click', async () => failed(await api.start()));
  $('maStop').addEventListener('click', async () => failed(await api.stop()));
  $('maForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    if (failed(await api.ask(text)) && !input.value) input.value = text;
    thread.scrollTop = thread.scrollHeight;
  });
  thread.addEventListener('input', (e) => {
    const card = e.target.closest('.ma-task');
    if (card) editing.set(card.dataset.key, e.target.value);
  });
  thread.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    const card = e.target.closest('.ma-task');
    const key = card.dataset.key;
    const [mid, tid] = key.split(':').map(Number);
    const task = state.messages.find((m) => m.id === mid)?.tasks.find((t) => t.id === tid);
    if (!task) return;
    if (act === 'edit') {
      editing.set(key, task.text);
      render();
      thread.querySelector(`[data-key="${key}"] textarea`)?.focus();
      return;
    }
    if (failed(await api.task(mid, tid, act === 'drop' ? null : (editing.get(key) ?? task.text)))) return;
    editing.delete(key);
    render();
  });
  api.onChange((s) => {
    state = s;
    render();
  });
  const visible = () => D.tab() === 'chat';
  window.addEventListener('dash:snapshot', () => visible() && renderNow());
  window.addEventListener('dash:tab', () => {
    if (!visible()) return;
    renderNow();
    thread.scrollTop = thread.scrollHeight;
  });
  setInterval(() => visible() && renderNow(), 1000); // the clocks
  api.get().then((s) => {
    state = s;
    render();
  });
})();
