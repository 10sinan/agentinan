const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { XpTracker } = require('../src/xp');
const { XpLedger } = require('../src/xpledger');

const at = (y, m, d, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const iso = (ms) => new Date(ms).toISOString();
const NOW = at(2026, 12, 3, 20); // a Thursday

// transcript records, as Claude Code writes them
const turnEnd = (id, ts, cwd = '/w/proj') => ({ type: 'assistant', timestamp: iso(ts), cwd, message: { id, model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'gizli sohbet' }] } });
const toolUse = (id, name, input, ts) => ({ type: 'assistant', timestamp: iso(ts), message: { id: `m-${id}`, model: 'claude-sonnet-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] } });
const toolResult = (id, ts) => ({ type: 'user', timestamp: iso(ts), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
const jsonl = (records) => records.map((r) => JSON.stringify(r)).join('\n') + '\n';

// three days in a row, with a commit and the same file written twice
const work = () => [
  turnEnd('m1', at(2026, 12, 1, 10), '/w/proj/.claude/worktrees/x'),
  turnEnd('m2', at(2026, 12, 2, 10)),
  toolUse('c1', 'Bash', { command: 'git commit -m a' }, at(2026, 12, 3, 9)),
  toolResult('c1', at(2026, 12, 3, 9, 1)),
  toolUse('e1', 'Edit', { file_path: '/w/proj/a.js' }, at(2026, 12, 3, 9, 2)),
  toolResult('e1', at(2026, 12, 3, 9, 3)),
  toolUse('e2', 'Edit', { file_path: '/w/proj/a.js' }, at(2026, 12, 3, 9, 4)),
  toolResult('e2', at(2026, 12, 3, 9, 5)),
  turnEnd('m3', at(2026, 12, 3, 10)),
];
const ev = (id, ts, more = {}) => ({ id, type: 'task', ts, project: 'proj', ...more });

// a temp folder with one transcript and room for the ledger
function setup(t, records = work()) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-ledger-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  t.mock.method(console, 'error', () => {});
  const projects = path.join(root, 'projects');
  fs.mkdirSync(path.join(projects, '-w-proj'), { recursive: true });
  const transcript = path.join(projects, '-w-proj', 'sid.jsonl');
  fs.writeFileSync(transcript, jsonl(records));
  const dir = path.join(root, 'xp');
  return { root, projects, transcript, dir, month: (m) => path.join(dir, `${m}.jsonl`), tracker: () => new XpTracker(projects, new XpLedger(dir)) };
}
const lines = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);

test('a deleted transcript keeps its XP, streak, badges and log, also after a restart', (t) => {
  const s = setup(t);
  const tr = s.tracker();
  const before = tr.compute(NOW).data;
  assert.strictEqual(before.streak.days, 3);
  assert.strictEqual(before.counts.files, 1);

  fs.rmSync(s.transcript);
  // other work comes in, so the picture is worked out again without the deleted transcript
  fs.writeFileSync(path.join(path.dirname(s.transcript), 'other.jsonl'), jsonl([turnEnd('n1', at(2026, 12, 3, 11))]));
  assert.strictEqual(tr.compute(NOW).data.counts.tasks, before.counts.tasks + 1, 'while running');

  fs.rmSync(path.join(path.dirname(s.transcript), 'other.jsonl'));
  const again = s.tracker().compute(NOW).data;
  assert.strictEqual(again.counts.tasks, before.counts.tasks + 1, 'after a restart');

  // the same work from the ledger alone gives exactly the same picture
  const s2 = setup(t);
  const live = s2.tracker().compute(NOW).data;
  fs.rmSync(s2.transcript);
  assert.deepStrictEqual(s2.tracker().compute(NOW).data, live);
});

test('an event in both the ledger and a transcript counts once, and is written once', (t) => {
  const s = setup(t);
  const a = s.tracker().compute(NOW).data;
  const text = fs.readFileSync(s.month('2026-12'), 'utf8');
  assert.deepStrictEqual(s.tracker().compute(NOW).data, a);
  assert.strictEqual(fs.readFileSync(s.month('2026-12'), 'utf8'), text);
});

test('without a ledger the tracker writes nothing', (t) => {
  const s = setup(t);
  new XpTracker(s.projects).compute(NOW);
  assert.deepStrictEqual(fs.readdirSync(s.root), ['projects']);
});

test('the ledger holds only what XP needs: no chat text, a path only for a written file; private to the user', (t) => {
  const s = setup(t);
  s.tracker().compute(NOW);
  const f = s.month('2026-12');
  const recs = lines(f).map((l) => JSON.parse(l));
  assert.deepStrictEqual(recs.find((r) => r.id === 't:m1'), { id: 't:m1', type: 'task', ts: at(2026, 12, 1, 10), project: 'proj' });
  assert.deepStrictEqual(Object.keys(recs.find((r) => r.type === 'file')), ['id', 'type', 'ts', 'project', 'path']);
  assert.ok(!fs.readFileSync(f, 'utf8').includes('gizli sohbet'));
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.strictEqual(fs.statSync(s.dir).mode & 0o777, 0o700);
});

test('each event goes to the file of its own local month, and only that file is written', (t) => {
  const tz = process.env.TZ;
  t.after(() => (tz === undefined ? delete process.env.TZ : (process.env.TZ = tz)));
  process.env.TZ = 'Asia/Tokyo'; // far from UTC, so a UTC month would show
  const s = setup(t);
  const l = new XpLedger(s.dir);
  l.add([ev('a', at(2026, 11, 30, 23, 59)), ev('b', at(2026, 12, 1, 0, 0))]);
  assert.deepStrictEqual(fs.readdirSync(s.dir).sort(), ['2026-11.jsonl', '2026-12.jsonl']);
  assert.strictEqual(JSON.parse(lines(s.month('2026-11'))[0]).id, 'a');
  assert.strictEqual(JSON.parse(lines(s.month('2026-12'))[0]).id, 'b');
  const ino = fs.statSync(s.month('2026-11')).ino;
  l.add([ev('c', at(2026, 12, 2))]);
  assert.strictEqual(fs.statSync(s.month('2026-11')).ino, ino);
  assert.strictEqual(lines(s.month('2026-12')).length, 2);
});

test('damaged lines are skipped but stay in the file byte for byte, also a half-written last line', (t) => {
  const s = setup(t);
  fs.mkdirSync(s.dir);
  const f = s.month('2026-12');
  const good = JSON.stringify(ev('ok', at(2026, 12, 1)));
  const bad = [
    '{broken',
    'null',
    '[]',
    '{"id":5,"type":"task","ts":1}',
    '{"id":"x","type":"__proto__","ts":1}',
    '{"id":"x","type":"task","ts":"1"}',
    '{"id":"x","type":"task","ts":1e300}',
    '{"id":"x","type":"file","ts":1,"path":7}',
  ];
  const raw = Buffer.concat([Buffer.from([good, ...bad].join('\n') + '\n'), Buffer.from([0xff, 0xfe, 0x0a]), Buffer.from('{"id":"half')]);
  fs.writeFileSync(f, raw);
  const l = new XpLedger(s.dir);
  assert.deepStrictEqual(l.events().map((e) => e.id), ['ok']);
  l.add([ev('new', at(2026, 12, 2))]);
  const after = fs.readFileSync(f);
  assert.ok(after.subarray(0, raw.length).equals(raw), 'what was there is untouched');
  assert.deepStrictEqual(new XpLedger(s.dir).events().map((e) => e.id), ['ok', 'new']);
});

test('a month that cannot be read is never overwritten; XP still shows, and it is caught up later', (t) => {
  const s = setup(t);
  // a folder in the file's place: reading fails with something other than "not there", also when run as root
  fs.mkdirSync(s.month('2026-12'), { recursive: true });
  const tr = s.tracker();
  const x = tr.compute(NOW).data;
  assert.strictEqual(x.counts.tasks, 3);
  assert.ok(fs.statSync(s.month('2026-12')).isDirectory());

  fs.rmdirSync(s.month('2026-12'));
  const old = JSON.stringify(ev('old', at(2026, 12, 1, 8))) + '\n';
  fs.writeFileSync(s.month('2026-12'), old);
  const later = tr.compute(NOW); // no transcript grew
  assert.strictEqual(later.changed, true);
  assert.strictEqual(later.restored, true, 'old events are not announced as news');
  assert.strictEqual(tr.compute(NOW).restored, false);
  assert.strictEqual(later.data.counts.tasks, 4, 'the month read late counts too');
  assert.ok(fs.readFileSync(s.month('2026-12'), 'utf8').startsWith(old));
  assert.strictEqual(new XpLedger(s.dir).events().length, tr.ledger.events().length);
});

test('a finished season that is read late reaches the page, although this week stays the same', (t) => {
  const s = setup(t);
  fs.mkdirSync(s.month('2026-10'), { recursive: true });
  // an older event keeps the badges and their dates as they are: only the finished season is new
  fs.writeFileSync(s.month('2026-09'), JSON.stringify(ev('first', at(2026, 9, 9, 12))) + '\n');
  const tr = s.tracker();
  const before = tr.compute(NOW).data;
  assert.strictEqual(tr.compute(NOW).changed, false);
  fs.rmdirSync(s.month('2026-10'));
  fs.writeFileSync(s.month('2026-10'), JSON.stringify(ev('old', at(2026, 10, 7, 12))) + '\n');
  const later = tr.compute(NOW);
  assert.strictEqual(later.changed, true);
  assert.strictEqual(later.data.past.length, before.past.length + 1);
});

test('a failed write keeps the events and tries again, although no transcript grew', (t) => {
  const s = setup(t);
  fs.writeFileSync(s.dir, 'in the way'); // the folder cannot be made
  const tr = s.tracker();
  assert.strictEqual(tr.compute(NOW).data.counts.tasks, 3);
  const reported = console.error.mock.callCount();
  assert.ok(reported > 0);
  assert.strictEqual(tr.compute(NOW).changed, false);
  assert.strictEqual(console.error.mock.callCount(), reported, 'the same failure is not reported again');
  fs.rmSync(s.dir);
  tr.compute(NOW);
  assert.strictEqual(lines(s.month('2026-12')).length, 6);
});

test('events that would not survive being read back are not written', (t) => {
  const s = setup(t);
  const l = new XpLedger(s.dir);
  l.add([ev('', NOW), ev('neg', -1), ev('nan', NaN), ev('odd', NOW, { type: 'other' }), ev('x'.repeat(5000), NOW)]);
  assert.strictEqual(l.events().length, 0);
  assert.ok(!fs.existsSync(s.dir));
});

test('other files in the folder are left alone', (t) => {
  const s = setup(t);
  fs.mkdirSync(s.dir);
  fs.writeFileSync(path.join(s.dir, 'notes.jsonl'), JSON.stringify(ev('no', NOW)) + '\n');
  fs.writeFileSync(path.join(s.dir, '2026-12.jsonl.bak'), JSON.stringify(ev('no2', NOW)) + '\n');
  assert.strictEqual(new XpLedger(s.dir).events().length, 0);
});

test('a folder that cannot be listed at first is read later', (t) => {
  const s = setup(t);
  fs.writeFileSync(s.dir, 'in the way');
  const l = new XpLedger(s.dir);
  assert.strictEqual(l.events().length, 0);
  fs.rmSync(s.dir);
  fs.mkdirSync(s.dir);
  fs.writeFileSync(s.month('2026-11'), JSON.stringify(ev('old', at(2026, 11, 5))) + '\n');
  assert.deepStrictEqual(l.events().map((e) => e.id), ['old']);
});

test('a month that comes back with an event that was waiting for it does not get that event twice', (t) => {
  const s = setup(t);
  fs.mkdirSync(s.month('2026-12'), { recursive: true });
  const l = new XpLedger(s.dir);
  l.add([ev('a', NOW), ev('b', NOW)]);
  fs.rmdirSync(s.month('2026-12'));
  fs.writeFileSync(s.month('2026-12'), JSON.stringify(ev('a', NOW)) + '\n');
  l.flush();
  assert.deepStrictEqual(lines(s.month('2026-12')).map((x) => JSON.parse(x).id), ['a', 'b']);
});

test('events read before another transcript failed are not forgotten', (t) => {
  const s = setup(t);
  const tr = s.tracker();
  tr.compute(NOW);
  const b = path.join(path.dirname(s.transcript), 'zz.jsonl'); // read after sid.jsonl
  fs.appendFileSync(s.transcript, jsonl([turnEnd('m4', at(2026, 12, 3, 12))]));
  fs.writeFileSync(b, jsonl([{ type: 'user', timestamp: iso(NOW), message: { role: 'user', content: 'selam' } }]));
  const open = fs.openSync;
  const mock = t.mock.method(fs, 'openSync', (f, ...a) => {
    if (f === b) throw Object.assign(new Error('EMFILE'), { code: 'EMFILE' });
    return open(f, ...a);
  });
  assert.throws(() => tr.compute(NOW), /EMFILE/);
  mock.mock.restore();
  assert.strictEqual(tr.compute(NOW).data.counts.tasks, 4);
  assert.ok(lines(s.month('2026-12')).some((x) => JSON.parse(x).id === 't:m4'));
});
