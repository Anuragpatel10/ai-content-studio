'use strict';
/* global AbortSignal */

/**
 * Claude Code and Codex, run headless with the user's own sign-in, so no API key is needed.
 * Neither gets project files, user settings or tools: text typed into the studio can only produce text.
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const TIMEOUT_MS = 5 * 60_000;
const LIMIT = /usage limit|rate limit|quota|too many requests|\b429\b/i;
const SYSTEM = 'You are the writer inside a YouTube production studio. Answer with exactly what the request asks for and nothing else: no introduction, no comments, no Markdown code fences.';

/** `unavailable`: this AI cannot work now, but another one might. */
class SignedInAiError extends Error {
  constructor(message, { unavailable = false } = {}) {
    super(message);
    this.unavailable = unavailable;
    this.status = 502;
  }
}
const unavailable = message => new SignedInAiError(message, { unavailable: true });
const signIn = engine => unavailable(`${engine.tool} is not signed in. ${engine.login}, then try again.`);

/** The command: from the environment, the PATH, or where its installer puts it. */
function find(engine) {
  if (process.env[engine.env]) return process.env[engine.env];
  const name = process.platform === 'win32' ? `${engine.bin}.exe` : engine.bin;
  const dirs = [...(process.env.PATH || '').split(path.delimiter), path.join(os.homedir(), '.local', 'bin'), path.join(os.homedir(), '.claude', 'local'), '/usr/local/bin', '/opt/homebrew/bin'];
  return dirs.filter(Boolean).map(dir => path.join(dir, name)).find(file => fs.existsSync(file)) || engine.bin;
}

function run(engine, args, { input = '', timeoutMs = TIMEOUT_MS, cwd = os.tmpdir() } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(find(engine), args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], signal: AbortSignal.timeout(timeoutMs) });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', data => { out += data; });
    child.stderr.setEncoding('utf8').on('data', data => { err = (err + data).slice(-2000); });
    child.stdin.on('error', () => {}); // the process may exit before reading everything
    child.on('error', error => {
      if (error.code === 'ENOENT') reject(unavailable(`${engine.tool} is not installed, or the studio cannot find it. Install it or set ${engine.env} in .env.`));
      else if (error.name === 'AbortError') reject(new SignedInAiError(`${engine.name} took too long to answer. Try again, or pick a shorter length.`));
      else reject(unavailable(`${engine.tool} could not start: ${error.message}`));
    });
    child.on('close', code => resolve({ code, out, err }));
    child.stdin.end(input);
  });
}

const silent = engine => new SignedInAiError(`${engine.tool} stopped without an answer. Run "${engine.bin}" in a terminal to check that it works.`);
const eventsOf = out => out.split('\n').flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });

// Codex is an agent: take away its shell and everything else it could act with. It runs in an empty folder it cannot write to.
/** A question with pictures ({ label, jpeg }), as the one message that Claude Code reads. */
const withPictures = (prompt, images) => `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: prompt },
  ...images.flatMap(({ label, jpeg }) => [{ type: 'text', text: label }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } }])] } })}\n`;

const NO_TOOLS = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'goals', 'browser_use', 'computer_use', 'in_app_browser', 'image_generation', 'view_image', 'code_mode_host', 'sleep_tool', 'tool_suggest', 'daemon_auto_start', 'multi_agent'];

const ENGINES = {
  claude: {
    id: 'claude', name: 'Claude', tool: 'Claude Code', bin: 'claude', env: 'CLAUDE_BIN',
    login: 'Run "claude" in a terminal and type /login', usage: 'Uses your Claude plan. No API key.',
    get model() { return process.env.CLAUDE_MODEL || 'claude-opus-5-6'; },
    models: () => [['claude-opus-5-6', 'Opus 5.6'], ['claude-sonnet-5-6', 'Sonnet 5.6'], ['claude-haiku-5-5', 'Haiku 5.5'], ['claude-fable-5-2', 'Fable 5.2']],
    async signedIn() {
      return Boolean(JSON.parse((await run(this, ['auth', 'status'], { timeoutMs: 10_000 })).out).loggedIn);
    },
    async ask(prompt, { model, effort, images = [] }) {
      const format = images.length ? ['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'] : ['--output-format', 'json'];
      const done = await run(this, ['-p', ...format, '--model', model || this.model, '--effort', effort,
        '--system-prompt', SYSTEM, '--tools', '', '--safe-mode', '--strict-mcp-config', '--no-session-persistence'], { input: images.length ? withPictures(prompt, images) : prompt });
      const reply = images.length ? eventsOf(done.out).findLast(event => event.type === 'result') : eventsOf(done.out.trim().replace(/\n/g, ' '))[0];
      if (!reply) throw silent(this);
      if (reply.is_error) {
        const why = String(reply.result || 'Claude Code reported an error.').slice(0, 300);
        if (reply.api_error_status === 401 || /log ?in/i.test(why)) throw signIn(this);
        throw new SignedInAiError(why, { unavailable: reply.api_error_status === 429 || LIMIT.test(why) });
      }
      return reply.result;
    }
  },
  codex: {
    id: 'codex', name: 'Codex', tool: 'Codex', bin: 'codex', env: 'CODEX_BIN',
    login: 'Run "codex login" in a terminal', usage: 'Uses your ChatGPT plan, or your OpenAI account if you signed in with a key.',
    model: '', // empty: Codex picks
    /** The list Codex itself keeps of what this account may use. */
    models() {
      try {
        const file = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'models_cache.json');
        return JSON.parse(fs.readFileSync(file, 'utf8')).models.filter(item => item.visibility === 'list').map(item => [String(item.slug), String(item.display_name || item.slug)]);
      } catch { return []; }
    },
    async signedIn() {
      const { code, out, err } = await run(this, ['login', 'status'], { timeoutMs: 10_000 });
      return code === 0 && !/not logged in/i.test(out + err);
    },
    async ask(prompt, { model, effort, images = [] }) {
      const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'studio-codex-'));
      try {
        const answerFile = path.join(dir, 'answer.txt');
        const pictures = images.map((_, i) => path.join(dir, `picture-${i + 1}.jpg`));
        await Promise.all(images.map(({ jpeg }, i) => fsp.writeFile(pictures[i], jpeg)));
        const list = images.length ? `\n\nThe pictures, in this order:\n${images.map(({ label }, i) => `Picture ${i + 1}: ${label}`).join('\n')}` : '';
        const done = await run(this, ['exec', '--ignore-user-config', '--ignore-rules', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only',
          '--web-search', 'disabled', '--no-subagents', '--no-read-memories', ...NO_TOOLS.flatMap(tool => ['--disable', tool]), '--color', 'never', '--json',
          '--effort', effort, ...(model ? ['--model', model] : []), ...pictures.flatMap(file => ['--image', file]), '--cd', dir, '--output-last-message', answerFile, '-'],
        { input: `${SYSTEM}\nAnswer directly, without using tools.\n\n---\n\n${prompt}${list}`, cwd: dir });
        const events = eventsOf(done.out);
        const failed = events.findLast(event => event.type === 'turn.failed') || (done.code ? events.findLast(event => event.type === 'error') : null);
        if (failed) {
          let why = String(failed.error?.message ?? failed.message ?? '');
          try { why = JSON.parse(why).error?.message ?? why; } catch { /* plain text */ }
          if (/\b401\b|unauthori[sz]ed|log ?in again|not logged in/i.test(why)) throw signIn(this);
          throw new SignedInAiError((why || 'Codex reported an error.').slice(0, 300), { unavailable: LIMIT.test(why) });
        }
        const answer = await fsp.readFile(answerFile, 'utf8').catch(() => '');
        if (!answer.trim()) throw silent(this);
        return answer;
      } finally {
        await fsp.rm(dir, { recursive: true, force: true });
      }
    }
  }
};

async function askEngine(id, prompt, { model = '', effort = 'auto', images = [] } = {}) {
  const engine = ENGINES[id];
  const answer = await engine.ask(prompt, { model, effort: effort === 'auto' ? 'medium' : effort, images });
  if (typeof answer !== 'string' || !answer.trim()) throw new SignedInAiError(`${engine.name} did not return a usable answer. Try again or reword the topic.`);
  return answer.trim();
}

const seen = new Map();
/** Whether an engine can run: ready, signin, missing or unknown. Kept for a minute. */
function engineState(id) {
  const old = seen.get(id);
  if (old && Date.now() - old.at < 60_000) return old.value;
  const value = ENGINES[id].signedIn().then(ok => (ok ? 'ready' : 'signin'), error => (/not installed/.test(error.message) ? 'missing' : 'unknown'));
  seen.set(id, { at: Date.now(), value });
  return value;
}

module.exports = { ENGINES, SignedInAiError, askEngine, engineState, forgetEngineStates: () => seen.clear() };
