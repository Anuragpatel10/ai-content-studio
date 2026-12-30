/**
 * VoxCPM2 (OpenBMB, Apache-2.0): Hindi, English and 28 more languages, copies a voice from a short recording and follows instructions about
 * feeling and pace. It runs in a Python process of its own (voxcpm_worker.py) that talks through pipes, so there is no server to reach.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { spoken } from '../hindi.js';
import { instruction, styleOf } from './delivery.js';
import { MODELS, TOOLS } from './paths.js';
import { SpeechError } from './errors.js';

export const MODEL_DIR = path.join(MODELS, 'voxcpm2');
export const PYTHON = () => process.env.VOXCPM_PYTHON || path.join(TOOLS, 'env', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const WORKER = () => process.env.VOXCPM_WORKER || fileURLToPath(new URL('./voxcpm_worker.py', import.meta.url));
const FILES = { 'model.safetensors': 4580080592, 'audiovae.pth': 376951122, 'tokenizer.json': 3676772, 'config.json': 4336 };
/** Measured on an RTX 4060 with 8 GB: see docs/ai-voice-studio/GPU_OPTIMIZATION.md. */
const VRAM_GB = Number(process.env.VOXCPM_VRAM_GB) || 6;

const engineReady = () => fs.existsSync(PYTHON());
const modelReady = () => Object.entries(FILES).every(([f, size]) => fs.statSync(path.join(MODEL_DIR, f), { throwIfNoEntry: false })?.size === size);
const onCpu = () => process.env.VOXCPM_DEVICE === 'cpu';

let child = null; let last = null; // last: what the process reported about itself
let current = null; let count = 0; let lastError = null; let usedAt = 0;
const waiting = [];

function start() {
  const c = spawn(PYTHON(), ['-u', WORKER()], { env: { ...process.env, VOXCPM_DIR: MODEL_DIR, PYTHONNOUSERSITE: '1' }, stdio: ['pipe', 'pipe', 'pipe'] });
  child = c; let err = '';
  c.stdin.on('error', () => {});
  c.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-4000); });
  const lost = (why) => {
    if (child !== c) return;
    child = null; last = null;
    if (!current) return;
    console.error(`[voxcpm] ${why}: ${err.trim().split('\n').slice(-5).join(' | ')}`);
    lastError = why; settle(new SpeechError(why, { code: 'crashed', again: true }));
  };
  c.on('error', () => lost('The voice engine could not start. Install it again in the Model Manager.'));
  c.on('exit', (code, signal) => lost(signal === 'SIGKILL' ? 'The voice engine was stopped, probably because the computer ran out of memory.' : `The voice engine stopped unexpectedly (${signal ?? code}).`));
  readline.createInterface({ input: c.stdout }).on('line', (line) => {
    let m; try { m = JSON.parse(line); } catch { return; }
    if (!current || m.id !== current.id) return;
    if (m.event === 'step') { current.onStep?.(m); return; }
    usedAt = Date.now();
    const { id: _, ok, code, error, ...rest } = m;
    if (ok) { last = { ...last, ...rest }; lastError = null; settle(null, rest); return; }
    if (code !== 'cancelled') { lastError = SAY[code] ?? SAY.failed; console.error('[voxcpm]', code, error); }
    settle(new SpeechError(SAY[code] ?? SAY.failed, { code, again: ['no-sound', 'failed', 'memory'].includes(code) }));
  });
}
const SAY = {
  memory: 'There was not enough video memory. Close other programs that use the graphics card and try again.',
  'no-gpu': 'The graphics card cannot be used by the voice engine. Check its driver, or set VOXCPM_DEVICE=cpu, which is much slower.',
  'no-sound': 'The model gave no sound for this line. Try again, or reword it.',
  'bad-model': 'The model files are damaged. Remove and download them again in the Model Manager.',
  cancelled: 'Stopped', failed: 'This line could not be spoken. Try again, or reword it.',
};
function settle(error, value) {
  const c = current; current = null;
  c.off?.();
  if (error) c.no(error); else c.ok(value);
  next();
}
function next() {
  if (current || !waiting.length) return;
  current = waiting.shift();
  if (current.signal?.aborted) { const c = current; current = null; c.no(c.signal.reason); next(); return; }
  if (!child) start();
  const c = current; const stop = () => {
    child?.stdin.write('{"op":"cancel"}\n');
    // While it loads it cannot listen, so then it is ended.
    c.timer = setTimeout(() => { if (current === c) child?.kill('SIGKILL'); }, 5000);
  };
  c.signal?.addEventListener('abort', stop, { once: true });
  c.off = () => { clearTimeout(c.timer); c.signal?.removeEventListener('abort', stop); };
  child.stdin.write(`${JSON.stringify({ ...c.request, id: c.id })}\n`);
}
function request(req, { signal, onStep } = {}) {
  if (!engineReady() || !modelReady()) return Promise.reject(new SpeechError('VoxCPM2 is not installed yet. Install it in the Model Manager.', { code: 'missing' }));
  return new Promise((ok, no) => {
    waiting.push({ id: ++count, request: req, signal, onStep, ok, no: (e) => no(signal?.aborted ? signal.reason : e) });
    next();
  });
}

export const voxcpm = {
  id: 'voxcpm2',
  getCapabilities: () => ({
    name: 'VoxCPM2', version: '2.0.3', maker: 'OpenBMB', licence: 'Apache-2.0', commercial: true, source: 'https://huggingface.co/openbmb/VoxCPM2',
    languages: ['Hindi', 'English'], more: 'Arabic, Burmese, Chinese, Danish, Dutch, Finnish, French, German, Greek, Hebrew, Indonesian, Italian, Japanese, Khmer, Korean, Lao, Malay, Norwegian, Polish, Portuguese, Russian, Spanish, Swahili, Swedish, Tagalog, Thai, Turkish and Vietnamese',
    device: onCpu() ? 'cpu' : 'gpu', vramGb: VRAM_GB, downloadGb: 5, rate: 48000, maxChars: 260,
    clone: true, design: true, emotions: true, styles: true, instructions: true, strictness: true, acting: true, seed: true, streaming: true,
    limits: ['A saved voice shows feelings only gently. Choose “A stronger feeling” for more, but then it sounds less like itself.', 'Feelings and styles are asked for in words, so the result varies. Make a line again if it is not right.', 'Whisper, shout, crying, laughing and singing are only hinted at.', 'It has no setting for stressing one word.'],
  }),
  /** Video memory to ask the scheduler for. When the model is already in it, only a little more is needed. */
  needs: () => (onCpu() ? 0 : last?.loaded ? 0.3 : VRAM_GB),
  validateInput({ text, reference }) {
    if (!text?.trim()) throw new SpeechError('There is nothing to say in this line.', { code: 'input' });
    if ([...text].length > 1200) throw new SpeechError('This part is too long for the model.', { code: 'input' });
    if (reference && !fs.existsSync(reference)) throw new SpeechError('The recording of this voice is missing. Add it again in Voice Cloning.', { code: 'input' });
  },
  /** The text as the model gets it: numbers and symbols in words, and the studio's pronunciations. */
  prepare(text, words = []) {
    const { lang, say } = spoken(text, words);
    return lang ? say : String(text).replace(/\s+/g, ' ').trim();
  },
  /** With a saved voice, VoxCPM2 follows instructions a little in English text and not at all in Hindi (measured: docs/ai-voice-studio/TESTING.md). There it needs to hear the mood. */
  needsMood: (text) => /[\u0900-\u097F]/.test(text),
  loadModel: (o) => request({ op: 'load' }, o),
  async unloadModel() {
    const c = child; if (!c) return;
    child = null; last = null;
    if (current) settle(new SpeechError('The voice engine was closed.', { code: 'closed', again: true }));
    c.kill(); // the graphics memory is only given back completely when the process ends
    await new Promise((ok) => { if (c.exitCode !== null || c.signalCode) ok(); else { c.once('exit', ok); setTimeout(() => { c.kill('SIGKILL'); ok(); }, 4000).unref(); } });
  },
  generateSpeech(r, { signal, onStep } = {}) {
    this.validateInput(r);
    const tag = styleOf(r.delivery?.style).tag;
    return request({
      op: 'speak', text: tag ? `${tag} ${r.text}` : r.text, out: r.out, seed: r.seed ?? 0, reference: r.reference, mood: r.mood, moodText: r.moodText, steps: r.steps ?? 10, cfg: r.cfg ?? 2, maxSec: r.maxSec,
      // After a mood sample the model goes on speaking in that way. It would ignore an instruction then.
      instruction: r.mood ? undefined : [r.design, instruction(r.delivery)].filter(Boolean).join(', ') || undefined,
    }, { signal, onStep });
  },
  /** A copied voice needs no training: the recording itself is given with every line. */
  cloneVoice(r, o) { return this.generateSpeech(r, o); },
  async healthCheck() {
    const engine = engineReady(); const model = modelReady();
    return { state: !engine || !model ? 'missing' : lastError && !last ? 'error' : current ? 'busy' : last?.loaded ? 'loaded' : 'ready', engine, model, error: lastError };
  },
  getResourceUsage: () => ({ running: !!child, busy: !!current, usedAt, ...last }),
};
