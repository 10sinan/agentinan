// The first prompt of a session started in a folder that isn't trusted yet (src/terminals.js queuePrompt): it waits for
// the trust question to be answered, then it is typed. What Claude Code prints here was copied from version 2.1.358.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-first-prompt-'));
process.env.CLAUDE_CONFIG_DIR = dir; // read when src/collector.js is loaded
fs.mkdirSync(path.join(dir, 'sessions'));
const { Terminals } = require('../src/terminals');
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const QUESTION = ' Files here can run code without asking.\r\n\r\n ❯ No, exit\r\n   Yes, I trust this folder\r\n\r\n enter to confirm · esc to cancel';
const INPUT_BOX = '\r\n────────\r\n❯ \r\n────────\r\n ⏵⏵ auto mode on (shift+tab to cycle)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function session(ctx, pid, buffer) {
  const terminals = new Terminals(() => {});
  const typed = [];
  const t = { key: `own:${pid}`, kind: 'own', buffer, proc: { pid, write: (d) => typed.push(d) } };
  terminals.terms.set(t.key, t);
  const record = (status) => fs.writeFileSync(path.join(dir, 'sessions', `${pid}.json`), JSON.stringify({ pid, sessionId: 's', status }));
  ctx.after(() => terminals.terms.clear()); // stops the waiting
  return { terminals, t, typed, record };
}

test('the first prompt is typed once the trust question is answered', async (ctx) => {
  const s = session(ctx, 9000001, QUESTION);
  s.terminals.queuePrompt(s.t, 'fix the tests', true);
  await sleep(1500);
  assert.deepStrictEqual(s.typed, [], 'nothing is typed into the question');
  // the question's text is still in the latest output: a screen at rest prints nothing more that could push it out
  s.t.buffer += INPUT_BOX;
  s.record('idle');
  await sleep(3000);
  assert.deepStrictEqual(s.typed, ['fix the tests', '\r']);
});

test('another question right after the trust question gets nothing', async (ctx) => {
  const s = session(ctx, 9000002, QUESTION + '\r\n❯ Yes, set auto mode as my default permission mode');
  s.record('waiting');
  s.terminals.queuePrompt(s.t, 'fix the tests', true);
  await sleep(2500);
  assert.deepStrictEqual(s.typed, []);
});
