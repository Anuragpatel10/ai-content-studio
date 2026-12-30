/**
 * When each word of a recording is spoken, with its sounds and the shape of the mouth. The words are known, so a small model (english_mfa of the
 * Montreal Forced Aligner, CC BY 4.0, 48 MB) only has to find them in the sound. It works on the processor, and nothing leaves this computer.
 * Without the model, or when its answer cannot be right, words share the time by their length, as captions always did. That is never an error.
 */
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from '../../core/lib.js';
import { spoken } from '../hindi.js';
import { decode, secondsOf } from './audio.js';
import { fetchFile, runTool } from './install.js';
import { mouth } from './sounds.js';

const DIR = () => process.env.TIMING_MODEL_DIR || path.join(ROOT, '.data', 'voices', 'english-mfa-3.1.0');
const CACHE = () => process.env.TIMING_DIR || path.join(ROOT, '.data', 'timing');
const VERSION = 'mfa3.1-1'; // change when the same recording should get other times
const PACK = { url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/fa-models/english-mfa-v3.1.0.tar.bz2', sha: '945eb4c4a7e620c10ec26d85976b8c9a4221c5d739e01260893acecc0fa81f1f', size: 47559669 };
const FILES = { 'final.alimdl': 50106787, tree: 468787, 'lda.mat': 14575, 'meta.json': 4294, 'phones.txt': 650, 'lexicon.txt': 1104823 };
const MB = 48;
const LONGEST = 600; // seconds
const RATE = 16000;
const r3 = (n) => Math.round(n * 1000) / 1000;

// --- The model --------------------------------------------------------------------------------------------------
const installed = () => Object.entries(FILES).every(([f, n]) => fs.statSync(path.join(DIR(), f), { throwIfNoEntry: false })?.size === n);
let install = null; let failed = null; let pct = 0;
/** Tests with silent voices never meet the model of the studio they run in. */
const allowed = () => process.env.VOICE_ENGINE !== 'silent' || !!process.env.TIMING_MODEL_DIR;
export const timingStatus = () => ({ state: !allowed() ? 'demo' : installed() ? 'ready' : install ? 'downloading' : failed ? 'error' : 'missing', pct, mb: MB, error: failed });
export function installTiming() {
  if (!allowed() || installed()) return Promise.resolve();
  install ??= (async () => {
    const dir = DIR(); const pack = `${dir}.tar.bz2`; const part = `${dir}.new`; pct = 0;
    await fetchFile(PACK.url, pack, { sha: PACK.sha, size: PACK.size, signal: new AbortController().signal, onBytes: (n) => { pct = Math.min(99, Math.floor(n / MB / 1e4)); } });
    await fsp.rm(part, { recursive: true, force: true }); await fsp.mkdir(part, { recursive: true });
    // Only the files named here are read, whatever else is in the package.
    await runTool('python3', ['-I', '-c', 'import sys,tarfile,os\nwant=set(sys.argv[3:])\nwith tarfile.open(sys.argv[1],"r:bz2") as t:\n  for m in t:\n    n=os.path.basename(m.name)\n    if m.isfile() and n in want: open(os.path.join(sys.argv[2],n),"wb").write(t.extractfile(m).read())', pack, part, ...Object.keys(FILES)], {});
    await fsp.rm(dir, { recursive: true, force: true }); await fsp.rename(part, dir); await fsp.rm(pack, { force: true });
    if (!installed()) throw new Error('files are missing in the package');
    failed = null; pct = 100;
  })().catch((e) => { console.error('[timing] install:', e.message); failed = 'The word timing model could not be installed. Check the internet connection and that Python 3 is installed, then try again.'; }).finally(() => { install = null; });
  return install;
}

let child = null; let idle = null; let count = 0; const open = new Map();
function engine() {
  if (child) return child;
  const c = fork(fileURLToPath(new URL('./timing-engine.js', import.meta.url)), [], { env: { ...process.env, TIMING_MODEL_DIR: DIR() }, execArgv: [], serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  child = c;
  const lost = () => { if (child === c) child = null; for (const [id, x] of open) if (x.c === c) { open.delete(id); x.no(new Error('the timing engine stopped')); } };
  c.on('error', lost); c.on('exit', lost);
  c.on('message', (m) => { const x = open.get(m?.id); if (!x) return; open.delete(m.id); if (m.error) x.no(new Error(m.error)); else x.ok(m); });
  return c;
}
/** A process that waits must not keep a finished program alive. */
const rest = (c) => { if (open.size) return; c.unref(); c.channel?.unref(); clearTimeout(idle); idle = setTimeout(() => { if (!open.size) { child?.kill(); child = null; } }, 60_000); idle.unref(); };
function ask(say, pcm) {
  const c = engine(); const id = ++count; c.ref(); c.channel?.ref(); clearTimeout(idle);
  return new Promise((ok, no) => {
    const late = setTimeout(() => c.kill('SIGKILL'), 60_000); open.set(id, { c, ok, no });
    c.send({ id, say, pcm }, (e) => { if (e && open.delete(id)) no(e); });
    open.get(id).late = late;
    const end = (f) => (x) => { clearTimeout(late); f(x); }; Object.assign(open.get(id), { ok: end(ok), no: end(no) });
  }).finally(() => rest(c));
}

// --- Words ------------------------------------------------------------------------------------------------------
const PART = /[\p{L}\p{M}\p{N}'’]+/gu; const size = (s) => [...s].length;
const same = (s) => s.normalize('NFC').toLowerCase().replaceAll('’', "'");
/** Share a stretch of time between texts by their length. */
function share(texts, from, to) { const all = texts.reduce((a, t) => a + size(t), 0) || 1; let at = from; return texts.map((t) => { const a = at; at += ((to - from) * size(t)) / all; return { from: a, to: at }; }); }
const byLength = (tokens, sec) => ({ by: 'length', words: share(tokens, 0, sec).map((x, i) => ({ text: tokens[i], from: r3(x.from), to: r3(x.to) })) });

/** Times for the words as they are written. "20" is spoken as "बीस" and "5 km" as two other words, so words that differ share the time between the ones that are the same. */
export function onto(tokens, say, times) {
  const parts = tokens.flatMap((t, i) => (t.match(PART) ?? []).map((w) => ({ i, w: same(w) }))); const b = say.map(same); const n = parts.length; const m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = parts[i].w === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0; let j = 0; let end = times[0]?.from ?? 0;
  const gap = (i1, j1) => {
    if (i1 > i) { const from = j1 > j ? times[j].from : end; const to = j1 > j ? times[j1 - 1].to : from; share(parts.slice(i, i1).map((p) => p.w), from, to).forEach((x, k) => Object.assign(parts[i + k], x)); end = to; }
    i = i1; j = j1;
  };
  let x = 0; let y = 0;
  while (x < n && y < m) { if (parts[x].w === b[y] && L[x][y] === L[x + 1][y + 1] + 1) { gap(x, y); Object.assign(parts[x], times[y]); end = times[y].to; i = ++x; j = ++y; } else if (L[x + 1][y] >= L[x][y + 1]) x++; else y++; }
  gap(n, m);
  let at = times[0]?.from ?? 0;
  return tokens.map((text, k) => { const own = parts.filter((p) => p.i === k); const from = own.length ? Math.max(at, own[0].from) : at; const to = own.length ? Math.max(from, own.at(-1).to) : from; at = to; return { text, from: r3(from), to: r3(to) }; });
}
/** Words without a known pronunciation lie between the ones that were found. */
function fill(say, found, sec) {
  const out = say.map((_, i) => found.find((w) => w.i === i));
  for (let i = 0; i < out.length; i++) if (!out[i]) { let k = i; while (k < out.length && !out[k]) k++; share(say.slice(i, k), out[i - 1]?.to ?? 0, out[k]?.from ?? sec).forEach((x, n) => { out[i + n] = x; }); i = k; }
  return out;
}
/**
 * The model nearly always answers, also for words that are not in the recording. Then it squeezes many sounds to the shortest it knows, or leaves speech without words.
 * Measured on 39 film lines: with the right text at most 24% of the sounds were that short and 11% of the speech was left; with wrong text the middle was 40%.
 */
export const believable = (say, a) => a.words.length >= Math.max(1, say.length * 0.6) && a.sounds.filter((s) => s.to - s.from < 0.035).length <= a.sounds.length * 0.3 && a.left <= 0.2;

/** `text` is what is written, `rules` are the pronunciations that the voice was given. `sounds` and `mouth` are only there when the model found the words.
 * @param {string} file @param {string} text @param {{ rules?: { word: string, say: string }[], signal?: AbortSignal }} [o]
 * @returns {Promise<{ by: string, words: { text: string, from: number, to: number }[], sounds?: { sound: string, from: number, to: number }[], mouth?: { shape: string, from: number, to: number }[] }>} */
export async function timing(file, text, { rules = [], signal } = {}) {
  const tokens = String(text ?? '').split(/\s+/).filter(Boolean); const say = spoken(text, rules).say.match(PART) ?? [];
  const pcm = await decode(file, { rate: RATE, signal }); const sec = secondsOf(pcm, RATE); const plain = byLength(tokens, sec);
  if (!allowed() || !installed() || !say.length || sec > LONGEST || sec < 0.1) return plain;
  const kept = path.join(CACHE(), `${createHash('sha256').update(JSON.stringify([VERSION, tokens, say])).update(pcm).digest('hex').slice(0, 32)}.json`);
  try { return JSON.parse(await fsp.readFile(kept, 'utf8')); } catch { /* not worked out yet */ }
  try {
    const a = await ask(say, pcm); signal?.throwIfAborted();
    if (!believable(say, a)) { console.error('[timing] the words were not found in the recording; their length is used'); return plain; }
    const sounds = a.sounds.map((s) => ({ sound: s.sound, from: r3(s.from), to: r3(Math.min(sec, s.to)) }));
    const out = { by: 'sound', words: onto(tokens, say, fill(say, a.words, sec)), sounds, mouth: mouth(sounds, sec) };
    await fsp.mkdir(CACHE(), { recursive: true }); const part = `${kept}.${process.pid}.part`; await fsp.writeFile(part, JSON.stringify(out)); await fsp.rename(part, kept);
    return out;
  } catch (e) { if (signal?.aborted) throw signal.reason; console.error('[timing]', e.message); return plain; }
}

/** Times for captions: `parts` are the pieces of the same text, cut between words. A caption stays until the next one, unless there is a real pause. Null when the pieces are not the same words.
 * @param {string[]} parts @param {{ by: string, words: { text: string, from: number, to: number }[] } | null | undefined} timed @param {number} sec
 * @returns {{ text: string, from: number, to: number }[] | null} */
export function cues(parts, timed, sec) {
  const counts = parts.map((p) => p.split(/\s+/).filter(Boolean).length);
  if (timed?.by !== 'sound' || counts.some((n) => !n) || counts.reduce((a, n) => a + n, 0) !== timed.words.length) return null;
  let k = 0; const spans = counts.map((n) => { const from = timed.words[k].from; k += n; return { from, to: timed.words[k - 1].to }; });
  return parts.map((text, i) => { const next = spans[i + 1]?.from; return { text, from: r3(i ? spans[i].from : Math.max(0, spans[0].from - 0.1)), to: r3(next === undefined ? Math.max(spans[i].to, Math.min(sec, spans[i].to + 0.4)) : next - spans[i].to < 0.6 ? next : spans[i].to + 0.4) }; });
}

const stamp = (s) => { const ms = Math.round(s * 1000); const two = (n) => String(n).padStart(2, '0'); return `${two(Math.floor(ms / 3600000))}:${two(Math.floor(ms / 60000) % 60)}:${two(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, '0')}`; };
/** A subtitle file that YouTube and video players read. */
export const srt = (list) => list.map((c, i) => `${i + 1}\n${stamp(c.from)} --> ${stamp(c.to)}\n${c.text}\n`).join('\n');
