const test = require('node:test');
const assert = require('node:assert');
const S = require('../renderer/strange.js');

const RANKS = [
  { level: 1, name: 'a' },
  { level: 27, name: 'b', odd: 'wormhole' },
  { level: 30, name: 'c', odd: 'twin' },
  { level: 33, name: 'd', odd: 'rewind' },
  { level: 37, name: 'e', odd: 'eye' },
];
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} is not ${b}`);

test('unlocked: every strange rank adds its event and the earlier ones stay', () => {
  assert.deepStrictEqual(S.unlocked(26, RANKS), []);
  assert.deepStrictEqual(S.unlocked(27, RANKS), ['wormhole']);
  assert.deepStrictEqual(S.unlocked(40, RANKS), ['wormhole', 'twin', 'rewind', 'eye']);
  assert.deepStrictEqual(S.unlocked(40, undefined), []);
});

test('step: waits, starts one event when allowed, ends it, then waits for minutes', () => {
  const st = S.make();
  let secs = 0;
  while (!st.kind && secs < 1000) S.step(st, (secs++, 1), ['twin'], true, () => 0.5);
  assert.ok(secs >= 20 && secs <= 90, `the first one comes soon (${secs} s)`);
  let run = 0;
  while (st.kind) S.step(st, 0.5, ['twin'], true, () => 0.5), (run += 0.5);
  assert.ok(Math.abs(run - S.SECONDS.twin) <= 0.5);
  assert.ok(st.wait >= 120, 'then minutes pass');
});

test('step: nothing starts while it may not, and a running event ends at once when it is switched off', () => {
  const st = S.make();
  for (let i = 0; i < 500; i++) S.step(st, 1, ['twin'], false);
  assert.strictEqual(st.kind, null, 'not allowed to start');
  S.step(st, 0.1, ['twin'], true);
  assert.strictEqual(st.kind, 'twin', 'starts as soon as it may');
  S.step(st, 0.1, [], true);
  assert.strictEqual(st.kind, null, 'switched off');
  for (let i = 0; i < 500; i++) S.step(st, 1, [], true);
  assert.strictEqual(st.kind, null, 'nothing unlocked');
});

test('soon: the event of a rank just reached comes first; the same one is not repeated when there is a choice', () => {
  const st = S.make();
  S.soon(st, 'eye');
  for (let i = 0; i < 6 && !st.kind; i++) S.step(st, 1, ['wormhole', 'eye'], true, () => 0);
  assert.strictEqual(st.kind, 'eye');
  S.stop(st);
  st.wait = 0;
  S.step(st, 0.1, ['wormhole', 'eye'], true, () => 0.999);
  assert.strictEqual(st.kind, 'wormhole');
});

test('wormhole: from its place into the sun, out on the other side, and back to its place', () => {
  const a = S.wormhole(0);
  const z = S.wormhole(1);
  near(a.dist, 1, 'starts in place');
  near(a.turn, 0, 'starts in place');
  near(a.size, 1, 'full size');
  near(z.dist, 1, 'ends in place');
  near(z.turn, Math.PI * 2, 'a full turn is the same place');
  near(z.size, 1, 'full size again');
  near(S.wormhole(0.46).dist, 0, 'inside the sun');
  const out = S.wormhole(0.55);
  assert.ok(out.dist > 0 && Math.abs(out.turn - Math.PI) < 0.3, 'comes out opposite to where it went in');
});

test('rewind and comet: end where they began, having gone backwards', () => {
  near(S.rewind(0), 0, 'start');
  near(S.rewind(1), 0, 'end');
  assert.ok(S.rewind(0.65) < -0.8);
  for (let k = 0; k <= 1; k += 0.01) assert.ok(S.rewind(k) <= 0, `never ahead (${k})`);
  near(S.comet(0), 0, 'start');
  near(S.comet(1), -Math.PI * 2, 'one lap backwards');
});

test('lid and fade: closed at both ends, open between, with blinks', () => {
  for (const f of [S.lid, S.fade]) {
    near(f(0), 0, 'start');
    near(f(1), 0, 'end');
  }
  assert.ok(S.lid(0.25) > 0.99 && S.fade(0.5) > 0.99);
  let blinks = 0;
  for (let k = 0.15; k < 0.85; k += 0.001) if (S.lid(k) < 0.1 && S.lid(k - 0.001) >= 0.1) blinks++;
  assert.ok(blinks >= 2, `${blinks} blinks`);
});

test('glitch: same length, spaces kept, the plain name at both ends', () => {
  assert.strictEqual(S.glitch('Zaman Kırılması', 0, () => 0.5), 'Zaman Kırılması');
  assert.strictEqual(S.glitch('Zaman Kırılması', 1, () => 0.5), 'Zaman Kırılması');
  const g = S.glitch('Zaman Kırılması', 0.5, () => 0.1);
  assert.strictEqual([...g].length, 15);
  assert.strictEqual(g[5], ' ');
  assert.notStrictEqual(g, 'Zaman Kırılması');
});
