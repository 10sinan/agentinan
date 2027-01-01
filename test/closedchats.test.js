const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ClosedChats } = require('../src/closedchats');
const { searchChats } = require('../renderer/chatsearch');

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-closed-'));
test.after(() => fs.rmSync(base, { recursive: true, force: true }));
const folder = (name) => {
  const d = path.join(base, 'work', name);
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const at = (min) => new Date(Date.UTC(2027, 0, 1, 10, min)).toISOString();
const user = (cwd, content, min, extra = {}) => ({ type: 'user', cwd, entrypoint: 'cli', timestamp: at(min), message: { role: 'user', content }, ...extra });
const reply = (cwd, text, min) => ({ type: 'assistant', cwd, entrypoint: 'cli', timestamp: at(min), message: { id: `m${min}`, model: 'claude-opus-5', content: [{ type: 'text', text }] } });
let n = 0;
function world() {
  const proj = path.join(base, `projects-${++n}`);
  const write = (id, cwd, records) => {
    const dir = path.join(proj, cwd.replace(/[^A-Za-z0-9]/g, '-'));
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${id}.jsonl`);
    fs.writeFileSync(file, records.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n');
    return file;
  };
  return { chats: new ClosedChats(proj), write, proj };
}

test('closed chats: newest first, with name, project and latest prompt; open ones are left out', () => {
  const { chats, write } = world();
  const api = folder('api');
  const web = folder('web');
  write('old', api, [user(api, 'first', 1), reply(api, 'ok', 2), { type: 'custom-title', customTitle: 'Giriş hatası' }]);
  write('new', web, [user(web, 'fix the header', 5), reply(web, 'ok', 6)]);
  write('open', web, [user(web, 'still going', 9)]);
  assert.deepStrictEqual(chats.list(new Set(['open'])), [
    { id: 'new', name: 'web', project: 'web', cwd: web, lastPrompt: 'fix the header', at: Date.parse(at(6)), gone: false },
    { id: 'old', name: 'Giriş hatası', project: 'api', cwd: api, lastPrompt: 'first', at: Date.parse(at(2)), gone: false },
  ]);
});

test('closed chats: only the two ends of a big file are read', () => {
  const { chats, write } = world();
  const api = folder('api');
  const filler = Array.from({ length: 40 }, (_, i) => reply(api, 'ş'.repeat(20_000), 10 + (i % 20)));
  const file = write('big', api, [user(api, 'start', 1), { type: 'ai-title', aiTitle: 'middle' }, ...filler, user(api, 'the last wish', 50), { type: 'custom-title', customTitle: 'Büyük' }]);
  assert.ok(fs.statSync(file).size > 1_000_000);
  const real = fs.readSync;
  let bytes = 0;
  fs.readSync = (...a) => {
    const r = real(...a);
    bytes += r;
    return r;
  };
  try {
    const [c] = chats.list();
    assert.deepStrictEqual([c.name, c.lastPrompt, c.cwd], ['Büyük', 'the last wish', api]);
    assert.ok(bytes <= 256 * 1024, `${bytes} bytes read`);
    bytes = 0;
    chats.list();
    assert.strictEqual(bytes, 0, 'an unchanged file is not read again');
  } finally {
    fs.readSync = real;
  }
});

test('closed chats: programs, empty ones and broken files are left out', () => {
  const { chats, write, proj } = world();
  const api = folder('api');
  write('sdk', api, [user(api, 'summarize', 1, { entrypoint: 'sdk-cli' })]);
  write('empty', api, [user(api, '<command-name>/clear</command-name>', 1)]);
  write('broken', api, ['{not json', '[1,2]', 'null', '{"type":"user","cwd":7,"message":5}']);
  write('no good id!', api, [user(api, 'x', 1)]);
  write('relative', 'api', [user('api', 'x', 1)]);
  fs.symlinkSync(write('real', api, [user(api, 'x', 1)]), path.join(proj, 'link.jsonl'));
  assert.deepStrictEqual(chats.list().map((c) => c.id), ['real']);
  assert.deepStrictEqual(new ClosedChats(path.join(base, 'nowhere')).list(), []);
});

test('closed chats: the folder is the one the chat is stored under; a deleted one is marked', () => {
  const { chats, write } = world();
  const repo = folder('repo');
  const tree = path.join(repo, '.claude', 'worktrees', 'x');
  // the session began in the repository and moved to a worktree that no longer exists
  write('moved', tree, [user(repo, 'go', 1), user(tree, 'on', 2), user(path.join(tree, 'src'), 'sub', 3)]);
  const [c] = chats.list();
  assert.deepStrictEqual([c.cwd, c.project, c.gone], [tree, 'repo', true]);
});

test('search: every word, in the name, folder or prompt, whatever the case', () => {
  const list = [
    { name: 'API hatası', cwd: '/w/shop', lastPrompt: 'IŞIK temasını düzelt' },
    { name: 'web', cwd: '/w/İstanbul', lastPrompt: '' },
  ];
  const names = (q) => searchChats(list, q).map((c) => c.name);
  assert.deepStrictEqual(names(''), ['API hatası', 'web']);
  assert.deepStrictEqual(names('api shop'), ['API hatası']);
  assert.deepStrictEqual(names('ışık'), ['API hatası']);
  assert.deepStrictEqual(names('istanbul'), ['web']);
  assert.deepStrictEqual(names('api istanbul'), []);
});
