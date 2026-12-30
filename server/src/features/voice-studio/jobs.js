/** Work of the voice studio: starting it, changing single lines, stopping it, and its history. The work itself is done by runner.js. */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Character, Video, VoiceJob, VoiceProfile, VoiceSound, settings } from '../../core/models.js';
import { HttpError, must, pick } from '../../core/lib.js';
import { currentHold } from '../../worker.js';
import { decode, exportAs, peaks } from '../../engines/speech/audio.js';
import { EMOTION_IDS, STYLE_IDS } from '../../engines/speech/delivery.js';
import { ADAPTERS } from '../../engines/speech/index.js';
import { DIRS, inside } from '../../engines/speech/paths.js';
import { hasSpeakers, parseDialogue } from '../../engines/speech/text.js';
import { analyseScript, directEmotion, matchVoices } from './agents.js';
import { ACTIVE } from './runner.js';

const OPEN = ['queued', ...ACTIVE];
export const open = (j) => OPEN.includes(j.state);
const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : undefined);
const DELIVERY = ['emotion', 'intensity', 'style', 'speed', 'pitch', 'energy', 'strictness', 'acting', 'accent', 'instructions'];
const LINE = [...DELIVERY, 'speaker', 'profile', 'character', 'voice', 'text', 'pauseBefore', 'pauseAfter', 'gain', 'fadeIn', 'fadeOut', 'trimStart', 'trimEnd', 'seed', 'scene', 'by'];

/** Lines from the browser, with only what a line may have. Numbers outside their limits are refused by the model. */
function cleanLines(list, max = 400) {
  if (!Array.isArray(list) || !list.length) throw new HttpError(400, 'There are no lines to speak');
  if (list.length > max) throw new HttpError(400, `A script can have up to ${max} lines`);
  return list.map((l, i) => {
    const text = str(l?.text, 20000);
    if (!text) throw new HttpError(400, `Line ${i + 1} is empty`);
    const line = { ...pick(l, LINE), text };
    for (const k of ['profile', 'character', 'scene', 'voice', 'accent', 'instructions']) if (!line[k]) delete line[k];
    if (line.emotion && !EMOTION_IDS.includes(line.emotion)) throw new HttpError(400, 'That feeling is not known');
    if (line.acting && !['voice', 'feeling'].includes(line.acting)) throw new HttpError(400, 'Choose whether the voice or the feeling comes first');
    if (line.style && !STYLE_IDS.includes(line.style)) throw new HttpError(400, 'That style is not known');
    return line;
  });
}
async function checkVoices(lines, model) {
  const ids = [...new Set(lines.map((l) => l.profile).filter(Boolean).map(String))];
  const found = await VoiceProfile.find({ _id: { $in: ids } }).select('name file status');
  if (found.length !== ids.length) throw new HttpError(400, 'One of those voices no longer exists');
  const bad = found.find((p) => !p.file);
  if (bad) throw new HttpError(409, bad.status === 'making' ? `The voice “${bad.name}” is still being made` : `The voice “${bad.name}” has no recording`);
  if (!Object.hasOwn(ADAPTERS, model)) throw new HttpError(400, 'Choose a speech model');
}

const HEAVY = '-steps -mix.effects';
/** A job as the pages need it. */
export function view(job) {
  const j = job.toObject?.() ?? job;
  const total = j.lines?.length ?? 0; const done = (j.lines ?? []).filter((l) => l.status === 'done').length;
  const wait = j.state === 'queued' && currentHold() && j.model !== 'supertonic3' ? currentHold() : null;
  const made = (j.lines ?? []).map((l) => l.made).filter((m) => m?.tookSec);
  const spoken = (j.lines ?? []).filter((l) => l.made?.tookSec).reduce((a, l) => a + (l.rawSec ?? 0), 0); const took = made.reduce((a, m) => a + m.tookSec, 0);
  return { ...j, key: undefined, done, total, open: open(j), hold: wait, stats: made.length ? { tookSec: Math.round(took * 10) / 10, rtf: spoken ? Math.round((took / spoken) * 100) / 100 : null, peakVramGb: Math.max(...made.map((m) => m.peakVramGb ?? 0)) || null, ramGb: Math.max(...made.map((m) => m.ramGb ?? 0)) || null } : null };
}
export const getJob = async (id) => view(must(await VoiceJob.findById(id), 'Recording'));

/** The queue and the history. */
export async function listJobs({ kind, state, q, limit } = {}) {
  const where = { kind: ['speech', 'dialogue', 'video'].includes(kind) ? kind : { $in: ['speech', 'dialogue', 'video'] } };
  if (state === 'open') where.state = { $in: OPEN }; else if (['completed', 'failed', 'cancelled'].includes(state)) where.state = state;
  if (str(q, 80)) { const rx = new RegExp(str(q, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); where.$or = [{ title: rx }, { 'lines.text': rx }]; }
  const list = await VoiceJob.find(where).select(HEAVY).sort({ createdAt: -1 }).limit(Math.min(200, Number(limit) || 60)).populate('video', 'title art');
  return list.map(view).map(({ lines, ...j }) => ({ ...j, text: lines[0]?.text.slice(0, 160), speakers: [...new Set(lines.map((l) => l.speaker))] }));
}

/** Save the work. The same work that already waits is not added a second time. */
async function add(data, { again = false } = {}) {
  const key = createHash('sha256').update(JSON.stringify([data.kind, data.model, data.video, data.profile, data.lines, data.mix])).digest('hex');
  const same = !again && (await VoiceJob.findOne({ key, state: { $in: OPEN } }));
  return view(same || (await VoiceJob.create({ ...data, key })));
}
const titleOf = (lines) => { const t = lines[0].text.replace(/\s+/g, ' '); return [...t].length > 60 ? `${[...t].slice(0, 58).join('')}…` : t; };

/** One text in one voice. */
export async function createSpeech(input = {}) {
  const s = (await settings()).voiceStudio; const model = input.model || s.model;
  const lines = cleanLines([input], 1);
  await checkVoices(lines, model);
  const preview = input.preview === true;
  if (preview) { // the first sentence or so
    lines[0].text = [...lines[0].text].slice(0, 160).join('').replace(/\s+\S*$/, (tail) => ([...lines[0].text].length > 160 ? '' : tail));
    // Only the newest previews are kept.
    const old = await VoiceJob.find({ kind: 'preview', state: { $nin: OPEN } }).sort('-createdAt').skip(20).select('output');
    await Promise.all(old.map((j) => j.output?.file && fs.rm(inside('out', j.output.file), { force: true })));
    await VoiceJob.deleteMany({ _id: { $in: old.map((j) => j._id) } });
  }
  return add({ title: str(input.title, 160) || titleOf(lines), kind: preview ? 'preview' : 'speech', model, lines, priority: preview ? 10 : 0 });
}

/** Divide a script and suggest feelings and voices. Nothing is spoken or saved yet. */
export async function analyse({ script, ai, feelings = true } = {}, { signal } = {}) {
  const text = typeof script === 'string' ? script.trim() : '';
  if (!text) throw new HttpError(400, 'Paste a script first');
  if (text.length > 60_000) throw new HttpError(400, 'That script is too long. Use up to 60,000 characters at a time.');
  const s = (await settings()).voiceStudio; const useAi = ai ?? s.useAi;
  const characters = await Character.find().lean();
  const split = await analyseScript(text, { characters, useAi, signal });
  const felt = feelings ? await directEmotion(split.lines, { useAi, signal }) : { lines: split.lines, note: 'Feelings left neutral' };
  const matched = matchVoices(felt.lines, characters, s.narrator);
  return { lines: matched.lines.map((l) => ({ ...l, hint: undefined })), unknown: matched.unknown, notes: [split.note, felt.note, matched.note] };
}

/** Several lines in several voices. */
export async function createDialogue(input = {}) {
  const s = (await settings()).voiceStudio; const model = input.model || s.model;
  const lines = cleanLines(input.lines).map((l) => ({ pauseAfter: s.pause, ...l }));
  await checkVoices(lines, model);
  return add({ title: str(input.title, 160) || titleOf(lines), kind: 'dialogue', model, lines });
}

/** The lines of a video's scenes. A scene written as "Name: line" gets one voice for each speaker. */
export async function sceneLines(videoId, { ai, only, signal } = {}) {
  const video = must(await Video.findById(videoId).lean(), 'Video');
  const picked = video.scenes.map((x, i) => ({ ...x, number: i + 1 })).filter((x) => x.narration?.trim() && (!only?.length || only.includes(String(x._id))));
  if (!picked.length) throw new HttpError(400, 'These scenes have no words to speak');
  const s = (await settings()).voiceStudio;
  const base = picked.flatMap((x) => (hasSpeakers(x.narration) ? parseDialogue(x.narration) : [{ speaker: x.speaker || 'Narrator', text: x.narration.trim() }]).map((l) => ({ ...l, scene: x._id, number: x.number, voice: x.voice })));
  const felt = await directEmotion(base, { useAi: ai ?? s.useAi, about: `${video.title}. ${video.type}`, signal });
  const matched = matchVoices(felt.lines, await Character.find().lean(), s.narrator);
  return { video: { _id: video._id, title: video.title }, lines: matched.lines.map((l) => ({ ...l, hint: undefined })), unknown: matched.unknown, notes: [felt.note, matched.note] };
}
export async function createVideoVoices(videoId, input = {}, extra = {}) {
  const video = must(await Video.findById(videoId).lean(), 'Video');
  const s = (await settings()).voiceStudio; const model = input.model || s.model;
  const lines = cleanLines(input.lines).map((l) => ({ pauseAfter: s.pause, ...l }));
  const ids = [...new Set(lines.map((l) => String(l.scene ?? '')))];
  const scenes = video.scenes.map((x, i) => ({ scene: x._id, number: i + 1, text: x.narration })).filter((x) => ids.includes(String(x.scene)));
  if (scenes.length !== ids.length) throw new HttpError(409, 'The scenes of this video changed. Load them again.');
  await checkVoices(lines, model);
  return add({ title: video.title, kind: 'video', video: video._id, model, lines, scenes, sendWhenDone: input.send === true, ...extra });
}

const loadIdle = async (id) => {
  const job = must(await VoiceJob.findById(id), 'Recording');
  if (open(job)) throw new HttpError(409, 'The studio is working on this. Wait for it to finish or stop it first.');
  return job;
};
/** Run a job again. Lines and settings that did not change are not spoken again. */
async function requeue(job, priority = 5) {
  job.set({ state: 'queued', note: '', error: undefined, priority, queuedAt: new Date(), finishedAt: undefined });
  await job.save();
  return view(job);
}

/** Save changes to lines, pauses, sounds and order, then put the result together again. `lines` is the whole list in its new order. */
export async function changeJob(id, input = {}) {
  const job = await loadIdle(id);
  if (str(input.title, 160)) job.title = str(input.title, 160);
  if (input.sendWhenDone !== undefined) job.sendWhenDone = input.sendWhenDone === true;
  let redo = false;
  if (input.lines !== undefined) {
    const old = new Map(job.lines.map((l) => [l.id, l.toObject()]));
    const lines = cleanLines(input.lines).map((l, i) => ({ ...old.get(String(input.lines[i]._id)), ...l }));
    if (job.kind === 'video' && job.scenes.some((s) => !lines.some((l) => String(l.scene) === String(s.scene)))) throw new HttpError(400, 'Every scene needs at least one line');
    await checkVoices(lines, job.model);
    // Its recording belongs to the old words or delivery; the runner finds out which are still good.
    job.lines = lines; redo = true;
  }
  if (input.mix !== undefined) {
    const ids = [input.mix.music?.sound, ...(input.mix.effects ?? []).map((e) => e.sound)].filter(Boolean);
    if ((await VoiceSound.countDocuments({ _id: { $in: ids } })) !== new Set(ids.map(String)).size) throw new HttpError(400, 'One of those sounds no longer exists');
    job.mix = { music: input.mix.music?.sound ? pick(input.mix.music, ['sound', 'volume', 'duck']) : undefined, effects: (input.mix.effects ?? []).slice(0, 40).map((e) => pick(e, ['sound', 'at', 'volume'])), normalise: input.mix.normalise !== false }; redo = true;
  }
  if (redo) return requeue(job);
  await job.save(); return view(job);
}
/** Speak one line again, with changes if there are any. The other lines keep their recordings. */
export async function againLine(id, lineId, changes = {}) {
  const job = await loadIdle(id);
  const line = must(job.lines.id(lineId), 'Line');
  const patch = pick(changes, LINE.filter((k) => !['scene', 'seed'].includes(k)));
  if (patch.text !== undefined && !str(patch.text, 20000)) throw new HttpError(400, 'This line is empty');
  line.set({ ...patch, seed: line.seed + 1, status: 'waiting', error: undefined });
  await checkVoices([line], job.model);
  return requeue(job);
}
export async function retryJob(id) { return requeue(await loadIdle(id), 0); }
export async function cancelJob(id) {
  const job = must(await VoiceJob.findOneAndUpdate({ _id: id, state: { $in: OPEN } }, { $set: { state: 'cancelled', note: 'Stopped by you. Finished lines are kept.', finishedAt: new Date() } }, { returnDocument: 'after' }) ?? (await VoiceJob.findById(id)), 'Recording');
  if (job.kind === 'profile' && job.state === 'cancelled') await VoiceProfile.updateOne({ _id: job.profile, status: 'making' }, [{ $set: { status: { $cond: [{ $gt: ['$file', null] }, 'ready', 'failed'] }, error: 'Stopped by you' } }], { updatePipeline: true });
  return view(job);
}
/** Remove it from the history. Recordings that a video uses are kept with the video. */
export async function deleteJob(id) {
  const job = await loadIdle(id);
  await job.deleteOne();
  if (job.output?.file) await fs.rm(inside('out', job.output.file), { force: true });
  await tidyTakes(job.lines.flatMap((l) => [l.raw, l.file]).filter(Boolean));
}
/** Lines are shared between jobs that say the same, so only those nobody uses are deleted. */
async function tidyTakes(names) {
  const used = new Set([...(await VoiceJob.distinct('lines.raw')), ...(await VoiceJob.distinct('lines.file'))]);
  await Promise.all([...new Set(names)].filter((n) => !used.has(n)).map((n) => fs.rm(inside('takes', n), { force: true })));
}

/** The file to play or download: the finished sound, one line, or one scene. */
export async function soundOf(id, { line, scene } = {}) {
  const job = must(await VoiceJob.findById(id), 'Recording');
  const { AUDIO } = await import('../../engines/voice.js');
  let file; let name = job.title;
  if (line) { const l = must(job.lines.id(line), 'Line'); file = l.file && l.status === 'done' ? inside('takes', l.file) : null; name = `${name} - ${job.lines.indexOf(l) + 1} ${l.speaker}`; }
  else if (scene) { const s = must(job.scenes.find((x) => String(x.scene) === scene), 'Scene'); file = s.file && path.join(AUDIO, path.basename(s.file)); name = `${name} - scene ${s.number}`; }
  else file = job.output?.file && inside('out', job.output.file);
  if (!file || !(await fs.stat(file).catch(() => null))) throw new HttpError(404, 'This recording is not ready yet');
  return { file, name: name.replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '').trim().slice(0, 80) || 'voice' };
}
export const drawing = async (id, o) => peaks(await decode((await soundOf(id, o)).file, { rate: 8000 }), 300);
/** Subtitles for a finished recording. Signs for the model, such as [sigh], are not shown. */
export async function subtitles(id, o = {}) {
  const { name } = await soundOf(id, o); const job = await VoiceJob.findById(id).lean(); const rules = (await settings()).pronunciation;
  const [{ captions, plain }, { srt, timing }] = await Promise.all([import('../../engines/render.js'), import('../../engines/speech/timing.js')]);
  const lines = job.lines.filter((l) => l.status === 'done' && l.file && (o.line ? String(l._id) === o.line : Number.isFinite(l.at))); const list = [];
  for (const l of lines) {
    const text = plain(l.text.replace(/\[[^\]\n]*\]/g, ' ')).trim(); const from = o.line ? 0 : l.at;
    const timed = await timing(inside('takes', l.file), text, { rules });
    list.push(...captions(text, l.sec, 42, timed).map((c) => ({ text: c.text, from: from + c.from, to: from + c.to })));
  }
  return { name: `${name}.srt`, text: srt(list) };
}
/** A copy in another format, in a temporary file that the caller deletes. */
export async function download(id, o, { format, rate, channels }) {
  const { file, name } = await soundOf(id, o);
  const f = format === 'mp3' ? 'mp3' : 'wav'; const r = [16000, 22050, 24000, 44100, 48000].includes(Number(rate)) ? Number(rate) : 48000;
  await fs.mkdir(DIRS.tmp, { recursive: true });
  const to = path.join(DIRS.tmp, `${randomUUID()}.${f}`);
  await exportAs(file, to, { format: f, rate: r, channels: Number(channels) === 2 ? 2 : 1 });
  return { file: to, name: `${name}.${f}`, done: () => fs.rm(to, { force: true }) };
}
