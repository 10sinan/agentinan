const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

// The endless (infinite) CSS animations are listed by hand in the rules that stop them, so a list can fall behind.
const dir = path.join(__dirname, '..', 'renderer', 'css');
const css = fs
  .readdirSync(dir)
  .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const list = (s) => s.split(',').map((x) => x.trim().replace(/\s+/g, ' '));
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selectors: list(m[1]), body: m[2] }));
const endless = rules.filter((r) => /animation:[^;]*\binfinite\b/.test(r.body)).flatMap((r) => r.selectors);

test('every endless animation stops under prefers-reduced-motion', () => {
  assert.ok(endless.length > 5, 'no endless animations found');
  const calm = /@media \(prefers-reduced-motion: reduce\) \{\s*([^{}]+)\{\s*animation: none;/.exec(css);
  const covered = new Set(list(calm[1]));
  // .xp-spin sits inside .xp-wrap, which css/xp.css calms as a whole
  assert.deepEqual(endless.filter((s) => s !== '.xp-spin' && !covered.has(s)), []);
});

test('every endless animation pauses while the window is unfocused', () => {
  const covered = new Set(rules.filter((r) => /animation-play-state: paused/.test(r.body)).flatMap((r) => r.selectors));
  const paused = (s) => (s.startsWith('body.') ? s.replace('body.', 'body.unfocused.') : `body.unfocused ${s}`);
  assert.deepEqual(endless.filter((s) => !covered.has(paused(s))), []);
});

test('low quality stops the busy card animations where they run', () => {
  const low = rules.filter((r) => /animation: none/.test(r.body)).flatMap((r) => r.selectors);
  const busy = endless.filter((s) => s.startsWith('.ml-'));
  assert.ok(busy.length, 'no busy card animations found');
  assert.deepEqual(busy.filter((s) => !low.includes(`body.low ${s}`)), []);
});
