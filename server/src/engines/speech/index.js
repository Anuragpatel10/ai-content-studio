/** The speech models the voice studio can use. To add one, write an adapter with the same methods and put it in this list. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { gpuHolder, probeGpu, usedHere, withGpu } from '../../../../movie/src/gpu.ts';
import { decode, level, measure, pitchOf, save, tidy, wav } from './audio.js';
import { hindiMoodWords, instruction, moodWords } from './delivery.js';
import { chunks } from './text.js';
import { DIRS } from './paths.js';
import { SpeechError } from './errors.js';
import { supertonic } from './supertonic.js';
import { voxcpm } from './voxcpm.js';

export const ADAPTERS = { [voxcpm.id]: voxcpm, [supertonic.id]: supertonic };
export const adapter = (id) => { const a = ADAPTERS[id]; if (!a) throw new SpeechError('That speech model is not known.', { code: 'input' }); return a; };
export { gpuHolder, probeGpu, usedHere };

/** Run work on the graphics card. It takes the same lock as pictures, 3D models and video clips, so only one heavy job runs at a time. `work` gets the signal to follow. */
export function onGpu(a, { note, signal, onWait }, work) {
  if (!a.needs()) return work(signal);
  return withGpu({ vramGb: () => a.needs(), uses: a.id, note, signal, onWait }, work, { patienceMs: 6 * 3600_000 });
}

const expected = (text) => Math.max(0.35, ([...text.replace(/[^\p{L}\p{N}]/gu, '')].length + [...text.replace(/[^\p{M}]/gu, '')].length * 0.35) / 13);
/** The longest a text can take. Beyond it the model has missed its end and goes on with sounds that are no words (seen in about one of four takes with strong feelings). */
export const longest = (text) => expected(text) * 2.2 + 1.2;

/** Is a recording believable for this text? Reading speed gives away most mistakes: lines that were cut off, repeated or left silent. */
export function judge(m, text) {
  const spoken = m.sec * (1 - m.silencePct / 200);
  const issues = [];
  if (m.leadSec === null || m.levelDb < -48) issues.push('silent');
  if (spoken > longest(text)) issues.push('too long');
  if (spoken < expected(text) * 0.35) issues.push('too short');
  if (m.gapSec > 2.5) issues.push('long gap');
  if (m.clippedPct > 0.5) issues.push('distorted');
  return { ok: !issues.length, issues, score: Math.max(0, 100 - issues.length * 35 - Math.round(Math.max(0, m.gapSec - 1) * 5)) };
}
const PROBLEM = { silent: 'it was silent', 'too long': 'it was much too long for the text', 'too short': 'it was too short for the text', 'long gap': 'it had a long gap', distorted: 'it was distorted' };
export const whyBad = (issues) => issues.map((i) => PROBLEM[i]).join(' and ');

/**
 * A few seconds in the wanted mood, for lines where instructions alone do little. Made once for each voice and way of speaking, then kept.
 * Normally the saved voice speaks it, so the voice stays itself and the feeling is gentle. When the feeling comes first, another voice of the same
 * kind plays it freely: the feeling is much stronger, but the line sounds less like the saved voice.
 */
async function moodFor(a, r, o) {
  const strong = r.acting === 'feeling'; const hindi = !!a.needsMood?.(r.text);
  const way = r.reference && a.needsMood && (strong || hindi) ? instruction(r.delivery) : '';
  if (!way) return {};
  if (strong) {
    const pitch = pitchOf(await decode(r.reference, { signal: o.signal })) ?? 200;
    const design = pitch < 165 ? 'an Indian man' : pitch < 290 ? 'an Indian woman' : 'an Indian child'; const words = hindiMoodWords(r.delivery.emotion);
    const file = path.join(DIRS.moods, `acted-${createHash('sha256').update(JSON.stringify([a.id, a.getCapabilities().version, design, way, words])).digest('hex').slice(0, 24)}.wav`);
    if (!await fs.stat(file).catch(() => null)) { await fs.mkdir(DIRS.moods, { recursive: true }); await speak(a, { text: words, design, delivery: r.delivery, seed: 1, steps: r.steps, cfg: 2, out: file }, o); }
    return { mood: file, moodText: words };
  }
  const text = moodWords(r.delivery.emotion);
  const file = path.join(DIRS.moods, `${path.basename(r.reference, '.wav')}-${createHash('sha256').update(JSON.stringify([a.id, a.getCapabilities().version, way, text])).digest('hex').slice(0, 16)}.wav`);
  if (!await fs.stat(file).catch(() => null)) { await fs.mkdir(DIRS.moods, { recursive: true }); await speak(a, { text, reference: r.reference, delivery: r.delivery, seed: 1, steps: r.steps, cfg: 2.5, out: file }, o); }
  return { mood: file, moodText: text };
}

/** The samples are recordings of the voice too, so they go when the voice does. */
export async function forgetMoods(reference) {
  const start = `${path.basename(reference, '.wav')}-`;
  await Promise.all((await fs.readdir(DIRS.moods).catch(() => [])).filter((f) => f.startsWith(start)).map((f) => fs.rm(path.join(DIRS.moods, f), { force: true })));
}

/**
 * Speak one line of any length into `out`: 48 kHz, one channel, even level. Long texts are spoken in parts. A part that does not sound right
 * is made again with another seed, and the best try is kept.
 * @returns {Promise<any>}
 */
export async function speak(a, r, { signal, onStep, tries = 3 } = {}) {
  const parts = chunks(a.prepare(r.text, r.words), a.getCapabilities().maxChars);
  if (!parts.length) throw new SpeechError('There is nothing to say in this line.', { code: 'input' });
  await fs.mkdir(DIRS.tmp, { recursive: true });
  const id = path.join(DIRS.tmp, randomUUID()); const made = []; const issues = []; const files = [];
  const total = { tookSec: 0, madeSec: 0, tries: 0, peakVramGb: 0, ramGb: 0, loadSec: null };
  let { reference } = r;
  try {
    const mood = await moodFor(a, r, { signal, onStep });
    for (const [i, text] of parts.entries()) {
      let best = null; let lastError;
      for (let n = 0; n < tries && !best?.ok; n++) {
        const file = `${id}-${i}-${n}.wav`; files.push(file);
        signal?.throwIfAborted();
        let g;
        try {
          g = await a.generateSpeech({ ...r, ...mood, text, reference, out: file, maxSec: longest(text) * 1.25 + 0.5, seed: (r.seed ?? 0) + n * 1000 + i }, { signal, onStep: (s) => onStep?.({ ...s, part: i + 1, parts: parts.length, attempt: n + 1 }) });
        } catch (e) {
          if (signal?.aborted || !e.again || n === tries - 1) { if (best) break; throw e; }
          if (e.code === 'memory') await a.unloadModel(); // a fresh start gives all video memory back
          lastError = e; continue;
        }
        total.tookSec += g.tookSec; total.madeSec += g.sec; total.tries++;
        total.peakVramGb = Math.max(total.peakVramGb, g.peakVramGb ?? 0); total.ramGb = Math.max(total.ramGb, g.ramGb ?? 0); total.loadSec = g.loadSec ?? total.loadSec; total.device = g.device;
        const pcm = await decode(file, { signal }); const q = judge(measure(pcm), text);
        if (!best || q.score > best.score) best = { ...q, pcm, file };
      }
      if (!best) throw lastError;
      if (best.issues.includes('silent')) throw new SpeechError('The model gave no sound for this line. Try again, or reword it.', { code: 'no-sound', again: true });
      issues.push(...best.issues);
      const pcm = level(tidy(best.pcm)); made.push(pcm);
      // Without a voice to copy, the first part decides how the others sound.
      if (!reference && a.getCapabilities().clone && parts.length > 1) reference = best.file;
    }
    const gap = Buffer.alloc(Math.round(0.22 * 48000) * 2);
    const pcm = Buffer.concat(made.flatMap((p, i) => (i ? [gap, p] : [p])));
    await save(r.out, wav(pcm));
    const m = measure(pcm);
    return { ...total, sec: m.sec, rtf: total.madeSec ? Math.round((total.tookSec / total.madeSec) * 1000) / 1000 : null, parts: parts.length, quality: { ok: !issues.length, issues: [...new Set(issues)], levelDb: m.levelDb, peakDb: m.peakDb, noiseDb: m.noiseDb, silencePct: m.silencePct } };
  } finally { await Promise.all(files.map((f) => fs.rm(f, { force: true }))); }
}
