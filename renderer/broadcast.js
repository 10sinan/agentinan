'use strict';
// "Toplu komut": one command to several sessions at once (e.g. "bu proje ne işe yarıyor?" to every project).
// Each chosen session gets it the way its planet card would send it: an idle one right away, a sleeping one is woken
// with it, and one that is working gets it in its queue, sent when Claude finishes the current job.
(() => {
  const api = window.agentinan;
  const D = window.dash;
  const $ = (id) => document.getElementById(id);
  const esc = D.esc;

  const modal = $('bcModal');
  const text = $('bcText');
  const list = $('bcList');
  const go = $('bcGo');
  let picked = new Set();
  let known = new Set(); // sessions already shown, so a new one is picked by default but an unticked one stays unticked

  const targets = () => D.snap().sessions.filter((s) => s.control);
  const working = (s) => (s.status === 'busy' || s.status === 'waiting') && !s.dormant;
  const statusOf = (s) => (s.dormant ? D.LABELS.sleeping : D.LABELS[s.status] || s.status);

  function render() {
    const ts = targets();
    for (const s of ts) if (!known.has(s.id)) known.add(s.id), picked.add(s.id);
    for (const id of picked) if (!ts.some((s) => s.id === id)) picked.delete(id);
    list.innerHTML = ts.length
      ? ts
          .map(
            (s) => `<label class="bc-row"><input type="checkbox" data-id="${esc(s.id)}"${picked.has(s.id) ? ' checked' : ''} />
              <span class="bc-name">${esc(s.name)}</span><span class="bc-proj">${esc(s.project || '')}</span>
              <span class="bc-st st-${s.dormant ? 'sleeping' : esc(s.status)}">${esc(statusOf(s))}${working(s) ? ' · bitince' : ''}</span></label>`,
          )
          .join('')
      : `<div class="bc-empty">Komut verilebilecek oturum yok. Yeni oturum aç ya da VS Code'daki bir oturumu Agentinan'a al.</div>`;
    const ro = D.snap().sessions.length - ts.length;
    $('bcNote').textContent = ro ? `Agentinan dışında açılan ${ro} oturum listede yok: onlara komut gönderilemez.` : '';
    update();
  }
  function update() {
    const n = targets().filter((s) => picked.has(s.id)).length;
    go.disabled = !n || !text.value.trim();
    go.textContent = n ? `${n} oturuma gönder` : 'Gönder';
    $('bcAll').textContent = n === targets().length ? 'Hiçbiri' : 'Tümü';
  }

  function open() {
    render();
    $('bcErr').textContent = '';
    modal.hidden = false;
    text.focus();
  }
  const close = () => (modal.hidden = true);

  async function send() {
    const cmd = text.value.trim();
    const chosen = targets().filter((s) => picked.has(s.id));
    if (!cmd || !chosen.length) return;
    go.disabled = true;
    let now = 0;
    let later = 0;
    const failed = [];
    for (const s of chosen) {
      if (s.dormant) {
        api.sendLine(s.control, cmd);
        now++;
        continue;
      }
      const r = await api.queueAdd(s.id, cmd);
      if (r && r.error) failed.push(`${s.name}: ${r.error}`);
      else if (r.data.sent) now++;
      else later++;
    }
    if (failed.length) {
      $('bcErr').textContent = 'Gönderilemedi · ' + failed.join(' · ');
      update();
      return;
    }
    close();
    text.value = '';
    D.toast([now && `${now} oturuma gönderildi`, later && `${later} oturumda sırada, Claude bitirince gidecek`].filter(Boolean).join(' · '));
  }

  $('bcBtn').addEventListener('click', open);
  $('bcCancel').addEventListener('click', close);
  modal.addEventListener('click', (e) => e.target === modal && close());
  document.addEventListener('keydown', (e) => e.key === 'Escape' && !modal.hidden && close());
  text.addEventListener('input', update);
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      send();
    }
  });
  list.addEventListener('change', (e) => {
    const id = e.target.dataset.id;
    if (!id) return;
    if (e.target.checked) picked.add(id);
    else picked.delete(id);
    update();
  });
  $('bcAll').addEventListener('click', () => {
    const all = targets().every((s) => picked.has(s.id));
    picked = all ? new Set() : new Set(targets().map((s) => s.id));
    render();
  });
  $('bcForm').addEventListener('submit', (e) => {
    e.preventDefault();
    send();
  });
  // statuses change while the window is open (a session finishes, a new one starts)
  window.addEventListener('dash:snapshot', () => {
    if (!modal.hidden) render();
  });
})();
