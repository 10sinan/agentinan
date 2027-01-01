// Reads Claude Code's own files under ~/.claude and turns them into a snapshot for the UI. The only writes are the ones
// the user asks for: rename() appends a title record to a transcript, purgeSession() removes everything a session left.
//   sessions/<pid>.json                      one per running Claude Code process: cwd, status (busy / idle / waiting)
//   projects/<dir>/<sessionId>.jsonl          the transcript: prompts, replies with token usage, tool calls
//   projects/<dir>/<sessionId>/subagents/     each subagent's own transcript and a .meta.json
const fs = require('fs');
const path = require('path');
const os = require('os');
const { costOf, prettyModel } = require('./pricing');
const { realInside } = require('./safepath');

const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const SESS_DIR = path.join(CLAUDE_DIR, 'sessions');
const PROJ_DIR = path.join(CLAUDE_DIR, 'projects');
const CHUNK = 4 * 1024 * 1024;
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/; // session and job ids: they end up in file paths and shell arguments
const STATUS_RE = /^[a-z][a-z0-9_-]{0,19}$/i; // busy / idle / waiting; it ends up in CSS class names

const dayKey = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

// The project a folder belongs to; a worktree (…/repo/.claude/worktrees/x) counts as its repository.
function projectName(cwd) {
  if (!cwd) return '(bilinmiyor)';
  const m = /^(.*?)[\\/]\.claude[\\/]worktrees[\\/]/.exec(cwd);
  return path.basename(m ? m[1] : cwd) || '(bilinmiyor)';
}

const emptyUsage = () => ({ input: 0, output: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 });

function usageOf(u) {
  const out = emptyUsage();
  if (!u) return out;
  out.input = u.input_tokens || 0;
  out.output = u.output_tokens || 0;
  out.cacheRead = u.cache_read_input_tokens || 0;
  const cc = u.cache_creation;
  if (cc && (cc.ephemeral_1h_input_tokens != null || cc.ephemeral_5m_input_tokens != null)) {
    out.cacheWrite1h = cc.ephemeral_1h_input_tokens || 0;
    out.cacheWrite5m = cc.ephemeral_5m_input_tokens || 0;
  } else {
    out.cacheWrite5m = u.cache_creation_input_tokens || 0;
  }
  return out;
}

const addUsage = (a, b) => {
  for (const k in a) a[k] += b[k];
  return a;
};
const totalTokens = (u) => u.input + u.output + u.cacheWrite5m + u.cacheWrite1h + u.cacheRead;

function clip(s, n) {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
// the same, but line breaks stay (a reply read as a message)
function clipText(s, n) {
  s = String(s || '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
const CHAT_TURNS = 12; // prompt and reply pairs kept per conversation for the Sohbet view

const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

// A Bash command that commits or pushes (the map launches a comet for it). Push wins when a command does both.
function gitAction(cmd) {
  if (typeof cmd !== 'string') return null;
  const parts = cmd.split(/&&|\|\||[;|\n]/);
  if (parts.some((x) => /^\s*git\b(\s+-\S+(\s+\S+)?)*\s+push\b/.test(x))) return 'push';
  if (parts.some((x) => /^\s*git\b(\s+-\S+(\s+\S+)?)*\s+commit\b/.test(x))) return 'commit';
  return null;
}

function toolBrief(name, input) {
  if (!input || typeof input !== 'object') return '';
  const base = (p) => (p ? path.basename(String(p)) : '');
  switch (name) {
    case 'Bash':
      return clip(input.description || input.command, 60);
    case 'Read':
    case 'Edit':
    case 'Write':
    case 'MultiEdit':
      return base(input.file_path);
    case 'NotebookEdit':
      return base(input.notebook_path);
    case 'Grep':
    case 'Glob':
      return clip(input.pattern, 40);
    case 'WebFetch':
      try {
        return new URL(input.url).host;
      } catch {
        return clip(input.url, 40);
      }
    case 'WebSearch':
      return clip(input.query, 50);
    case 'Agent':
    case 'Task':
      return clip(input.description || input.subagent_type, 50);
    default:
      return clip(input.description || input.file_path || input.query || '', 40);
  }
}

// Text a person typed, not tool results or the harness's own injected blocks.
// Pasted text reaches the transcript wrapped in <pasted_content id="…"> … </pasted_content id="…">: keep the text only.
const stripPasteTags = (t) => t.replace(/<\/?pasted_content\b[^>]*>\n?/g, '').trim();

function promptText(content) {
  if (typeof content === 'string') return stripPasteTags(content);
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const c of content) {
    if (!c || typeof c !== 'object') continue;
    if (c.type === 'tool_result') return '';
    if (c.type === 'text' && typeof c.text === 'string' && c.text) parts.push(c.text);
  }
  return stripPasteTags(parts.join(' '));
}

// The record Claude Code writes when the plan's limit refuses a request (seen in 2.1.337 – 2.1.358). The 5-hour and the
// weekly limit stop the whole account; others (one model's weekly limit) only the sessions that use that model.
function limitHit(quota, at) {
  const r = Number(quota?.resetsAt) || 0;
  return { at, resetsAt: r < 1e12 ? r * 1000 : r, account: ['five_hour', 'seven_day'].includes(quota?.rateLimitType), continues: false };
}

const looksInjected = (t) => /^\s*<(system-reminder|browser_instruction|command-|local-command|ide_|bash-|task-notification|user-prompt)/.test(t);

class Transcript {
  constructor(file) {
    this.file = file;
    this.offset = 0;
    this.rest = Buffer.alloc(0);
    this.ino = null;
    this.reset();
  }

  reset() {
    this.offset = 0;
    this.rest = Buffer.alloc(0);
    this.msgs = new Map(); // message id → { day, model, usage }
    this.model = null;
    this.aiTitle = null;
    this.customTitle = null;
    this.lastPrompt = '';
    this.lastPromptAt = 0; // when the latest prompt was typed: the start of the current turn
    this.lastReplyAt = 0; // Claude's latest reply; error notices Claude Code writes itself (a limit, a failed request) don't count
    this.unanswered = false; // nothing came after the latest prompt. Esc also ends that way: Claude Code writes "[Request interrupted by user…]" as a prompt, or nothing at all when no reply had begun
    this.limitHit = null; // Claude's latest answer was "you've hit your limit": { at, resetsAt, account, continues }
    this.lastText = '';
    this.chat = []; // { you, at, claude, claudeAt }: the latest turns, for the Sohbet view
    this.chatRev = 0; // grows whenever chat changes, so the page knows when to ask for it again
    this.context = 0;
    this.recentTools = [];
    this.pending = new Map();
    this.toolCount = 0;
    this.files = new Set();
    this.edited = new Map(); // file → time of the last write to it (Edit / Write / …), newest last
    this.lastActivity = 0;
    this.cwd = '';
    this.firstTs = 0;
    this.minutes = new Set(); // minutes (ms / 60000) with any activity: the map's replay of the day
  }

  mark(ts) {
    if (!ts) return;
    if (!this.firstTs || ts < this.firstTs) this.firstTs = ts;
    this.minutes.add(Math.floor(ts / 60000));
  }

  update() {
    let st;
    try {
      st = fs.statSync(this.file);
    } catch {
      return false;
    }
    if (this.ino !== null && (st.ino !== this.ino || st.size < this.offset)) this.reset();
    this.ino = st.ino;
    if (st.size === this.offset) return false;
    const fd = fs.openSync(this.file, 'r');
    try {
      while (this.offset < st.size) {
        const len = Math.min(CHUNK, st.size - this.offset);
        const buf = Buffer.alloc(len);
        const n = fs.readSync(fd, buf, 0, len, this.offset);
        if (n <= 0) break;
        this.offset += n;
        let data = this.rest.length ? Buffer.concat([this.rest, buf.subarray(0, n)]) : buf.subarray(0, n);
        const nl = data.lastIndexOf(10);
        if (nl < 0) {
          this.rest = Buffer.from(data);
          continue;
        }
        this.rest = Buffer.from(data.subarray(nl + 1));
        const text = data.toString('utf8', 0, nl);
        for (const line of text.split('\n')) this.line(line);
      }
    } finally {
      fs.closeSync(fd);
    }
    return true;
  }

  line(line) {
    if (!line || line.startsWith('{"type":"api-request') || line.startsWith('{"type":"file-history')) return;
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      return;
    }
    // untrusted input: a record that isn't an object, or has odd fields, is skipped on its own
    if (!j || typeof j !== 'object' || Array.isArray(j)) return;
    try {
      this.record(j);
    } catch {}
  }

  record(j) {
    const ts = j.timestamp ? Date.parse(j.timestamp) : 0;
    if (j.cwd && typeof j.cwd === 'string') this.cwd = j.cwd;
    switch (j.type) {
      case 'ai-title':
        if (typeof j.aiTitle === 'string' && j.aiTitle) this.aiTitle = j.aiTitle;
        return;
      case 'custom-title':
        if (typeof j.customTitle === 'string' && j.customTitle) this.customTitle = j.customTitle;
        return;
      case 'last-prompt':
        if (typeof j.lastPrompt === 'string' && j.lastPrompt && !looksInjected(j.lastPrompt)) this.lastPrompt = clip(j.lastPrompt, 300);
        return;
      case 'assistant':
        return this.assistant(j, ts);
      case 'user':
        return this.user(j, ts);
      case 'system':
        // an interactive session goes on with the stopped task by itself after the reset, unless the user cancels that
        if (this.limitHit && !j.isSidechain && j.subtype === 'informational' && typeof j.content === 'string') {
          if (/continue automatically/i.test(j.content)) this.limitHit.continues = true;
          else if (/continue cancelled/i.test(j.content)) this.limitHit.continues = false;
        }
        return;
      case 'attachment':
        // a prompt typed while Claude was working: Claude Code queues it and writes it as an attachment, never as a
        // user record, so without this it would be missing from the conversation
        if (j.attachment && j.attachment.type === 'queued_command' && !j.isMeta && !j.isSidechain) {
          this.mark(ts);
          this.prompt(promptText(j.attachment.prompt), ts);
        }
        return;
    }
  }

  assistant(j, ts) {
    const m = j.message || {};
    if (ts) this.lastActivity = Math.max(this.lastActivity, ts);
    this.mark(ts);
    if (!j.isSidechain) this.unanswered = false;
    if (ts && !j.isSidechain && m.model !== '<synthetic>') {
      this.lastReplyAt = Math.max(this.lastReplyAt, ts);
      this.limitHit = null;
    }
    if (ts && !j.isSidechain && j.isApiErrorMessage === true && j.apiError === 'usage_limit_reached') this.limitHit = limitHit(j.quotaLimits, ts);
    if (typeof m.model === 'string' && m.model && m.model !== '<synthetic>') this.model = m.model;
    if (m.id && m.usage && m.model !== '<synthetic>') {
      const u = usageOf(m.usage);
      // A reply is written as several records (one per content block) that repeat its usage; the last one wins.
      this.msgs.set(m.id, { day: dayKey(ts || Date.now()), model: m.model, usage: u });
      if (!j.isSidechain) this.context = u.input + u.cacheRead + u.cacheWrite5m + u.cacheWrite1h + u.output;
    }
    for (const c of Array.isArray(m.content) ? m.content : []) {
      if (!c || typeof c !== 'object') continue;
      if (c.type === 'text' && typeof c.text === 'string' && c.text.trim()) {
        this.lastText = clip(c.text, 300);
        if (!j.isSidechain) {
          // the turn's newest text block: while Claude works it is the latest note, at the end the answer
          if (!this.chat.length) this.chat.push({ you: '', at: 0, claude: '', claudeAt: 0 });
          const turn = this.chat[this.chat.length - 1];
          turn.claude = clipText(c.text, 8000);
          turn.claudeAt = ts || Date.now();
          this.chatRev++;
        }
      }
      if (c.type === 'tool_use') {
        const t = { id: c.id, name: c.name, brief: toolBrief(c.name, c.input), ts: ts || Date.now() };
        const g = c.name === 'Bash' && gitAction(c.input && c.input.command);
        if (g) t.git = g;
        this.recentTools.push(t);
        if (this.recentTools.length > 30) this.recentTools.shift();
        this.pending.set(c.id, t);
        this.toolCount++;
        const f = c.input && (c.input.file_path || c.input.notebook_path);
        if (f) {
          this.files.add(f);
          if (WRITE_TOOLS.has(c.name)) {
            this.edited.delete(f); // re-insert so the Map stays ordered by time
            this.edited.set(f, ts || Date.now());
            if (this.edited.size > 200) this.edited.delete(this.edited.keys().next().value);
          }
        }
      }
    }
  }

  // The latest files this session wrote to, newest first (the map view looks for two sessions editing one file).
  recentEdits(limit = 12) {
    return [...this.edited].slice(-limit).reverse().map(([file, ts]) => ({ file, ts }));
  }

  user(j, ts) {
    const m = j.message || {};
    if (Array.isArray(m.content)) for (const c of m.content) if (c.type === 'tool_result') this.pending.delete(c.tool_use_id);
    if (j.isMeta || j.isSidechain || j.isCompactSummary) return; // the summary /compact writes is not something you typed
    this.mark(ts);
    this.prompt(promptText(m.content), ts);
  }

  prompt(t, ts) {
    if (t && !looksInjected(t)) {
      this.lastPrompt = clip(t, 300);
      this.unanswered = true;
      this.chat.push({ you: clipText(t, 2000), at: ts || Date.now(), claude: '', claudeAt: 0 });
      if (this.chat.length > CHAT_TURNS) this.chat.shift();
      this.chatRev++;
      if (ts) this.lastPromptAt = ts;
      if (ts) this.lastActivity = Math.max(this.lastActivity, ts);
    }
  }

  totals(day) {
    const u = emptyUsage();
    let cost = 0;
    for (const v of this.msgs.values()) {
      if (day && v.day !== day) continue;
      addUsage(u, v.usage);
      cost += costOf(v.model, v.usage);
    }
    return { usage: u, cost };
  }
}

function procStartTime(pid) {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    // Field 22 (starttime), counted after the ")" that ends the command name, which may itself hold spaces.
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
  } catch {
    return null;
  }
}

function readJSON(f) {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
}

class Collector {
  // deletedSpend: () → what deleted conversations had cost (src/spendlog.js rows)
  constructor({ deletedSpend = () => [] } = {}) {
    this.deletedSpend = deletedSpend;
    this.transcripts = new Map(); // file → Transcript
    this.fileOf = new Map(); // sessionId → transcript file
    this.shownSubs = new Set(); // subagent transcripts of the sessions described since the last snapshot began
    this.lastDayScan = 0;
  }

  transcript(file) {
    let t = this.transcripts.get(file);
    if (!t) this.transcripts.set(file, (t = new Transcript(file)));
    t.update();
    return t;
  }

  // The latest prompt and reply pairs of a conversation, oldest first (the Sohbet view).
  chat(sid, cwd, n = 6) {
    const t = this.transcript(this.transcriptFor(sid, cwd));
    return { rev: t.chatRev, turns: t.chat.slice(-Math.max(1, Math.min(CHAT_TURNS, n | 0 || 6))).map((x) => ({ ...x })) };
  }

  // Renames a conversation the way Claude Code's own /rename does: a custom-title record at the end of its transcript.
  rename(sid, cwd, title) {
    const name = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!name) throw new Error('İsim boş olamaz');
    const file = this.transcriptFor(sid, cwd);
    const fd = fs.openSync(file, 'a+');
    try {
      const size = fs.fstatSync(fd).size;
      let lead = '';
      if (size) {
        const b = Buffer.alloc(1);
        fs.readSync(fd, b, 0, 1, size - 1);
        if (b[0] !== 10) lead = '\n'; // never glue onto an unfinished line
      }
      fs.writeSync(fd, lead + JSON.stringify({ type: 'custom-title', customTitle: name, sessionId: sid }) + '\n');
    } finally {
      fs.closeSync(fd);
    }
    return name;
  }

  // Permanently removes a conversation: its transcript and the folder holding its subagents' transcripts.
  deleteSession(sid, cwd) {
    const cached = this.fileOf.get(sid);
    const file = this.transcriptFor(sid, cwd); // real path, inside projects/, ends with .jsonl
    fs.rmSync(file, { force: true });
    // the subagents' folder next to it: a symlink is only unlinked, a real folder must also resolve inside projects/
    const dir = file.replace(/\.jsonl$/, '');
    try {
      if (fs.lstatSync(dir).isSymbolicLink()) fs.unlinkSync(dir);
      else if (realInside(PROJ_DIR, dir)) fs.rmSync(dir, { recursive: true, force: true });
    } catch {}
    for (const f of this.transcripts.keys()) if (f === file || f === cached || f.startsWith(dir + path.sep)) this.transcripts.delete(f);
    this.fileOf.delete(sid);
  }

  // Removes everything Claude Code keeps for a session that has ended: the conversation, the files it remembers for
  // undo, and a background session's job folder with its temporary files (often the largest part). The project's own
  // folder and its worktrees are not touched. Returns the names of what could not be removed.
  purgeSession(sid, cwd, jobId = null) {
    if (!ID_RE.test(String(sid)) || (jobId !== null && !ID_RE.test(String(jobId)))) throw new Error('Geçersiz oturum kimliği');
    const left = [];
    const file = this.findTranscript(sid, cwd); // none when nothing was ever typed
    if (file) {
      this.deleteSession(sid, cwd);
      if (fs.existsSync(file.replace(/\.jsonl$/, ''))) left.push('alt ajan kayıtları');
    }
    const kept = [['file-history', sid], ['session-env', sid], ['tasks', sid]];
    if (jobId !== null) kept.push(['jobs', jobId]);
    for (const [kind, id] of kept) {
      const root = path.join(CLAUDE_DIR, kind);
      const p = path.join(root, id);
      try {
        if (fs.lstatSync(p).isSymbolicLink()) fs.unlinkSync(p);
        else if (realInside(root, p)) fs.rmSync(p, { recursive: true, force: true });
      } catch (e) {
        if (e.code !== 'ENOENT') left.push(`${kind}/${id}`);
      }
    }
    return left;
  }

  // The job folder of a closed conversation, or null. After /clear one job goes on under another conversation, so the
  // folder counts only when its own record names this one and no open session (`openJobs`) uses it.
  jobOf(sid, openJobs = new Set()) {
    const dir = path.join(CLAUDE_DIR, 'jobs');
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch {}
    return names.find((n) => ID_RE.test(n) && !openJobs.has(n) && readJSON(path.join(dir, n, 'state.json'))?.sessionId === sid) || null;
  }

  // What a conversation and its subagents cost, as src/spendlog.js rows. Replies that are also in another transcript of
  // the project (a fork or a resumed copy, which starts with them) are left out: history() still counts them there.
  spendOf(sid, cwd) {
    if (!this.findTranscript(sid, cwd)) return [];
    const file = this.transcriptFor(sid, cwd);
    const msgs = new Map(); // message id → { day, model, usage, project }
    const files = [file];
    try {
      const dir = path.join(file.replace(/\.jsonl$/, ''), 'subagents');
      files.push(...fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl')).map((n) => path.join(dir, n)));
    } catch {}
    const read = (f) => {
      const t = this.transcripts.get(f) || new Transcript(f);
      t.update();
      return t;
    };
    for (const f of files) {
      const t = read(f);
      for (const [id, v] of t.msgs) msgs.set(id, { ...v, project: projectName(t.cwd) });
    }
    const head = Buffer.alloc(256 * 1024);
    for (const n of fs.readdirSync(path.dirname(file))) {
      const f = path.join(path.dirname(file), n);
      if (!n.endsWith('.jsonl') || f === file) continue;
      try {
        const fd = fs.openSync(f, 'r');
        let text;
        try {
          text = head.toString('utf8', 0, fs.readSync(fd, head, 0, head.length, 0));
        } finally {
          fs.closeSync(fd);
        }
        if ([...text.matchAll(/"id":"([^"]+)"/g)].some((m) => msgs.has(m[1]))) for (const id of read(f).msgs.keys()) msgs.delete(id);
      } catch {}
    }
    return [...msgs.values()].map((v) => ({ day: v.day, model: prettyModel(v.model), project: v.project, tokens: totalTokens(v.usage), output: v.usage.output, cost: costOf(v.model, v.usage) }));
  }

  // The transcript of a session id (the id comes from the UI). Returned as a real path: symlinks resolved, and
  // checked to lie under projects/ and to be a .jsonl file, so a link planted there can't point a write or a
  // delete at some other file.
  transcriptFor(sid, cwd) {
    if (!/^[A-Za-z0-9_-]+$/.test(String(sid))) throw new Error('Geçersiz oturum kimliği');
    const file = this.findTranscript(sid, cwd);
    const real = file && realInside(PROJ_DIR, file, '.jsonl');
    if (!real) throw new Error('Sohbet dosyası bulunamadı');
    return real;
  }

  findTranscript(sid, cwd) {
    const known = this.fileOf.get(sid);
    if (known && fs.existsSync(known)) return known;
    const guess = path.join(PROJ_DIR, String(cwd || '').replace(/[^A-Za-z0-9]/g, '-'), sid + '.jsonl');
    if (fs.existsSync(guess)) return this.fileOf.set(sid, guess), guess;
    let dirs = [];
    try {
      dirs = fs.readdirSync(PROJ_DIR);
    } catch {}
    for (const d of dirs) {
      const f = path.join(PROJ_DIR, d, sid + '.jsonl');
      if (fs.existsSync(f)) return this.fileOf.set(sid, f), f;
    }
    return null;
  }

  subagents(file, sid) {
    const dir = path.join(path.dirname(file), sid, 'subagents');
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return [];
    }
    const out = [];
    const now = Date.now();
    for (const n of names) {
      if (!n.endsWith('.jsonl')) continue;
      const f = path.join(dir, n);
      const t = this.transcript(f);
      this.shownSubs.add(f);
      const meta = readJSON(f.replace(/\.jsonl$/, '.meta.json')) || {};
      let mtime = 0;
      try {
        mtime = fs.statSync(f).mtimeMs;
      } catch {}
      const active = meta.finished === false || (meta.finished === undefined && now - mtime < 60_000);
      out.push({ id: n.replace(/\.jsonl$/, ''), type: meta.agentType || 'agent', desc: clip(meta.description, 60), active, t });
    }
    return out;
  }

  // Bring in every transcript touched today so the daily totals include closed sessions too.
  scanToday() {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const walk = (dir, depth) => {
      let ents = [];
      try {
        ents = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of ents) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (depth < 3 && e.name !== 'memory') walk(p, depth + 1);
        } else if (e.name.endsWith('.jsonl')) {
          try {
            if (fs.statSync(p).mtimeMs >= start.getTime()) this.transcript(p);
          } catch {}
        }
      }
    };
    walk(PROJ_DIR, 0);
    // forget transcripts from earlier days that no session on screen uses (keeps memory and per-poll work flat); the
    // subagents of a shown session stay, or the next poll would read each of them again from the start
    const live = new Set([...this.fileOf.values(), ...this.shownSubs]);
    for (const [file, t] of this.transcripts) {
      if (live.has(file)) continue;
      try {
        if (fs.statSync(file).mtimeMs >= start.getTime()) continue;
      } catch {}
      this.transcripts.delete(file);
    }
  }

  // Spending of the last `days` days: per day (split by model) and per project. Transcripts that changed are re-read;
  // a reply copied into another transcript (a resumed conversation) is counted once, by its message id.
  history(days = 30) {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (days - 1));
    const keys = [];
    for (let i = 0; i < days; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      keys.push({ key: dayKey(d.getTime()), date: d.getTime() });
    }
    const wanted = new Set(keys.map((k) => k.key));
    const files = [];
    const walk = (dir, depth) => {
      let ents = [];
      try {
        ents = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of ents) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (depth < 3 && e.name !== 'memory') walk(p, depth + 1);
        } else if (e.name.endsWith('.jsonl')) {
          try {
            const st = fs.statSync(p);
            if (st.mtimeMs >= start.getTime()) files.push({ file: p, size: st.size, mtime: st.mtimeMs });
          } catch {}
        }
      }
    };
    walk(PROJ_DIR, 0);

    this.histCache ||= new Map(); // file → { size, mtime, msgs: [[id, { day, model, usage }]], cwd }
    const seen = new Set(files.map((f) => f.file));
    for (const f of this.histCache.keys()) if (!seen.has(f)) this.histCache.delete(f);
    const msgs = new Map(); // message id → { day, model, usage, cwd }
    for (const f of files) {
      let c = this.histCache.get(f.file);
      if (!c || c.size !== f.size || c.mtime !== f.mtime) {
        const live = this.transcripts.get(f.file);
        const t = live || new Transcript(f.file);
        t.update();
        c = { size: f.size, mtime: f.mtime, msgs: [...t.msgs], cwd: t.cwd };
        this.histCache.set(f.file, c);
      }
      for (const [id, v] of c.msgs) if (wanted.has(v.day)) msgs.set(id, { ...v, cwd: c.cwd });
    }

    const byDay = new Map(keys.map((k) => [k.key, { date: k.date, cost: 0, output: 0, byModel: {} }]));
    const byProject = new Map();
    for (const v of msgs.values()) {
      const d = byDay.get(v.day);
      const cost = costOf(v.model, v.usage);
      const name = prettyModel(v.model);
      d.cost += cost;
      d.output += v.usage.output;
      d.byModel[name] = (d.byModel[name] || 0) + cost;
      const proj = projectName(v.cwd);
      const p = byProject.get(proj) || { name: proj, cost: 0, output: 0 };
      p.cost += cost;
      p.output += v.usage.output;
      byProject.set(proj, p);
    }
    for (const r of this.deletedSpend()) {
      const d = byDay.get(r.day);
      if (!d) continue;
      d.cost += r.cost;
      d.output += r.output;
      d.byModel[r.model] = (d.byModel[r.model] || 0) + r.cost;
      const p = byProject.get(r.project) || { name: r.project, cost: 0, output: 0 };
      p.cost += r.cost;
      p.output += r.output;
      byProject.set(r.project, p);
    }
    const daysOut = [...byDay.values()];
    return {
      days: daysOut,
      projects: [...byProject.values()].sort((a, b) => b.cost - a.cost),
      total: daysOut.reduce((s, d) => s + d.cost, 0),
      output: daysOut.reduce((s, d) => s + d.output, 0),
    };
  }

  // Today's sessions for the map's replay: when each was active, minute by minute (closed sessions included).
  timeline() {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const from = Math.floor(start.getTime() / 60000);
    const sub = `${path.sep}subagents${path.sep}`;
    const out = [];
    for (const [file, t] of this.transcripts) {
      if (file.includes(sub)) continue;
      t.update();
      const minutes = [...t.minutes].filter((m) => m >= from).sort((a, b) => a - b);
      if (!minutes.length) continue;
      const id = path.basename(file, '.jsonl');
      out.push({
        id,
        name: t.customTitle || t.aiTitle || path.basename(t.cwd || '') || id.slice(0, 8),
        cwd: t.cwd,
        start: minutes[0] * 60000,
        end: minutes[minutes.length - 1] * 60000 + 59999,
        minutes,
      });
    }
    return { from: from * 60000, now: Date.now(), sessions: out.sort((a, b) => a.start - b.start) };
  }

  // One session for the UI, from its sessions/<pid>.json record (or a stand-in for a sleeping background session).
  describe(s) {
    const file = this.findTranscript(s.sessionId, s.cwd);
    const t = file ? this.transcript(file) : null;
    const subs = file ? this.subagents(file, s.sessionId) : [];
    const tot = t ? t.totals() : { usage: emptyUsage(), cost: 0 };
    for (const sa of subs) {
      const st = sa.t.totals();
      addUsage(tot.usage, st.usage);
      tot.cost += st.cost;
    }
    const cwd = s.cwd || '';
    return {
      id: s.sessionId,
      pid: s.pid,
      name: (t && t.customTitle) || s.name || (t && t.aiTitle) || path.basename(cwd) || s.sessionId.slice(0, 8),
      title: t ? t.aiTitle : null,
      cwd,
      project: path.basename(cwd),
      status: typeof s.status === 'string' && STATUS_RE.test(s.status) ? s.status : 'idle',
      waitingFor: s.waitingFor || null,
      statusSince: s.statusUpdatedAt || s.updatedAt || s.startedAt,
      startedAt: s.startedAt,
      entrypoint: s.entrypoint || '',
      kind: s.kind || 'interactive',
      jobId: typeof s.jobId === 'string' && ID_RE.test(s.jobId) ? s.jobId : null,
      version: s.version || '',
      model: t && t.model ? prettyModel(t.model) : null,
      tokens: { ...tot.usage, total: totalTokens(tot.usage) },
      cost: tot.cost,
      context: t ? t.context : 0,
      lastPrompt: t ? t.lastPrompt : '',
      lastPromptAt: t ? t.lastPromptAt : 0,
      lastReplyAt: t ? t.lastReplyAt : 0,
      unanswered: t ? t.unanswered : false,
      limitHit: t && t.limitHit ? { ...t.limitHit } : null,
      lastText: t ? t.lastText : '',
      chatRev: t ? t.chatRev : 0,
      recentTools: t ? t.recentTools.slice(-8).map(({ id, name, brief, ts, git }) => ({ id, name, brief, ts, git })) : [],
      toolCount: t ? t.toolCount : 0,
      pendingTools: t ? t.pending.size : 0,
      fileCount: t ? t.files.size : 0,
      edits: t ? t.recentEdits() : [],
      subagents: subs.map(({ id, type, desc, active }) => ({ id, type, desc, active })),
      lastActivity: t ? t.lastActivity : 0,
    };
  }

  // A background session whose process is gone (the computer restarted, or Claude Code retired it after a long idle):
  // shown from its transcript so it can be picked up again; `claude attach <jobId>` wakes it.
  dormant({ id, jobId, cwd, name, at }) {
    if (!ID_RE.test(String(id)) || !ID_RE.test(String(jobId))) return null;
    const s = this.describe({ sessionId: id, pid: null, cwd, name, status: 'sleeping', startedAt: at, kind: 'bg', jobId });
    s.dormant = true;
    s.statusSince = s.lastActivity || at;
    return s;
  }

  snapshot() {
    const now = Date.now();
    if (now - this.lastDayScan > 15_000) {
      this.lastDayScan = now;
      this.scanToday();
    }
    this.shownSubs.clear(); // filled again below, and by dormant() for the sleeping sessions

    let files = [];
    try {
      files = fs.readdirSync(SESS_DIR).filter((f) => f.endsWith('.json'));
    } catch {}

    const sessions = [];
    for (const f of files) {
      const s = readJSON(path.join(SESS_DIR, f));
      if (!s || !Number.isInteger(s.pid) || s.pid <= 0 || typeof s.sessionId !== 'string' || !ID_RE.test(s.sessionId)) continue;
      const start = procStartTime(s.pid);
      if (start === null || (s.procStart && String(s.procStart) !== start)) continue; // process gone or pid reused
      sessions.push(this.describe(s));
    }
    sessions.sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));

    const today = dayKey(now);
    const day = { usage: emptyUsage(), cost: 0, byModel: {} };
    const counted = new Set(); // message ids: a reply copied into another transcript (a fork) counts once, as in history()
    for (const t of this.transcripts.values()) {
      for (const [id, v] of t.msgs) {
        if (v.day !== today || counted.has(id)) continue;
        counted.add(id);
        const c = costOf(v.model, v.usage);
        addUsage(day.usage, v.usage);
        day.cost += c;
        const name = prettyModel(v.model);
        const bm = (day.byModel[name] ||= { tokens: 0, output: 0, cost: 0 });
        bm.tokens += totalTokens(v.usage);
        bm.output += v.usage.output;
        bm.cost += c;
      }
    }
    let gone = 0; // tokens of today's deleted conversations
    for (const r of this.deletedSpend()) {
      if (r.day !== today) continue;
      gone += r.tokens - r.output; // the output is added to the usage below
      day.usage.output += r.output;
      day.cost += r.cost;
      const bm = (day.byModel[r.model] ||= { tokens: 0, output: 0, cost: 0 });
      bm.tokens += r.tokens;
      bm.output += r.output;
      bm.cost += r.cost;
    }

    return {
      at: now,
      claudeDir: CLAUDE_DIR,
      sessions,
      today: { tokens: totalTokens(day.usage) + gone, output: day.usage.output, cost: day.cost, byModel: day.byModel },
    };
  }
}

module.exports = { Collector, Transcript, CLAUDE_DIR, projectName, promptText, stripPasteTags, looksInjected };
