/** Making a video: writing the script, the queue, and the decision after a night. The work itself is done by worker.js. */
import { Job, Video } from '../../core/models.js';
import { HttpError } from '../../core/lib.js';
import { enqueue, log } from '../../worker.js';
import { sceneCount, targetSec } from '../../engines/writer.js';
import { busy, load, str, view } from './shared.js';

export const startScript = (video) => enqueue(video, 'script', { scenes: sceneCount(video.format, targetSec(video)) });

/** Write the script again after it failed or was cancelled. Never replaces scenes that exist. */
export async function writeAgain(id) {
  const video = await load(id);
  if (video.scenes.length) throw new HttpError(409, 'This video already has a script');
  // The status change is the lock, so a double click cannot start two scripts.
  const { modifiedCount } = await Video.updateOne({ _id: video._id, status: { $nin: ['writing', 'working'] } }, { $set: { status: 'writing', stage: 0, touchedAt: new Date() }, $unset: { error: 1 } });
  if (!modifiedCount) throw new HttpError(409, 'The script is already being written');
  await startScript(video);
  return view(await load(video._id));
}

/** Start or queue a render. Also used by "Try again" on failed videos. */
export async function produce(id, { overnight = false } = {}) {
  const video = await load(id);
  if (!video.scenes.length) throw new HttpError(400, 'Write a script first');
  if (busy(video) || (await Job.exists({ video: video._id, status: { $in: ['running', 'waiting'] } }))) throw new HttpError(409, 'This video is already in the queue');
  await enqueue(video, 'produce', { overnight, note: video.changeNote });
  video.set({ error: undefined, touchedAt: new Date(), overnight: undefined, ...(!overnight && { status: 'working' }) });
  video.activity.unshift({ at: new Date(), title: overnight ? 'Added to tonight’s queue' : 'Production started', detail: `${video.scenes.length} scenes.` });
  await video.save();
  return view(video);
}

/** Stop everything that waits or runs for this video. */
export async function cancel(id) {
  const video = await load(id);
  const jobs = await Job.updateMany({ video: video._id, status: { $in: ['running', 'waiting'] } }, { status: 'cancelled' });
  if (jobs.modifiedCount) {
    await Video.updateOne({ _id: video._id }, { $set: { status: 'draft', stage: Math.min(video.stage, 2) }, $push: log('Job cancelled', 'Your script is safe.') });
  }
  return view(await load(video._id));
}

/** Move a waiting render ahead of the one that is running. */
export async function makeFirst(id) {
  const video = await load(id);
  const job = await Job.findOne({ video: video._id, kind: 'produce', status: 'waiting' });
  if (!job) throw new HttpError(409, 'This video is not waiting');
  const top = await Job.findOne({ kind: 'produce' }).sort({ priority: -1 });
  await Job.updateMany({ kind: 'produce', status: 'running' }, { status: 'waiting' });
  await Job.updateOne({ _id: job._id }, { priority: (top?.priority ?? 0) + 1, overnight: false, status: 'running' });
  await Video.updateOne({ _id: video._id }, { status: 'working' });
  return view(await load(video._id));
}

/** Approve or reject a video that was made at night. */
export async function decide(id, { approve, reason: why } = {}) {
  const video = await load(id);
  if (video.overnight?.state !== 'watch') throw new HttpError(409, 'There is nothing to decide for this video');
  const ok = approve === true;
  const reason = str(why)?.trim().slice(0, 200);
  video.overnight = { state: ok ? 'approved' : 'rejected', at: new Date(), ...(!ok && reason && { reason }) };
  if (['review', 'ready'].includes(video.status)) video.status = ok ? 'ready' : 'review';
  video.activity.unshift({ at: new Date(), title: ok ? 'Approved' : 'Rejected', detail: reason || 'Reviewed after the night queue.', status: ok ? 'ready' : 'review' });
  await video.save();
  return view(video);
}
