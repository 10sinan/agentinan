'use strict';
// The Git tab (Source Control): the repositories sessions work in, their changes with stage / unstage and commit,
// a diff viewer and the history graph. Talks to src/git.js through window.agentinan.git.
(() => {
  const G = window.agentinan.git;
  const D = window.dash;
  const $ = (id) => document.getElementById(id);
  const esc = D.esc;

  let all = []; // every repository; repos holds only the active profile's (renderer/profiles.js)
  let repos = [];
  let repo = null; // root path of the chosen repository
  let status = null;
  let mode = 'diff'; // 'diff' | 'history'
  let sel = null; // { path, kind } of the file shown in the diff view
  let commit = null; // hash shown from the history
  let lastBody = '';
  let busy = false;

  const CODE = { M: 'Değişti', A: 'Eklendi', D: 'Silindi', R: 'Taşındı', C: 'Kopyalandı', U: 'Yeni', T: 'Tür değişti' };

  async function call(p, quiet) {
    const r = await p;
    if (r && r.error) {
      if (!quiet) D.toast(r.error.split('\n').pop());
      return null;
    }
    return r ? r.data : null;
  }

  // ---------- repositories ----------
  async function loadRepos() {
    const list = await call(G.repos(), true);
    if (!list) return false;
    all = list;
    return pickRepo();
  }

  // Shows the active profile's repositories. When the chosen one isn't among them another is chosen: true then.
  function pickRepo() {
    const { profiles, profile } = D.settings();
    repos = window.profiles.filterRepos(all, profiles, profile);
    const was = repo;
    if (!repo || !repos.some((r) => r.root === repo)) {
      const s = D.snap().sessions.find((x) => x.id === D.selected());
      const fromSel = s && repos.find((r) => s.cwd === r.root || s.cwd.startsWith(r.root + '/'));
      repo = (fromSel || repos[0] || {}).root || null;
      sel = null;
      commit = null;
      status = null; // of the other repository
      lastBody = '';
    }
    renderRepos();
    return repo !== was;
  }

  function renderRepos() {
    $('gEmpty').hidden = repos.length > 0;
    const text = $('gEmpty').querySelectorAll('h2, p');
    text[0].textContent = all.length ? 'Bu profilde depo yok' : 'Git deposu bulunamadı';
    text[1].textContent = `${all.length ? 'Seçili profildeki' : 'Oturumlarının çalıştığı'} klasörlerde git deposu yok. Bir depoyu elle ekleyebilirsin.`;
    for (const el of document.querySelectorAll('.git-panel > .gchanges, .git-panel > .gview')) el.hidden = !repos.length;
    if (status) renderHead();
  }

  // the repository picker lives in the header; a redraw would close it while it is open
  const pickerOpen = () => document.activeElement && document.activeElement.id === 'gRepo';

  function repoPicker() {
    const opts = repos
      .map((r) => {
        const label = `${r.name} · ${r.branch || '—'}${r.changes ? ` (${r.changes})` : ''}`;
        return `<option value="${esc(r.root)}"${r.root === repo ? ' selected' : ''} title="${esc(r.root)}">${esc(label)}</option>`;
      })
      .join('');
    return `<select id="gRepo" class="model-pick" title="Depo seç">${opts}<option value="" disabled>──────</option><option value="+add">＋ Depo ekle…</option></select>`;
  }

  const selectRepo = (root) => {
    repo = root;
    sel = null;
    commit = null;
    lastBody = '';
    refresh(true);
  };

  const addRepo = async () => {
    const root = await call(G.addRepo());
    if (!root) return renderHead();
    await loadRepos();
    if (!repos.some((r) => r.root === root)) {
      D.showProfileOf(root); // it is in another profile: go there, or it would be hidden at once
      pickRepo();
    }
    selectRepo(root);
  };
  $('gEmptyAdd').onclick = addRepo;

  $('gHead').addEventListener('change', (e) => {
    if (e.target.id !== 'gRepo') return;
    const v = e.target.value;
    e.target.blur();
    if (v === '+add') return addRepo();
    if (v && v !== repo) selectRepo(v);
  });

  // ---------- status and file lists ----------
  async function refresh(full) {
    if (!repo) return;
    const asked = repo;
    const st = await call(G.status(repo), true);
    if (!st || repo !== asked) return; // another repository was chosen meanwhile
    status = st;
    renderHead();
    renderFiles();
    if (mode === 'history' && full) loadHistory();
    else if (mode === 'diff') loadDiff();
  }

  function renderHead() {
    const s = status;
    if (!s) return;
    const counts = s.ahead || s.behind ? `<span class="gsync">${s.ahead ? `${icon('up')}${s.ahead}` : ''}${s.behind ? `${icon('down')}${s.behind}` : ''}</span>` : '';
    const sync = s.upstream
      ? `<button class="btn sm" data-g="sync" title="${esc(s.upstream)} ile eşitle: önce çeker (sadece ileri sarma), sonra gönderir"${busy ? ' disabled' : ''}>${icon('refresh')}Eşitle${counts}</button>`
      : `<span class="pill" title="Bu dalın uzak karşılığı yok">uzak dal yok</span>`;
    if (!pickerOpen()) $('gHead').innerHTML = `${repoPicker()}<span class="spacer"></span>${sync}`;
    const n = changedFiles().length;
    const btn = $('gCommit');
    btn.disabled = busy || !n;
    btn.querySelector('span').textContent = n ? `Commit (${n})` : 'Commit';
  }

  // staged, unstaged and untracked files as one list (a file changed on both sides appears once); conflicts stay apart
  function changedFiles() {
    const s = status;
    if (!s) return [];
    const seen = new Map();
    for (const f of s.unstaged) seen.set(f.path, { ...f, kind: 'head' });
    for (const f of s.staged) if (!seen.has(f.path)) seen.set(f.path, { ...f, kind: 'head' });
    for (const f of s.untracked) if (!seen.has(f.path)) seen.set(f.path, { ...f, kind: 'untracked' });
    return [...seen.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  function fileRow(f, kind) {
    // an untracked folder comes as "dir/": keep its slash on the name
    const p = f.path.endsWith('/') ? f.path.slice(0, -1) : f.path;
    const slash = p.lastIndexOf('/');
    const name = p.slice(slash + 1) + (p === f.path ? '' : '/');
    const dir = slash >= 0 ? p.slice(0, slash) : '';
    const active = sel && sel.path === f.path && sel.kind === kind && mode === 'diff' ? ' active' : '';
    return `<div class="frow${active}" data-path="${esc(f.path)}" data-kind="${kind}" title="${esc((f.from ? f.from + ' → ' : '') + f.path)}">
      <span class="fname">${esc(name)}</span><span class="fdir">${esc(dir)}</span>
      <span class="fcode c-${esc(f.code)}" title="${esc(CODE[f.code] || f.code)}">${esc(f.code)}</span>
    </div>`;
  }

  function section(title, list) {
    if (!list.length) return '';
    return `<div class="fsec"><div class="fsec-head"><span>${title}</span><em>${list.length}</em></div>${list.map((f) => fileRow(f, f.kind)).join('')}</div>`;
  }

  function renderFiles() {
    const html = section('Çakışmalar', status.conflicts.map((f) => ({ ...f, kind: 'conflict' }))) + section('Değişiklikler', changedFiles());
    $('gFiles').innerHTML = html || `<div class="gclean">${icon('check')}<span>Çalışma alanı temiz</span></div>`;
  }

  $('gFiles').addEventListener('click', (e) => {
    const row = e.target.closest('.frow');
    if (!row) return;
    sel = { path: row.dataset.path, kind: row.dataset.kind };
    setMode('diff');
  });

  // the map launches a comet from the planets working in this repository
  const gitEvent = (root, action) => window.dispatchEvent(new CustomEvent('dash:git', { detail: { root, action } }));

  // Eşitle: fetch, then pull (fast-forward only) if behind, then push if ahead; stops at the first error.
  // Like a commit it ends in the repository it began in, whatever is chosen meanwhile.
  async function sync() {
    const root = repo;
    busy = true;
    renderHead();
    D.toast('Eşitleniyor…');
    let ok = (await call(G.fetch(root))) !== null;
    let st = ok && (await call(G.status(root)));
    if (st && st.behind) ok = (await call(G.pull(root))) !== null;
    if (ok) st = await call(G.status(root));
    const pushed = ok && st && st.ahead;
    if (pushed) ok = (await call(G.push(root))) !== null;
    if (ok && pushed) gitEvent(root, 'push');
    busy = false;
    if (ok) D.toast('Eşitlendi');
    await refresh(true);
    loadRepos();
  }

  $('gHead').addEventListener('click', (e) => {
    if (e.target.closest('button')?.dataset.g === 'sync' && !busy) sync();
  });

  // ---------- commit ----------
  async function doCommit() {
    if (busy) return;
    const msg = $('gMsg').value.trim();
    const root = repo;
    if (!root || !status) return;
    if (!msg) {
      $('gMsg').focus();
      return D.toast('Önce bir commit mesajı yaz');
    }
    busy = true;
    $('gCommit').disabled = true;
    // the commit always takes every change; staging stays out of sight
    const staged = (await call(G.stage(root, 'all'))) !== null;
    const ok = staged ? await call(G.commit(root, msg)) : null;
    busy = false;
    if (ok !== null) {
      $('gMsg').value = '';
      sel = null;
      D.toast('Commit atıldı');
      gitEvent(root, 'commit');
    }
    await refresh(true);
    loadRepos();
    if (mode === 'history') loadHistory();
  }
  $('gCommit').onclick = doCommit;
  $('gMsg').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) doCommit();
  });

  // ---------- diff / history viewer ----------
  function setMode(m) {
    mode = m;
    for (const b of document.querySelectorAll('#gMode button')) b.classList.toggle('active', b.dataset.m === m);
    lastBody = '';
    if (status) renderFiles();
    if (m === 'diff') loadDiff();
    else loadHistory();
  }
  $('gMode').addEventListener('click', (e) => {
    const m = e.target.closest('button')?.dataset.m;
    if (m) {
      commit = null;
      setMode(m);
    }
  });

  function setBody(html, title) {
    $('gTitle').innerHTML = title || '';
    if (html === lastBody) return;
    lastBody = html;
    const body = $('gBody');
    const keep = body.scrollTop;
    body.innerHTML = html;
    body.scrollTop = keep;
  }

  async function loadDiff() {
    if (!status) return;
    // nothing chosen: show the first changed file
    const all = [...status.conflicts.map((f) => ({ path: f.path, kind: 'conflict' })), ...changedFiles().map((f) => ({ path: f.path, kind: f.kind }))];
    if (sel && !all.some((f) => f.path === sel.path && f.kind === sel.kind)) sel = all.find((f) => f.path === sel.path) || null;
    if (!sel) sel = all[0] || null;
    if (!sel) return setBody(`<div class="gnote">Gösterilecek değişiklik yok.</div>`, '');
    renderFiles();
    const root = repo;
    const text = await call(G.diff(root, sel.path, sel.kind), true);
    if (mode !== 'diff' || repo !== root || !sel) return;
    const label = { head: 'değişiklik', untracked: 'yeni dosya', conflict: 'çakışma' }[sel.kind] || '';
    if (sel.kind === 'conflict')
      return setBody(`<pre class="chead">${esc(text || 'Çakışma işaretleri dosyanın içinde (<<<<<<< / >>>>>>>).')}</pre>`, `${icon('file')}<b>${esc(sel.path)}</b><span>${label}</span>`);
    setBody(text ? renderDiff(text) : `<div class="gnote">Bu dosyada gösterilecek metin farkı yok (ikili dosya ya da sadece izin değişikliği olabilir).</div>`, `${icon('file')}<b>${esc(sel.path)}</b><span>${label}</span>`);
  }

  // Unified diff → rows with old/new line numbers.
  function renderDiff(text, head) {
    const out = [];
    let o = 0;
    let n = 0;
    let inHunk = false;
    for (const line of text.split('\n')) {
      if (line.startsWith('diff --git')) {
        inHunk = false;
        const m = line.match(/ b\/(.*)$/);
        out.push(`<div class="dfile">${icon('file')}${esc(m ? m[1] : line)}</div>`);
        continue;
      }
      const h = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/);
      if (h) {
        inHunk = true;
        o = Number(h[1]);
        n = Number(h[2]);
        out.push(`<div class="dl hunk"><span class="ln"></span><span class="ln"></span><span class="code">${esc(line)}</span></div>`);
        continue;
      }
      if (!inHunk) continue; // index / --- / +++ / mode lines
      if (line.startsWith('+')) out.push(`<div class="dl add"><span class="ln"></span><span class="ln">${n++}</span><span class="code">${esc(line.slice(1)) || ' '}</span></div>`);
      else if (line.startsWith('-')) out.push(`<div class="dl del"><span class="ln">${o++}</span><span class="ln"></span><span class="code">${esc(line.slice(1)) || ' '}</span></div>`);
      else if (line.startsWith('\\')) out.push(`<div class="dl meta"><span class="ln"></span><span class="ln"></span><span class="code">${esc(line)}</span></div>`);
      else if (line.startsWith(' ')) out.push(`<div class="dl"><span class="ln">${o++}</span><span class="ln">${n++}</span><span class="code">${esc(line.slice(1)) || ' '}</span></div>`);
    }
    return `${head || ''}<div class="diff">${out.join('')}</div>`;
  }

  // lane colours of the history graph come from the theme's terminal palette
  const lanes = () => {
    const t = window.themes.current();
    return [t.accent, t.term.cyan, t.term.yellow, t.term.green, t.term.red, t.term.magenta, t.term.brightYellow];
  };
  window.addEventListener('dash:theme', () => {
    if (mode === 'history' && !commit && D.tab() === 'git') {
      lastBody = '';
      loadHistory();
    }
  });

  function graphHtml(g) {
    let s = '';
    const LANE = lanes();
    for (let i = 0; i < g.length; i++) {
      const ch = g[i];
      const c = LANE[Math.floor(i / 2) % LANE.length];
      if (ch === '*') s += `<i class="gnode" style="--c:${c}"></i>`;
      else if (ch === ' ') s += '<span class="gsp"> </span>';
      else s += `<span class="gln" style="color:${c}">${esc(ch)}</span>`;
    }
    return s;
  }

  function refsHtml(refs) {
    if (!refs) return '';
    return refs
      .split(', ')
      .map((r) => {
        const head = r.startsWith('HEAD -> ');
        const name = head ? r.slice(8) : r;
        const cls = head ? 'head' : name.startsWith('tag: ') ? 'tag' : name.includes('/') ? 'remote' : 'local';
        return `<span class="gref ${cls}">${esc(name.replace(/^tag: /, ''))}</span>`;
      })
      .join('');
  }

  async function loadHistory() {
    if (!repo) return;
    if (commit) return showCommit(commit);
    const root = repo;
    const rows = await call(G.log(root), true);
    if (mode !== 'history' || commit || repo !== root) return;
    if (!rows || !rows.length) return setBody(`<div class="gnote">Bu depoda henüz commit yok.</div>`, '');
    // every row's graph gets the same width so the commit subjects line up
    const gw = `style="width:${Math.max(...rows.map((r) => r.graph.trimEnd().length)) * 9 + 6}px"`;
    const html = rows
      .map((r) =>
        r.hash
          ? `<div class="hrow" data-h="${esc(r.hash)}"><span class="hgraph" ${gw}>${graphHtml(r.graph.trimEnd())}</span><span class="hsub">${refsHtml(r.refs)}${esc(r.subject)}</span><span class="hmeta"><span class="h-au">${esc(r.author)} · </span>${D.ago(r.time)} önce</span><code>${esc(r.short)}</code></div>`
          : `<div class="hrow gonly"><span class="hgraph" ${gw}>${graphHtml(r.graph.trimEnd())}</span></div>`,
      )
      .join('');
    setBody(`<div class="hist">${html}</div>`, `${icon('history')}<b class="plain">Geçmiş</b><span>${esc(repos.find((r) => r.root === repo)?.name || '')} · tüm dallar</span>`);
  }

  async function showCommit(hash) {
    const text = await call(G.show(repo, hash));
    if (!text || mode !== 'history' || commit !== hash) return;
    const cut = text.indexOf('\ndiff --git');
    const header = cut >= 0 ? text.slice(0, cut) : text;
    const back = `<button class="btn sm" id="gBack">← Geçmişe dön</button>`;
    setBody(renderDiff(cut >= 0 ? text.slice(cut + 1) : '', `<pre class="chead">${esc(header.trim())}</pre>`), `${back}<b>${esc(hash.slice(0, 7))}</b>`);
  }

  $('gBody').addEventListener('click', (e) => {
    const row = e.target.closest('.hrow[data-h]');
    if (!row) return;
    commit = row.dataset.h;
    lastBody = '';
    showCommit(commit);
  });
  $('gTitle').addEventListener('click', (e) => {
    if (!e.target.closest('#gBack')) return;
    commit = null;
    lastBody = '';
    loadHistory();
  });

  // ---------- polling while the tab is open ----------
  let timer = null;
  let tick = 0;
  async function poll() {
    if (D.tab() !== 'git') return;
    tick++;
    const moved = tick % 3 === 0 && (await loadRepos());
    await refresh(moved);
  }
  // another profile was picked in the top bar
  let shownProfile = D.settings().profile;
  window.addEventListener('dash:snapshot', () => {
    const p = D.settings().profile;
    if (p === shownProfile) return;
    shownProfile = p;
    if (D.tab() === 'git' && pickRepo()) refresh(true);
  });
  window.addEventListener('dash:tab', async (e) => {
    clearInterval(timer);
    if (e.detail !== 'git') return;
    await loadRepos();
    setMode(mode);
    await refresh(true);
    timer = setInterval(poll, 3000);
  });
  setMode('diff');
  if (D.tab() === 'git') window.dispatchEvent(new CustomEvent('dash:tab', { detail: 'git' }));
})();
