// The Sohbet view's text: escaping (renderer/chattext.js) and how a prompt is read from a transcript record
// (src/collector.js promptText, stripPasteTags, looksInjected).
const test = require('node:test');
const assert = require('node:assert');
const { esc, md } = require('../renderer/chattext.js');
const { promptText, stripPasteTags, looksInjected } = require('../src/collector');

const ATTACKS = [
  '<img src=x onerror=alert(1)>',
  '<script>alert(1)</script>',
  '"><svg onload=alert(1)>',
  "' onmouseover='alert(1)",
  '<a href="javascript:alert(1)">x</a>',
  '&lt;b&gt; already escaped',
];

// no tag other than the ones md() adds, and no unescaped quote that could leave an attribute
const tagsIn = (html) => (html.match(/<\/?[a-z][^>]*>/gi) || []).map((t) => t.toLowerCase());

test('esc: every character that matters in HTML or an attribute is escaped', () => {
  assert.strictEqual(esc(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;');
  assert.strictEqual(esc(null), '');
  assert.strictEqual(esc(undefined), '');
  assert.strictEqual(esc(0), '0');
  assert.strictEqual(esc({}), '[object Object]');
  for (const a of ATTACKS) {
    assert.deepStrictEqual(tagsIn(esc(a)), [], a);
    assert.ok(!/["'<>]/.test(esc(a)), a);
  }
  assert.strictEqual(esc('&lt;'), '&amp;lt;', 'escaped once more, so it shows as typed');
});

test('md: only <b> and <code> come out, whatever the reply contains', () => {
  assert.strictEqual(md('a **b** `c`'), 'a <b>b</b> <code>c</code>');
  for (const a of ATTACKS) {
    for (const wrapped of [a, `**${a}**`, `\`${a}\``, `**\`${a}\`**`, `\`**${a}**\``]) {
      const tags = tagsIn(md(wrapped));
      assert.ok(tags.every((t) => ['<b>', '</b>', '<code>', '</code>'].includes(t)), `${wrapped} → ${md(wrapped)}`);
    }
  }
  assert.strictEqual(md('**<i>x</i>**'), '<b>&lt;i&gt;x&lt;/i&gt;</b>');
});

test('md: bold and code do not cross lines, unclosed marks stay as typed', () => {
  assert.strictEqual(md('**a\nb**'), '**a\nb**');
  assert.strictEqual(md('`a\nb`'), '`a\nb`');
  assert.strictEqual(md('**open'), '**open');
  assert.strictEqual(md('2 * 3 ** 4'), '2 * 3 ** 4');
  assert.strictEqual(md(''), '');
  assert.strictEqual(md(null), '');
});

test('stripPasteTags: the <pasted_content> wrapper goes, its text and other tags stay', () => {
  assert.strictEqual(stripPasteTags('look:\n<pasted_content id="ab12">\nhello\n</pasted_content id="ab12">\nok'), 'look:\nhello\nok');
  assert.strictEqual(stripPasteTags('<pasted_content id="1">a</pasted_content id="1"> and <pasted_content id="2">b</pasted_content id="2">'), 'a and b');
  assert.strictEqual(stripPasteTags('<pasted_content>x</pasted_content>'), 'x', 'without an id too');
  assert.strictEqual(stripPasteTags('<b>keep</b> <pasted_contentx>'), '<b>keep</b> <pasted_contentx>', 'only that tag name');
  assert.strictEqual(stripPasteTags('<pasted_content id="1"><script>alert(1)</script></pasted_content id="1">'), '<script>alert(1)</script>', 'the inside is text: esc() handles it on the page');
});

test('promptText: a typed prompt is text blocks joined; a tool result is not a prompt', () => {
  assert.strictEqual(promptText('  hi  '), 'hi');
  assert.strictEqual(promptText([{ type: 'text', text: 'a' }, { type: 'image' }, { type: 'text', text: 'b' }]), 'a b');
  assert.strictEqual(promptText([{ type: 'text', text: 'a' }, { type: 'tool_result', content: 'x' }]), '');
  assert.strictEqual(promptText([{ type: 'text', text: '' }]), '');
  for (const odd of [undefined, null, 42, {}, []]) assert.strictEqual(promptText(odd), '', String(odd));
});

test('looksInjected: harness blocks are not prompts, a prompt that only mentions one is', () => {
  for (const t of ['<system-reminder>x', '  <command-name>/clear', '<local-command-stdout>', '<task-notification>', '<bash-input>ls', '<user-prompt-submit-hook>']) assert.ok(looksInjected(t), t);
  for (const t of ['what is <system-reminder>?', 'hello', '<b>bold</b>', '']) assert.ok(!looksInjected(t), t);
});
