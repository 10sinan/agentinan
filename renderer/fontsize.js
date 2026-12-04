// Text size: the whole window's (uiScale, a zoom in %) and, apart from it, the terminals' font (termFont, in px).
//   Ctrl + / Ctrl - / Ctrl 0            the whole window: bigger, smaller, back to 100%
//   Ctrl + mouse wheel over a terminal  that terminal font, for every terminal
// The terminal font is multiplied by the window's zoom like everything else, so it stays in step when the window grows.
// Loaded by the page (window.fontSize) and by the tests.
(function (root) {
  const UI_SCALES = [80, 90, 100, 110, 125, 150];
  const UI_DEFAULT = 100;
  const TERM_MIN = 9;
  const TERM_MAX = 24;
  const TERM_DEFAULT = 13;

  // The next window zoom from `cur` one step in `dir` (+1 / -1); a value between two steps goes to the nearer one first.
  function stepUi(cur, dir) {
    const c = UI_SCALES.includes(cur) ? cur : UI_DEFAULT;
    const i = UI_SCALES.indexOf(c) + (dir > 0 ? 1 : -1);
    return UI_SCALES[Math.max(0, Math.min(UI_SCALES.length - 1, i))];
  }

  function stepTerm(cur, dir) {
    const c = Number.isInteger(cur) ? cur : TERM_DEFAULT;
    return Math.max(TERM_MIN, Math.min(TERM_MAX, c + (dir > 0 ? 1 : -1)));
  }

  // e: a keydown-like { type, key, code, ctrlKey, shiftKey, altKey, metaKey }.
  // Returns +1 (bigger), -1 (smaller), 0 (reset) or null (not a zoom key). Ctrl with "+" or "=" (with or without
  // Shift, since "+" needs Shift on many layouts), the numpad keys too.
  function zoomKey(e) {
    if (!e || e.type !== 'keydown' || !e.ctrlKey || e.altKey || e.metaKey) return null;
    if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') return 1;
    if (e.key === '-' || e.code === 'NumpadSubtract') return -1;
    if (e.key === '0' || e.code === 'Numpad0') return 0;
    return null;
  }

  const api = { UI_SCALES, UI_DEFAULT, TERM_MIN, TERM_MAX, TERM_DEFAULT, stepUi, stepTerm, zoomKey };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.fontSize = api;
})(typeof window !== 'undefined' ? window : globalThis);
