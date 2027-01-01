// The search in "Eski sohbetten devam et": every word has to be in the name, the folder or the latest prompt.
(function (root) {
  // "İ", "I" and "ı" count as "i", so "api" finds "API"
  const fold = (s) => String(s || '').toLocaleLowerCase('tr').replace(/ı/g, 'i');

  function searchChats(list, query) {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return list.filter((c) => {
      const text = fold(`${c.name}\n${c.cwd}\n${c.lastPrompt}`);
      return words.every((w) => text.includes(w));
    });
  }

  if (typeof module === 'object' && module.exports) module.exports = { searchChats };
  else root.searchChats = searchChats;
})(typeof window !== 'undefined' ? window : globalThis);
