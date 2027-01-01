// Whether Claude answered the latest prompt: the queue must not go on after a turn the user stopped with Esc.
// The records are the ones Claude Code 2.1.358 writes.
const test = require('node:test');
const assert = require('node:assert');
const { Transcript } = require('../src/collector');

const ts = '2026-12-31T10:00:00.000Z';
const user = (content, extra = {}) => ({ type: 'user', timestamp: ts, message: { role: 'user', content }, ...extra });
const reply = (content, model = 'claude-opus-5') => ({ type: 'assistant', timestamp: ts, message: { id: 'm1', model, content } });
const text = (t) => [{ type: 'text', text: t }];
const after = (...records) => {
  const t = new Transcript('/nowhere.jsonl');
  for (const r of records) t.line(JSON.stringify(r));
  return t.unanswered;
};

test('unanswered: a prompt without a reply, or one stopped in the middle', () => {
  const bash = [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'sleep 30' } }];
  const refused = user([{ type: 'tool_result', tool_use_id: 't1', content: 'rejected', is_error: true }]);
  assert.strictEqual(after(), false, 'a new session');
  assert.strictEqual(after(user('go')), true, 'Esc before any reply leaves no record of its own');
  assert.strictEqual(after(user('go'), reply(text('half'))), false);
  assert.strictEqual(after(user('go'), reply(text('half')), user(text('[Request interrupted by user]'))), true);
  assert.strictEqual(after(user('go'), reply(bash), refused, user(text('[Request interrupted by user for tool use]'))), true);
  assert.strictEqual(after(user('go'), user(text('[Request interrupted by user]')), user('go on'), reply(text('done'))), false);
});

test('unanswered: an error notice is an answer, a subagent reply is not', () => {
  assert.strictEqual(after(user('go'), reply(text('API Error'), '<synthetic>')), false);
  assert.strictEqual(after(user('go'), { ...reply(text('sub')), isSidechain: true }), true);
});

test('unanswered: the summary /compact writes is not a prompt', () => {
  const summary = user('This session is being continued from a previous conversation', { isCompactSummary: true });
  assert.strictEqual(after(user('go'), reply(text('done')), summary), false, 'the queue goes on after a queued /compact');
  assert.strictEqual(after(user('go'), summary), true, 'compacted before any reply');
});
