// Variables a parent process sets for its children that must not reach the terminals Agentinan starts.
// When Agentinan itself was started from inside a Claude Code session (e.g. `npm start` in its terminal), the
// session markers would make every claude we run a "child session": it then saves no transcript, so it can never
// be resumed, and it would talk to the parent's messaging socket.
const PARENT_VARS = [
  'ELECTRON_RUN_AS_NODE',
  'VSCODE_PID',
  'CLAUDECODE',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_SSE_PORT',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_CHILD_NOTES_DIR',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_PID',
  'CLAUDE_JOB_DIR',
];

// A copy of `env` without the parent's variables.
function withoutParentVars(env) {
  const out = { ...env };
  for (const k of PARENT_VARS) delete out[k];
  return out;
}

module.exports = { PARENT_VARS, withoutParentVars };
