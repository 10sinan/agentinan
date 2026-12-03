// Copying from the drawer's terminals. A shell has no copy of its own, so the page decides what a key does:
//   Ctrl+Shift+C            copies the selection (the usual Linux terminal key)
//   Ctrl+C with a selection copies it instead of interrupting; without one it stays ^C for the shell
// Loaded by the page (window.termCopyKey) and by the tests.
(function (root) {
  // e: a keydown-like { type, key, ctrlKey, shiftKey, altKey, metaKey }; hasSelection: text is selected in the terminal.
  // Returns true when the key should copy the selection (and not reach the shell).
  function termCopyKey(e, hasSelection) {
    if (!e || e.type !== 'keydown' || !e.ctrlKey || e.altKey || e.metaKey) return false;
    if (String(e.key).toLowerCase() !== 'c') return false;
    return e.shiftKey || !!hasSelection;
  }
  if (typeof module === 'object' && module.exports) module.exports = { termCopyKey };
  else root.termCopyKey = termCopyKey;
})(typeof window !== 'undefined' ? window : globalThis);
