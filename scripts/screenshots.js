#!/usr/bin/env node
'use strict';
// Takes the README screenshots (docs/screenshots/*.png) from sample data, never from your own ~/.claude or projects.
// A throw-away folder gets sample projects (small git repositories), Claude Code session files and transcripts, a few
// weeks of past work for the Sezon tab, and a stand-in `claude` that only draws a sample screen when attached. The app
// then runs once per screenshot with HOME, CLAUDE_CONFIG_DIR and XDG_CONFIG_HOME pointing into that folder, through
// the development screenshot hooks (AGENTINAN_SHOT / AGENTINAN_EVAL, which a packaged app ignores).
//   node scripts/screenshots.js             all screenshots
//   node scripts/screenshots.js map chat    only these
//   KEEP=1 node scripts/screenshots.js      keep the sample folder (its path is printed)
// Nothing is sent anywhere and nothing outside the sample folder and docs/screenshots is written.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync, spawn } = require('child_process');

const REPO = path.join(__dirname, '..');
// SHOTS_OUT: write somewhere else (e.g. with AGENTINAN_SIZE=1000x640 for a narrow-window check)
const OUT = process.env.SHOTS_OUT ? path.resolve(process.env.SHOTS_OUT) : path.join(REPO, 'docs', 'screenshots');
const ELECTRON = path.join(REPO, 'node_modules', '.bin', 'electron');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'agentinan-demo-'));
const HOME = path.join(ROOT, 'home', 'demo');
const CLAUDE = path.join(HOME, '.claude');
const PROJECTS = path.join(HOME, 'projects');
const CONFIG = path.join(ROOT, 'config');
const DATA = path.join(CONFIG, 'agentinan'); // the app's userData
const SHOWN_HOME = '/home/demo'; // what the screenshots show instead of the temporary folder

const NOW = Date.now();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
const dayStart = (ms) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const weekStart = (ms) => {
  const d = new Date(dayStart(ms));
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
};
const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const hex = (n) => crypto.randomBytes(n).toString('hex');
let seq = 0;

// ---------------------------------------------------------------- transcripts

// One Claude Code transcript, written the way Claude Code writes them (only the fields Agentinan reads).
class Transcript {
  constructor(cwd, sid, model, { context = 30_000, light = false } = {}) {
    Object.assign(this, { cwd, sid, model, context, light, lines: [] });
  }
  rec(o, ts) {
    this.lines.push(
      JSON.stringify({
        ...o,
        timestamp: iso(ts),
        cwd: this.cwd,
        sessionId: this.sid,
        uuid: crypto.randomUUID(),
      }),
    );
  }
  user(text, ts) {
    this.rec({ type: 'user', message: { role: 'user', content: text } }, ts);
  }
  assistant(content, stop, ts) {
    seq++;
    // past work (light) costs next to nothing, so the top bar shows what the open sessions cost today
    const usage = this.light
      ? { input_tokens: 4, cache_read_input_tokens: 1500, output_tokens: 90 }
      : {
          input_tokens: 4,
          cache_creation_input_tokens: 600,
          cache_read_input_tokens: (this.context += 700 + (seq % 7) * 230),
          output_tokens: 160 + (seq % 5) * 80,
        };
    this.rec(
      {
        type: 'assistant',
        message: {
          id: `msg_demo_${seq}`,
          model: this.model,
          role: 'assistant',
          stop_reason: stop,
          content,
          usage,
        },
      },
      ts,
    );
  }
  tool(name, input, result, ts, pending = false) {
    const id = `toolu_demo_${++seq}`;
    this.assistant([{ type: 'tool_use', id, name, input }], 'tool_use', ts);
    if (!pending)
      this.rec(
        {
          type: 'user',
          message: {
            role: 'user',
            content: [{ type: 'tool_result', tool_use_id: id, content: result }],
          },
        },
        ts + 3000,
      );
  }
  say(text, ts) {
    this.assistant([{ type: 'text', text }], 'end_turn', ts);
  }
  // a prompt, its tool calls (the last one still running when `reply` is null) and the reply; returns when it ended
  turn(at, prompt, steps, reply) {
    this.user(prompt, at);
    let t = at + 6000;
    steps.forEach(([name, input, result], i) => {
      this.tool(name, input, result, t, reply === null && i === steps.length - 1);
      t += 20_000;
    });
    if (reply !== null) this.say(reply, t);
    return t;
  }
  save(file) {
    write(file, this.lines.join('\n') + '\n');
  }
}
const transcriptFile = (cwd, sid) => path.join(CLAUDE, 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'), `${sid}.jsonl`);

// ---------------------------------------------------------------- sample projects

const rd = (f, n) => ['Read', { file_path: f }, `${n} lines`];
const ed = (f) => ['Edit', { file_path: f, old_string: 'a', new_string: 'b' }, 'The file has been updated.'];
const wr = (f) => ['Write', { file_path: f, content: '…' }, 'File created successfully.'];
const sh = (command, out) => ['Bash', { command }, out];
const ASK = 'Bu proje ne işe yarıyor? Tek cümleyle anlat.';

// status: busy / waiting / idle. `kind: 'bg'` sessions can be driven from Agentinan (Terminal, Sohbet); the VS Code one
// is only watched. Each one's earlier turn is the same question sent to all of them from the Sohbet tab.
const SESSIONS = [
  {
    project: 'weather-app',
    model: 'claude-opus-5-5',
    status: 'busy',
    context: 61_000,
    answer: 'Şehir arayıp anlık hava durumunu ve 7 günlük tahmini gösteren bir React uygulaması; veriyi Open-Meteo API’sinden alıyor.',
    prompt: 'Hava durumu kartına saatlik tahmin ekle, önümüzdeki 12 saat yatay bir şerit olarak görünsün.',
    steps: [
      rd('src/components/WeatherCard.tsx', 84),
      rd('src/api/forecast.ts', 52),
      ed('src/api/forecast.ts'),
      wr('src/components/HourlyStrip.tsx'),
      ed('src/components/WeatherCard.tsx'),
      sh('npm test -- --run', '✓ 46 tests passed'),
    ],
    reply: null,
    subagent: { type: 'Explore', desc: 'Saatlik verinin geldiği yeri bul' },
  },
  {
    project: 'shop-api',
    model: 'claude-opus-5-5',
    status: 'waiting',
    waitingFor: 'Bash: npm run db:migrate',
    context: 88_000,
    answer: 'Bir e-ticaret sitesinin ürün, sepet ve sipariş işlerini yapan Express + PostgreSQL REST API’si.',
    prompt: 'Siparişlere indirim kodu desteği ekle; tabloya sütun lazımsa migration yaz.',
    steps: [
      rd('src/routes/orders.ts', 140),
      rd('db/schema.sql', 96),
      wr('db/migrations/014_discount_codes.sql'),
      ed('src/routes/orders.ts'),
      sh('npm run db:migrate', ''),
    ],
    reply: null,
  },
  {
    project: 'shop-api',
    name: 'api-testleri',
    model: 'claude-sonnet-5-5',
    status: 'busy',
    vscode: true,
    context: 34_000,
    prompt: 'Sepet uç noktaları için eksik testleri yaz.',
    steps: [rd('src/routes/cart.ts', 77), wr('test/cart.test.ts'), sh('npm test -- cart', '✓ 12 tests passed')],
    reply: null,
  },
  {
    project: 'blog',
    model: 'claude-sonnet-5-5',
    status: 'idle',
    context: 27_000,
    answer: 'Markdown yazılarından statik site üreten kişisel bir Astro blogu; GitHub Pages’e yayınlanıyor.',
    prompt: 'Yazı sayfalarına okuma süresi ekle.',
    steps: [
      rd('src/layouts/Post.astro', 61),
      wr('src/lib/readingTime.ts'),
      ed('src/layouts/Post.astro'),
      sh('npm run build', 'built 38 pages in 2.4s'),
      sh('git commit -am "Posts: show reading time"', '[main 4c1e9a2] Posts: show reading time'),
    ],
    reply:
      'Her yazının başlığının altında artık **okuma süresi** görünüyor (dakikada 200 kelimeyle hesaplanıyor). Derleme temiz, değişikliği commit ettim.',
  },
  {
    project: 'mobile-app',
    model: 'claude-opus-5-5',
    status: 'busy',
    context: 102_000,
    answer: 'Spor salonu üyelerinin antrenman planını takip ettiği bir React Native uygulaması (iOS ve Android).',
    prompt: 'Giriş ekranında klavye açılınca buton görünmüyor, düzelt.',
    steps: [rd('src/screens/LoginScreen.tsx', 118), ed('src/screens/LoginScreen.tsx'), sh('npx jest LoginScreen', '✓ 9 tests passed')],
    reply: null,
  },
  {
    project: 'docs-site',
    model: 'claude-sonnet-5-5',
    status: 'idle',
    context: 19_000,
    answer: 'Şirketin açık kaynak kütüphaneleri için Docusaurus ile yazılmış belge sitesi.',
    prompt: 'Kurulum sayfasındaki kırık bağlantıları bul.',
    steps: [sh('npx linkinator build --recurse', '3 broken links'), ed('docs/install.md'), ed('docs/cli.md')],
    reply:
      'Üç kırık bağlantı vardı: ikisi eski `v1` adreslerine, biri silinmiş bir başlığa gidiyordu. `install.md` ve `cli.md` dosyalarında düzelttim; tekrar taradım, kırık bağlantı kalmadı.',
  },
];

// ---------------------------------------------------------------- git repositories

const GIT_ENV = {
  ...process.env,
  HOME,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
};
const AUTHORS = [
  ['Demo', 'demo@example.com'],
  ['Deniz Kaya', 'deniz@example.com'],
];
function git(cwd, args, when = NOW, who = AUTHORS[0]) {
  const date = iso(when);
  const env = {
    ...GIT_ENV,
    GIT_AUTHOR_NAME: who[0],
    GIT_AUTHOR_EMAIL: who[1],
    GIT_COMMITTER_NAME: who[0],
    GIT_COMMITTER_EMAIL: who[1],
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
  };
  return execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', ...args], {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).toString();
}
function commit(dir, msg, when, files, who) {
  for (const [f, text] of Object.entries(files)) write(path.join(dir, f), text);
  git(dir, ['add', '-A'], when, who);
  git(dir, ['commit', '-q', '-m', msg], when, who);
}

// A small history: work on main, a merged feature branch, an open fix branch, a remote that is two commits behind,
// and some uncommitted changes.
function makeRepo(project, story) {
  const dir = path.join(PROJECTS, project);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init', '-q']);
  const base = NOW - 18 * DAY;
  let n = 0;
  const at = () => base + n++ * 0.9 * DAY;
  commit(dir, 'Initial commit', at(), {
    'README.md': `# ${project}\n`,
    'package.json': `{ "name": "${project}", "private": true }\n`,
  });
  for (const m of story.main) commit(dir, m, at(), { [`notes/${n}.md`]: `${m}\n` }, AUTHORS[n % 2]);
  git(dir, ['checkout', '-q', '-b', story.feature.branch]);
  for (const m of story.feature.commits) commit(dir, m, at(), { [`feature/${n}.md`]: `${m}\n` }, AUTHORS[1]);
  git(dir, ['checkout', '-q', 'main']);
  commit(dir, story.between, at(), { [`notes/${n}.md`]: `${story.between}\n` });
  git(dir, ['merge', '-q', '--no-ff', story.feature.branch, '-m', `Merge branch '${story.feature.branch}'`], at());
  git(dir, ['checkout', '-q', '-b', story.fix.branch]);
  commit(dir, story.fix.commit, at(), { [`fix/${n}.md`]: `${story.fix.commit}\n` }, AUTHORS[1]);
  git(dir, ['checkout', '-q', 'main']);
  const remote = path.join(ROOT, 'remotes', `${project}.git`);
  fs.mkdirSync(remote, { recursive: true });
  git(remote, ['init', '-q', '--bare']);
  git(dir, ['remote', 'add', 'origin', remote]);
  git(dir, ['push', '-q', '-u', 'origin', 'main', story.feature.branch]);
  for (const m of story.ahead) commit(dir, m, NOW - (story.ahead.length - story.ahead.indexOf(m)) * 25 * MIN, { [`notes/${n++}.md`]: `${m}\n` });
  for (const [f, text] of Object.entries(story.dirty)) write(path.join(dir, f), text);
}

const STORIES = {
  'weather-app': {
    main: [
      'Search: city autocomplete',
      'Current weather card',
      'Units: °C / °F switch',
      'Forecast: 7-day list',
      'Cache API responses for 10 minutes',
    ],
    feature: {
      branch: 'feature/dark-mode',
      commits: ['Theme: dark palette', 'Theme: follow the system setting', 'Theme: remember the choice'],
    },
    between: 'Fix: wind direction arrow pointed the wrong way',
    fix: {
      branch: 'fix/offline',
      commit: 'Show the last forecast when offline',
    },
    ahead: ['Forecast: fetch hourly data', 'HourlyStrip: first version'],
    dirty: {
      'src/components/HourlyStrip.tsx':
        'export function HourlyStrip({ hours }) {\n  return hours.slice(0, 12).map((h) => <Hour key={h.time} {...h} />);\n}\n',
      'src/components/WeatherCard.tsx':
        'import { HourlyStrip } from "./HourlyStrip";\n\nexport function WeatherCard({ data }) {\n  return (\n    <Card>\n      <Now {...data.now} />\n      <HourlyStrip hours={data.hourly} />\n    </Card>\n  );\n}\n',
    },
  },
  'shop-api': {
    main: [
      'Products: list and detail routes',
      'Cart: add / remove items',
      'Orders: checkout flow',
      'Auth: JWT sessions',
      'Rate limit the public routes',
    ],
    feature: {
      branch: 'feature/stock',
      commits: ['Stock: reserve items at checkout', 'Stock: release reservations after 15 minutes'],
    },
    between: 'Fix: rounding of VAT on order totals',
    fix: { branch: 'fix/slow-search', commit: 'Index products by name' },
    ahead: ['Orders: discount code column'],
    dirty: {
      'db/migrations/014_discount_codes.sql': 'ALTER TABLE orders ADD COLUMN discount_code text;\n',
    },
  },
  blog: {
    main: ['Layout and first post', 'RSS feed', 'Tags page', 'Syntax highlighting'],
    feature: {
      branch: 'feature/search',
      commits: ['Search: build an index at build time', 'Search: results page'],
    },
    between: 'Deploy to GitHub Pages',
    fix: { branch: 'fix/og-images', commit: 'Generate Open Graph images' },
    ahead: ['Posts: show reading time'],
    dirty: {},
  },
  'mobile-app': {
    main: ['Workout list screen', 'Exercise timer', 'Sync with the backend', 'Push notifications'],
    feature: {
      branch: 'feature/charts',
      commits: ['Progress charts', 'Charts: weekly and monthly view'],
    },
    between: 'Upgrade React Native',
    fix: {
      branch: 'fix/android-back',
      commit: 'Android back button closes the timer',
    },
    ahead: [],
    dirty: {
      'src/screens/LoginScreen.tsx':
        'export function LoginScreen() {\n  return <KeyboardAvoidingView behavior="padding">…</KeyboardAvoidingView>;\n}\n',
    },
  },
  'docs-site': {
    main: ['Docusaurus setup', 'Install guide', 'CLI reference', 'Versioned docs'],
    feature: { branch: 'feature/search', commits: ['Algolia search'] },
    between: 'Fix sidebar order',
    fix: { branch: 'fix/links', commit: 'Fix links to the v1 docs' },
    ahead: [],
    dirty: {},
  },
};

// ---------------------------------------------------------------- past work (the Sezon tab)

// Earlier sessions in each project: a few weeks of daily work (an unbroken streak), heavier this week.
function pastWork() {
  const projects = Object.keys(STORIES);
  const files = ['src/index.ts', 'src/app.tsx', 'src/api.ts', 'src/utils.ts', 'README.md', 'test/app.test.ts', 'src/styles.css', 'src/routes.ts'];
  const thisWeek = weekStart(NOW);
  const today = dayStart(NOW);
  const byProject = new Map(
    projects.map((p) => [p, new Transcript(path.join(PROJECTS, p), crypto.randomUUID(), 'claude-sonnet-5-5', { light: true })]),
  );
  for (let d = 20; d >= 0; d--) {
    const day = dayStart(today - d * DAY + 2 * HOUR); // DST-safe midnight
    const turns = day >= thisWeek ? 40 : 10 + (d % 5);
    // today: between 9:00 (or midnight) and a few minutes ago
    const from = day + (day === today ? Math.min(9 * HOUR, Math.max(0, NOW - day - 4 * HOUR)) : 9 * HOUR);
    const to = day === today ? NOW - 12 * MIN : day + 19 * HOUR;
    for (let i = 0; i < turns; i++) {
      const p = projects[(i * 7 + d) % projects.length];
      const tx = byProject.get(p);
      const steps = [
        rd(files[i % files.length], 40 + i),
        ed(files[(i + 3) % files.length]),
        ed(files[(i + 5) % files.length].replace('src/', `src/${i % 4}/`)),
      ];
      if (i % 3 === 0) steps.push(sh(`git commit -am "Update ${p}"`, `[main ${hex(4)}] Update ${p}`));
      if (i % 9 === 4) steps.push(sh('git push', 'To origin\n   main -> main'));
      tx.turn(from + ((to - from) * i) / turns, 'Devam et', steps, 'Tamam.');
    }
  }
  for (const tx of byProject.values()) tx.save(transcriptFile(tx.cwd, tx.sid));
}

// ---------------------------------------------------------------- the stand-in claude

const C = {
  dim: '\x1b[2m',
  bold: '\x1b[1m',
  reset: '\x1b[0m',
  green: '\x1b[32m',
  orange: '\x1b[38;5;209m',
  purple: '\x1b[38;5;141m',
  prompt: '\x1b[48;5;237m\x1b[38;5;252m',
};
function toolLine([name, input, result]) {
  const arg = input.file_path || input.command;
  const out =
    name === 'Read'
      ? `Read ${result}`
      : name === 'Write'
        ? `Wrote ${input.file_path}`
        : name === 'Edit'
          ? `Updated ${input.file_path}`
          : result || 'Running…';
  return [
    `${C.green}●${C.reset} ${C.bold}${name === 'Edit' ? 'Update' : name}${C.reset}(${arg})`,
    `  ${C.dim}⎿  ${out.split('\n')[0]}${C.reset}`,
    '',
  ];
}
// What `claude attach` would show for a session: its last prompt, the tool calls and the reply (or a spinner).
function screen(s) {
  const lines = ['', `${C.prompt}> ${s.prompt} ${C.reset}`, ''];
  const steps = s.reply === null ? s.steps.slice(0, -1) : s.steps;
  for (const st of steps) lines.push(...toolLine(st));
  if (s.reply === null)
    lines.push(
      `${C.orange}✻ ${s.status === 'waiting' ? 'Waiting for permission…' : 'Working…'}${C.reset} ${C.dim}(2m 41s · ↓ 4.2k tokens · esc to interrupt)${C.reset}`,
      '',
    );
  else lines.push(`● ${s.reply.replace(/\*\*/g, '')}`, '');
  lines.push('@RULE@', `${C.dim}>${C.reset} `, '@RULE@', `  ${C.purple}⏵⏵ auto mode on${C.reset}${C.dim} (shift+tab to cycle)${C.reset}`);
  return lines.join('\n') + '\n';
}
const FAKE_CLAUDE = `#!/bin/bash
# Stand-in for claude in the screenshot demo: "attach <job>" draws a sample screen, everything else does nothing.
[ "$1" = attach ] || exit 0
f="$HOME/.demo/screen-$2.txt"
[ -f "$f" ] || exit 0
stty -echo 2>/dev/null
draw() {
  local cols; cols=$(tput cols 2>/dev/null || echo 80)
  printf '\\033[2J\\033[H'
  while IFS= read -r line; do
    if [ "$line" = "@RULE@" ]; then printf '\\033[2m%s\\033[0m\\n' "$(printf '%*s' "$cols" '' | tr ' ' '-' | sed 's/-/─/g')"; else printf '%s\\n' "$line"; fi
  done < "$f"
}
trap draw WINCH
draw
while :; do sleep 0.3; done
`;

// ---------------------------------------------------------------- the sample world

const sleepers = [];
function build() {
  for (const [p, story] of Object.entries(STORIES)) makeRepo(p, story);
  pastWork();
  write(path.join(HOME, '.local', 'bin', 'claude'), FAKE_CLAUDE);
  fs.chmodSync(path.join(HOME, '.local', 'bin', 'claude'), 0o755);

  SESSIONS.forEach((s, i) => {
    const cwd = path.join(PROJECTS, s.project);
    const sid = crypto.randomUUID();
    const job = hex(4);
    // a live process for the session file to point at (Agentinan checks the pid in /proc)
    const proc = spawn('sleep', ['3600'], { stdio: 'ignore' });
    sleepers.push(proc);
    const tx = new Transcript(cwd, sid, s.model, { context: s.context });
    let t = NOW - 70 * MIN + i * 3 * MIN;
    if (s.answer) t = tx.turn(t, ASK, [], s.answer) + 8 * MIN;
    const started = NOW - (s.reply === null ? (s.status === 'waiting' ? 4 : 3) * MIN : 25 * MIN) - s.steps.length * 20_000;
    tx.turn(Math.max(t, started), s.prompt, s.steps, s.reply);
    const file = transcriptFile(cwd, sid);
    tx.save(file);
    if (s.subagent) {
      const dir = path.join(path.dirname(file), sid, 'subagents');
      const sub = new Transcript(cwd, sid, 'claude-sonnet-5-5', {
        light: true,
      });
      sub.tool('Grep', { pattern: 'hourly' }, '6 files', NOW - 40_000);
      sub.save(path.join(dir, 'agent-a1.jsonl'));
      write(
        path.join(dir, 'agent-a1.meta.json'),
        JSON.stringify({
          agentType: s.subagent.type,
          description: s.subagent.desc,
          finished: false,
        }),
      );
    }
    const sess = {
      pid: proc.pid,
      sessionId: sid,
      cwd,
      name: s.name || s.project,
      status: s.status,
      ...(s.waitingFor ? { waitingFor: s.waitingFor } : {}),
      startedAt: NOW - 2 * HOUR + i * MIN, // the map orders the orbits by start time
      statusUpdatedAt: s.status === 'idle' ? NOW - 6 * MIN : started,
      version: '2.3.0',
      ...(s.vscode ? { kind: 'interactive', entrypoint: 'claude-vscode' } : { kind: 'bg', jobId: job, entrypoint: 'cli' }),
    };
    write(path.join(CLAUDE, 'sessions', `${proc.pid}.json`), JSON.stringify(sess));
    if (!s.vscode) write(path.join(HOME, '.demo', `screen-${job}.txt`), screen(s));
    Object.assign(s, { id: sid, cwd, file: path.join(CLAUDE, 'sessions', `${proc.pid}.json`) });
  });

  // no desktop notifications from the demo
  write(
    path.join(DATA, 'settings.json'),
    JSON.stringify({
      notifyWaiting: false,
      notifyDone: false,
      notifyLimits: false,
      notifyXp: false,
    }),
  );
}

// ---------------------------------------------------------------- screenshots

const byProject = (p) => SESSIONS.find((s) => s.project === p && !s.vscode);
const PRELUDE = `
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const quiet = () => document.querySelectorAll('.sz-lvl, .sz-unlock, .toast').forEach((e) => e.remove());
  // the temporary folder is shown as /home/demo, also in what the page draws again later
  const scrub = () => {
    const from = ${JSON.stringify(HOME)};
    const to = ${JSON.stringify(SHOWN_HOME)};
    const it = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = it.nextNode()); ) if (n.nodeValue.includes(from)) n.nodeValue = n.nodeValue.split(from).join(to);
  };
  new MutationObserver(scrub).observe(document.body, { subtree: true, childList: true, characterData: true });
  scrub();
  // zoom the map out a little (a wheel turn on the label layer, which the camera controls listen to)
  const zoomOut = async (dy) => {
    const el = document.querySelector('.sun-label').parentElement;
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    await wait(1500);
  };
  // The planets keep moving: wait (up to 80 s) for a moment when all count labels are on screen (left of right),
  // clear of each other and of the sun, then stop drawing so the screenshot shows that moment.
  const holdMap = async (right, count) => {
    const apart = (a, b, m) => a.right + m < b.left || b.right + m < a.left || a.bottom + m < b.top || b.bottom + m < a.top;
    const good = () => {
      const ls = [...document.querySelectorAll('.planet-label')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
      if (ls.length < count) return false;
      const sl = document.querySelector('.sun-label').getBoundingClientRect();
      const cx = (sl.left + sl.right) / 2;
      const sun = { left: cx - 90, right: cx + 90, top: sl.top - 140, bottom: sl.bottom + 6 };
      if (!ls.every((r) => r.left > 110 && r.right < right - 30 && r.top > 110 && r.bottom < innerHeight - 100 && apart(r, sun, 0))) return false;
      return ls.every((a, i) => ls.every((b, j) => j <= i || apart(a, b, 14)));
    };
    for (let t = 0; t < 1600 && !good(); t++) await wait(50);
    window.requestAnimationFrame = () => 0;
  };
`;
const SPLIT_HIDE = ['api-testleri', 'docs-site'];
const HIDE = { split: SPLIT_HIDE };
const SHOTS = {
  map: () => `(async () => {
    window.dash.setTab('map');
    await wait(3000);
    await zoomOut(350);
    await holdMap(innerWidth, ${SESSIONS.length});
    quiet(); scrub();
  })()`,
  chat: () => `(async () => { window.dash.setTab('chat'); await wait(3000); quiet(); scrub(); })()`,
  // the map on the left, a session's terminal on the right (with fewer planets: the map has half the room)
  split: () => `(async () => {
    // nothing selected: the terminal shows the first session (weather-app) and the camera stays where it is
    window.dash.setTab('map');
    document.getElementById('splitBtn').click();
    await wait(2500);
    await zoomOut(650);
    await holdMap(document.querySelector('.view[data-view="terminal"]').getBoundingClientRect().left, ${SESSIONS.length - SPLIT_HIDE.length});
    quiet(); scrub();
  })()`,
  git: () => `(async () => {
    window.dash.setTab('git');
    await wait(1500);
    const sel = document.getElementById('gRepo');
    const want = ${JSON.stringify(path.join(PROJECTS, 'weather-app'))};
    if (sel && [...sel.options].some((o) => o.value === want)) { sel.value = want; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    await wait(1000);
    document.querySelector('#gMode [data-m="history"]').click();
    await wait(2000); quiet(); scrub();
  })()`,
  sezon: () => `(async () => { window.dash.setTab('xp'); await wait(3000); quiet(); scrub(); })()`,
};
// only with SHOTS_OUT (not in the docs): the terminal tab, and the map with the shell drawer open
const EXTRA = {
  terminal: () => `(async () => { window.dash.setTab('terminal'); await wait(3000); quiet(); scrub(); })()`,
  dock: () => `(async () => { window.dash.setTab('map'); document.getElementById('dockBtn').click(); await wait(3000); quiet(); scrub(); })()`,
  // the terminal of a session that waits for you (the longest header), and the map with a planet's card open
  waiting: () => `(async () => { await wait(2000); window.dash.select(${JSON.stringify(byProject('shop-api').id)}); window.dash.setTab('terminal'); await wait(3000); quiet(); scrub(); })()`,
  card: () => `(async () => { window.dash.setTab('map'); await wait(1500); window.dash.select(${JSON.stringify(byProject('weather-app').id)}); await wait(3000); quiet(); scrub(); })()`,
  // the top bar at its fullest: plan limits shown (the sample has none, so they are drawn here and kept)
  limits: () => `(async () => {
    window.dash.setTab('terminal');
    const el = document.getElementById('limits');
    const lim = (k, p, r) => '<span class="lim"><span class="lim-k">' + k + '</span><i><b style="width:' + p + '%"></b></i><span class="lim-v">' + p + '%</span><span class="lim-r">' + r + '</span></span>';
    el.innerHTML = lim('5s', 42, '2 sa 14 dk') + lim('hafta', 67, '3 gün 5 sa');
    Object.defineProperty(el, 'innerHTML', { set() {} });
    await wait(3000); quiet(); scrub();
  })()`,
};
if (process.env.SHOTS_OUT) Object.assign(SHOTS, EXTRA);

const LIVE_TOOLS = [
  ['Grep', { pattern: 'forecast' }, '4 files'],
  ['Read', { file_path: 'src/hooks/useForecast.ts' }, '38 lines'],
  ['Glob', { pattern: 'src/**/*.test.ts' }, '11 files'],
  ['Read', { file_path: 'src/theme.ts' }, '64 lines'],
  ['Bash', { command: 'npm run lint' }, 'no problems'],
];
function liveTick(k) {
  const busy = SESSIONS.filter((s) => s.status === 'busy');
  const s = busy[k % busy.length];
  const tx = new Transcript(s.cwd, s.id, s.model, {
    context: s.context + 4000,
  });
  const [name, input, result] = LIVE_TOOLS[k % LIVE_TOOLS.length];
  tx.tool(name, input, result, Date.now() - 3000);
  fs.appendFileSync(transcriptFile(s.cwd, s.id), tx.lines.join('\n') + '\n');
}

async function shoot(name) {
  fs.rmSync(path.join(DATA, 'Local Storage'), { recursive: true, force: true }); // start on the default tab, not split
  const hidden = SESSIONS.filter((s) => (HIDE[name] || []).includes(s.name || s.project));
  for (const s of hidden) fs.renameSync(s.file, s.file + '.off');
  const out = path.join(OUT, `${name}.png`);
  const env = {
    ...process.env,
    HOME,
    CLAUDE_CONFIG_DIR: CLAUDE,
    XDG_CONFIG_HOME: CONFIG,
    XDG_CACHE_HOME: path.join(ROOT, 'cache'),
  };
  env.XDG_DATA_HOME = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'); // your fonts
  Object.assign(env, {
    AGENTINAN_SHOT: out,
    AGENTINAN_EVAL: PRELUDE + SHOTS[name](),
    AGENTINAN_WAIT: '500',
  });
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(ELECTRON, ['.'], {
    cwd: REPO,
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let err = '';
  child.stderr.on('data', (d) => (err = (err + d).slice(-20_000)));
  let k = 0;
  const tick = setInterval(() => liveTick(k++), 1300);
  const kill = setTimeout(() => child.kill(), 150_000);
  await new Promise((r) => child.on('exit', r));
  clearInterval(tick);
  clearTimeout(kill);
  for (const s of hidden) fs.renameSync(s.file + '.off', s.file);
  const ok = fs.existsSync(out) && fs.statSync(out).mtimeMs > NOW;
  console.log(`${ok ? '✓' : '✗'} ${path.relative(REPO, out)}`);
  if (!ok)
    console.log(
      err
        .split('\n')
        .filter((l) => l && !/Gtk|dbus|libva/i.test(l))
        .slice(-8)
        .join('\n'),
    );
  return ok;
}

// scripts/measure.js runs the app on the same sample world
module.exports = { build, liveTick, sleepers, SESSIONS, ROOT, HOME, CLAUDE, CONFIG, DATA, REPO, ELECTRON };

let failed = 0;
if (require.main === module) (async () => {
  try {
    build();
    fs.mkdirSync(OUT, { recursive: true });
    const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SHOTS);
    for (const n of names) {
      if (!SHOTS[n]) {
        console.log(`? ${n} (choose from: ${Object.keys(SHOTS).join(', ')})`);
        failed++;
        continue;
      }
      if (!(await shoot(n))) failed++;
    }
  } finally {
    for (const p of sleepers) p.kill();
    if (process.env.KEEP) console.log(`sample folder kept: ${ROOT}`);
    else fs.rmSync(ROOT, { recursive: true, force: true });
  }
  process.exitCode = failed ? 1 : 0;
})();
