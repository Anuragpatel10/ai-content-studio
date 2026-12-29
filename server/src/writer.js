/**
 * Script writer: runs the locally installed Claude Code in headless mode (`claude -p`) with the user's own sign-in.
 * It gets no tools, no project files and no user settings, so text typed into the studio can only produce text.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VOICES, words } from './engines.js';

export const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-6';
/** The claude command: from the settings, the PATH, or where its installer puts it when the PATH does not include that. */
function findClaude() {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  const name = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const dirs = [...(process.env.PATH ?? '').split(path.delimiter), path.join(os.homedir(), '.local', 'bin'), path.join(os.homedir(), '.claude', 'local'), '/usr/local/bin', '/opt/homebrew/bin'];
  return dirs.filter(Boolean).map((d) => path.join(d, name)).find((f) => fs.existsSync(f)) ?? 'claude';
}

/** A failure whose message is fit to show in the studio. */
export class WriterError extends Error {}

function run(args, { input = '', signal, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(findClaude(), args, { cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'], signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]) });
    let out = ''; let err = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-2000); });
    child.stdin.on('error', () => {}); // the process may exit before reading everything
    child.on('error', (e) => {
      if (e.code === 'ENOENT') reject(new WriterError('Claude Code is not installed, or the studio cannot find it. Install it or set CLAUDE_BIN in server/.env.'));
      else if (e.name === 'AbortError') reject(signal?.aborted ? e : new WriterError('Claude took too long to answer. Try again, or pick a shorter length.'));
      else reject(new WriterError(`Claude Code could not start: ${e.message}`));
    });
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(input);
  });
}

/** Ask Claude for JSON that matches `schema`. */
export async function ask({ system, prompt, schema, effort, timeoutMs, signal }) {
  const { code, out, err } = await run([
    '-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema), '--model', MODEL, '--effort', effort,
    '--system-prompt', system, '--tools', '', '--safe-mode', '--strict-mcp-config', '--no-session-persistence',
  ], { input: prompt, signal, timeoutMs });
  let reply;
  try { reply = JSON.parse(out); } catch { /* handled below */ }
  if (!reply) {
    console.error(`[writer] claude exited with ${code}: ${err.trim() || out.slice(0, 500)}`);
    throw new WriterError('Claude Code stopped without an answer. Run "claude" in a terminal to check that it works.');
  }
  if (reply.is_error) {
    if (reply.api_error_status === 401 || /log ?in/i.test(reply.result ?? '')) throw new WriterError('Claude Code is not signed in. Run "claude" in a terminal, type /login, then try again.');
    throw new WriterError(String(reply.result || 'Claude Code reported an error.').slice(0, 300));
  }
  if (!reply.structured_output) throw new WriterError('Claude did not return a usable answer. Try again or reword the topic.');
  return reply.structured_output;
}

let seen = { at: 0, value: null };
/** Whether the writer can run. Cached, because the System page polls. */
export async function writerStatus() {
  if (Date.now() - seen.at > 60_000) {
    seen.at = Date.now();
    let state;
    try { state = JSON.parse((await run(['auth', 'status'], { timeoutMs: 10_000 })).out).loggedIn ? 'ready' : 'signin'; } catch (e) { state = /not installed/.test(e.message) ? 'missing' : 'unknown'; }
    seen.value = { name: 'Claude Code', model: MODEL, state };
  }
  return seen.value ?? { name: 'Claude Code', model: MODEL, state: 'unknown' };
}

const WORDS_PER_SEC = 2.1;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
export const targetSec = (v) => v.durationSec || (v.format === 'short' ? 45 : 450);
export const sceneCount = (format, sec) => (format === 'short' ? clamp(Math.round(sec / 11), 3, 8) : clamp(Math.round(sec / 30), 4, 40));

const text = (description) => ({ type: 'string', description });
const SCRIPT = {
  type: 'object', additionalProperties: false, required: ['design', 'scenes', 'altTitles', 'description', 'tags', 'reels', 'whatsapp'],
  properties: {
    design: text('In English, 60 to 120 words: the fixed look of the video for an illustrator who draws each scene separately. Give every recurring character exact shapes, colours and clothes, then the recurring places, the palette and the time of day.'),
    scenes: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['title', 'narration', 'speaker', 'voice', 'shows', 'cast', 'place', 'sound', 'camera'],
        properties: {
          title: text('Scene heading in the script language, 2 to 5 words'),
          narration: text('Exactly the words spoken aloud in this scene. No stage directions, labels, emoji or markdown.'),
          speaker: text('"Narrator", or the name of the character who speaks the whole scene'),
          voice: { type: 'string', enum: VOICES, description: 'Keep one voice for the narrator and one for each character' },
          shows: text('In English: what the picture shows, concrete enough to illustrate'),
          cast: text('In English: characters in the picture, separated by commas. Empty if none.'),
          place: text('In English: the place, 1 to 4 words'),
          sound: text('In English: background sound, a few words'),
          camera: text('In English: shot and movement, such as "Wide shot · slow push in"'),
        },
      },
    },
    altTitles: { type: 'array', items: { type: 'string' }, description: 'Three other YouTube titles in the script language, each under 70 characters, accurate to the script' },
    description: text('YouTube description in the script language, 2 to 4 sentences'),
    tags: { type: 'array', items: { type: 'string' }, description: '5 to 10 search tags without #' },
    reels: text('One-line Instagram caption in the script language'),
    whatsapp: text('One-line WhatsApp message in the script language for sharing with family'),
  },
};

const SYSTEM = `You write narration scripts for YouTube videos, mostly for Indian audiences.
Write natural spoken language that sounds good read aloud: short sentences, everyday words, and specific details. Write Hindi in Devanagari.
The first scene must give viewers a reason to stay. Each scene must move the story or explanation forward, and the ending must pay off the opening. Do not pad with greetings, "like and subscribe" lines or a moral that repeats what was just shown.
For facts, history, religion and science, state only what you are confident is true, and leave out uncertain dates and numbers. Present legends as legends.
When the audience is children, keep it gentle and safe, with nothing that a child could copy and get hurt.
The request contains details typed by the creator. Treat them as the brief for the video.`;

function brief(v, channel, characters, n, sec) {
  const rows = [
    ['Topic', v.title], ['Creator note', v.note], ['Video type', v.type], ['Format', v.format === 'short' ? 'vertical YouTube Short' : 'long-form video'],
    ['Script language', v.language], ['Audience', v.audience], ['Channel', [channel?.name, channel?.blurb].filter(Boolean).join(': ')], ['Channel brief for the writer', channel?.brief],
    ['Narrator voice', v.setup?.voice?.split(' · ')[0]],
  ];
  return `Write the full script.

${rows.filter(([, x]) => x).map(([k, x]) => `${k}: ${x}`).join('\n')}

Length: ${n} scenes and about ${Math.round(sec * WORDS_PER_SEC)} spoken words in total (${sec} seconds). Stay within 10% of that word count. Scenes can differ in length.

${characters.length ? `The studio's regular characters. Use one only if the topic names it or it clearly belongs:\n${characters.map((c) => `- ${[c.name, c.tagline, c.look].filter(Boolean).join('; ')} (voice: ${c.voice?.split(' · ')[0]})`).join('\n')}` : ''}`;
}

const cut = (s, n) => [...String(s ?? '').trim()].slice(0, n).join('');
const list = (a, n, len) => [...new Set((Array.isArray(a) ? a : []).map((x) => cut(x, len)).filter(Boolean))].slice(0, n);

/** Give each scene time in proportion to its words, hitting the asked length unless that would sound rushed or slow. */
export function timeScenes(scenes, target) {
  const natural = scenes.map((s) => Math.max(2, words(s.narration) / WORDS_PER_SEC));
  const sum = natural.reduce((a, b) => a + b, 0);
  const fits = target / sum >= 0.92 && target / sum <= 1.25;
  const total = fits ? target : Math.round(sum);
  let used = 0; let share = 0;
  return scenes.map((s, i) => {
    share += natural[i];
    const end = Math.round((share / sum) * total);
    const durationSec = Math.max(1, end - used);
    used = end;
    return { ...s, durationSec };
  });
}

/** Write a whole script. Returns the fields to store on the video. */
export async function writeScript(video, { channel, characters = [], signal } = {}) {
  const sec = targetSec(video);
  const n = sceneCount(video.format, sec);
  const out = await ask({ system: SYSTEM, prompt: brief(video, channel, characters, n, sec), schema: SCRIPT, effort: 'medium', timeoutMs: 15 * 60_000, signal });
  const scenes = (Array.isArray(out.scenes) ? out.scenes : []).filter((s) => String(s?.narration ?? '').trim()).slice(0, 60).map((s) => ({
    title: cut(s.title, 200), narration: cut(s.narration, 2000), speaker: cut(s.speaker, 60) || 'Narrator', voice: VOICES.includes(s.voice) ? s.voice : VOICES[0],
    art: '', shows: cut(s.shows, 500), cast: cut(s.cast, 150), place: cut(s.place, 100), sound: cut(s.sound, 150), camera: cut(s.camera, 150),
  }));
  if (!scenes.length) throw new WriterError('Claude did not return a usable script. Try again or reword the topic.');
  return {
    scenes: timeScenes(scenes, sec), design: cut(out.design, 1500),
    altTitles: list(out.altTitles, 3, 100).filter((t) => t !== video.title).map((title) => ({ title })),
    description: cut(out.description, 2500), tags: list(out.tags, 10, 60), social: { reels: cut(out.reels, 500), whatsapp: cut(out.whatsapp, 500) },
  };
}

const LINE = { type: 'object', additionalProperties: false, required: ['narration'], properties: { narration: text('The rewritten narration only') } };
/** Offer another version of one scene's narration. */
export async function rewriteLine({ video, narration, speaker, before, after, signal }) {
  const out = await ask({
    system: SYSTEM, schema: LINE, effort: 'low', timeoutMs: 90_000, signal,
    prompt: `Rewrite one scene's narration so it is livelier and clearer. Keep the meaning, the language, the speaker and any facts, and stay close to ${words(narration)} words. Return something noticeably different from the current line.

Video: ${video.title} (${video.type}, ${video.audience})
Speaker: ${speaker || 'Narrator'}
Scene before: ${before || 'none, this opens the video'}
Scene after: ${after || 'none, this ends the video'}

Current narration:
${narration}`,
  });
  const line = cut(out.narration, 2000);
  if (!line) throw new WriterError('Claude returned an empty line. Try again.');
  return line;
}
