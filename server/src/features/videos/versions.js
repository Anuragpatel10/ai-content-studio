/** Versions of a video: "Regenerate" makes a new video next to the first one, and never changes the earlier ones. */
import { Video } from '../../core/models.js';
import { HttpError, pick } from '../../core/lib.js';
import { produce, startScript } from './production.js';
import { SCENE_KEYS, load, str } from './shared.js';

/** All versions of this video, the oldest first. Empty while there is only one. */
export async function versionsOf(video) {
  const root = video.versionOf ?? video._id;
  const list = await Video.find({ $or: [{ _id: root }, { versionOf: root }] }).select('title status version change art output.sec createdAt').sort('version createdAt').lean();
  return list.length > 1 ? list.map((v) => ({ ...v, version: v.version ?? 1 })) : [];
}

/**
 * Make a new version. `script` writes a new script, which the user reads before producing. Otherwise the words stay, `pictures` and `voices`
 * are made new, and production starts at once. `speech` chooses other voices. `change` says in words what should be different.
 */
export async function regenerate(id, { change, script, pictures, voices, speech } = {}) {
  const src = await load(id);
  const parts = { script: script === true, pictures: script === true || pictures === true, voices: script === true || voices === true };
  if (!parts.pictures && !parts.voices) throw new HttpError(400, 'Choose what should be made new');
  if (!parts.script && !src.scenes.length) throw new HttpError(400, 'This video has no script yet. Choose a new script.');
  const root = src.versionOf ?? src._id;
  const last = await Video.findOne({ versionOf: root }).sort('-version').select('version').lean();
  const version = Math.max(1, last?.version ?? 1) + 1; const note = str(change)?.trim().slice(0, 1000) || undefined;
  const base = { ...pick(src.toObject(), ['title', 'characters', 'type', 'format', 'language', 'setup', 'mix', 'note', 'category', 'audience', 'autoLength']), channel: src.channel._id, visibility: src.visibility === 'date' ? 'private' : src.visibility, versionOf: root, previous: src._id, version, change: note };
  if (parts.voices && ['simple', 'feeling'].includes(speech)) base.setup = { ...base.setup, speech };
  const what = parts.script ? 'New script, pictures and voices.' : `New ${[parts.pictures && 'pictures', parts.voices && 'voices'].filter(Boolean).join(' and ')}.`;
  const activity = [{ at: new Date(), title: `Version ${version} started`, detail: `${what}${note ? ` ${note}` : ''}`.slice(0, 600) }];
  if (parts.script) {
    // The writer replaces these texts, as in a new video.
    const video = await Video.create({ ...base, scenes: [], stage: 0, status: 'writing', durationSec: src.autoLength ? 0 : src.durationSec, description: src.title, tags: [src.channel.name], social: { reels: `${src.title} ✨`, whatsapp: `${src.title} — परिवार के साथ देखें।` }, activity });
    await startScript(video);
    return video;
  }
  const scenes = src.scenes.map((s) => ({ ...pick(s, SCENE_KEYS), ...(parts.pictures && { art: '' }), ...(parts.voices && { take: '', takeText: '' }) }));
  const video = await Video.create({ ...base, ...pick(src.toObject(), ['design', 'description', 'tags', 'altTitles', 'social']), ...(!parts.pictures && pick(src.toObject(), ['art', 'thumbnails'])), scenes, stage: 2, status: 'draft', durationSec: src.durationSec, activity });
  return produce(video._id);
}
