/** Voices for the AI studio's films. Each speaker gets the voice saved for the character with that name, and everybody else the narrator's. */
import fs from 'node:fs/promises';
import { Character, VoiceProfile, settings } from '../../core/models.js';
import { decode, lineFilters, save, wav } from '../../engines/speech/audio.js';
import { speedOf } from '../../engines/speech/delivery.js';
import { SpeechError } from '../../engines/speech/errors.js';
import { adapter } from '../../engines/speech/index.js';
import { inside } from '../../engines/speech/paths.js';
import { guess } from '../../engines/speech/text.js';
import { gpu, matchVoices, voiceLine } from './agents.js';

const MODEL = 'voxcpm2'; const IDLE = 60_000;
const narratorOf = async (s) => { const p = s.voiceStudio.narrator && await VoiceProfile.findById(s.voiceStudio.narrator).lean(); return p?.file ? p : null; };

export async function filmStatus() {
  const h = await adapter(MODEL).healthCheck();
  if (h.state === 'missing') return { ready: false, note: 'Install VoxCPM2 in the AI Voice Studio first' };
  return await narratorOf(await settings()) ? { ready: true, note: 'Voices with feeling, in Hindi and English' } : { ready: false, note: 'Choose a narrator in the AI Voice Studio first' };
}

let timer;
/** Speak one line of a film into `to` (48 kHz WAV). Feelings come from the words and from the character's own habits. */
export async function speakForFilm({ speaker, text, to, signal }) {
  const s = await settings(); const narrator = await narratorOf(s); const a = adapter(MODEL);
  if (!narrator) throw new SpeechError('There is no narrator voice yet. Choose one in the AI Voice Studio, under Voice Library.', { code: 'input' });
  const [line] = matchVoices([{ speaker, text, ...guess({ text }) }], await Character.find().lean(), narrator._id).lines;
  const voice = (String(line.profile) !== String(narrator._id) && await VoiceProfile.findById(line.profile).lean()) || narrator;
  const from = voice.file ? voice : narrator; const raw = `${to}.raw.wav`;
  const { made } = await gpu.run(a, { note: 'voices for a film', signal }, () => voiceLine(MODEL, {
    text, words: s.pronunciation, seed: from.seed ?? 0, steps: s.voiceStudio.steps, cfg: 1.5 + (line.strictness ?? 50) / 100, acting: line.acting, reference: inside('refs', from.file), out: raw,
    delivery: { emotion: line.emotion, intensity: line.intensity, style: line.style, energy: line.energy, accent: line.accent, instructions: line.instructions },
  }, { signal }));
  try { await save(to, wav(await decode(raw, { filters: lineFilters({ ...line, speed: speedOf(line) }, made.sec), signal }))); } finally { await fs.rm(raw, { force: true }); }
  // The studio's own process gives the memory back too. This is for films that are made in a worker of their own.
  clearTimeout(timer); timer = setTimeout(() => { const u = a.getResourceUsage(); if (u.running && !u.busy && Date.now() - u.usedAt >= IDLE) a.unloadModel().catch(() => {}); }, IDLE + 500); timer.unref();
  return { voice: from.name, sec: made.sec };
}
export const stopFilmVoices = async () => { clearTimeout(timer); if (adapter(MODEL).getResourceUsage().running) await adapter(MODEL).unloadModel(); };
