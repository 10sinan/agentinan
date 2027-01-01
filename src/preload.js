const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('agentinan', {
  onSnapshot: (fn) => ipcRenderer.on('snapshot', (_e, s) => fn(s)),
  onSelect: (fn) => ipcRenderer.on('select', (_e, id) => fn(id)),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  openFolder: (dir) => ipcRenderer.invoke('open-folder', dir),
  copy: (text) => ipcRenderer.invoke('copy', text),
  refresh: () => ipcRenderer.invoke('refresh'),
  timeline: () => ipcRenderer.invoke('timeline'),
  history: (days) => ipcRenderer.invoke('history', days),
  xp: () => ipcRenderer.invoke('xp:get'), // → the XP picture (src/xp.js score()) or null when the XP tab is off
  onXp: (fn) => ipcRenderer.on('xp', (_e, x) => fn(x)),
  onSettingsChanged: (fn) => ipcRenderer.on('settings-changed', () => fn()),

  // sessions Agentinan starts and talks to
  pickFolder: (kind) => ipcRenderer.invoke('pick-folder', kind),
  startSession: (opts) => ipcRenderer.invoke('session:start', opts),
  stopSession: (key) => ipcRenderer.invoke('session:stop', key),
  renameSession: (id, title) => ipcRenderer.invoke('session:rename', id, title), // → { data } or { error }
  chat: (id, n) => ipcRenderer.invoke('session:chat', id, n), // → { data: { rev, turns: [{ you, at, claude, claudeAt }] } } or { error }
  deleteSession: (id) => ipcRenderer.invoke('session:delete', id), // asks first → { data: { cancelled } | { kept } | { deleted, left } } or { error }
  adoptSession: (id) => ipcRenderer.invoke('session:adopt', id),
  closedChats: () => ipcRenderer.invoke('chats:closed'), // → { data: [{ id, name, project, cwd, lastPrompt, at, gone }] } or { error }
  resumeChat: (id) => ipcRenderer.invoke('chats:resume', id), // → { data: { key, kind, note } } or { error }
  deleteChat: (id) => ipcRenderer.invoke('chats:delete', id), // asks first → { data: { cancelled } | { deleted, left } } or { error }
  attach: (key) => ipcRenderer.invoke('term:attach', key),
  input: (key, data) => ipcRenderer.send('term:input', { key, data }),
  sendLine: (key, text) => ipcRenderer.send('term:line', { key, text }),
  queueAdd: (id, text) => ipcRenderer.invoke('queue:add', id, text), // → { data: { sent } | { queued } } or { error }
  queueRemove: (id, index) => ipcRenderer.invoke('queue:remove', id, index),
  // the Ana agent in the Sohbet tab (src/mainagent.js); its state is { enabled, running, cost, messages }
  mainAgent: {
    get: () => ipcRenderer.invoke('main-agent:get'),
    start: () => ipcRenderer.invoke('main-agent:start'), // these four resolve to { data } or { error }
    stop: () => ipcRenderer.invoke('main-agent:stop'),
    ask: (text) => ipcRenderer.invoke('main-agent:ask', text),
    task: (messageId, taskId, text) => ipcRenderer.invoke('main-agent:task', messageId, taskId, text), // text null: dropped
    onChange: (fn) => ipcRenderer.on('main-agent', (_e, s) => fn(s)),
  },
  resize: (key, cols, rows) => ipcRenderer.send('term:resize', { key, cols, rows }),
  // plain shells in the bottom drawer
  shellOpen: (cwd) => ipcRenderer.invoke('shell:open', cwd), // → { data: { id, cwd, name } } or { error }
  shellRestore: () => ipcRenderer.invoke('shell:restore'), // folders of last time's terminals, once per start
  shellInput: (id, data) => ipcRenderer.send('shell:input', { id, data }),
  shellResize: (id, cols, rows) => ipcRenderer.send('shell:resize', { id, cols, rows }),
  shellClose: (id) => ipcRenderer.send('shell:close', id),
  onShellData: (fn) => ipcRenderer.on('shell:data', (_e, m) => fn(m)),
  onShellExit: (fn) => ipcRenderer.on('shell:exit', (_e, m) => fn(m)),
  onTermData: (fn) => ipcRenderer.on('term:data', (_e, m) => fn(m)),
  onTermExit: (fn) => ipcRenderer.on('term:exit', (_e, m) => fn(m)),

  // processes straining the PC; resolve to { data } or { error }
  enableLimits: () => ipcRenderer.invoke('limits:enable'),
  disableLimits: () => ipcRenderer.invoke('limits:disable'),
  killProc: (pid, key, force) => ipcRenderer.invoke('proc:kill', pid, key, force),
  ignoreProc: (name) => ipcRenderer.invoke('proc:ignore', name),

  // Source Control; each call resolves to { data } or { error }
  git: {
    repos: () => ipcRenderer.invoke('git:repos'),
    addRepo: () => ipcRenderer.invoke('git:add-repo'),
    status: (r) => ipcRenderer.invoke('git:status', r),
    diff: (r, file, kind) => ipcRenderer.invoke('git:diff', r, file, kind),
    stage: (r, files) => ipcRenderer.invoke('git:stage', r, files),
    unstage: (r, files) => ipcRenderer.invoke('git:unstage', r, files),
    commit: (r, msg) => ipcRenderer.invoke('git:commit', r, msg),
    log: (r) => ipcRenderer.invoke('git:log', r),
    show: (r, hash) => ipcRenderer.invoke('git:show', r, hash),
    push: (r) => ipcRenderer.invoke('git:push', r),
    pull: (r) => ipcRenderer.invoke('git:pull', r),
    fetch: (r) => ipcRenderer.invoke('git:fetch', r),
    branches: (sessionId) => ipcRenderer.invoke('git:branches', sessionId), // → { data: { root, main, branches } }
    branchCommits: (sessionId, name) => ipcRenderer.invoke('git:branch-commits', sessionId, name), // → { data: { total, commits } }
  },
});
