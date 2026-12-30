/** Voices for the AI studio's films. Each speaker gets the voice saved for the character with that name, and everybody else the narrator's. */
import fs from 'node:fs/promises';
import { Character, VoiceProfile, settings } from '../../core/models.js';
import { decode, lineFilters, save, wav } from '../../engines/speech/audio.js';
import { speedOf } from '../../engines/speech/delivery.js';
import { SpeechError } from '../../engines/speech/errors.js';
import { adapter } from '../../engines/speech/index.js';
import { DIRS, inside } from '../../engines/speech/paths.js';
import { guess } from '../../engines/speech/text.js';
import { gpu, matchVoices, voiceLine } from './agents.js';
import { STARTERS, sampleText } from './starters.js';

const MODEL = 'voxcpm2'; const IDLE = 60_000;
const narratorOf = async (s) => { const p = s.voiceStudio.narrator && await VoiceProfile.findById(s.voiceStudio.narrator).lean(); return p?.file ? p : null; };

export async function filmStatus() {
  const h = await adapter(MODEL).healthCheck();
  if (h.state === 'missing') return { ready: false, note: 'Install VoxCPM2 in the AI Voice Studio first' };
  return { ready: true, note: 'Voices with feeling, in Hindi and English' };
}

/** Without a narrator, the first starter voice is made once and kept, as for videos. */
async function firstNarrator(a, signal) {
  const starter = STARTERS[0];
  const p = await gpu.run(a, { note: 'a narrator voice', signal }, async (signal) => {
    let v = await VoiceProfile.findOne({ starter: starter.id }); // it may have been made while this waited for the graphics card
    if (v?.file) return v;
    v ??= await VoiceProfile.create({ name: starter.name, description: starter.about, kind: 'designed', design: starter.design, starter: starter.id, status: 'making', language: 'Hindi' });
    try {
      const file = `${v.id}-${v.seed}.wav`; await fs.mkdir(DIRS.refs, { recursive: true });
      const { made } = await voiceLine(MODEL, { text: sampleText(v.language), words: [], design: v.design, seed: v.seed, steps: (await settings()).voiceStudio.steps, cfg: 2, delivery: {}, out: inside('refs', file) }, { signal });
      v.set({ file, sec: made.sec, status: 'ready', error: undefined, model: MODEL }); return await v.save();
    } catch (e) { await VoiceProfile.updateOne({ _id: v._id }, { status: 'failed', error: 'This voice was not finished. Try again.' }); throw e; }
  });
  const s = await settings(); if (!s.voiceStudio.narrator) { s.voiceStudio.narrator = p._id; await s.save(); }
  return p.toObject();
}

let timer;
/** Speak one line of a film into `to` (48 kHz WAV). Feelings come from the words and from the character's own habits.
 * `character`: the id of the record, when the film knows it. A name can be spelled in many ways. */
export async function speakForFilm({ speaker, character, text, to, signal }) {
  const s = await settings(); const a = adapter(MODEL);
  if ((await a.healthCheck()).state === 'missing') throw new SpeechError('VoxCPM2 is not installed. Install it in the AI Voice Studio, or make the film with simple voices.', { code: 'missing' });
  const narrator = (await narratorOf(s)) ?? (await firstNarrator(a, signal));
  const people = await Character.find().lean(); const own = people.find((x) => String(x._id) === character);
  const { lines: [line], unknown } = matchVoices([{ speaker: own?.name ?? speaker, text, ...guess({ text }) }], own ? [own] : people, narrator._id);
  const voice = (String(line.profile) !== String(narrator._id) && await VoiceProfile.findById(line.profile).lean()) || narrator;
  const from = voice.file ? voice : narrator; const raw = `${to}.raw.wav`;
  const { made } = await gpu.run(a, { note: 'voices for a film', signal }, (signal) => voiceLine(MODEL, {
    text, words: s.pronunciation, seed: from.seed ?? 0, steps: s.voiceStudio.steps, cfg: 1.5 + (line.strictness ?? 50) / 100, acting: line.acting, reference: inside('refs', from.file), out: raw,
    delivery: { emotion: line.emotion, intensity: line.intensity, style: line.style, energy: line.energy, accent: line.accent, instructions: line.instructions },
  }, { signal }));
  try { await save(to, wav(await decode(raw, { filters: lineFilters({ ...line, speed: speedOf(line) }, made.sec), signal }))); } finally { await fs.rm(raw, { force: true }); }
  // The studio's own process gives the memory back too. This is for films that are made in a worker of their own.
  clearTimeout(timer); timer = setTimeout(() => { const u = a.getResourceUsage(); if (u.running && !u.busy && Date.now() - u.usedAt >= IDLE) a.unloadModel().catch(() => {}); }, IDLE + 500); timer.unref();
  return { voice: from.name, sec: made.sec, known: !unknown.length, rules: s.pronunciation.map((x) => ({ word: String(x.word ?? ''), say: String(x.say ?? '') })) };
}
export const stopFilmVoices = async () => { clearTimeout(timer); if (adapter(MODEL).getResourceUsage().running) await adapter(MODEL).unloadModel(); };
