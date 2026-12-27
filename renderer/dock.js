'use strict';
// The terminal drawer at the bottom of the window: ordinary shells (not Claude sessions) for running a project.
// A shortcut (Ctrl+Q by default, see Settings) or the button in the top bar opens and closes it; the shells keep running while it is closed.
// It follows the selected session: opening it, or picking another session while it is open, shows the shell in that
// session's folder, made the first time it is needed.
(() => {
  const api = window.agentinan;
  const D = window.dash;
  const $ = (id) => document.getElementById(id);
  const dock = $('dock');
  const host = $('dockTerms');

  const shells = new Map(); // id → { term, fit, el, name, cwd, asked, dead }
  let current = null;
  let open = false;
  let height = 280;
  try {
    height = Math.max(120, Math.min(900, Number(localStorage.getItem('dockHeight')) || height));
  } catch {}

  // the saved height may be from a taller window: keep the top bar and some of the view above the drawer
  const fitHeight = () => Math.max(120, Math.min(window.innerHeight - 160, height));
  window.addEventListener('resize', () => {
    if (!open) return;
    dock.style.height = fitHeight() + 'px';
    notify();
  });

  const save = () => {
    try {
      localStorage.setItem('dockHeight', String(height));
    } catch {}
  };

  function fitNow() {
    const s = current && shells.get(current);
    if (!s || !open || host.clientWidth < 40 || host.clientHeight < 40) return; // hidden or mid-layout: a fit now would shrink the pty to nothing
    try {
      s.fit.fit();
    } catch {}
    api.shellResize(current, s.term.cols, s.term.rows);
  }
  new ResizeObserver(() => requestAnimationFrame(fitNow)).observe(host);

  // Settings → Terminal yazı boyutu, or Ctrl + wheel over a terminal
  window.addEventListener('dash:settings', (e) => {
    const size = e.detail.termFont || window.fontSize.TERM_DEFAULT;
    let changed = false;
    for (const s of shells.values())
      if (s.term.options.fontSize !== size) {
        s.term.options.fontSize = size;
        changed = true;
      }
    if (changed) requestAnimationFrame(fitNow);
  });

  function renderTabs() {
    const tabs = [...shells.entries()]
      .map(
        ([id, s]) =>
          `<div class="dtab${id === current ? ' active' : ''}${s.dead ? ' dead' : ''}" data-id="${D.esc(id)}" title="${D.esc(s.cwd)}"><span>${D.esc(s.name)}</span><button data-close="${D.esc(id)}" title="Kapat">${icon('x')}</button></div>`,
      )
      .join('');
    $('dockTabs').innerHTML = tabs + `<button class="dnew" id="dockNew" title="Yeni terminal (seçili oturumun klasöründe)">${icon('plus')}</button>`;
  }

  function show(id) {
    current = id;
    for (const [k, s] of shells) s.el.style.display = k === id ? 'block' : 'none';
    renderTabs();
    const s = shells.get(id);
    // xterm measures its font when it is opened, which only works on a visible element: a restored shell is opened now
    if (s && open && !s.opened) {
      s.term.open(s.el);
      s.opened = true;
    }
    // two frames: the drawer's height has to be laid out before it is measured
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        fitNow();
        const t = shells.get(id)?.term;
        if (t && open) {
          t.refresh(0, t.rows - 1); // repaint with the new size, so nothing is left from before
          t.focus();
        }
      }),
    );
  }

  // The current project's folder, so "npm start" runs in the right place: the selected session's, else the one
  // whose terminal is on screen, else the busiest / first session, else the folder of the last shell.
  let lastCwd = null;
  function projectCwd() {
    const ss = D.snap().sessions;
    const pick = ss.find((s) => s.id === D.selected()) || ss.find((s) => s.status === 'busy') || ss.find((s) => s.status === 'waiting') || ss[0];
    return pick ? pick.cwd : lastCwd;
  }

  // the selected session's folder, and the shell already running there
  function selectedCwd() {
    const s = D.snap().sessions.find((x) => x.id === D.selected());
    return s && s.cwd ? s.cwd : null;
  }
  function shellIn(cwd) {
    for (const [id, s] of shells) if (!s.dead && (s.cwd === cwd || s.asked === cwd)) return id; // asked: a missing folder opens in ~
    return null;
  }
  let making = null; // the folder a shell is being made for, so two quick calls don't make two
  async function follow() {
    const cwd = selectedCwd();
    if (!cwd) return false;
    const id = shellIn(cwd);
    if (id) {
      if (id !== current || !shells.get(id).opened) show(id);
    } else if (making !== cwd) {
      making = cwd;
      try {
        await newShell(cwd);
      } finally {
        making = null;
      }
    }
    return true;
  }

  const early = new Map(); // output that arrives before the terminal exists on this side

  async function newShell(cwd) {
    const asked = typeof cwd === 'string' ? cwd : projectCwd();
    const res = await api.shellOpen(asked);
    if (!res || res.error) return void D.toast('Terminal açılamadı' + (res && res.error ? ': ' + res.error : ''));
    const r = res.data;
    lastCwd = r.cwd;
    const el = document.createElement('div');
    el.className = 'term-inst';
    host.appendChild(el);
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
    term.onData((d) => api.shellInput(r.id, d));
    // copy: Ctrl+Shift+C, Ctrl+C on a selection (termcopy.js), or a right click on a selection
    const copySelection = () => {
      const sel = term.getSelection();
      if (!sel) return false;
      api.copy(sel);
      term.clearSelection();
      D.toast('Kopyalandı');
      return true;
    };
    term.attachCustomKeyEventHandler((e) => {
      if (!window.termCopyKey(e, term.hasSelection())) return true;
      e.preventDefault();
      copySelection();
      return false;
    });
    el.addEventListener('contextmenu', (e) => {
      if (copySelection()) e.preventDefault();
    });
    shells.set(r.id, { term, fit, el, name: r.name, cwd: r.cwd, asked, dead: false, opened: false }); // opened by show(), once visible
    if (early.has(r.id)) term.write(early.get(r.id).join('')), early.delete(r.id);
    show(r.id);
  }

  function closeShell(id) {
    const s = shells.get(id);
    if (!s) return;
    api.shellClose(id);
    s.term.dispose();
    s.el.remove();
    shells.delete(id);
    if (current === id) current = [...shells.keys()].pop() || null;
    if (current) show(current);
    else {
      renderTabs();
      setOpen(false);
    }
  }

  function setOpen(v) {
    open = v;
    dock.hidden = !v;
    dock.style.height = fitHeight() + 'px';
    document.body.classList.toggle('dock-open', v);
    $('dockBtn').classList.toggle('on', v);
    notify();
    if (!v) return;
    if (selectedCwd()) follow();
    else if (!shells.size) newShell();
    else show(current || [...shells.keys()][0]);
  }
  // console.js moves the Claude terminal up by what the drawer covers (the drawer itself resizes nothing behind it);
  // the map's bar rises by --dock-h (css/map.css)
  const notify = () => {
    document.body.style.setProperty('--dock-h', open ? dock.offsetHeight + 8 + 'px' : '0px');
    window.dispatchEvent(new Event('dash:dock'));
  };
  const toggle = () => setOpen(!open);

  $('dockBtn').onclick = toggle;
  $('dockHide').onclick = () => setOpen(false);
  window.toggleDock = toggle; // the shortcut (set in Settings, handled in app.js) calls this

  // terminals that were open when Agentinan last quit: same folders, fresh shells
  api.shellRestore().then(async (cwds) => {
    for (const c of cwds || []) await newShell(c);
  });

  $('dockTabs').addEventListener('click', (e) => {
    const close = e.target.closest('[data-close]');
    if (close) return closeShell(close.dataset.close);
    if (e.target.closest('#dockNew')) return newShell();
    const tab = e.target.closest('.dtab[data-id]');
    if (tab) show(tab.dataset.id);
  });

  // drag the top edge to resize
  $('dockGrip').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    const move = (m) => {
      height = Math.max(120, Math.min(window.innerHeight - 160, startH + (startY - m.clientY)));
      dock.style.height = height + 'px';
      notify();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      save();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });

  api.onShellData(({ id, data }) => {
    const s = shells.get(id);
    if (s) s.term.write(data);
    else (early.get(id) || early.set(id, []).get(id)).push(data);
  });
  api.onShellExit(({ id }) => {
    const s = shells.get(id);
    if (!s) return;
    s.dead = true;
    s.term.write('\r\n\x1b[90m— terminal kapandı (sekmeyi kapatabilirsin) —\x1b[0m\r\n');
    renderTabs();
  });
  // picking another session (on the map, in the terminal list) while the drawer is open shows its folder's shell
  window.addEventListener('dash:select', () => {
    if (open) follow();
  });
  window.addEventListener('dash:theme', () => {
    const theme = window.themes.xterm();
    for (const s of shells.values()) s.term.options.theme = theme;
  });

  renderTabs();
})();
