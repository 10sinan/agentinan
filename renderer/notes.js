// Session notes (the planet card's "Not"), without the page: how the saved notes are read and changed, and which part
// of a note "Gönder" takes. Loaded by the page (window.notesLogic, used by renderer/app.js) and by the tests.
(function (root) {
  const MAX_NOTE = 20000; // characters per note, like the textarea's maxlength

  // the saved notes ({ sessionId: text }) from their JSON; anything else is no notes
  function parseNotes(json) {
    try {
      const n = JSON.parse(json);
      return n && typeof n === 'object' && !Array.isArray(n) ? n : {};
    } catch {
      return {};
    }
  }

  // `notes` with the note of `id` set to `text`, or removed when it is only blanks
  function withNote(notes, id, text) {
    if (text.trim()) notes[id] = text.slice(0, MAX_NOTE);
    else delete notes[id];
    return notes;
  }

  // What "Gönder" takes from a note: the selection [start, end), or without one the line the cursor is on.
  // Returns { text, rest }: the trimmed text to send ('' when there is nothing) and the note without it.
  function takeLine(value, start, end) {
    let a = start;
    let b = end;
    const v = value;
    if (a === b) {
      a = v.lastIndexOf('\n', a - 1) + 1;
      b = v.indexOf('\n', b);
      if (b < 0) b = v.length;
    }
    const text = v.slice(a, b).trim();
    if (!text) return { text: '', rest: v };
    return { text, rest: (v.slice(0, a) + v.slice(b)).replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '') };
  }

  const api = { parseNotes, withNote, takeLine, MAX_NOTE };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.notesLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
