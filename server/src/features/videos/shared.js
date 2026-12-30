/** What the parts of the videos feature have in common. */
import { Character, Job, Video } from '../../core/models.js';
import { must, pick } from '../../core/lib.js';
import { choice } from '../../engines/ai.js';
import { placeOf } from '../series/story.js';
import { describe } from '../../worker.js';
import { plannedFor } from '../plans/service.js';
import { printOf } from './looks.js';

export const CH = 'name handle art connected youtube madeForKids look';
/** The AI or the renderer is working on it, so its content must not change. */
export const busy = (v) => ['writing', 'working'].includes(v.status);
export const str = (v) => (typeof v === 'string' ? v : undefined);
/** What a scene consists of, for copies and comparisons. */
export const SCENE_KEYS = ['title', 'narration', 'speaker', 'voice', 'take', 'takeText', 'art', 'shows', 'cast', 'place', 'sound', 'camera', 'durationSec'];

export const load = async (id) => must(await Video.findById(id).populate('channel', CH), 'Video');
/** A video as its pages need it: with its series, its place in the plan and its job. */
export async function view(video) {
  const job = await Job.findOne({ video: video._id, status: { $in: ['running', 'waiting'] } });
  let behind = null;
  if (job?.status === 'waiting') behind = (await Job.findOne({ kind: 'produce', status: 'running' }).populate('video', 'title'))?.video?.title ?? null;
  const place = await placeOf(video._id);
  const likeness = video.likeness && { ...video.toObject().likeness, old: video.likeness.print !== printOf(video, await Character.find().lean()) };
  return { ...video.toObject(), ...(likeness && { likeness }), series: place && pick(place, ['_id', 'name', 'number', 'total']), planned: await plannedFor(video._id), job: job && { ...describe(job), behind }, writer: (await choice('writing')).name, illustrator: (await choice('pictures')).name };
}
