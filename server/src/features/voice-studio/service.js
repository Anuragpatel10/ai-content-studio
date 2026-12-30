/** The voice studio besides its jobs: the voices, character voices, sounds, models, settings and the overview. */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Character, VoiceJob, VoiceProfile, VoiceSound, settings } from '../../core/models.js';
import { HttpError, must, pick } from '../../core/lib.js';
import { currentHold } from '../../worker.js';
import { metrics } from '../../core/system.js';
import { AudioError, decode, describeFile, judgeReference, measure, prepareReference } from '../../engines/speech/audio.js';
import { EMOTIONS, STYLES } from '../../engines/speech/delivery.js';
import { forgetMoods, ADAPTERS, gpuHolder, probeGpu } from '../../engines/speech/index.js';
import { installState, startInstall, stopInstall } from '../../engines/speech/install.js';
import { MODELS, inside } from '../../engines/speech/paths.js';
import { AGENTS } from './agents.js';
import { filmStatus } from './film.js';
import { open } from './jobs.js';
import { STARTERS, sampleText } from './starters.js';

const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

// --- Voices -----------------------------------------------------------------------------------------------------
/** Voices with the characters that use them. File names stay on the server. */
export async function listProfiles() {
  const [list, characters, s] = await Promise.all([VoiceProfile.find().sort('-createdAt').lean(), Character.find({ 'speech.profile': { $ne: null } }).select('name art speech.profile').lean(), settings()]);
  return list.map(({ file, original: _, ...p }) => ({ ...p, playable: !!file, version: file, narrator: String(s.voiceStudio.narrator ?? '') === String(p._id), characters: characters.filter((c) => String(c.speech.profile) === String(p._id)).map((c) => pick(c, ['_id', 'name', 'art'])) }));
}
const hide = (p) => { const { file, original: _, ...rest } = p.toObject(); return { ...rest, playable: !!file, version: file }; };

/** Look at a recording without keeping it, so that the page can say what is wrong before anything is saved. */
export async function checkRecording(file) {
  if (!file) throw new HttpError(400, 'Choose a recording');
  try { return await inspect(inside('refs', file)); } finally { await fs.rm(inside('refs', file), { force: true }); }
}
async function inspect(at) {
  try {
    const info = await describeFile(at); const m = measure(await decode(at));
    if (m.sec > 300) return { info: { ...info, ...m }, ok: false, problems: ['This recording is longer than 5 minutes. Cut out the best 10 to 20 seconds.'], advice: [] };
    const j = judgeReference(info, m); if (m.sec > 30) j.advice.push('Only the first 30 seconds are used.');
    return { info: { ...pick(m, ['sec', 'levelDb', 'noiseDb', 'snrDb', 'clippedPct', 'silencePct']), codec: info.codec, rate: info.rate, channels: info.channels }, ...j };
  } catch (e) { throw e instanceof AudioError ? new HttpError(400, e.message) : e; }
}
const STATEMENT = { me: 'This is my own voice, and I allow the studio to copy it.', permission: 'The person who speaks here gave clear permission to copy this voice for these videos.' };

/** Keep a voice from a recording. Without permission, or when it is unusable, the recording is deleted again. */
export async function cloneVoice(file, input = {}) {
  if (!file) throw new HttpError(400, 'Choose a recording');
  const at = inside('refs', file);
  try {
    if (!Object.hasOwn(STATEMENT, input.who) || input.consent !== 'true') throw new HttpError(400, 'Confirm that this is your voice, or that the person allowed you to copy it');
    if (input.who === 'permission' && !str(input.person, 80)) throw new HttpError(400, 'Write the name of the person who gave permission');
    if (!str(input.name, 80)) throw new HttpError(400, 'Give the voice a name');
    const r = await inspect(at);
    if (!r.ok) throw new HttpError(400, r.problems[0]);
    const ready = `${randomUUID()}.wav`;
    const sec = await prepareReference(at, inside('refs', ready));
    if (sec < 2) { await fs.rm(inside('refs', ready), { force: true }); throw new HttpError(400, 'Too little speech is left after the silence is cut off. Record a longer one.'); }
    return hide(await VoiceProfile.create({ name: str(input.name, 80), description: str(input.description, 400), kind: 'cloned', language: str(input.language, 40) || 'Hindi', file: ready, original: file, sec, info: r.info, advice: r.advice, consent: { at: new Date(), who: input.who, person: str(input.person, 80) || undefined, statement: STATEMENT[input.who] } }));
  } catch (e) { await fs.rm(at, { force: true }); throw e; }
}

const makeVoice = (p) => VoiceJob.create({ title: `Voice: ${p.name}`, kind: 'profile', profile: p._id, model: p.model, priority: 8, lines: [{ text: sampleText(p.language) }] });
/** Make a new voice from a description, or from one of the starters. */
export async function designVoice(input = {}) {
  const starter = STARTERS.find((s) => s.id === input.starter);
  const design = starter?.design ?? str(input.design, 300).replace(/[()[\]]/g, ' ');
  if (design.length < 8) throw new HttpError(400, 'Describe the voice, such as: an old man with a deep, slow and friendly voice');
  const name = str(input.name, 80) || starter?.name;
  if (!name) throw new HttpError(400, 'Give the voice a name');
  const old = starter && (await VoiceProfile.findOne({ starter: starter.id }));
  if (old && old.status !== 'failed') throw new HttpError(409, `You already have the voice “${old.name}”`);
  const p = old ?? new VoiceProfile({ starter: starter?.id });
  p.set({ name, description: str(input.description, 400) || starter?.about || '', kind: 'designed', design, language: str(input.language, 40) || 'Hindi', status: 'making', error: undefined, model: 'voxcpm2' });
  await p.save(); await makeVoice(p);
  return hide(p);
}
/** A designed voice again, from the same description but a new throw of the dice. */
export async function redesign(id) {
  const p = must(await VoiceProfile.findById(id), 'Voice');
  if (p.kind !== 'designed') throw new HttpError(400, 'Only voices made from a description can be made again');
  if (p.status === 'making') throw new HttpError(409, 'This voice is already being made');
  p.set({ seed: p.seed + 1, status: 'making', error: undefined }); await p.save(); await makeVoice(p);
  return hide(p);
}
export async function changeProfile(id, input = {}) {
  const p = must(await VoiceProfile.findById(id), 'Voice');
  for (const [k, n] of [['name', 80], ['description', 400], ['language', 40]]) if (typeof input[k] === 'string') p[k] = str(input[k], n);
  if (!p.name) throw new HttpError(400, 'Give the voice a name');
  return hide(await p.save());
}
/** Delete a voice and its recordings. Characters that used it have none afterwards; finished sounds stay. */
export async function deleteProfile(id) {
  const p = must(await VoiceProfile.findById(id), 'Voice');
  if (await VoiceJob.exists({ $or: [{ 'lines.profile': p._id }, { profile: p._id }], state: { $nin: ['completed', 'failed', 'cancelled'] } })) throw new HttpError(409, 'This voice is being used now. Wait for the recording to finish or stop it.');
  await p.deleteOne();
  await Promise.all([
    ...(p.file ? [forgetMoods(p.file)] : []),
    ...[p.file, p.original].filter(Boolean).map((f) => fs.rm(inside('refs', f), { force: true })), VoiceJob.deleteMany({ kind: 'profile', profile: p._id }),
    Character.updateMany({ 'speech.profile': p._id }, { $unset: { 'speech.profile': 1 } }), VoiceJob.updateMany({ 'lines.profile': p._id }, { $unset: { 'lines.$[l].profile': 1 } }, { arrayFilters: [{ 'l.profile': p._id }] }),
  ]);
  const s = await settings();
  if (String(s.voiceStudio.narrator ?? '') === String(p._id)) { s.voiceStudio.narrator = undefined; await s.save(); }
}
export async function profileSound(id) {
  const p = must(await VoiceProfile.findById(id), 'Voice');
  if (!p.file || !(await fs.stat(inside('refs', p.file)).catch(() => null))) throw new HttpError(404, 'This voice has no recording yet');
  return inside('refs', p.file);
}

// --- Characters -------------------------------------------------------------------------------------------------
const SPEECH = ['profile', 'emotion', 'intensity', 'style', 'speed', 'pitch', 'energy', 'strictness', 'acting', 'accent', 'instructions'];
export const listCast = () => Character.find().select('name aka tagline art speech voice').sort('createdAt').lean();
export async function setCharacterVoice(id, input = {}) {
  const c = must(await Character.findById(id), 'Character');
  const speech = pick(input, SPEECH);
  if (!speech.profile) c.speech = undefined;
  else { must(await VoiceProfile.findById(speech.profile).select('_id'), 'Voice'); c.speech = speech; }
  return c.save();
}

// --- Music and effects ------------------------------------------------------------------------------------------
export const listSounds = () => VoiceSound.find().select('-file').sort('-createdAt').lean();
export async function addSound(file, input = {}) {
  if (!file) throw new HttpError(400, 'Choose a sound file');
  try {
    const info = await describeFile(inside('assets', file));
    const sec = info.sec ?? measure(await decode(inside('assets', file), { rate: 8000 }), 8000).sec;
    const { file: _, ...rest } = (await VoiceSound.create({ name: str(input.name, 120) || 'Sound', kind: input.kind === 'effect' ? 'effect' : 'music', file, sec })).toObject();
    return rest;
  } catch (e) { await fs.rm(inside('assets', file), { force: true }); throw e instanceof AudioError ? new HttpError(400, e.message) : e; }
}
export const soundFile = async (id) => inside('assets', must(await VoiceSound.findById(id), 'Sound').file);
export async function deleteSound(id) {
  const s = must(await VoiceSound.findByIdAndDelete(id), 'Sound');
  await VoiceJob.updateMany({ 'mix.music.sound': s._id }, { $unset: { 'mix.music': 1 } }); await VoiceJob.updateMany({}, { $pull: { 'mix.effects': { sound: s._id } } });
  await fs.rm(inside('assets', s.file), { force: true });
}

// --- Models -----------------------------------------------------------------------------------------------------
export async function listModels() {
  return Promise.all(Object.values(ADAPTERS).map(async (a) => {
    const [health, install] = [await a.healthCheck(), installState(a.id)];
    return { id: a.id, ...a.getCapabilities(), health: install.running ? { ...health, state: 'installing' } : health, install, usage: a.getResourceUsage() };
  }));
}
const known = (id) => { if (!Object.hasOwn(ADAPTERS, id)) throw new HttpError(404, 'That speech model is not known'); return ADAPTERS[id]; };
/** Download a model. The size must be confirmed, because these files are large. */
export async function installModel(id, { confirm } = {}) {
  const a = known(id);
  if (confirm !== true) throw new HttpError(400, `This downloads about ${a.getCapabilities().downloadGb} GB. Confirm it first.`);
  const free = metrics().disk?.freeGb;
  if (id === 'voxcpm2' && free != null && free < 25) throw new HttpError(409, `The model and its tools need about 15 GB, and only ${Math.round(free)} GB of disk space is free`);
  startInstall(id, a);
  return listModels();
}
export async function cancelInstall(id) { known(id); stopInstall(id); return listModels(); }
export async function unloadModel(id) {
  const a = known(id);
  if (a.getResourceUsage().busy) throw new HttpError(409, 'The model is speaking now. Stop the recording first.');
  await a.unloadModel(); return listModels();
}

// --- Settings and overview --------------------------------------------------------------------------------------
export const getSettings = async () => (await settings()).voiceStudio;
export async function changeSettings(input = {}) {
  const s = await settings();
  const patch = pick(input, ['model', 'narrator', 'steps', 'idleMin', 'pause', 'useAi', 'forNew']);
  if (patch.narrator) must(await VoiceProfile.findById(patch.narrator).select('_id'), 'Voice'); else if ('narrator' in patch) patch.narrator = undefined;
  for (const [k, v] of Object.entries(patch)) s.set(`voiceStudio.${k}`, v);
  await s.save();
  return s.voiceStudio;
}

/** Whether videos and films can use these voices, and whether new ones do so by themselves. */
export async function usual() {
  const [{ ready, note }, s] = await Promise.all([filmStatus(), settings()]);
  const narrator = s.voiceStudio.narrator && (await VoiceProfile.findById(s.voiceStudio.narrator).select('name').lean());
  return { ready, note, forNew: ready && s.voiceStudio.forNew, narrator: narrator?.name ?? null };
}

/** What can be chosen, for the forms. */
export const options = () => ({ emotions: EMOTIONS.map((e) => pick(e, ['id', 'name', 'tone'])), styles: STYLES.map((s) => ({ ...pick(s, ['id', 'name']), loose: !!s.loose })), starters: STARTERS.map((s) => pick(s, ['id', 'name', 'about'])), agents: AGENTS });

/** The state of everything the voices need. Also used as the health check. */
export async function health() {
  const [models, gpu, holder, waiting] = await Promise.all([listModels(), probeGpu(), gpuHolder(), VoiceJob.countDocuments({ state: 'queued' })]);
  const m = metrics();
  return { ok: models.some((x) => ['ready', 'loaded', 'busy'].includes(x.health.state)), models: models.map((x) => ({ id: x.id, name: x.name, state: x.health.state, error: x.health.error, usage: x.usage })), gpu: gpu && { ...gpu, holder }, memory: m.memory, cpu: m.cpu, disk: m.disk, hold: currentHold(), waiting, folder: MODELS.split(path.sep).slice(-2).join('/') };
}

export async function overview() {
  const since = new Date(Date.now() - 30 * 864e5);
  const [h, jobs, voices, characters, cast, totals, failures] = await Promise.all([
    health(), VoiceJob.find({ kind: { $ne: 'preview' } }).select('title kind state note error lines.status lines.speaker output createdAt finishedAt model profile').sort('-createdAt').limit(8).lean(), VoiceProfile.countDocuments(), Character.countDocuments(), Character.countDocuments({ 'speech.profile': { $ne: null } }),
    VoiceJob.aggregate([{ $match: { createdAt: { $gte: since }, kind: { $in: ['speech', 'dialogue', 'video'] } } }, { $unwind: '$lines' }, { $match: { 'lines.made.tookSec': { $gt: 0 } } }, { $group: { _id: '$model', lines: { $sum: 1 }, sec: { $sum: '$lines.rawSec' }, took: { $sum: '$lines.made.tookSec' }, vram: { $max: '$lines.made.peakVramGb' }, ram: { $max: '$lines.made.ramGb' }, load: { $avg: '$lines.made.loadSec' } } }]),
    VoiceJob.countDocuments({ state: 'failed', createdAt: { $gte: since } }),
  ]);
  const wait = await VoiceJob.aggregate([{ $match: { createdAt: { $gte: since }, waitedSec: { $ne: null } } }, { $group: { _id: null, avg: { $avg: '$waitedSec' } } }]);
  return {
    health: h, voices, characters, cast, failures, waitSec: wait[0]?.avg ?? null,
    jobs: jobs.map((j) => ({ ...j, open: open(j), done: j.lines.filter((l) => l.status === 'done').length, total: j.lines.length, lines: undefined })),
    totals: totals.map((t) => ({ model: ADAPTERS[t._id]?.getCapabilities().name ?? t._id, lines: t.lines, sec: t.sec, rtf: t.sec ? t.took / t.sec : null, vramGb: t.vram, ramGb: t.ram, loadSec: t.load })),
  };
}

