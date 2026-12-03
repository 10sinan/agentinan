const test = require('node:test');
const assert = require('node:assert');
const { withoutParentVars } = require('../src/childenv');

test('a parent Claude Code session does not leak into the claude Agentinan starts', () => {
  const env = withoutParentVars({
    PATH: '/usr/bin',
    HOME: '/home/u',
    CLAUDECODE: '1',
    CLAUDE_CODE_CHILD_SESSION: '1',
    CLAUDE_CODE_SESSION_ID: 'abc',
    CLAUDE_CODE_MESSAGING_SOCKET: '/run/x.sock',
    CLAUDE_CODE_MESSAGING_TOKEN: 'secret',
    CLAUDE_PID: '42',
    ELECTRON_RUN_AS_NODE: '1',
  });
  assert.deepStrictEqual(env, { PATH: '/usr/bin', HOME: '/home/u' });
});

test('the original environment is left alone, and user settings stay', () => {
  const src = { CLAUDE_CODE_CHILD_SESSION: '1', ANTHROPIC_API_KEY: 'k', CLAUDE_CONFIG_DIR: '/c' };
  const env = withoutParentVars(src);
  assert.strictEqual(src.CLAUDE_CODE_CHILD_SESSION, '1');
  assert.deepStrictEqual(env, { ANTHROPIC_API_KEY: 'k', CLAUDE_CONFIG_DIR: '/c' });
});
