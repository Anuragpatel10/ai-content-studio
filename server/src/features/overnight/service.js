/** The night queue: which videos wait, in what order, and what came of them. The making itself is in worker.js. */
import { Job, Settings, Video, settings } from '../../core/models.js';
import { HttpError, TIME, inWindow, must, pick } from '../../core/lib.js';
import { describe } from '../../worker.js';

/** Waiting and running videos, in the order they will be made. */
const lineUp = () => Job.find({ kind: 'produce', status: { $in: ['running', 'waiting'] } }).sort({ status: 1, priority: -1, createdAt: 1 });
const toDraw = (v) => v.scenes.filter((x) => !x.art?.startsWith('/uploads/')).length;
/** A video as a list row: what is still to be drawn, without its scenes. */
const row = (v) => ({ ...pick(v, ['_id', 'title', 'art', 'status', 'format', 'durationSec', 'error']), draw: toDraw(v) });
const ROW = 'title art status format durationSec error scenes.art';

/** Everything the Overnight page shows. */
export async function getNight() {
  const [s, watch, decided, jobs, busy, fails] = await Promise.all([
    settings(),
    Video.find({ 'overnight.state': 'watch' }).select('-activity').sort('overnight.at').populate('channel', 'name'),
    Video.find({ 'overnight.state': { $in: ['approved', 'rejected'] } }).select('title art status overnight').sort('-overnight.at').limit(6),
    lineUp().populate('video', ROW),
    Job.distinct('video', { status: { $in: ['running', 'waiting'] } }),
    Job.distinct('video', { kind: 'produce', status: 'failed', overnight: true }),
  ]);
  const [addable, failed] = await Promise.all([
    Video.find({ status: { $in: ['draft', 'failed', 'review'] }, _id: { $nin: busy }, 'scenes.0': { $exists: true }, $or: [{ status: { $ne: 'review' } }, { changed: true }] }).select(ROW).sort('-touchedAt'),
    Video.find({ _id: { $in: fails, $nin: busy }, status: 'failed' }).select(ROW).sort('-touchedAt').limit(6),
  ]);
  return {
    settings: s.overnight, open: s.overnight.on && inWindow(s.overnight.from, s.overnight.to), watch, decided,
    addable: addable.map(row), failed: failed.map(row),
    queue: jobs.filter((j) => j.video).map((j) => ({ ...describe(j), video: row(j.video) })),
  };
}

/** Put the waiting videos in this order. Any that are not named keep their place after them. */
export async function orderQueue(order) {
  const ids = Array.isArray(order) ? order.map(String) : [];
  const waiting = (await lineUp()).filter((j) => j.status === 'waiting');
  const at = (j) => { const i = ids.indexOf(j.id); return i < 0 ? ids.length : i; };
  const next = [...waiting].sort((a, b) => at(a) - at(b));
  if (next.length) await Job.bulkWrite(next.map((j, i) => ({ updateOne: { filter: { _id: j._id, status: 'waiting' }, update: { priority: next.length - i } } })));
}

/** Take a waiting video out of the queue. The video itself stays as it was. */
export async function removeFromQueue(id) {
  const job = must(await Job.findOne({ _id: id, kind: 'produce' }), 'Queued video');
  if (!(await Job.updateOne({ _id: job._id, status: 'waiting' }, { status: 'cancelled' })).modifiedCount) throw new HttpError(409, 'This video is no longer waiting');
  await Video.updateOne({ _id: job.video, status: { $in: ['working', 'failed'] } }, { status: 'draft' });
}

/** Turn the night queue on or off, or change its hours. */
export async function changeNight(input) {
  const body = pick(input, ['on', 'from', 'to']);
  for (const k of ['from', 'to']) if (body[k] !== undefined && !TIME.test(body[k])) throw new HttpError(400, 'Use a time such as 22:30');
  const { from, to } = { ...pick((await settings()).overnight, ['from', 'to']), ...body };
  if ((body.from || body.to) && from === to) throw new HttpError(400, 'The start and the end must be different');
  return Settings.findOneAndUpdate({ key: 'studio' }, { $set: Object.fromEntries(Object.entries(body).map(([k, v]) => [`overnight.${k}`, v])) }, { returnDocument: 'after', runValidators: true });
}
