'use strict';
// The Terminal tab: a list of the sessions Agentinan can drive (s.control set), the chosen one's terminal
// (xterm.js), typed into directly; plus the "new session" dialog.
(() => {
  const api = window.agentinan;
  const D = window.dash;
  const $ = (id) => document.getElementById(id);
  const termHost = document.querySelector('.term');

  const terms = new Map(); // control key → { term, fit, el, ready, dead }
  let current = null;
  let pendingKey = null; // a session we just started that isn't in the snapshot yet


  // retry: the user chose this session (select / tab), so a closed attach may be opened again;
  // snapshot updates never re-attach, or a stopping session would get a new `claude attach` every poll
  function ensure(key, retry) {
    let t = terms.get(key);
    if (t && !t.dead) return t;
    if (t && (!retry || Date.now() - t.deadAt < 10_000)) return t;
    if (t) {
      t.term.dispose();
      t.el.remove();
    }
    const el = document.createElement('div');
    el.className = 'term-inst';
    termHost.appendChild(el);
    const term = new Terminal({
      fontFamily: "'JetBrains Mono', 'Fira Code', 'DejaVu Sans Mono', monospace",
      fontSize: D.settings().termFont || window.fontSize.TERM_DEFAULT,
      lineHeight: 1.15,
      cursorBlink: true,
      scrollback: 5000,
      allowTransparency: true,
      theme: window.themes.xterm(),
    });
    const fit = new FitAddon.FitAddon();
    term.loadAddon(fit);
    term.open(el);
    term.onData((d) => api.input(key, d));
    t = { term, fit, el, ready: false, dead: false };
    terms.set(key, t);
    api.attach(key).then((r) => {
      if (!r || r.error) {
        term.write(`\r\n\x1b[31mBağlanılamadı${r && r.error ? ': ' + window.plainText(r.error) : ''}\x1b[0m\r\n`); // a message, not terminal output: no escape sequences from it
        t.dead = true;
        t.deadAt = Date.now();
        return;
      }
      // The buffer already holds everything sent before this reply, so nothing that arrived meanwhile is lost.
      term.write(r.buffer);
      t.ready = true;
      fitNow();
    });
    return t;
  }

  window.addEventListener('dash:theme', () => {
    const theme = window.themes.xterm();
    for (const t of terms.values()) t.term.options.theme = theme;
  });

  // Settings → Terminal yazı boyutu, or Ctrl + wheel over a terminal
  window.addEventListener('dash:settings', (e) => {
    const size = e.detail.termFont || window.fontSize.TERM_DEFAULT;
    let changed = false;
    for (const t of terms.values())
      if (t.term.options.fontSize !== size) {
        t.term.options.fontSize = size;
        changed = true;
      }
    if (changed) requestAnimationFrame(fitNow);
  });

  api.onTermData(({ key, data }) => {
    const t = terms.get(key);
    if (t && t.ready) t.term.write(data);
  });
  api.onTermExit(({ key }) => {
    const t = terms.get(key);
    if (!t) return;
    t.dead = true;
    t.deadAt = Date.now();
    t.term.write('\r\n\x1b[90m— bağlantı kapandı —\x1b[0m\r\n');
  });

  function fitNow() {
    const t = current && terms.get(current);
    if (!t || !D.termShown()) return;
    try {
      t.fit.fit();
    } catch {}
    api.resize(current, t.term.cols, t.term.rows);
  }
  new ResizeObserver(() => requestAnimationFrame(fitNow)).observe(termHost);

  // The shell drawer (dock.js) floats over the bottom of the window: it never changes the size of this terminal, so
  // no resize reaches Claude's pty (an inline TUI redraws wrongly after a row change). The terminal is only moved up
  // (a transform: no layout, no resize) by what the drawer covers, so the bottom rows stay visible.
  function applyDockShift() {
    const dock = document.getElementById('dock');
    const open = document.body.classList.contains('dock-open');
    const px = window.dockShift(termHost.getBoundingClientRect().bottom, dock.getBoundingClientRect().top, open);
    termHost.style.setProperty('--dock-shift', px + 'px');
  }
  window.addEventListener('dash:dock', applyDockShift);
  window.addEventListener('resize', applyDockShift);

  const controllable = () => D.snap().sessions.filter((s) => s.control);

  // Which terminal to show: the selected session if it's controllable, else the one already shown, else the first.
  function pick() {
    const list = controllable();
    const sel = list.find((s) => s.id === D.selected());
    if (sel) return sel.control;
    if (current && (list.some((s) => s.control === current) || current === pendingKey)) return current;
    // a sleeping session is only woken when it is chosen, never as the default
    return list.find((s) => !s.dormant)?.control || pendingKey || null;
  }

  // ---------- the list: sessions grouped by project folder (termlist.js) ----------
  const TL = window.termList;
  let closed = new Set(); // roots of the folders you closed
  try {
    closed = TL.parseClosed(localStorage.getItem('term.closed'));
  } catch {}
  function setClosed(root, on) {
    closed.delete(root);
    if (on) closed.add(root);
    try {
      localStorage.setItem('term.closed', JSON.stringify([...closed]));
    } catch {}
  }

  const statusWord = (s) => D.LABELS[s.status] || s.status;
  const clashText = (c) => `${c.file} dosyasına iki oturum yazdı (diğeri: ${c.other})`;
  const warnSign = (text) => `<span class="tf-warn" title="${D.esc(text)}">${icon('warn')}</span>`;
  const chip = '<span class="tf-chip" title="Seni bekliyor">bekliyor</span>';
  const addButton = (g) =>
    g.root
      ? `<button class="tf-add" data-dir="${D.esc(g.root)}" title="Bu klasörde yeni oturum" aria-label="${D.esc(g.label)} içinde yeni oturum">${icon('plus')}</button>`
      : '';

  // One session. On its own in a project (g given) the row carries the project's name, then its own if that differs.
  function rowHtml(s, clash, g) {
    const own = g && s.name !== g.label ? `<span class="tf-own">${D.esc(s.name)}</span>` : '';
    const side = `${clash ? warnSign(clashText(clash)) : ''}${s.status === 'waiting' ? chip : ''}`;
    return `<div class="titem tf-item${s.control === current ? ' active' : ''}" data-id="${D.esc(s.id)}" title="${D.esc(`${s.name} · ${statusWord(s)}\n${s.cwd}`)}">
      <i class="sdot ${D.statusClass(s.status)}"></i><b>${D.esc(g ? g.label : s.name)}</b>${own}<span class="tf-side">${side}</span>${g ? addButton(g) : ''}
    </div>`;
  }

  function groupHtml(g, clashMap) {
    if (g.sessions.length === 1) return rowHtml(g.sessions[0], clashMap.get(g.sessions[0].id), g);
    const open = !closed.has(g.root);
    const st = TL.folderState(g, clashMap);
    // a closed folder still shows what needs you
    const side = open
      ? ''
      : `${st.clash ? warnSign('İki oturum aynı dosyaya yazdı') : ''}${st.waiting ? chip : `${st.busy ? `<i class="sdot busy" title="${D.LABELS.busy}"></i>` : ''}<span class="tf-count">${g.sessions.length}</span>`}`;
    const here = !open && g.sessions.some((s) => s.control === current);
    return `<div class="tf-group">
      <div class="tf-bar${here ? ' active' : ''}">
        <button class="tf-head" data-root="${D.esc(g.root)}" aria-expanded="${open}" title="${D.esc(g.root || g.label)}">${icon('chevron')}<b>${D.esc(g.label)}</b><span class="tf-side">${side}</span></button>${addButton(g)}
      </div>
      ${open ? `<div class="tf-kids">${g.sessions.map((s) => rowHtml(s, clashMap.get(s.id))).join('')}</div>` : ''}
    </div>`;
  }

  let drawn = '';
  function renderList(list, clashMap) {
    const groups = TL.groupSessions(list);
    const pending =
      pendingKey && !list.some((s) => s.control === pendingKey)
        ? `<div class="titem${current === pendingKey ? ' active' : ''}"><i class="sdot busy"></i><div class="tn"><b>Yeni oturum</b><span>Başlıyor…</span></div></div>`
        : '';
    // the active profile's folders that are not in the list above: a click opens the new-session form on that folder
    const listed = new Set(groups.map((g) => g.root));
    const dirs = D.profileDirs().filter((d) => !listed.has(d.replace(/\/+$/, '') || '/'));
    const folders = dirs.length
      ? `<h4 class="tdirs-h">Profilin klasörleri</h4>${dirs
          .map(
            (d) => `<div class="titem tdir" data-dir="${D.esc(d)}" title="${D.esc(d)}">${icon('folder')}
              <div class="tn"><b>${D.esc(d.split('/').filter(Boolean).pop() || d)}</b><span>${D.esc(d)}</span></div>
            </div>`,
          )
          .join('')}`
      : '';
    const html = `<h4>Komut verilebilen</h4>${groups.map((g) => groupHtml(g, clashMap)).join('')}${pending}<button class="btn sm" id="tlistNew">${icon('plus')}Yeni oturum</button>${folders}`;
    if (html === drawn) return;
    drawn = html;
    const host = $('tlist');
    const had = host.contains(document.activeElement) ? document.activeElement : null;
    host.innerHTML = html;
    if (!had) return;
    // the keyboard stays on the button it was on
    const same = (b) => b.id === had.id && b.className === had.className && b.dataset.root === had.dataset.root && b.dataset.dir === had.dataset.dir;
    [...host.querySelectorAll('button')].find(same)?.focus({ preventScroll: true });
  }

  function update(retry) {
    const snap = D.snap();
    if (pendingKey) {
      const s = D.fullSnap().sessions.find((x) => x.control === pendingKey);
      if (s) {
        pendingKey = null;
        D.reveal(s.id); // started in another profile's folder: the picker follows it
        D.select(s.id); // fires dash:select → update
        return;
      }
    }
    const list = controllable();
    const key = pick();
    const changed = key !== current;
    current = key;
    const clashMap = TL.clashes(D.fullSnap().links, D.fullSnap().sessions);
    renderList(list, clashMap);
    $('tempty').hidden = !!key;
    $('tmain').hidden = !key;
    if (!key) return;

    const t = ensure(key, retry === true);
    for (const x of terms.values()) x.el.style.display = x === t ? 'block' : 'none';
    const s = list.find((x) => x.control === key);
    const own = key.startsWith('own:');
    // Claude Code lists a session only after its folder's trust question is answered. That question starts on "No, exit",
    // so Enter would close the session: it is answered in the terminal.
    $('conApprove').disabled = own && !s;
    if (D.pickerOpen($('conTitle'))) return; // an open model menu would close on redraw
    $('conTitle').innerHTML = s
      ? `<i class="sdot ${D.statusClass(s.status)}"></i><b>${D.esc(s.name)}</b><span class="pill ${D.statusClass(s.status)}">${D.LABELS[s.status] || D.esc(s.status)}${
          s.status === 'waiting' && s.waitingFor ? ' · ' + D.esc(s.waitingFor) : ''
        }</span>${D.modelPicker(s)}`
      : `<i class="sdot busy"></i><b>Yeni oturum</b><span class="pill busy">Başlıyor…</span>`;
    // one line, whatever it says (.con-note): another height would resize Claude's pty
    const clash = !own && s && clashMap.get(s.id);
    const where = s ? s.cwd + ' · ' : '';
    const note = own
      ? 'Bu klasör ilk kez açılıyor: Claude\'un güven sorusunu terminalde cevapla. Agentinan kapanınca bu oturum da kapanır.'
      : clash
        ? clashText(clash)
        : `${where}Agentinan'ı kapatsan da arka planda çalışmaya devam eder.`;
    $('conNote').textContent = note;
    $('conNote').title = clash ? where + note : note;
    $('conNote').classList.toggle('tf-clash', !!clash);
    if (changed) {
      requestAnimationFrame(fitNow);
      if (D.tab() === 'terminal') t.term.focus(); // in split mode the left side keeps the keyboard
    }
  }

  window.addEventListener('dash:select', (e) => {
    // a session of this list, chosen anywhere (map, bell), is not left inside a closed folder
    const s = e.detail && D.fullSnap().sessions.find((x) => x.id === e.detail);
    if (s && s.control && closed.has(TL.projectRoot(s.cwd))) setClosed(TL.projectRoot(s.cwd), false);
    update(true);
  });
  window.addEventListener('dash:snapshot', () => update(false));
  window.addEventListener('dash:term', () => {
    update(true);
    requestAnimationFrame(() => {
      fitNow();
      applyDockShift();
      if (current) terms.get(current)?.term.focus();
    });
  });
  window.addEventListener('dash:tab', (e) => {
    if (e.detail !== 'terminal') return;
    update(true);
    requestAnimationFrame(() => {
      fitNow();
      applyDockShift(); // the drawer may have been opened while another tab was showing
      if (current) terms.get(current)?.term.focus();
    });
  });

  $('tlist').addEventListener('click', (e) => {
    if (e.target.closest('#tlistNew')) return openModal();
    const head = e.target.closest('.tf-head');
    if (head) {
      setClosed(head.dataset.root, !closed.has(head.dataset.root));
      return update(false);
    }
    const dir = e.target.closest('.tf-add, .tdir[data-dir]');
    if (dir) return openModal(dir.dataset.dir);
    const it = e.target.closest('.titem[data-id]');
    if (it) D.select(it.dataset.id);
  });

  // ---------- buttons ----------
  $('conApprove').onclick = () => current && api.input(current, '\r');
  $('conReject').onclick = () => current && api.input(current, '\x1b');

  $('conStop').onclick = () => {
    const s = D.fullSnap().sessions.find((x) => x.control === current);
    if (s) D.closeSession(s);
    else if (current) api.stopSession(current); // still on the trust question: there is no conversation yet
  };

  // ---------- new session dialog ----------
  const modal = $('newModal');
  const cwd = $('newCwd');
  const name = $('newName');
  const prompt = $('newPrompt');
  const err = $('newErr');
  const go = $('newGo');

  function openModal(dir) {
    try {
      cwd.value = (typeof dir === 'string' && dir) || D.profileDir() || localStorage.getItem('lastCwd') || '';
    } catch {}
    name.value = '';
    prompt.value = '';
    err.textContent = '';
    go.disabled = false;
    go.textContent = 'Başlat';
    modal.hidden = false;
    (cwd.value ? prompt : $('newPick')).focus();
  }
  const closeModal = () => (modal.hidden = true);
  window.openNewSession = openModal;

  $('newBtn').onclick = openModal;
  $('temptyNew').onclick = openModal;
  $('newCancel').onclick = closeModal;
  modal.addEventListener('click', (e) => e.target === modal && closeModal());
  document.addEventListener('keydown', (e) => e.key === 'Escape' && !modal.hidden && closeModal());
  $('newPick').onclick = async () => {
    const dir = await api.pickFolder();
    if (dir) cwd.value = dir;
  };
  prompt.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('newForm').requestSubmit();
  });

  // ---------- "Eski sohbetten devam et": the conversations that are not open anywhere ----------
  const chatsModal = $('chatsModal');
  const find = $('chatsFind');
  const chatsErr = $('chatsErr');
  let chats = null; // null while they are being read
  let resuming = false;

  function drawChats() {
    const shown = window.searchChats(chats || [], find.value);
    $('chatsList').innerHTML =
      shown
        .map(
          (c) => `<div class="oc-row"><button type="button" class="old-chat" data-id="${D.esc(c.id)}" title="${D.esc(c.cwd)}"${c.gone || resuming ? ' disabled' : ''}>
            <span class="oc-top"><b>${D.esc(c.name)}</b>${c.name === c.project ? '' : `<span class="oc-proj">${D.esc(c.project)}</span>`}<span class="oc-ago">${D.ago(c.at)}</span></span>
            <span class="oc-last">${c.gone ? 'Klasörü silinmiş, devam ettirilemez' : D.esc(c.lastPrompt)}</span>
          </button><button type="button" class="btn sm ghost icon-only oc-del" data-del="${D.esc(c.id)}" title="Sohbeti tamamen sil (önce sorar)" aria-label="${D.esc(c.name)} sohbetini sil"${resuming ? ' disabled' : ''}>${icon('trash')}</button></div>`,
        )
        .join('') || `<p class="oc-none">${!chats ? 'Okunuyor…' : chats.length ? 'Aramaya uyan sohbet yok.' : 'Kapanmış sohbet yok.'}</p>`;
  }
  async function openChats() {
    closeModal();
    const st = D.settings();
    const prof = (st.profiles || []).find((p) => p.id === st.profile);
    const where = prof ? `${prof.name} profilindeki kapanmış` : st.profile === window.profiles.GENEL ? 'Hiçbir profilde olmayan kapanmış' : 'Kapanmış';
    $('chatsSub').textContent = `${where} sohbetler, en yenisi üstte.`;
    chats = null;
    resuming = false;
    find.value = '';
    chatsErr.textContent = '';
    drawChats();
    chatsModal.hidden = false;
    find.focus();
    const r = await api.closedChats();
    if (!r || r.error) chatsErr.textContent = 'Okunamadı: ' + ((r && r.error) || 'bilinmeyen hata');
    chats = window.profiles.filterSnapshot({ sessions: (r && r.data) || [] }, st.profiles, st.profile).sessions;
    drawChats();
  }
  const closeChats = () => (chatsModal.hidden = true);
  $('newOld').onclick = openChats;
  $('chatsCancel').onclick = closeChats;
  find.addEventListener('input', drawChats);
  chatsModal.addEventListener('click', (e) => e.target === chatsModal && closeChats());
  document.addEventListener('keydown', (e) => e.key === 'Escape' && !chatsModal.hidden && closeChats());
  async function deleteChat(id) {
    chatsErr.textContent = '';
    const r = await api.deleteChat(id);
    const done = r && r.data;
    if (!done) chatsErr.textContent = 'Silinemedi: ' + ((r && r.error) || 'bilinmeyen hata');
    if (!done || !done.deleted) return;
    D.forgetNote(id);
    chats = (chats || []).filter((c) => c.id !== id);
    drawChats();
    D.toast(done.left.length ? `Silindi, ama şunlar kaldı: ${done.left.join(', ')}` : 'Sohbet tamamen silindi');
    find.focus();
  }
  $('chatsList').addEventListener('click', async (e) => {
    const del = e.target.closest('.oc-del')?.dataset.del;
    if (del) return deleteChat(del);
    const id = e.target.closest('.old-chat')?.dataset.id;
    if (!id || resuming) return;
    resuming = true;
    chatsErr.textContent = '';
    drawChats();
    const r = await api.resumeChat(id);
    resuming = false;
    if (!r || r.error) {
      chatsErr.textContent = 'Devam ettirilemedi: ' + ((r && r.error) || 'bilinmeyen hata');
      return drawChats();
    }
    closeChats();
    if (r.data.note === 'copy') D.toast('Sohbet başka bir yerde açıkmış; bir kopyası başlatıldı');
    window.dispatchEvent(new CustomEvent('dash:opened', { detail: r.data.key }));
  });

  // a session that was just moved here (Agentinan'a al) or an old chat that goes on: show its terminal as soon as it exists
  window.addEventListener('dash:opened', (e) => {
    pendingKey = e.detail;
    current = e.detail;
    D.select(null);
    D.setTab('terminal');
  });

  $('newForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!cwd.value) {
      err.textContent = 'Önce bir klasör seç.';
      return;
    }
    go.disabled = true;
    go.textContent = 'Başlatılıyor…';
    err.textContent = '';
    const r = await api.startSession({ cwd: cwd.value, name: name.value.trim(), prompt: prompt.value.trim() });
    if (!r || r.error) {
      err.textContent = 'Başlatılamadı: ' + ((r && r.error) || 'bilinmeyen hata');
      go.disabled = false;
      go.textContent = 'Başlat';
      return;
    }
    try {
      localStorage.setItem('lastCwd', cwd.value);
    } catch {}
    closeModal();
    pendingKey = r.key;
    current = r.key;
    D.select(null);
    D.setTab('terminal');
  });
})();
