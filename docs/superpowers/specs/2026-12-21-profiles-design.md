# Profiles (project groups) — design

## Why
The user wants to keep groups of work apart, e.g. school projects in their own "galaxy",
so the map, chat and terminal show only that group's sessions.

## Goals
- A profile is a name, a colour and a list of folders. Defined in Settings.
- A session belongs to the first profile one of whose folders contains its `cwd`
  (same folder or below, worktrees included). No match → "Genel".
- Top bar picker: Tümü / Genel / <profiles>. The choice survives a restart.
- With a profile picked, the map, Sohbet and Terminal show only its sessions;
  "Yeni oturum" proposes the profile's first folder.
- With no profiles defined the picker is hidden and the app behaves as today.

## Non-goals
- Separate `CLAUDE_CONFIG_DIR` per profile (accounts, limits, history): option B, rejected for now.
- Per-profile Sezon/XP, Git and limits: stay shared.
- Several galaxies drawn in one scene.

## Anti-goals
- A waiting session must never be hidden: desktop notifications stay global, and the
  Bekleyen button counts every profile. Choosing a session there (or from a notification)
  switches the picker to that session's profile.

## Approaches considered
- **Filter in the renderer, where the snapshot arrives (chosen).** `app.js` keeps the full
  snapshot and gives `D.snap()` a filtered copy; every tab already reads `D.snap()`, so they
  need no change. Main, notifications and XP see everything.
- Filter in the main process: also hides sessions from notifications/XP; rejected.
- Filter in each tab: same result, many more edits; rejected.

## How
- `src/settings-schema.js`: `profiles: list(20, {id:[a-z0-9-]{1,40}, name:str(40),
  color:#rrggbb, dirs:list(20, absolute path)})`. Active profile id: `profile` key
  (string or absent = Tümü; "genel" = unmatched).
- `renderer/profiles.js` (module.exports / window dual pattern): `profileOf(cwd, profiles)`
  and `filterSnapshot(snap, profiles, active)`; it also drops `links` pairs that point at
  hidden sessions. Unit-tested in `test/profiles.test.js`.
- `app.js`: keep `full`; `D.snap()` returns the filtered copy, `D.fullSnap()` the full one;
  the wait queue and badges use `full`; a picker change re-runs the filter and fires `dash:snapshot`.
- Top bar: a small select next to the title, coloured with the profile colour.
- Settings: a "Profiller" section to add/rename/delete profiles and add folders (existing folder dialog).

## Left to the builder
Exact markup/CSS of the picker and the settings list; the "Genel" colour; Turkish labels.
