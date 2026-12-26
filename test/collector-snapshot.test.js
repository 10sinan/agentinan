const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// CLAUDE_CONFIG_DIR is read when the collector loads: point it at a temp folder, never at the real ~/.claude.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-snap-'));
process.env.CLAUDE_CONFIG_DIR = home;
const { Collector } = require('../src/collector');
test.after(() => fs.rmSync(home, { recursive: true, force: true }));

const SID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const cwd = '/work/snap';
const sessDir = path.join(home, 'sessions');
const projDir = path.join(home, 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'));
fs.mkdirSync(sessDir, { recursive: true });
fs.mkdirSync(projDir, { recursive: true });

const sessionFile = (pid, extra = {}) =>
  fs.writeFileSync(
    path.join(sessDir, `${pid}.json`),
    JSON.stringify({ pid, sessionId: SID, cwd, startedAt: Date.now(), status: 'busy', kind: 'interactive', ...extra }),
  );
const reply = JSON.stringify({
  type: 'assistant',
  timestamp: new Date().toISOString(),
  message: { id: 'm1', model: 'claude-sonnet-5-5', role: 'assistant', content: [{ type: 'text', text: 'tamam' }], usage: { input_tokens: 100, output_tokens: 50 } },
});
fs.writeFileSync(path.join(projDir, SID + '.jsonl'), reply + '\n');

test('snapshot lists a live session with its tokens, cost and status', () => {
  sessionFile(process.pid); // this very process is guaranteed to be alive
  const snap = new Collector().snapshot();
  assert.strictEqual(snap.sessions.length, 1);
  const s = snap.sessions[0];
  assert.strictEqual(s.id, SID);
  assert.strictEqual(s.status, 'busy');
  assert.strictEqual(s.tokens.output, 50);
  assert.ok(s.cost > 0);
});

test('snapshot skips a session whose process is gone, and a session file with a bad id or pid', () => {
  fs.rmSync(path.join(sessDir, `${process.pid}.json`));
  sessionFile(2 ** 22 + 12345); // a pid no process has
  sessionFile(process.pid, { sessionId: '../../etc/passwd' });
  fs.writeFileSync(path.join(sessDir, 'junk.json'), '{ not json');
  assert.strictEqual(new Collector().snapshot().sessions.length, 0);
});

test('a second snapshot reuses what the first read: the transcript is not parsed again', () => {
  fs.rmSync(sessDir, { recursive: true, force: true });
  fs.mkdirSync(sessDir);
  sessionFile(process.pid);
  const c = new Collector();
  c.snapshot();
  const t = [...c.transcripts.values()][0];
  const before = t.msgs.size;
  c.snapshot();
  assert.strictEqual([...c.transcripts.values()][0], t); // same object, not rebuilt
  assert.strictEqual(t.msgs.size, before);
});

test('an unknown status in a session file falls back to idle', () => {
  fs.rmSync(sessDir, { recursive: true, force: true });
  fs.mkdirSync(sessDir);
  sessionFile(process.pid, { status: 'rm -rf /' });
  assert.strictEqual(new Collector().snapshot().sessions[0].status, 'idle');
});

test('a background session whose process is gone is described as sleeping, from its transcript', () => {
  const c = new Collector();
  const d = c.dormant({ id: SID, jobId: 'aaaaaaaa', cwd, name: 'uyuyan', at: 1 });
  assert.strictEqual(d.status, 'sleeping');
  assert.strictEqual(d.dormant, true);
  assert.strictEqual(d.pid, null);
  assert.strictEqual(d.kind, 'bg');
  assert.strictEqual(d.jobId, 'aaaaaaaa');
  assert.strictEqual(d.tokens.output, 50);
  assert.strictEqual(d.lastText, 'tamam');
  // ids end up in file paths and in `claude attach <jobId>`
  assert.strictEqual(c.dormant({ id: '../x', jobId: 'aaaaaaaa', cwd }), null);
  assert.strictEqual(c.dormant({ id: SID, jobId: 'a;rm -rf', cwd }), null);
});

test('the 15-second day scan keeps an earlier day\'s subagent transcripts only while their session is shown', () => {
  fs.rmSync(sessDir, { recursive: true, force: true });
  fs.mkdirSync(sessDir);
  sessionFile(process.pid);
  const sub = path.join(projDir, SID, 'subagents', 'agent-old.jsonl');
  fs.mkdirSync(path.dirname(sub), { recursive: true });
  fs.writeFileSync(sub, reply.replace('"m1"', '"m2"') + '\n');
  const old = new Date(Date.now() - 3 * 86400_000);
  fs.utimesSync(sub, old, old);
  const c = new Collector();
  const scan = () => {
    c.lastDayScan = 0; // the next snapshot scans again
    return c.snapshot();
  };
  assert.strictEqual(c.snapshot().sessions[0].tokens.output, 100);
  const t = c.transcripts.get(sub);
  assert.ok(t);
  assert.strictEqual(scan().sessions[0].tokens.output, 100);
  assert.strictEqual(c.transcripts.get(sub), t); // same object: not read from the start again

  // a sleeping session is described after snapshot() returns; its subagents are kept as well
  fs.rmSync(path.join(sessDir, `${process.pid}.json`));
  const asleep = { id: SID, jobId: 'aaaaaaaa', cwd, name: 'uyuyan', at: 1 };
  c.snapshot();
  c.dormant(asleep);
  scan();
  c.dormant(asleep);
  assert.strictEqual(c.transcripts.get(sub), t);

  // the session is gone: forgotten at the next scan
  c.snapshot();
  scan();
  assert.strictEqual(c.transcripts.has(sub), false);
});

test('the queue goes on after a turn too quick to be seen busy, but not after a failed one', () => {
  const { CommandQueue } = require('../src/cmdqueue');
  const id = 'aaaaaaaa-bbbb-4ccc-8ddd-ffffffffffff';
  const file = path.join(projDir, `${id}.jsonl`);
  const sess = path.join(sessDir, '9.json');
  const t0 = Date.now() - 60_000;
  const turn = (sec, model) =>
    fs.appendFileSync(
      file,
      [
        { type: 'user', timestamp: new Date(t0 + sec * 1000).toISOString(), message: { content: `soru ${sec}` } },
        { type: 'assistant', timestamp: new Date(t0 + sec * 1000 + 900).toISOString(), message: { id: `q${sec}`, model, usage: {}, content: [{ type: 'text', text: 'ok' }] } },
      ]
        .map((x) => JSON.stringify(x) + '\n')
        .join(''),
    );
  fs.writeFileSync(sess, JSON.stringify({ pid: process.pid, sessionId: id, cwd, status: 'idle' }));
  try {
    const c = new Collector();
    const q = new CommandQueue(null);
    q.add(id, 'one');
    q.add(id, 'two');
    const check = () => q.due(c.snapshot().sessions.filter((s) => s.id === id).map((s) => ({ ...s, control: 'bg:x' }))).map((x) => x.text);
    turn(1, 'claude-sonnet-5-5');
    assert.deepStrictEqual(check(), [], 'first sight');
    turn(10, 'claude-sonnet-5-5');
    assert.deepStrictEqual(check(), ['one']);
    assert.deepStrictEqual(check(), []);
    turn(20, '<synthetic>'); // "limit reached": sending the rest would only burn the queue
    assert.deepStrictEqual(check(), []);
    assert.deepStrictEqual(q.list(id), ['two']);
  } finally {
    fs.rmSync(sess, { force: true });
    fs.rmSync(file, { force: true });
  }
});

test('the queue waits when the limit error is in the transcript, and goes on after the reset', () => {
  const { CommandQueue } = require('../src/cmdqueue');
  const id = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeee01';
  const file = path.join(projDir, `${id}.jsonl`);
  const sess = path.join(sessDir, '10.json');
  const now = Date.now();
  const status = (s) => fs.writeFileSync(sess, JSON.stringify({ pid: process.pid, sessionId: id, cwd, status: s, statusUpdatedAt: now - 5000 }));
  const resetsAt = Math.floor(now / 1000) + 3600;
  const refusal = {
    type: 'assistant', timestamp: new Date(now - 5000).toISOString(), isApiErrorMessage: true, apiError: 'usage_limit_reached',
    quotaLimits: { resetsAt, rateLimitType: 'five_hour' }, message: { id: 'e1', model: '<synthetic>', content: [{ type: 'text', text: 'limit' }] },
  };
  try {
    const c = new Collector();
    const q = new CommandQueue(null);
    q.add(id, 'one');
    const limits = { enabled: true, fiveHour: { pct: 97, resetsAt: resetsAt * 1000 }, week: null };
    const check = (at) => q.due(c.snapshot().sessions.filter((s) => s.id === id).map((s) => ({ ...s, control: 'bg:x' })), limits, at).map((x) => x.text);
    fs.writeFileSync(file, reply + '\n');
    status('busy');
    assert.deepStrictEqual(check(now), []);
    fs.appendFileSync(file, JSON.stringify(refusal) + '\n');
    status('idle');
    assert.deepStrictEqual(check(now), []);
    assert.deepStrictEqual(q.list(id), ['one']);
    assert.deepStrictEqual(q.held, [id]);
    assert.deepStrictEqual(check(resetsAt * 1000 + 60_000), ['one']);
  } finally {
    fs.rmSync(sess, { force: true });
    fs.rmSync(file, { force: true });
  }
});

test('today: a reply copied into another transcript (a forked conversation) is counted once, like in the history', () => {
  const day = (c) => c.snapshot().today;
  const before = day(new Collector());
  assert.strictEqual(before.output, 50);
  const own = reply.replace('"m1"', '"m2"');
  const copy = path.join(projDir, 'fork.jsonl');
  fs.writeFileSync(copy, reply + '\n' + own + '\n');
  try {
    const c = new Collector();
    const after = day(c);
    assert.strictEqual(after.output, 100, 'm1 once, plus the reply only the fork has');
    assert.strictEqual(after.tokens, 300);
    assert.ok(Math.abs(after.cost - 2 * before.cost) < 1e-12);
    assert.strictEqual(after.byModel['Sonnet 5.5'].output, 100);
    assert.strictEqual(after.output, c.history(1).output);
  } finally {
    fs.rmSync(copy);
  }
});
