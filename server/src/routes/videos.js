import { Router } from 'express';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Channel, Character, Job, Series, Plan, Video, settings } from '../models.js';
import { HttpError, escapeRegex, must, pick } from '../lib.js';
import { describe, enqueue, log } from '../worker.js';
import { VOICES, coverOf, next as cycle, splitScript } from '../engines.js';
import { drawScene } from '../pictures.js';
import { RENDERS, removeRender } from '../render.js';
import { YouTubeError, checkVideo } from '../youtube.js';
import { VoiceError, track } from '../voice.js';
import { WriterError, choice } from '../ai.js';
import { placeOf } from '../series.js';
import { pickCast } from '../cast.js';
import { changeSlot, freeSlot, plannedFor } from '../features/plans/service.js';
import { rewriteLine, sceneCount, targetSec } from '../writer.js';

const r = Router();
const CH = 'name handle art connected youtube madeForKids look';
const busy = (v) => ['writing', 'working'].includes(v.status);
const str = (v) => (typeof v === 'string' ? v : undefined);

const load = async (id) => must(await Video.findById(id).populate('channel', CH), 'Video');
async function view(video) {
  const job = await Job.findOne({ video: video._id, status: { $in: ['running', 'waiting'] } });
  let behind = null;
  if (job?.status === 'waiting') behind = (await Job.findOne({ kind: 'produce', status: 'running' }).populate('video', 'title'))?.video?.title ?? null;
  const place = await placeOf(video._id);
  return { ...video.toObject(), series: place && pick(place, ['_id', 'name', 'number', 'total']), planned: await plannedFor(video._id), job: job && { ...describe(job), behind }, writer: (await choice('writing')).name };
}
const startScript = (video) => enqueue(video, 'script', { scenes: sceneCount(video.format, targetSec(video)) });

r.get('/', async (req, res) => {
  const [status, format, channel, q, sort] = ['status', 'format', 'channel', 'q', 'sort'].map((k) => str(req.query[k]));
  const where = {};
  if (status) where.status = { $in: status.split(',') };
  if (format) where.format = format;
  if (channel) where.channel = channel;
  if (q?.trim()) {
    const rx = new RegExp(escapeRegex(q.trim()), 'i');
    where.$or = [{ title: rx }, { channel: { $in: await Channel.find({ name: rx }).distinct('_id') } }];
  }
  const [items, counts] = await Promise.all([
    Video.find(where).select('-scenes -activity').sort(sort === 'views' ? { views: -1 } : { touchedAt: -1 }).populate('channel', CH).lean(),
    Video.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const by = Object.fromEntries(counts.map((c) => [c._id, c.n]));
  res.json({ items, counts: { ...by, all: counts.reduce((a, c) => a + c.n, 0) } });
});

r.post('/', async (req, res) => {
  const { title, channel, script } = req.body ?? {};
  if (!str(title)?.trim()) throw new HttpError(400, 'Add a topic for your video');
  const ch = must(await Channel.findById(channel), 'Channel');
  const series = req.body.series ? must(await Series.findById(req.body.series), 'Series') : null;
  if (series && !series.channel.equals(ch._id)) throw new HttpError(400, 'That series belongs to another channel');
  const slot = str(req.body.slot);
  if (slot) await freeSlot(ch._id, slot);
  const characters = await pickCast(req.body.characters);
  const type = str(req.body.type) || ch.defaultType;
  const format = req.body.format === 'short' ? 'short' : 'long';
  const setup = { style: ch.defaultStyle, voice: ch.defaultVoice };
  const scenes = str(script)?.trim() ? splitScript(script).map((s) => ({ ...s, voice: setup.voice.split(' · ')[0] })) : [];
  const target = Math.min(3600, Math.max(5, Number(req.body.durationSec) || (format === 'short' ? 45 : 450)));
  const name = title.trim();
  const video = await Video.create({
    title: name, channel: ch._id, characters, type, format, setup, scenes, note: str(req.body.note),
    durationSec: scenes.length ? scenes.reduce((a, s) => a + s.durationSec, 0) : target,
    status: scenes.length ? 'draft' : 'writing', stage: scenes.length ? 2 : 0,
    audience: ch.madeForKids ? 'Made for kids' : 'Not made for kids', visibility: ch.defaultVisibility === 'date' ? 'private' : ch.defaultVisibility,
    tags: [ch.name], description: name, social: { reels: `${name} ✨`, whatsapp: `${name} — परिवार के साथ देखें।` },
    activity: [{ at: new Date(), title: 'Draft created', detail: scenes.length ? 'Script pasted by you.' : 'Topic entered by you.' }],
  });
  if (slot) await changeSlot(ch._id, slot, { video: video._id });
  // Before the script starts, so that the writer knows the earlier episodes.
  if (series) await Series.updateOne({ _id: series._id }, { $addToSet: { episodes: video._id } });
  if (!scenes.length) await startScript(video);
  res.status(201).json(video);
});

/** Build one long video from several Shorts. */
r.post('/join', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(String))] : [];
  if (ids.length < 2) throw new HttpError(400, 'Pick at least two Shorts');
  const found = await Video.find({ _id: { $in: ids }, format: 'short' });
  const list = ids.map((id) => found.find((v) => v.id === id)).filter(Boolean);
  if (list.length < 2) throw new HttpError(400, 'Pick at least two Shorts');
  const scenes = list.flatMap((v) => v.scenes.map((s) => pick(s, SCENE_KEYS))).slice(0, 60);
  if (!scenes.length) throw new HttpError(400, 'Those Shorts have no scenes yet');
  const [a] = list;
  const title = str(req.body.title)?.trim() || `${a.title} + ${list.length - 1}`;
  res.status(201).json(await Video.create({
    title, channel: a.channel, type: a.type, art: a.art, format: 'long', scenes, stage: 2, audience: a.audience, thumbnails: a.thumbnails, tags: a.tags,
    description: title, durationSec: scenes.reduce((n, s) => n + s.durationSec, 0),
    activity: [{ at: new Date(), title: 'Joined from Shorts', detail: list.map((v) => v.title).join(' · ') }],
  }));
});

r.get('/:id', async (req, res) => res.json(await view(await load(req.params.id))));

/** The whole narration as one WAV, timed to the scenes, for use in a video editor. */
r.get('/:id/voice.wav', async (req, res) => {
  const video = await load(req.params.id);
  let out;
  try { out = await track(video.scenes, (await settings()).pronunciation); } catch (e) { throw e instanceof VoiceError ? new HttpError(409, e.message) : e; }
  res.attachment(`${video.title.replace(/[\\/:*?"<>|]/g, '')}.wav`).set({ 'Content-Type': 'audio/wav', 'Content-Length': out.bytes });
  await pipeline(out.stream, res).catch(() => {}); // the download was stopped
});

const SCENE_KEYS = ['title', 'narration', 'speaker', 'voice', 'art', 'shows', 'cast', 'place', 'sound', 'camera', 'durationSec'];
const PLAIN = ['title', 'description', 'tags', 'category', 'visibility', 'scheduledAt', 'audience', 'altTitles', 'social', 'thumbnails'];
const CONTENT = ['type', 'format', 'setup', 'mix'];
const LABEL = { narration: 'Narration', art: 'Picture', voice: 'Voice', shows: 'Picture description', camera: 'Camera', sound: 'Sound', durationSec: 'Length', title: 'Title', speaker: 'Speaker', cast: 'Characters', place: 'Place' };

/** Describe the first scene difference in plain words, or null when nothing changed. */
export function sceneChange(before, after) {
  if (before.length !== after.length) return after.length > before.length ? 'Scenes were added' : 'Scenes were removed';
  for (let i = 0; i < after.length; i++) {
    const key = SCENE_KEYS.find((k) => (before[i][k] ?? '') !== (after[i][k] ?? ''));
    if (key) return `${LABEL[key]} in scene ${i + 1} changed`;
  }
  return null;
}

r.patch('/:id', async (req, res) => {
  const video = await load(req.params.id);
  const body = req.body ?? {};
  const wantsContent = body.scenes || CONTENT.some((k) => body[k] !== undefined);
  if (wantsContent && busy(video)) throw new HttpError(409, 'The studio is working on this video. Wait for it to finish or cancel the job.');
  let note = null;
  if (body.scenes !== undefined) {
    if (!Array.isArray(body.scenes) || !body.scenes.length) throw new HttpError(400, 'A video needs at least one scene');
    const before = video.scenes.map((s) => pick(s, SCENE_KEYS));
    const sum = (l) => l.reduce((a, s) => a + (Number(s.durationSec) || 0), 0);
    const after = body.scenes.map((s) => ({ ...pick(s, SCENE_KEYS), ...(s?._id && { _id: s._id }) }));
    note = sceneChange(before, after);
    if (note) {
      video.durationSec = Math.max(1, video.durationSec + sum(after) - sum(before));
      video.scenes = after;
    }
  }
  for (const k of CONTENT) {
    if (body[k] === undefined) continue;
    const value = ['setup', 'mix'].includes(k) ? { ...video[k].toObject?.() ?? video[k], ...body[k] } : body[k];
    if (JSON.stringify(video.get(k)) === JSON.stringify(value)) continue;
    video.set(k, value);
    note ??= { type: 'Video type changed', format: 'Format changed', setup: 'Setup changed', mix: 'Sound mix changed' }[k];
  }
  video.set(pick(body, PLAIN));
  const plainChanged = PLAIN.filter((k) => video.isModified(k));
  if (note) {
    // A video that has already been rendered no longer matches its content.
    if (video.stage >= 6 || video.changed) {
      if (video.status === 'ready') video.status = 'review';
      video.changed = true;
      video.changeNote = note;
      video.stage = 3;
    }
    video.activity.unshift({ at: new Date(), title: note, detail: 'Saved by you.', status: video.changed ? 'review' : undefined });
  } else if (plainChanged.length) {
    video.activity.unshift({ at: new Date(), title: 'Details changed', detail: `Updated ${plainChanged.join(', ')}.` });
  }
  if (note || plainChanged.length) { video.touchedAt = new Date(); video.art = coverOf(video); }
  await video.save();
  res.json(await view(video));
});

r.delete('/:id', async (req, res) => {
  const video = await load(req.params.id);
  await Promise.all([
    Job.deleteMany({ video: video._id }), Series.updateMany({}, { $pull: { episodes: video._id } }),
    Plan.updateMany({ 'items.video': video._id }, { $unset: { 'items.$[i].video': 1 } }, { arrayFilters: [{ 'i.video': video._id }] }),
  ]);
  await video.deleteOne();
  if (video.output?.file) await removeRender(video.output.file);
  res.json({ ok: true });
});

/** Write the script again after it failed or was cancelled. Never replaces scenes that exist. */
r.post('/:id/write', async (req, res) => {
  const video = await load(req.params.id);
  if (video.scenes.length) throw new HttpError(409, 'This video already has a script');
  // The status change is the lock, so a double click cannot start two scripts.
  const { modifiedCount } = await Video.updateOne({ _id: video._id, status: { $nin: ['writing', 'working'] } }, { $set: { status: 'writing', stage: 0, touchedAt: new Date() }, $unset: { error: 1 } });
  if (!modifiedCount) throw new HttpError(409, 'The script is already being written');
  await startScript(video);
  res.json(await view(await load(video._id)));
});

/** Start (or queue) a render. Also used by "Try again" on failed videos. */
r.post('/:id/produce', async (req, res) => {
  const video = await load(req.params.id);
  if (!video.scenes.length) throw new HttpError(400, 'Write a script first');
  if (busy(video) || (await Job.exists({ video: video._id, status: { $in: ['running', 'waiting'] } }))) throw new HttpError(409, 'This video is already in the queue');
  const overnight = req.body?.overnight === true;
  await enqueue(video, 'produce', { overnight, note: video.changeNote });
  video.set({ error: undefined, touchedAt: new Date(), overnight: undefined, ...(!overnight && { status: 'working' }) });
  video.activity.unshift({ at: new Date(), title: overnight ? 'Added to tonight’s queue' : 'Production started', detail: `${video.scenes.length} scenes.` });
  await video.save();
  res.json(await view(video));
});

r.post('/:id/cancel', async (req, res) => {
  const video = await load(req.params.id);
  const jobs = await Job.updateMany({ video: video._id, status: { $in: ['running', 'waiting'] } }, { status: 'cancelled' });
  if (jobs.modifiedCount) {
    await Video.updateOne({ _id: video._id }, { $set: { status: 'draft', stage: Math.min(video.stage, 2) }, $push: log('Job cancelled', 'Your script is safe.') });
  }
  res.json(await view(await load(video._id)));
});

/** Move a waiting render ahead of the one that is running. */
r.post('/:id/first', async (req, res) => {
  const video = await load(req.params.id);
  const job = await Job.findOne({ video: video._id, kind: 'produce', status: 'waiting' });
  if (!job) throw new HttpError(409, 'This video is not waiting');
  const top = await Job.findOne({ kind: 'produce' }).sort({ priority: -1 });
  await Job.updateMany({ kind: 'produce', status: 'running' }, { status: 'waiting' });
  await Job.updateOne({ _id: job._id }, { priority: (top?.priority ?? 0) + 1, overnight: false, status: 'running' });
  await Video.updateOne({ _id: video._id }, { status: 'working' });
  res.json(await view(await load(video._id)));
});

/** Engine helpers for one scene. They return a suggestion; the user still has to save. */
r.post('/:id/scenes/suggest', async (req, res) => {
  const { action, scene = {} } = req.body ?? {};
  if (action === 'rewrite') {
    const narration = (str(scene.narration) ?? '').trim().slice(0, 4000);
    if (!narration) throw new HttpError(400, 'Write a line first, then rewrite it');
    const video = await load(req.params.id);
    const i = video.scenes.findIndex((s) => s.id === scene._id);
    const stop = new AbortController();
    res.on('close', () => stop.abort()); // the page was closed: do not keep the AI running
    try {
      return res.json({ narration: await rewriteLine({ video, narration, speaker: str(scene.speaker), before: video.scenes[i - 1]?.narration, after: i >= 0 ? video.scenes[i + 1]?.narration : undefined, signal: stop.signal }) });
    } catch (e) {
      if (stop.signal.aborted) return undefined;
      throw e instanceof WriterError ? new HttpError(502, e.message) : e;
    }
  }
  if (action === 'voice') return res.json({ voice: cycle(VOICES, scene.voice) });
  throw new HttpError(400, 'Unknown action');
});

/** Draw a new picture for one saved scene. A suggestion: the user still has to save it. */
r.post('/:id/scenes/:scene/picture', async (req, res) => {
  const video = await load(req.params.id);
  const scene = must(video.scenes.id(req.params.scene), 'Scene');
  const stop = new AbortController();
  res.on('close', () => stop.abort());
  try {
    return res.json({ art: await drawScene({ video, scene, characters: await Character.find().lean(), look: video.channel?.look, signal: stop.signal }) });
  } catch (e) {
    if (stop.signal.aborted) return undefined;
    throw e instanceof WriterError ? new HttpError(502, e.message) : e;
  }
});

/** The finished MP4. */
r.get('/:id/video.mp4', async (req, res) => {
  const video = await load(req.params.id);
  if (!video.output?.file) throw new HttpError(404, 'Produce the video first');
  const name = `${video.title.replace(/[\\/:*?"<>|]/g, '')}.mp4`;
  // no-cache: the address stays the same when the video is made again
  await new Promise((ok, no) => {
    const done = (e) => { if (!e || res.headersSent) ok(); else no(e.statusCode === 404 ? new HttpError(404, 'The video file is missing. Produce it again.') : e); };
    const opts = { root: path.resolve(RENDERS), dotfiles: 'allow', headers: { 'Cache-Control': 'no-cache' } };
    if (req.query.download) res.download(video.output.file, name, opts, done); else res.sendFile(video.output.file, opts, done);
  });
});

/** The user uploads to YouTube; this checks the link they paste and records it. */
r.post('/:id/publish', async (req, res) => {
  const video = await load(req.params.id);
  if (busy(video)) throw new HttpError(409, 'Wait for the render to finish');
  if (video.changed || video.stage < 6) throw new HttpError(409, 'Make a fresh video before publishing');
  if (video.status === 'published') throw new HttpError(409, 'This video is already uploaded');
  const { protection } = await settings();
  if (protection.requireReview && req.body?.reviewed !== true) throw new HttpError(409, 'Review the upload first');
  if (video.visibility === 'date' && !video.scheduledAt) throw new HttpError(400, 'Pick the publish date you set on YouTube');
  let found;
  try { found = await checkVideo(str(req.body?.url)?.trim()); } catch (e) { throw e instanceof YouTubeError ? new HttpError(400, e.message) : e; }
  if (await Video.exists({ _id: { $ne: video._id }, 'youtube.id': found.id })) throw new HttpError(409, 'Another video in the studio already has this link');
  const label = { private: 'Private', date: 'Scheduled', unlisted: 'Unlisted', public: 'Public' }[video.visibility];
  video.set({ youtube: pick(found, ['id', 'url', 'title']), status: 'published', stage: 7, publishedAt: new Date(), touchedAt: new Date() });
  video.activity.unshift({ at: new Date(), title: 'On YouTube', detail: `${found.url} · ${label}`, status: 'published' });
  await video.save();
  res.json(await view(video));
});

/** Night-queue decision. */
r.post('/:id/decide', async (req, res) => {
  const video = await load(req.params.id);
  if (video.overnight?.state !== 'watch') throw new HttpError(409, 'There is nothing to decide for this video');
  const ok = req.body?.approve === true;
  const reason = str(req.body?.reason)?.trim().slice(0, 200);
  video.overnight = { state: ok ? 'approved' : 'rejected', at: new Date(), ...(!ok && reason && { reason }) };
  if (['review', 'ready'].includes(video.status)) video.status = ok ? 'ready' : 'review';
  video.activity.unshift({ at: new Date(), title: ok ? 'Approved' : 'Rejected', detail: reason || 'Reviewed after the night queue.', status: ok ? 'ready' : 'review' });
  await video.save();
  res.json(await view(video));
});

/** Copies made by "Dub & reshape". */
r.post('/:id/derive', async (req, res) => {
  const src = await load(req.params.id);
  const { kind, language, scenes: picked } = req.body ?? {};
  let scenes = src.scenes.map((s) => pick(s, SCENE_KEYS));
  const extra = {};
  if (kind === 'short') {
    if (!Array.isArray(picked) || !picked.length) throw new HttpError(400, 'Pick at least one scene');
    scenes = scenes.filter((_, i) => picked.includes(i));
    if (scenes.reduce((a, s) => a + s.durationSec, 0) > 180) throw new HttpError(400, 'Shorts can be up to 3 minutes. Pick fewer scenes.');
    Object.assign(extra, { format: 'short', title: `${src.title} · Short`.slice(0, 100) });
  } else if (kind === 'format') {
    const format = src.format === 'long' ? 'short' : 'long';
    if (format === 'short' && src.durationSec > 180) throw new HttpError(400, 'This video is over 3 minutes. Use “Make Shorts from it” instead.');
    Object.assign(extra, { format, title: `${src.title} · ${format === 'short' ? '9:16' : '16:9'}`.slice(0, 100) });
  } else if (kind === 'language') {
    if (!str(language)) throw new HttpError(400, 'Pick a language');
    Object.assign(extra, { language, title: `${src.title} · ${language}`.slice(0, 100) });
  } else throw new HttpError(400, 'Unknown action');
  if (!scenes.length) throw new HttpError(400, 'Write a script first');
  const made = await Video.create({
    ...pick(src.toObject(), ['type', 'art', 'design', 'setup', 'mix', 'description', 'tags', 'category', 'audience', 'thumbnails', 'format', 'language', 'altTitles', 'social']),
    ...extra, channel: src.channel._id, scenes, stage: 2, status: 'draft',
    durationSec: scenes.reduce((a, s) => a + s.durationSec, 0),
    activity: [{ at: new Date(), title: 'Copy created', detail: `From ${src.title}.${kind === 'language' ? ` Translate the lines to ${language} before producing.` : ''}` }],
  });
  res.status(201).json(made);
});

export default r;
