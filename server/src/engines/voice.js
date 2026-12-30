/**
 * Voices: turns narration into speech on this computer with Supertonic 3 (through sherpa-onnx, on the CPU).
 * The model (about 145 MB) is downloaded once, on first use. After that no text leaves the machine.
 */
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { VOICES } from '../core/catalog.js';
import { ROOT } from '../core/lib.js';
import { spoken } from './hindi.js';

export const AUDIO = process.env.AUDIO_DIR || path.join(ROOT, '.data', 'audio');
const MODEL_DIR = process.env.VOICE_MODEL_DIR || path.join(ROOT, '.data', 'voices', 'supertonic-3');
const REPO = 'https://huggingface.co/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4';
// name, bytes, sha256
const FILES = [
  ['duration_predictor.int8.onnx', 3700147, 'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db'],
  ['text_encoder.int8.onnx', 36416150, 'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff'],
  ['vector_estimator.int8.onnx', 78400833, '20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd'],
  ['vocoder.int8.onnx', 25991073, 'e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152'],
  ['tts.json', 8253, '42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09'],
  ['unicode_indexer.bin', 262144, '8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30'],
  ['voice.bin', 517168, '67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8'],
];
const TOTAL = FILES.reduce((a, [, n]) => a + n, 0);
const VERSION = 'supertonic3-1'; // change when the sound of existing lines should change
const RATE = 44100;
/** Speaker numbers in the model, picked for clarity and to sound clearly different from each other. */
const SPEAKERS = { Asha: 2, Mohan: 6, Neel: 5 };

/** Shown to viewers: the voice model's licence asks for it, and it is fair to them. */
export const AI_NOTE = 'इस वीडियो की आवाज़ AI से बनाई गई है।';

/** Silent recordings, for the automated tests only. */
export const isDemo = () => process.env.VOICE_ENGINE === 'silent';
export class VoiceError extends Error {}

const voiceOf = (name) => VOICES.find((v) => v === String(name ?? '').split(' · ')[0].trim()) ?? VOICES[0];

/** What to record for a line: the file name depends on everything that changes the sound. */
export function plan({ text, voice }, words = []) {
  const { lang, say } = spoken(text, words);
  const who = voiceOf(voice);
  const key = createHash('sha256').update(JSON.stringify([isDemo() ? 'demo' : VERSION, who, lang, say])).digest('hex').slice(0, 32);
  return { say, lang, voice: who, file: `${key}.wav` };
}

const about = (file, bytes) => ({ url: `/audio/${file}`, sec: Math.round(((bytes - 44) / 2 / RATE) * 100) / 100 });
/** Files the AI Voice Studio made for a scene. The name is checked, because the browser sends it back. */
export const TAKE = /^take-[0-9a-f]{32}\.wav$/;
/** The AI Voice Studio's recording of a line, as long as the line still says the same. */
export async function ownTake({ text, take, takeText }) {
  if (!TAKE.test(take ?? '') || takeText?.trim() !== text.trim()) return null;
  const st = await fsp.stat(path.join(AUDIO, take)).catch(() => null);
  return st && about(take, st.size);
}
/** The finished recording for a line, or null. */
export async function recorded(line, words) {
  if (!line.text?.trim()) return null;
  const own = await ownTake(line);
  if (own) return own;
  const { file, say } = plan(line, words);
  if (!say) return null;
  const st = await fsp.stat(path.join(AUDIO, file)).catch(() => null);
  return st && about(file, st.size);
}

// --- Model download ---------------------------------------------------------------------------------------------
let install = null; // running download
let progress = 0;
let installError = null;
const installed = () => FILES.every(([f, size]) => fs.statSync(path.join(MODEL_DIR, f), { throwIfNoEntry: false })?.size === size);

async function download() {
  await fsp.mkdir(MODEL_DIR, { recursive: true });
  let done = 0;
  for (const [name, size, sha] of FILES) {
    const to = path.join(MODEL_DIR, name);
    if ((await fsp.stat(to).catch(() => null))?.size === size) { done += size; continue; }
    const hash = createHash('sha256');
    const part = `${to}.part`;
    let got = 0;
    // A slow connection may take as long as it needs; one that sends nothing for a minute is given up.
    const stop = new AbortController();
    const stall = setTimeout(() => stop.abort(new Error(`${name}: the download stalled`)), 60_000);
    const meter = new Transform({ transform(c, _, next) { stall.refresh(); hash.update(c); got += c.length; progress = Math.floor(((done + got) / TOTAL) * 100); next(null, c); } });
    try {
      const res = await fetch(`${REPO}/${name}`, { signal: stop.signal });
      if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
      await pipeline(Readable.fromWeb(res.body), meter, fs.createWriteStream(part));
    } finally { clearTimeout(stall); }
    if (hash.digest('hex') !== sha) { await fsp.unlink(part); throw new Error(`${name}: the file did not match its checksum`); }
    await fsp.rename(part, to);
    done += size;
  }
}
export function ensureVoices() {
  if (isDemo() || installed()) return Promise.resolve();
  install ??= download().then(() => { installError = null; }, (e) => {
    console.error('[voice] download failed:', e);
    installError = 'The voices could not be downloaded. Check your internet connection and try again.';
    throw new VoiceError(installError);
  }).finally(() => { install = null; });
  return install;
}
export const voiceStatus = () => (isDemo() ? { state: 'demo' } : { state: installed() ? 'ready' : install ? 'downloading' : installError ? 'error' : 'missing', pct: progress, mb: Math.round(TOTAL / 1e6), error: installError });

// --- Speaking ---------------------------------------------------------------------------------------------------
// The engine runs in its own process: a crash cannot take the studio down, and its memory is freed when idle.
let child = null;
let idle = null;
const queue = [];
let current = null;
const pending = new Map(); // file -> { promise, task }

function engine() {
  if (child) return child;
  const c = fork(fileURLToPath(new URL('./voice-engine.js', import.meta.url)), [], {
    env: { ...process.env, VOICE_MODEL_DIR: MODEL_DIR, VOICE_THREADS: String(Math.max(1, Math.min(6, Math.floor(os.availableParallelism() / 2)))) },
    execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  child = c;
  const lost = (why) => {
    if (child !== c) return;
    child = null;
    const task = current; current = null;
    task?.no(new VoiceError(why));
    next();
  };
  c.on('error', (e) => { console.error('[voice]', e); lost('The voice engine could not start.'); });
  c.on('exit', (code, signal) => {
    if (child === c) console.error(`[voice] the engine stopped unexpectedly (${signal ? `signal ${signal}` : `exit code ${code}`})${current ? ` while recording ${current.file}` : ''}`);
    lost('The voice engine stopped unexpectedly. Try again.');
  });
  c.on('message', (m) => {
    if (!m.bytes && m.error === undefined) return; // under node --watch, Node itself reports loaded files on this channel
    const task = current; current = null;
    if (!m.bytes) { console.error('[voice]', m.error); task?.no(new VoiceError('This line could not be spoken. Reword it and try again.')); } else task?.ok(about(task.file, m.bytes));
    next();
  });
  return c;
}
function next() {
  clearTimeout(idle);
  if (current) return;
  current = queue.shift() ?? null;
  if (!current) { idle = setTimeout(() => { const c = child; child = null; c?.kill(); }, 3 * 60_000); idle.unref(); return; }
  engine().send({ text: current.say, lang: current.lang, sid: SPEAKERS[current.voice], out: path.join(AUDIO, current.file) });
}

function header(bytes) {
  const b = Buffer.alloc(44);
  b.write('RIFF'); b.writeUInt32LE(bytes - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(bytes - 44, 40);
  return b;
}
async function silence(p) {
  const bytes = 44 + 2 * Math.round(RATE * Math.max(0.5, p.say.split(/\s+/).length / 2.2));
  await fsp.writeFile(path.join(AUDIO, p.file), Buffer.concat([header(bytes), Buffer.alloc(bytes - 44)]));
  return about(p.file, bytes);
}

/** What a scene says, as the functions here want it. */
export const lineOf = (s) => ({ text: s.narration, voice: s.voice, take: s.take, takeText: s.takeText });

/** All lines of a video in one WAV, each starting with its scene. */
export async function track(scenes, words) {
  const parts = [];
  for (const s of scenes) {
    const has = await recorded(lineOf(s), words);
    if (!has && plan({ text: s.narration, voice: s.voice }, words).say) throw new VoiceError('Produce the video first, so every line has a voice.');
    const voice = has ? (await fsp.stat(path.join(AUDIO, path.basename(has.url)))).size - 44 : 0;
    parts.push({ file: has && path.join(AUDIO, path.basename(has.url)), pad: Math.max(0, Math.round(s.durationSec * RATE) * 2 - voice), voice });
  }
  const bytes = 44 + parts.reduce((a, p) => a + p.voice + p.pad, 0);
  async function* pieces() {
    yield header(bytes);
    for (const p of parts) {
      if (p.file) yield* fs.createReadStream(p.file, { start: 44 });
      for (let left = p.pad; left > 0; left -= 65536) yield Buffer.alloc(Math.min(left, 65536));
    }
  }
  return { bytes, stream: Readable.from(pieces()) };
}

/** Record one line, or return the recording that already exists. `soon` puts it ahead of waiting lines. */
export async function record(line, words, { soon = false } = {}) {
  const ready = await recorded(line, words);
  if (ready) return ready;
  const p = plan(line, words);
  if (!p.say) throw new VoiceError('There is nothing to say in this line.');
  if (!p.lang) throw new VoiceError('The studio voices speak Hindi and English only.');
  const same = pending.get(p.file);
  if (same) {
    const at = soon ? queue.indexOf(same.task) : -1;
    if (at > 0) queue.unshift(...queue.splice(at, 1));
    return same.promise;
  }
  const task = { ...p };
  const promise = (async () => {
    await ensureVoices();
    await fsp.mkdir(AUDIO, { recursive: true });
    if (isDemo()) return silence(p);
    return new Promise((ok, no) => { Object.assign(task, { ok, no }); if (soon) queue.unshift(task); else queue.push(task); next(); });
  })().finally(() => pending.delete(p.file));
  pending.set(p.file, { promise, task });
  return promise;
}

export function stopVoices() {
  const c = child; child = null;
  c?.kill();
  for (const t of [current, ...queue.splice(0)]) t?.no(new VoiceError('The studio is shutting down.'));
  current = null;
}
