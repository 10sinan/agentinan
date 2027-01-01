const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-spend-'));
process.env.CLAUDE_CONFIG_DIR = home; // read when src/collector.js is loaded
const { Collector } = require('../src/collector');
const { SpendLog } = require('../src/spendlog');
test.after(() => fs.rmSync(home, { recursive: true, force: true }));

const DAY = 86400_000;
const reply = (id, ms, cwd, output) =>
  JSON.stringify({ type: 'assistant', timestamp: new Date(ms).toISOString(), cwd, message: { id, model: 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: output }, content: [] } }) + '\n';
const write = (file, text) => {
  const f = path.join(home, 'projects', '-w-shop', file);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
};
const round = (x) => JSON.parse(JSON.stringify(x, (k, v) => (typeof v === 'number' ? Math.round(v * 1e9) / 1e9 : v)));

test('deleting a conversation changes neither the spending history nor the total of today', () => {
  const now = Date.now();
  write('gone.jsonl', reply('m1', now, '/w/shop', 1000) + reply('m2', now - DAY, '/w/shop', 300));
  write('gone/subagents/agent-a.jsonl', reply('m3', now, '/w/shop', 50));
  write('fork.jsonl', reply('m1', now, '/w/shop', 1000) + reply('m4', now, '/w/shop', 7)); // it carries m1 as well
  const file = path.join(home, 'deleted-spend.json');
  const log = new SpendLog(file);
  const c = new Collector({ deletedSpend: () => log.rows });
  const look = (x) => {
    const h = x.history(7);
    for (const d of h.days) delete d.date;
    return round({ h, today: x.snapshot().today });
  };
  const before = look(c);
  assert.strictEqual(before.h.output, 1357);
  const spent = c.spendOf('gone', '/w/shop');
  c.purgeSession('gone', '/w/shop');
  assert.strictEqual(look(c).h.output, 1007, 'without the log it would be missing');
  log.add(spent);
  assert.deepStrictEqual(look(c), before);
  const again = new SpendLog(file); // after a restart
  assert.deepStrictEqual(look(new Collector({ deletedSpend: () => again.rows })), before);
  assert.ok(!/m1|m2|m3|gone/.test(fs.readFileSync(file, 'utf8')), 'no ids in the file');
});

test('spend log: sums per day, model and project; old and broken rows are dropped', () => {
  const file = path.join(home, 'log.json');
  const row = { day: '2027-1-1', model: 'Opus 5', project: 'shop', tokens: 10, output: 4, cost: 0.5 };
  const now = new Date(2027, 0, 2).getTime();
  fs.writeFileSync(file, JSON.stringify([row, null, 5, { ...row, day: 'x' }, { ...row, cost: -1 }]));
  const log = new SpendLog(file);
  assert.deepStrictEqual(log.rows, [row]);
  log.add([row, { ...row, project: 'web' }, { ...row, day: '2026-1-1' }], now);
  assert.deepStrictEqual(log.rows, [{ ...row, tokens: 20, output: 8, cost: 1 }, { ...row, project: 'web' }]);
  fs.writeFileSync(file, '{broken');
  assert.deepStrictEqual(new SpendLog(file).rows, []);
});
