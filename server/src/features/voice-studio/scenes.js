/** The studio's videos and the voice studio: reading scenes, and giving them their recordings. */
import { VoiceJob } from '../../core/models.js';
import { HttpError, must } from '../../core/lib.js';
import { changeVideo, getVideo } from '../videos/service.js';
import { inside } from '../../engines/speech/paths.js';
import { sceneLength, sceneTake } from './agents.js';

/** Give finished recordings to their scenes. A scene whose words changed since then keeps what it has. */
export async function sendToVideo(id, only) {
  const job = must(await VoiceJob.findById(id), 'Recording');
  if (job.kind !== 'video') throw new HttpError(400, 'These lines do not belong to a video');
  const ready = job.scenes.filter((s) => s.file && (!only || only.includes(String(s.scene))));
  if (!ready.length) throw new HttpError(409, 'There is no finished recording to send yet');
  const video = await getVideo(job.video);
  const sent = []; const changed = [];
  const scenes = video.scenes.map((s, i) => {
    const r = ready.find((x) => String(x.scene) === String(s._id));
    if (!r) return s;
    if (r.text !== s.narration) { changed.push(i + 1); return s; }
    sent.push(String(s._id));
    return { ...s, take: r.file, takeText: s.narration, durationSec: sceneLength(s.durationSec, r.sec) };
  });
  if (!sent.length) throw new HttpError(409, 'The words of these scenes changed after they were recorded. Record them again.');
  await changeVideo(job.video, { scenes });
  await VoiceJob.updateOne({ _id: job._id }, { $set: { scenes: job.scenes.map((s) => ({ ...s.toObject(), ...(sent.includes(String(s.scene)) && { sent: new Date() }) })) } });
  return { sent: sent.length, changed, note: `${sent.length} ${sent.length === 1 ? 'scene has' : 'scenes have'} the new voice${changed.length ? `. Scene ${changed.join(', ')} was left out, because its words changed` : ''}` };
}

/** Put any finished recording into a video: into one of its scenes, whose words then become the spoken ones, or as a new last scene. */
export async function placeInVideo(id, { video: videoId, scene } = {}) {
  const job = must(await VoiceJob.findById(id), 'Recording');
  if (job.state !== 'completed' || !job.output?.file) throw new HttpError(409, 'This recording is not finished yet');
  const video = await getVideo(videoId);
  const text = job.lines.map((l) => l.text).join(' ').replace(/\s+/g, ' ');
  if (text.length > 4000) throw new HttpError(400, 'This is too long for one scene. A scene can have up to 4,000 characters.');
  const take = await sceneTake([{ file: inside('out', job.output.file), pauseBefore: 0, pauseAfter: 0 }], {});
  const spoken = { narration: text, take: take.file, takeText: text, speaker: job.lines[0].speaker || 'Narrator' };
  const scenes = scene ? video.scenes.map((s) => (String(s._id) === scene ? { ...s, ...spoken, durationSec: sceneLength(s.durationSec, take.sec) } : s)) : [...video.scenes, { title: `Scene ${video.scenes.length + 1}`, ...spoken, durationSec: sceneLength(1, take.sec) }];
  if (scene && !video.scenes.some((s) => String(s._id) === scene)) throw new HttpError(404, 'Scene not found');
  if (scenes.length > 60) throw new HttpError(400, 'A video can have up to 60 scenes');
  await changeVideo(videoId, { scenes });
  return { video: videoId, scene: scene ? video.scenes.findIndex((s) => String(s._id) === scene) + 1 : scenes.length };
}
