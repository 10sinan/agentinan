// Transcripts are written by Claude Code, but Agentinan treats them as untrusted input: a malformed record must not
// throw away the records around it, nor put a non-string where the page expects a name.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Transcript } = require('../src/collector');
const { XpFile } = require('../src/xp');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-bad-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
let n = 0;
const file = (text) => {
  const f = path.join(dir, `t${n++}.jsonl`);
  fs.writeFileSync(f, text);
  return f;
};
const L = (o) => JSON.stringify(o) + '\n';
const TS = '2026-01-15T12:00:00.000Z';

// records a careless or hostile writer could leave behind
const BAD =
  'null\n' +
  '[1,2]\n' +
  '"text"\n' +
  L({ type: 'user', timestamp: TS, message: { content: [null, 7, { type: 'text', text: 5 }] } }) +
  L({ type: 'assistant', timestamp: TS, message: { id: 'x', content: [null, { type: 'text', text: { a: 1 } }, { type: 'tool_use', id: 'u', name: 'Edit', input: null }] } }) +
  L({ type: 'attachment', timestamp: TS, attachment: { type: 'queued_command', prompt: [null] } }) +
  L({ type: 'custom-title', customTitle: { a: 1 } }) +
  L({ type: 'ai-title', aiTitle: ['x'] }) +
  L({ type: 'last-prompt', lastPrompt: 42 });

test('collector: malformed records are skipped, the good ones after them still count', () => {
  const f = file(
    BAD +
      L({ type: 'user', timestamp: TS, message: { content: 'hello' } }) +
      L({ type: 'assistant', timestamp: TS, message: { id: 'm1', model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi there' }] } }),
  );
  const t = new Transcript(f);
  assert.doesNotThrow(() => t.update());
  const last = t.chat[t.chat.length - 1];
  assert.strictEqual(last.you, 'hello');
  assert.strictEqual(last.claude, 'hi there');
  assert.strictEqual(t.customTitle, null, 'a non-string title is ignored');
  assert.strictEqual(t.aiTitle, null);
  for (const turn of t.chat) {
    assert.strictEqual(typeof turn.you, 'string');
    assert.strictEqual(typeof turn.claude, 'string');
  }
});

test('xp: malformed records are skipped, the good ones after them still count', () => {
  const f = file(
    BAD +
      L({ type: 'assistant', timestamp: TS, message: { id: 'm1', model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] } }),
  );
  const x = new XpFile(f);
  assert.doesNotThrow(() => x.update());
  assert.deepStrictEqual(
    x.events.map((e) => e.type),
    ['task'],
  );
});
