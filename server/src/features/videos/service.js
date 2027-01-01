/** Videos: finding, creating, editing, copying and deleting them. Making them is in production.js. */
import { Channel, Job, Plan, Series, Video } from '../../core/models.js';
import { HttpError, escapeRegex, must, pick } from '../../core/lib.js';
import { NARRATORS, STYLES, coverOf, splitScript } from '../../core/catalog.js';
import { removeRender } from '../../engines/render.js';
import { pickCast } from '../characters/cast.js';
import { changeSlot, freeSlot } from '../plans/service.js';
import { startScript } from './production.js';
import { describe } from '../../worker.js';
import { versionsOf } from './versions.js';
import { usual } from '../voice-studio/service.js';
import { CH, SCENE_KEYS, busy, load, str, view } from './shared.js';

const PLAIN = ['title', 'description', 'tags', 'category', 'visibility', 'scheduledAt', 'audience', 'altTitles', 'social', 'thumbnails'];
const CONTENT = ['type', 'format', 'setup', 'mix'];
const LABEL = { narration: 'Narration', art: 'Picture', voice: 'Voice', take: 'Voice recording', shows: 'Picture description', camera: 'Camera', sound: 'Sound', durationSec: 'Length', title: 'Title', speaker: 'Speaker', cast: 'Characters', place: 'Place' };

/** What the finished file is made from. Other changes to a scene (its title, the picture description) leave the file as it is. */
const IN_FILE = ['narration', 'voice', 'take', 'art', 'durationSec'];
/** What the story check reads. */
const STORY = ['narration', 'speaker', 'shows', 'cast', 'place'];
/** Describe the first scene difference in plain words, or null when nothing changed. */
function sceneChange(before, after, keys, moved) {
  if (before.length !== after.length) return after.length > before.length ? 'Scenes were added' : 'Scenes were removed';
  if (moved) return 'Scenes were moved';
  for (let i = 0; i < after.length; i++) {
    const key = keys.find((k) => (before[i][k] ?? '') !== (after[i][k] ?? ''));
    if (key) return `${LABEL[key]} in scene ${i + 1} changed`;
  }
  return null;
}

const SORT = { views: { views: -1 }, old: { touchedAt: 1 }, title: { title: 1 }, long: { durationSec: -1 } };
/** Videos that fit the filters, each with its job if it has one. `counts` is per status for the other filters, `total` is every video. */
export async function listVideos(filters = {}) {
  const [status, format, channel, q, sort] = ['status', 'format', 'channel', 'q', 'sort'].map((k) => str(filters[k]));
  const where = {};
  if (status) where.status = { $in: status.split(',') };
  if (format) where.format = format;
  if (channel) where.channel = channel;
  if (q?.trim()) {
    const rx = new RegExp(escapeRegex(q.trim()), 'i');
    where.$or = [{ title: rx }, { channel: { $in: await Channel.find({ name: rx }).distinct('_id') } }];
  }
  const { status: _, ...others } = where;
  // Aggregation does not turn text into an id by itself.
  const match = Video.find(others).cast(Video);
  const [items, counts, total, jobs] = await Promise.all([
    Video.find(where).select('-scenes -activity -likeness').sort((Object.hasOwn(SORT, sort ?? '') && SORT[sort]) || { touchedAt: -1 }).collation({ locale: 'hi', numericOrdering: true }).populate('channel', CH).lean(),
    Video.aggregate([{ $match: match }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Video.estimatedDocumentCount(), Job.find({ status: { $in: ['running', 'waiting'] } }),
  ]);
  const by = Object.fromEntries(counts.map((c) => [c._id, c.n]));
  const jobOf = new Map(jobs.map((j) => [String(j.video), describe(j)]));
  return { total, items: items.map((v) => ({ ...v, job: jobOf.get(String(v._id)) ?? null })), counts: { ...by, all: counts.reduce((a, c) => a + c.n, 0) } };
}

export const getVideo = async (id) => { const video = await load(id); return { ...(await view(video)), versions: await versionsOf(video) }; };

/** Start a video from a topic, or from a script the user pasted. */
export async function createVideo(input = {}) {
  const { title, channel, script } = input;
  if (!str(title)?.trim()) throw new HttpError(400, 'Add a topic for your video');
  const ch = must(await Channel.findById(channel), 'Channel');
  const series = input.series ? must(await Series.findById(input.series), 'Series') : null;
  if (series && !series.channel.equals(ch._id)) throw new HttpError(400, 'That series belongs to another channel');
  const slot = str(input.slot);
  if (slot) await freeSlot(ch._id, slot);
  const characters = await pickCast(input.characters);
  const type = str(input.type) || ch.defaultType;
  const format = input.format === 'short' ? 'short' : 'long';
  const setup = {
    style: STYLES.includes(input.setup?.style) ? input.setup.style : ch.defaultStyle,
    voice: NARRATORS.includes(input.setup?.voice) ? input.setup.voice : ch.defaultVoice,
    speech: ['simple', 'feeling'].includes(input.setup?.speech) ? input.setup.speech : (await usual()).forNew ? 'feeling' : 'simple',
  };
  const scenes = str(script)?.trim() ? splitScript(script).map((s) => ({ ...s, voice: setup.voice.split(' · ')[0] })) : [];
  const asked = Number(input.durationSec) || 0; // 0: the writer decides
  const target = asked && Math.min(3600, Math.max(5, asked));
  const name = title.trim();
  const video = await Video.create({
    title: name, channel: ch._id, characters, type, format, setup, scenes, note: str(input.note),
    durationSec: scenes.length ? scenes.reduce((a, s) => a + s.durationSec, 0) : target, autoLength: !scenes.length && !target,
    status: scenes.length ? 'draft' : 'writing', stage: scenes.length ? 2 : 0,
    audience: ch.madeForKids ? 'Made for kids' : 'Not made for kids', visibility: ch.defaultVisibility === 'date' ? 'private' : ch.defaultVisibility,
    tags: [ch.name], description: name, social: { reels: `${name} ✨`, whatsapp: `${name} — परिवार के साथ देखें।` },
    activity: [{ at: new Date(), title: 'Draft created', detail: scenes.length ? 'Script pasted by you.' : 'Topic entered by you.' }],
  });
  if (slot) await changeSlot(ch._id, slot, { video: video._id });
  // Before the script starts, so that the writer knows the earlier episodes.
  if (series) await Series.updateOne({ _id: series._id }, { $addToSet: { episodes: video._id } });
  if (!scenes.length) await startScript(video);
  return video;
}

/** Build one long video from several Shorts. */
export async function joinShorts({ ids: chosen, title: name } = {}) {
  const ids = Array.isArray(chosen) ? [...new Set(chosen.map(String))] : [];
  if (ids.length < 2) throw new HttpError(400, 'Pick at least two Shorts');
  const found = await Video.find({ _id: { $in: ids }, format: 'short' });
  const list = ids.map((id) => found.find((v) => v.id === id)).filter(Boolean);
  if (list.length < 2) throw new HttpError(400, 'Pick at least two Shorts');
  const scenes = list.flatMap((v) => v.scenes.map((s) => pick(s, SCENE_KEYS))).slice(0, 60);
  if (!scenes.length) throw new HttpError(400, 'Those Shorts have no scenes yet');
  const [a] = list;
  const title = str(name)?.trim() || `${a.title} + ${list.length - 1}`;
  return Video.create({
    title, channel: a.channel, type: a.type, setup: { speech: a.setup.speech }, art: a.art, format: 'long', scenes, stage: 2, audience: a.audience, thumbnails: a.thumbnails, tags: a.tags,
    description: title, durationSec: scenes.reduce((n, s) => n + s.durationSec, 0),
    activity: [{ at: new Date(), title: 'Joined from Shorts', detail: list.map((v) => v.title).join(' · ') }],
  });
}

/** Save edits. A finished video whose content changes has to be made again. */
export async function changeVideo(id, body = {}) {
  const video = await load(id);
  const wantsContent = body.scenes || CONTENT.some((k) => body[k] !== undefined);
  if (wantsContent && busy(video)) throw new HttpError(409, 'The studio is working on this video. Wait for it to finish or cancel the job.');
  let note = null; // what changed
  let stale = null; // what changed in the finished file
  if (body.scenes !== undefined) {
    if (!Array.isArray(body.scenes) || !body.scenes.length) throw new HttpError(400, 'A video needs at least one scene');
    const before = video.scenes.map((s) => pick(s, SCENE_KEYS));
    const sum = (l) => l.reduce((a, s) => a + (Number(s.durationSec) || 0), 0);
    const after = body.scenes.map((s) => ({ ...pick(s, SCENE_KEYS), ...(s?._id && { _id: s._id }) }));
    const ids = (l) => l.map((s) => String(s?._id ?? ''));
    const [was, is] = [ids(video.scenes), ids(body.scenes)];
    const moved = was.join() !== is.join() && [...was].sort().join() === [...is].sort().join();
    stale = sceneChange(before, after, IN_FILE, moved);
    note = stale ?? sceneChange(before, after, SCENE_KEYS);
    if (video.continuity && (was.join() !== is.join() || sceneChange(before, after, STORY))) video.continuity.old = true;
    if (note) {
      video.durationSec = Math.max(1, video.durationSec + sum(after) - sum(before));
      video.scenes = after;
    }
  }
  for (const k of CONTENT) {
    if (body[k] === undefined) continue;
    const value = ['setup', 'mix'].includes(k) ? { ...video[k].toObject?.() ?? video[k], ...body[k] } : body[k];
    if (JSON.stringify(video.get(k)) === JSON.stringify(value)) continue;
    const text = { type: 'Video type changed', format: 'Format changed', setup: 'Setup changed', mix: 'Sound mix changed' }[k];
    // The type and the art style only guide what is written or drawn next.
    if (k === 'format' || k === 'mix' || (k === 'setup' && (video.setup.captions !== value.captions || video.setup.speech !== value.speech || video.setup.grade !== value.grade))) stale ??= text;
    video.set(k, value);
    note ??= text;
  }
  video.set(pick(body, PLAIN));
  const plainChanged = PLAIN.filter((k) => video.isModified(k));
  if (note) {
    // A video that has already been rendered no longer matches its content.
    if (stale && (video.stage >= 6 || video.changed)) {
      if (video.status === 'ready') video.status = 'review';
      video.changed = true;
      video.changeNote = stale;
      video.stage = 3;
    }
    video.activity.unshift({ at: new Date(), title: note, detail: 'Saved by you.', status: video.changed ? 'review' : undefined });
  } else if (plainChanged.length) {
    video.activity.unshift({ at: new Date(), title: 'Details changed', detail: `Updated ${plainChanged.join(', ')}.` });
  }
  if (note || plainChanged.length) { video.touchedAt = new Date(); video.art = coverOf(video); }
  await video.save();
  return view(video);
}

export async function deleteVideo(id) {
  const video = await load(id);
  await Promise.all([
    Job.deleteMany({ video: video._id }), Series.updateMany({}, { $pull: { episodes: video._id } }),
    Plan.updateMany({ 'items.video': video._id }, { $unset: { 'items.$[i].video': 1 } }, { arrayFilters: [{ 'i.video': video._id }] }),
  ]);
  await video.deleteOne();
  if (video.output?.file) await removeRender(video.output.file);
}

/** Copies made by "Dub & reshape": a Short, the other format, or another language. */
export async function copyVideo(id, { kind, language, scenes: picked } = {}) {
  const src = await load(id);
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
  return Video.create({
    ...pick(src.toObject(), ['type', 'art', 'design', 'setup', 'mix', 'description', 'tags', 'category', 'audience', 'thumbnails', 'format', 'language', 'altTitles', 'social']),
    ...extra, channel: src.channel._id, scenes, stage: 2, status: 'draft',
    durationSec: scenes.reduce((a, s) => a + s.durationSec, 0),
    activity: [{ at: new Date(), title: 'Copy created', detail: `From ${src.title}.${kind === 'language' ? ` Translate the lines to ${language} before producing.` : ''}` }],
  });
}
