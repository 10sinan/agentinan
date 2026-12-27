// The one line the map's bar says about a session: what it is doing, or how its last answer begins. Plain text, not
// HTML. Loaded by the page (window.mapBar) and by the tests.
(function (root) {
  const DOING = {
    Edit: 'Düzenliyor',
    MultiEdit: 'Düzenliyor',
    NotebookEdit: 'Düzenliyor',
    Write: 'Yazıyor',
    Read: 'Okuyor',
    Bash: 'Çalıştırıyor',
    Grep: 'Arıyor',
    Glob: 'Arıyor',
    WebSearch: "Web'de arıyor",
    WebFetch: 'Sayfa okuyor',
    Agent: 'Alt ajan çalıştırıyor',
    Task: 'Alt ajan çalıştırıyor',
  };
  const SHORT = 16; // "Bitti." or "Tamam, oldu." says nothing alone: the next sentence comes along

  // How an answer begins, without its markdown marks. A dot only ends a sentence before a space, and not after a
  // number ("1. Adım") or inside a name ("app.js", "v0.10.2").
  function firstSentence(text) {
    const t = String(text ?? '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s#>*-]+/, '')
      .replace(/\*\*|`/g, '')
      .trim();
    const end = /(?<!(?:^|\s)\d+)[.!?…](?=\s)/g;
    for (let m; (m = end.exec(t)); ) if (m.index + 1 >= SHORT) return t.slice(0, m.index + 1);
    return t;
  }

  // since: when this turn began (ms); a tool of an earlier turn is not what it is doing now
  function headline(s, since = 0) {
    if (s.status === 'waiting') return s.waitingFor ? `Bekliyor: ${s.waitingFor}` : 'Senden cevap bekliyor';
    if (s.status === 'busy') {
      const t = (s.recentTools || [])[(s.recentTools || []).length - 1];
      if (!t || t.ts < since) return 'Düşünüyor…';
      return `${DOING[t.name] || t.name}${t.brief ? `: ${t.brief}` : ''}`;
    }
    return firstSentence(s.lastText) || 'Henüz bir cevap yazmadı';
  }

  const api = { firstSentence, headline };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.mapBar = api;
})(typeof window !== 'undefined' ? window : globalThis);
