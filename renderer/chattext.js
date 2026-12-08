// Text from ~/.claude put into the page's HTML: esc() for every value (app.js shares it as D.esc), and md() for a
// reply in the Sohbet view, which keeps **bold** and `code` and nothing else. Loaded by the page
// (window.chatText) and by the tests.
(function (root) {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // escaped first, so the only tags in the result are the <b> and <code> added here
  function md(text) {
    return esc(text)
      .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
      .replace(/`([^`\n]+)`/g, '<code>$1</code>');
  }

  const api = { esc, md };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.chatText = api;
})(typeof window !== 'undefined' ? window : globalThis);
