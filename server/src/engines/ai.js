/**
 * The AI that writes and draws: Claude Code or Codex, run headless with the user's own sign-in. The choice is in Settings (System > AI).
 * Neither gets tools, project files or user settings, so text typed into the studio can only produce text.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { settings } from '../core/models.js';
import { HttpError } from '../core/lib.js';

/** A failure whose message is fit to show in the studio. `unavailable`: this AI cannot work now, but another one might. */
export class WriterError extends Error {
  constructor(message, { unavailable = false } = {}) { super(message); this.unavailable = unavailable; }
}
/** For services: wait for work that uses the AI, and pass its message on to the page. */
export const viaAi = async (work) => { try { return await work; } catch (e) { throw e instanceof WriterError ? new HttpError(502, e.message) : e; } };
const unavailable = (message) => new WriterError(message, { unavailable: true });
const LIMIT = /usage limit|rate limit|quota|too many requests|\b429\b/i;
const EFFORTS = ['auto', 'low', 'medium', 'high'];

/** The command: from server/.env, the PATH, or where its installer puts it when the PATH does not include that. */
function find(e) {
  if (process.env[e.env]) return process.env[e.env];
  const name = process.platform === 'win32' ? `${e.bin}.exe` : e.bin;
  const dirs = [...(process.env.PATH ?? '').split(path.delimiter), path.join(os.homedir(), '.local', 'bin'), path.join(os.homedir(), '.claude', 'local'), '/usr/local/bin', '/opt/homebrew/bin'];
  return dirs.filter(Boolean).map((d) => path.join(d, name)).find((f) => fs.existsSync(f)) ?? e.bin;
}

function run(e, args, { input = '', signal, timeoutMs, cwd = os.tmpdir() }) {
  return new Promise((resolve, reject) => {
    const child = spawn(find(e), args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]) });
    let out = ''; let err = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-2000); });
    child.stdin.on('error', () => {}); // the process may exit before reading everything
    child.on('error', (x) => {
      if (x.code === 'ENOENT') reject(unavailable(`${e.tool} is not installed, or the studio cannot find it. Install it or set ${e.env} in server/.env.`));
      else if (x.name === 'AbortError') reject(signal?.aborted ? x : new WriterError(`${e.name} took too long to answer. Try again, or pick a shorter length.`));
      else reject(unavailable(`${e.tool} could not start: ${x.message}`));
    });
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(input);
  });
}
const signIn = (e) => unavailable(`${e.tool} is not signed in. ${e.login}, then try again.`);
const silent = (e, { code, out, err }) => {
  console.error(`[ai] ${e.bin} exited with ${code}: ${err.trim() || out.slice(0, 500)}`);
  return new WriterError(`${e.tool} stopped without an answer. Run "${e.bin}" in a terminal to check that it works.`);
};

/** OpenAI wants every key required and no `oneOf` or `default`. A key that may be left out becomes one that may be null. */
export function strictSchema(x) {
  if (Array.isArray(x)) return x.map(strictSchema);
  if (!x || typeof x !== 'object') return x;
  const { default: _, $schema, oneOf, properties, required = [], ...rest } = x;
  const out = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, ['enum', 'const'].includes(k) ? v : strictSchema(v)]));
  if (oneOf) out.anyOf = strictSchema(oneOf);
  if (properties) {
    out.properties = Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, required.includes(k) ? strictSchema(v) : { anyOf: [strictSchema(v), { type: 'null' }] }]));
    out.required = Object.keys(properties);
    out.additionalProperties = false;
  }
  return out;
}
/** Take out the nulls that stand for "left out". */
export function dropNulls(data, schema) {
  if (!schema || !data || typeof data !== 'object') return data;
  for (const s of schema.anyOf ?? schema.oneOf ?? []) dropNulls(data, s);
  if (Array.isArray(data)) { for (const x of data) dropNulls(x, schema.items); return data; }
  for (const [k, s] of Object.entries(schema.properties ?? {})) {
    if (data[k] === null && !(schema.required ?? []).includes(k)) delete data[k]; else dropNulls(data[k], s);
  }
  return data;
}

// Codex is an agent: take away its shell and everything else it could act with. It runs in an empty folder it cannot write to.
const NO_TOOLS = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'goals', 'browser_use', 'computer_use', 'in_app_browser', 'image_generation', 'view_image', 'code_mode_host', 'sleep_tool', 'tool_suggest', 'daemon_auto_start', 'multi_agent'];

export const ENGINES = {
  claude: {
    id: 'claude', name: 'Claude', tool: 'Claude Code', bin: 'claude', env: 'CLAUDE_BIN', login: 'Run "claude" in a terminal and type /login', usage: 'Counts towards your Claude usage limits',
    get model() { return process.env.CLAUDE_MODEL || 'claude-opus-5-6'; },
    models: () => [['claude-opus-5-6', 'Opus 5.6'], ['claude-sonnet-5-6', 'Sonnet 5.6'], ['claude-haiku-5-5', 'Haiku 5.5'], ['claude-fable-5-2', 'Fable 5.2']],
    async signedIn() { return !!JSON.parse((await run(this, ['auth', 'status'], { timeoutMs: 10_000 })).out).loggedIn; },
    async ask({ system, prompt, schema, effort, model, timeoutMs, signal }) {
      const done = await run(this, [
        '-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema), '--model', model, '--effort', effort,
        '--system-prompt', system, '--tools', '', '--safe-mode', '--strict-mcp-config', '--no-session-persistence',
      ], { input: prompt, signal, timeoutMs });
      let reply;
      try { reply = JSON.parse(done.out); } catch { /* handled below */ }
      if (!reply) throw silent(this, done);
      if (reply.is_error) {
        if (reply.api_error_status === 401 || /log ?in/i.test(reply.result ?? '')) throw signIn(this);
        const why = String(reply.result || 'Claude Code reported an error.').slice(0, 300);
        throw new WriterError(why, { unavailable: reply.api_error_status === 429 || LIMIT.test(why) });
      }
      return reply.structured_output;
    },
  },
  codex: {
    id: 'codex', name: 'Codex', tool: 'Codex', bin: 'codex', env: 'CODEX_BIN', login: 'Run "codex login" in a terminal', usage: 'Counts towards your ChatGPT usage limits, or your OpenAI account if you signed in with a key',
    model: '', // empty: Codex picks
    /** The list Codex itself keeps of what this account may use. */
    models() {
      try {
        const file = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'models_cache.json');
        return JSON.parse(fs.readFileSync(file, 'utf8')).models.filter((m) => m.visibility === 'list').map((m) => [String(m.slug), String(m.display_name || m.slug)]);
      } catch { return []; }
    },
    async signedIn() { const { code, out, err } = await run(this, ['login', 'status'], { timeoutMs: 10_000 }); return code === 0 && !/not logged in/i.test(out + err); },
    async ask({ system, prompt, schema, effort, model, timeoutMs, signal }) {
      const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'studio-codex-'));
      try {
        await fsp.writeFile(path.join(dir, 'schema.json'), JSON.stringify(strictSchema(schema)));
        const done = await run(this, [
          'exec', '--ignore-user-config', '--ignore-rules', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only', '--web-search', 'disabled', '--no-subagents', '--no-read-memories',
          ...NO_TOOLS.flatMap((f) => ['--disable', f]), '--color', 'never', '--json', '--effort', effort, ...(model ? ['--model', model] : []),
          '--cd', dir, '--output-schema', path.join(dir, 'schema.json'), '--output-last-message', path.join(dir, 'answer.json'), '-',
        ], { input: `${system}\n\nAnswer directly, without using tools.\n\n---\n\n${prompt}`, signal, timeoutMs, cwd: dir });
        const events = done.out.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
        const failed = events.findLast((e) => e.type === 'turn.failed') ?? (done.code ? events.findLast((e) => e.type === 'error') : null);
        if (failed) {
          let why = String(failed.error?.message ?? failed.message ?? '');
          try { why = JSON.parse(why).error?.message ?? why; } catch { /* plain text */ }
          if (/\b401\b|unauthori[sz]ed|log ?in again|not logged in/i.test(why)) throw signIn(this);
          throw new WriterError((why || 'Codex reported an error.').slice(0, 300), { unavailable: LIMIT.test(why) });
        }
        const answer = await fsp.readFile(path.join(dir, 'answer.json'), 'utf8').catch(() => '');
        if (!answer.trim()) throw silent(this, done);
        try { return dropNulls(JSON.parse(answer), schema); } catch { return null; }
      } finally { await fsp.rm(dir, { recursive: true, force: true }); }
    },
  },
};

const seen = new Map(); // engine id -> { at, value: promise }
/** Whether an AI can run: ready, signin, missing or unknown. Kept for a minute, because pages poll. */
export function engineState(id) {
  const old = seen.get(id);
  if (old && Date.now() - old.at < 60_000) return old.value;
  const e = ENGINES[id];
  const value = e.signedIn().then((ok) => (ok ? 'ready' : 'signin'), (x) => (/not installed/.test(x.message) ? 'missing' : 'unknown'));
  seen.set(id, { at: Date.now(), value });
  return value;
}
export const forgetStates = () => seen.clear();

/** Who does a task (`writing` or `pictures`), in the order to try. Without a database, as in some tools, the defaults apply. */
export async function choice(task = 'writing') {
  const ai = mongoose.connection.readyState === 1 ? (await settings()).ai : null;
  const own = task === 'pictures' && ai?.pictures?.engine !== 'same' ? ai?.pictures : null;
  const pick = own ?? ai?.writing;
  const main = ENGINES[pick?.engine] ?? ENGINES.claude;
  const first = { engine: main, model: pick?.model || main.model };
  return { ...first, name: main.name, effort: ai?.effort ?? 'auto', order: [first, ...(ai?.fallback ? Object.values(ENGINES).filter((e) => e !== main).map((e) => ({ engine: e, model: e.model })) : [])] };
}
/** The AI that would do a task now, and whether it can. */
export async function writerStatus(task = 'writing') {
  const { order } = await choice(task);
  const all = await Promise.all(order.map(async ({ engine: e, model }) => ({ id: e.id, name: e.tool, model: model || 'its own choice of model', state: await engineState(e.id), login: e.login, env: e.env })));
  return all.find((s) => s.state === 'ready') ?? all[0];
}

const makers = new WeakMap();
/** Which AI gave an answer, for honest labels: { id, name }. */
export const madeBy = (answer) => makers.get(answer) ?? null;
export const signAs = (answer, by) => { if (by && answer && typeof answer === 'object') makers.set(answer, by); return answer; };

/** Ask the chosen AI for JSON that matches `schema`. `use` tries one engine, whatever the settings say. */
export async function ask(/** @type {any} */ { task = 'writing', use, effort = 'medium', timeoutMs, ...rest }) {
  const c = use ? { order: [use], effort: 'auto' } : await choice(task);
  const level = EFFORTS.includes(c.effort) && c.effort !== 'auto' ? c.effort : effort;
  for (const [i, { engine, model }] of c.order.entries()) {
    try {
      const answer = await engine.ask({ ...rest, effort: level, model, timeoutMs: level === 'high' && effort !== 'high' ? timeoutMs * 2 : timeoutMs });
      if (!answer || typeof answer !== 'object') throw new WriterError(`${engine.name} did not return a usable answer. Try again or reword the topic.`);
      return signAs(answer, { id: engine.id, name: engine.name });
    } catch (e) {
      if (!e.unavailable || i === c.order.length - 1) throw e;
      console.warn(`[ai] ${e.message} Trying ${c.order[i + 1].engine.name}.`);
    }
  }
  return undefined;
}
