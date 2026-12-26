// Text Agentinan types into a Claude Code session as one prompt (the command box, notes, the queue, Sohbet).
// It goes to the pty as keystrokes, so anything that is not plain text would act as a key: a line break as Enter
// (one note sent as several prompts), ESC sequences as Esc / Shift+Tab (cancel, permission mode) or a paste end.
// promptLine() makes it one line of printable text: line breaks and tabs become spaces, other control characters
// (C0, DEL, C1) are dropped, and it is cut to MAX_PROMPT characters.
// Zero-width and direction characters are dropped too: they can hide words or show them in another order, so what the
// user reads before sending would not be what Claude gets. One stays: the joiner (U+200D) between two emoji (👨‍👩‍👧).
const MAX_PROMPT = 4000;
const HIDDEN = /[\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
const LOOSE_JOINER = /(?<!\p{Extended_Pictographic}[\ufe0f\p{Emoji_Modifier}]?)\u200d|\u200d(?!\p{Extended_Pictographic})/gu;

function promptLine(text) {
  return String(text ?? '')
    .replace(/[\r\n\t\v\f\u2028\u2029]+/g, ' ')
    .replace(/[\x00-\x1f\x7f-\x9f]/g, '')
    .replace(HIDDEN, '')
    .trim()
    .slice(0, MAX_PROMPT)
    .replace(LOOSE_JOINER, '') // after the cut, which can leave one at the end
    .trim();
}

module.exports = { promptLine, MAX_PROMPT };
