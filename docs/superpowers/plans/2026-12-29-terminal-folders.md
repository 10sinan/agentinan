# Terminal Folders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Group the Terminal tab's session list by project, so several sessions of one project sit under one folder that opens and closes.

**Architecture:** A pure renderer module (`renderer/termlist.js`) turns the drivable sessions into sorted groups and finds same-file clashes. `renderer/console.js` draws them and remembers closed folders in `localStorage`. The main process does not change: `cwd` and `links.conflicts` are already in the snapshot.

**Tech Stack:** Electron 45, plain JS renderer, `node:test`.

**Spec:** the Design section below (option 1 of the mock-up of 2026-12-29).

## Design

- **Why:** the user runs more than one agent per project; the flat list repeats the project on every row and grows with every session.
- A project with two or more drivable sessions is a folder: arrow, name, session count, `+`. Its sessions are one-line rows below it.
- A project with one session stays a single row: project name, then the session's own name dimmed when it differs.
- Folders are sorted by name, so nothing moves when a status changes. Sessions keep the snapshot's order.
- A worktree (`…/repo/.claude/worktrees/x`) belongs to `repo`. Other subfolders and worktrees elsewhere are projects of their own.
- A closed folder still shows `bekliyor` when a session in it waits, a warning sign for a clash, else a busy dot. Closed folders are remembered. Choosing a session (map, bell, chat) opens its folder.
- A row that waits shows `bekliyor` too. When space is short the session count goes first (never next to `bekliyor`), then the dimmed session name shrinks, the project name last.
- A session that is just starting keeps its `Yeni oturum / Başlıyor…` row at the end of the list.
- `+` opens the existing "Yeni oturum" dialog with that project's folder filled in. It does not start anything by itself.
- A clash (`links.conflicts`, 15 minutes) shows a warning sign on both rows, and replaces the text of the existing `#conNote` line: `orders.ts dosyasına iki oturum yazdı (diğeri: api-testleri)` (no `de/da` after a name: it would have to follow the name's vowels). No new line: it would resize Claude's pty. For the same reason `#conNote` becomes one line with an ellipsis, its full text and the folder in the tooltip; today it wraps in a narrow panel.
- "Profilin klasörleri" stays below, without the folders already listed above (compared without trailing slashes); no folders left, no heading.
- **Approaches:** folder tree (picked: every session one click away, waiting ones visible); projects only with tabs (shortest list, hides sessions of other projects); waiting first (rows jump, the Bekleyen button already does it).
- **Non-goals:** shared context between sessions (next PR), dragging, manual folders, "Ayrı kopyada aç", changes to Harita, Sohbet or Git.
- **Known loss:** the status word leaves the row; the dot stays and the word moves to its tooltip.

## Global Constraints

- UI text Turkish; comments and commits English.
- Every value from `~/.claude` printed in HTML goes through `D.esc()`.
- Files shared with tests use the `module.exports` / `window` dual pattern.
- The terminal's size must not change when the list or a warning changes.
- `.titem[data-id]` stays the selector of a session row (`scripts/ui-test.js` uses it).
- List width stays 230px (170px in a panel under 1000px).
- Work on `feat/terminal-folders` from `main`. Commit, push and PR only after the user's yes.

## Review Focus

- Two projects with the same folder name (`/a/api`, `/b/api`) stay two folders with labels `a/api` and `b/api` → Task 1.
- A session without a `cwd` is listed under `(bilinmiyor)` without `+` → Tasks 1 and 2.
- A damaged `localStorage` value means no closed folders, not a broken tab → Task 1.
- The other side of a clash is a VS Code session that is not in this list: its name is still shown → Tasks 1 and 2.
- The list is redrawn every 1.5 s: keyboard focus on a folder survives a status change, and is never taken from the terminal → Tasks 2 and 3.

---

### Task 1: `renderer/termlist.js`, grouping without the page

**Files:** Create `renderer/termlist.js`, `test/termlist.test.js`; modify `renderer/index.html` (script before `console.js`).

**Interfaces, produces** (`window.termList` in the browser):
- `projectRoot(cwd: string) -> string`: without `/.claude/worktrees/…` and trailing slashes; `''` for no cwd.
- `groupSessions(sessions) -> [{ root, label, sessions }]`: sorted by label (`localeCompare`, `tr`), then by root.
- `clashes(links, sessions) -> Map<id, { file, other }>`: the newest clash per session; `file` is the base name, `other` the other session's name; a pair with an unknown session is skipped.
- `folderState(group, clashMap) -> { waiting: boolean, clash: boolean, busy: boolean }`.
- `parseClosed(json) -> Set<string>`: at most 200 strings; anything else gives an empty set.

- [ ] **Step 1: Failing tests**

```js
projectRoot('/p/shop/.claude/worktrees/pay')            // '/p/shop'
projectRoot('/p/shop/.claude/worktrees/pay/src')        // '/p/shop'
projectRoot('/p/shop/')                                 // '/p/shop'
projectRoot('/p/shop/api')                              // '/p/shop/api'
projectRoot(undefined)                                  // ''
// cwds /p/shop, /p/blog, /p/shop/.claude/worktrees/pay
labels                                                  // ['blog', 'shop'], shop holds 2 in snapshot order
// cwds /a/api, /b/api
labels                                                  // ['a/api', 'b/api']
// cwd ''
groupSessions([{ id: '1', cwd: '' }])[0]                // root '', label '(bilinmiyor)'
// conflicts [{a:'1',b:'2',file:'/p/shop/src/orders.ts',ts:5}], names kod and test
clashes(links, sessions).get('1')                       // { file: 'orders.ts', other: 'test' }
clashes(undefined, []).size                             // 0
parseClosed('{bad').size; parseClosed('{"a":1}').size; parseClosed(null).size   // 0, 0, 0
parseClosed('["/p/shop",5]')                            // Set { '/p/shop' }
```

  Also: a group with statuses `waiting` and `busy` gives `waiting: true, busy: true`; changing a status does not change the group order.
- [ ] **Step 2:** `node --test test/termlist.test.js` fails: module missing.
- [ ] **Step 3:** Implement. Repeated labels become `parent/name`; the full path is in the tooltip.
- [ ] **Step 4:** `npm test` passes.

### Task 2: Draw and use the folders

**Files:** Modify `renderer/console.js` (`renderList`, the `#tlist` click handler, `dash:select`, `#conNote`), `renderer/css/terminal.css`.

**Interfaces, consumes:** Task 1; `D.snap().links`, `D.fullSnap().sessions`, `D.profileDirs()`, `openModal(dir)`.

- [ ] **Step 1:** Draw groups as in Design. Folder header: `<button class="tf-head" data-root aria-expanded>`; plus: `<button class="tf-add" data-dir aria-label="<label> içinde yeni oturum">`. New class names start with `tf-`. A closed folder that holds the shown session is highlighted.
- [ ] **Step 2:** Set `innerHTML` only when the string differs from the last one drawn. On a redraw, only when focus was inside `#tlist`, focus the element with the same `data-root` or `data-dir` again.
- [ ] **Step 3:** Toggle and save closed roots under `term.closed`, with the `try/catch` pattern of `chat.js`. On `dash:select` with an id, open that session's folder; snapshot updates never open one.
- [ ] **Step 4:** Put the clash text in `#conNote`, only for sessions other than `own:` ones; make `.con-note` `nowrap` with an ellipsis and set `title`.
- [ ] **Step 5:** Styles: no endless animation and no glow. In the 170px list the `bekliyor` chip shrinks to a red dot with its tooltip, so the project name stays readable.
- [ ] **Step 6:** `npm test` passes.

### Task 3: UI test, look and docs

**Files:** Modify `scripts/sample-data.js`, `scripts/ui-test.js`, `docs/KULLANIM.md`, `docs/TEKNIK.md`.

- [ ] **Step 1:** Look up every use of a session by project or index in `sample-data.js`, `ui-test.js` and `screenshots.js`. Then add one idle, drivable session `harita-katmani` to `weather-app` in the sample data, so one project has two. It starts later than the `weather-app` session, which the split screenshot needs first.
- [ ] **Step 2:** UI test `Terminal: sessions of a project share a folder`:
  - one `.tf-head`, with two `.titem[data-id]` under it; `blog` has no header;
  - click the header: rows gone, `aria-expanded="false"`; still so and still focused after 1800 ms (one poll);
  - `D.select(<harita-katmani id>)`: the folder is open and the row is active;
  - click its `+`: `#newModal` is visible, `#newCwd` ends with `/weather-app`; cancel;
  - focus on the header survives a redraw with other content; focus in the terminal stays there;
  - `.term` has the same height before and after closing the folder, and, with the panel narrowed under 600px, with a short and a long `#conNote` text.
- [ ] **Step 3:** `npm test` and `npm run test:ui` pass.
- [ ] **Step 4:** Screenshots with sample data at 1280x760 and 900x560 (`SHOTS_OUT`, `terminal`); compare with the mock-up. Check the map shot still settles with one more planet, and take `docs/screenshots/split.png` again, since it shows the list.
- [ ] **Step 5:** Docs: folders in KULLANIM's Terminal part; `termlist.js` in TEKNIK's file table.
- [ ] **Step 6:** Show the user the screenshots, then ask before commit, push and PR (`Terminal: group sessions by project`).
