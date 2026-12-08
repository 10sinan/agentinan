// Text Agentinan types into a Claude Code session as one prompt (the command box, notes, the queue, Sohbet).
// It goes to the pty as keystrokes, so anything that is not plain text would act as a key: a line break as Enter
// (one note sent as several prompts), ESC sequences as Esc / Shift+Tab (cancel, permission mode) or a paste end.
// promptLine() makes it one line of printable text: line breaks and tabs become spaces, other control characters
// (C0, DEL, C1) are dropped, and it is cut to MAX_PROMPT characters.
const MAX_PROMPT = 4000;

function promptLine(text) {
  return String(text ?? '')
    .replace(/[\r\n\t\v\f\u2028\u2029]+/g, ' ')
    .replace(/[\x00-\x1f\x7f-\x9f]/g, '')
    .trim()
    .slice(0, MAX_PROMPT);
}

module.exports = { promptLine, MAX_PROMPT };
