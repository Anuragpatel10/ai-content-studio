/** Getting a finished video out: its files, and its link on YouTube. */
import path from 'node:path';
import { Video, settings } from '../../core/models.js';
import { HttpError, pick } from '../../core/lib.js';
import { RENDERS } from '../../engines/render.js';
import { VoiceError, track } from '../../engines/voice.js';
import { YouTubeError, checkVideo } from '../../engines/youtube.js';
import { busy, load, str, view } from './shared.js';

const fileName = (video, ext) => `${video.title.replace(/[\\/:*?"<>|]/g, '')}.${ext}`;

/** The whole narration as one WAV, timed to the scenes, for use in a video editor. */
export async function voiceTrack(id) {
  const video = await load(id);
  try {
    const { bytes, stream } = await track(video.scenes, (await settings()).pronunciation);
    return { name: fileName(video, 'wav'), bytes, stream };
  } catch (e) { throw e instanceof VoiceError ? new HttpError(409, e.message) : e; }
}

/** Where the finished MP4 is, and what to call it when it is downloaded. */
export async function finishedVideo(id) {
  const video = await load(id);
  if (!video.output?.file) throw new HttpError(404, 'Produce the video first');
  return { root: path.resolve(RENDERS), file: video.output.file, name: fileName(video, 'mp4') };
}

/** The user uploads to YouTube; this checks the link they paste and records it. */
export async function publish(id, { url, reviewed } = {}) {
  const video = await load(id);
  if (busy(video)) throw new HttpError(409, 'Wait for the render to finish');
  if (video.changed || video.stage < 6) throw new HttpError(409, 'Make a fresh video before publishing');
  if (video.status === 'published') throw new HttpError(409, 'This video is already uploaded');
  const { protection } = await settings();
  if (protection.requireReview && reviewed !== true) throw new HttpError(409, 'Review the upload first');
  if (video.visibility === 'date' && !video.scheduledAt) throw new HttpError(400, 'Pick the publish date you set on YouTube');
  let found;
  try { found = await checkVideo(str(url)?.trim()); } catch (e) { throw e instanceof YouTubeError ? new HttpError(400, e.message) : e; }
  if (await Video.exists({ _id: { $ne: video._id }, 'youtube.id': found.id })) throw new HttpError(409, 'Another video in the studio already has this link');
  const label = { private: 'Private', date: 'Scheduled', unlisted: 'Unlisted', public: 'Public' }[video.visibility];
  video.set({ youtube: pick(found, ['id', 'url', 'title']), status: 'published', stage: 7, publishedAt: new Date(), touchedAt: new Date() });
  video.activity.unshift({ at: new Date(), title: 'On YouTube', detail: `${found.url} · ${label}`, status: 'published' });
  await video.save();
  return view(video);
}
