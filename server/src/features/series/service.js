/** Series: an ordered list of episodes with its own cast. What the AI is told about them is in story.js. */
import { Series, Video } from '../../core/models.js';
import { HttpError, must, pick } from '../../core/lib.js';
import { viaAi } from '../../engines/ai.js';
import { pickCast } from '../characters/cast.js';
import { nextEpisode } from '../ideas/finder.js';

const EP = { path: 'episodes', select: 'title art type format durationSec status' };

export const listSeries = () => Series.find().sort('createdAt').populate('channel', 'name').populate(EP);
export const addSeries = async (input) => Series.create({ ...pick(input, ['name', 'channel', 'blurb']), cast: await pickCast(input?.cast) });

export async function changeSeries(id, input) {
  const s = must(await Series.findById(id), 'Series');
  s.set(pick(input, ['name', 'blurb']));
  if (input?.cast !== undefined) s.cast = await pickCast(input.cast);
  if (Array.isArray(input?.episodes)) {
    const ids = [...new Set(input.episodes.map(String))];
    if ((await Video.countDocuments({ _id: { $in: ids } })) !== ids.length) throw new HttpError(400, 'One of those videos no longer exists');
    s.episodes = ids;
  }
  await s.save();
  return s.populate(['channel', EP]);
}

export const deleteSeries = async (id) => { must(await Series.findByIdAndDelete(id), 'Series'); };

/** Ask the AI what the next episode could be. */
export async function suggestEpisode(id) {
  const s = must(await Series.findById(id).populate('channel').populate('episodes', 'title scenes.narration'), 'Series');
  must(s.channel, 'Channel');
  return { ...(await viaAi(nextEpisode(s))), channel: s.channel._id };
}
