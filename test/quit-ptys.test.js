// Quitting with open terminals: node-pty aborts the process when a child's exit is reported while Electron tears its
// JavaScript environment down (microsoft/node-pty#904), so disposeAll() has to wait for every exit first.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Terminals } = require('../src/terminals');
const { Shells } = require('../src/shells');

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const until = async (fn, what) => {
  for (const end = Date.now() + 5000; Date.now() < end; await new Promise((r) => setTimeout(r, 20))) if (fn()) return;
  throw new Error(`timed out: ${what}`);
};

// Terminals whose `claude` is a script: it says "ready" once its traps are set, then stays (10 s at most) until it is ended.
function withStub(script, fn) {
  return async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-quit-'));
    try {
      const bin = path.join(dir, 'claude');
      fs.writeFileSync(bin, `#!/bin/bash\n${script}\n`, { mode: 0o755 });
      const events = [];
      const terminals = new Terminals((channel, p) => events.push([channel, p.key]));
      terminals.bin = bin;
      await fn(terminals, events);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}
const ready = (terminals, key) => until(() => terminals.attach(key).buffer.includes('ready'), `${key} is ready`);

test('disposeAll of the sessions resolves after every exit was reported', withStub('echo ready; for i in {1..10}; do read -r -t 1; done', async (terminals, events) => {
  const keys = ['bg:a', 'bg:b', 'bg:c'];
  for (const k of keys) terminals.attach(k);
  const pids = [...terminals.terms.values()].map((t) => t.proc.pid);
  for (const k of keys) await ready(terminals, k);
  await terminals.disposeAll();
  assert.deepStrictEqual(pids.filter(alive), []);
  assert.deepStrictEqual(events.filter(([c]) => c === 'term:exit').map(([, k]) => k).sort(), keys);
}));

test('a process that ignores the hang-up is killed after the grace time', withStub("trap '' HUP; echo ready; for i in {1..10}; do read -r -t 1; done", async (terminals) => {
  terminals.attach('bg:a');
  const { pid } = terminals.terms.get('bg:a').proc;
  await ready(terminals, 'bg:a');
  const start = Date.now();
  await terminals.disposeAll(300);
  assert.strictEqual(alive(pid), false);
  assert.ok(Date.now() - start >= 290, 'it got its time to end by itself');
}));

test('no session is opened once the app is quitting', withStub('echo ready; sleep 10', async (terminals) => {
  await terminals.disposeAll();
  assert.throws(() => terminals.attach('bg:late'));
  assert.strictEqual(terminals.sendLine('bg:late', 'hi'), false);
  assert.strictEqual(terminals.terms.size, 0);
}));

test('a `claude --bg` that answers while the app is quitting opens nothing', withStub('sleep 0.3; echo "backgrounded · late1"', async (terminals) => {
  const home = process.env.HOME;
  const dir = path.dirname(terminals.bin);
  fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ projects: { [dir]: { hasTrustDialogAccepted: true } } }));
  process.env.HOME = dir;
  try {
    const answers = Promise.allSettled([terminals.start(dir), terminals.adopt('some-id', dir)]);
    await terminals.disposeAll();
    assert.deepStrictEqual((await answers).map((a) => a.status), ['rejected', 'rejected']);
    assert.strictEqual(terminals.terms.size, 0);
  } finally {
    process.env.HOME = home;
  }
}));

test('disposeAll of the drawer shells resolves after every exit was reported', async () => {
  const closed = [];
  const shells = new Shells((channel, p) => channel === 'shell:exit' && closed.push(p.id));
  const ids = [shells.open('/').id, shells.open('/').id];
  const pids = [...shells.shells.values()].map((s) => s.proc.pid);
  await shells.disposeAll();
  assert.deepStrictEqual(pids.filter(alive), []);
  assert.deepStrictEqual(closed.sort(), ids);
  assert.throws(() => shells.open('/'));
});
