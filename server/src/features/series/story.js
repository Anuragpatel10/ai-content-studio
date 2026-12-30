/** What the AI is told about a series, so that a new episode fits the ones before it. */
import { Series, Video } from '../../core/models.js';

const RECENT = 3; // episodes whose story is told; older ones are listed by title only
const LONG = 3000; // characters kept of one story

const line = (s, n) => [...String(s ?? '').replace(/\s+/g, ' ').trim()].slice(0, n).join('');
/** The start and the end of a long story matter most to the next episode, so the middle is dropped. */
function shorten(s, n) {
  const all = [...s.replace(/\s+/g, ' ').trim()];
  return all.length <= n ? all.join('') : `${all.slice(0, Math.floor(n / 2)).join('')} […] ${all.slice(-Math.floor(n / 2)).join('')}`;
}

/** The series a video is in and its place there, or null. In several series, the oldest counts. */
export async function placeOf(videoId) {
  const s = await Series.findOne({ episodes: videoId }).sort('createdAt').lean();
  return s && { _id: s._id, name: s.name, blurb: s.blurb, number: s.episodes.findIndex((e) => e.equals(videoId)) + 1, total: s.episodes.length, episodes: s.episodes };
}

/** Earlier episodes as text. `episodes` is in order, each with its title and scenes. */
export function storySoFar(episodes) {
  if (!episodes.length) return 'Episodes so far: none yet';
  const told = episodes.map((e, i) => ({ n: i + 1, title: line(e.title, 100), text: (e.scenes ?? []).map((s) => s.narration).filter(Boolean).join(' ') })).filter((e) => e.text).slice(-RECENT);
  return [
    `Episodes so far: ${episodes.map((e, i) => `${i + 1}. ${line(e.title, 100)}`).join(' ')}`,
    ...told.map((e) => `What is said in episode ${e.n}, ${e.title}:\n${shorten(e.text, LONG)}`),
  ].join('\n\n');
}

/** Everything the script writer needs about the series of this video, or '' when it is in none. */
export async function seriesBrief(videoId) {
  const place = await placeOf(videoId);
  if (!place) return '';
  const ids = place.episodes.slice(0, place.number - 1);
  const found = await Video.find({ _id: { $in: ids } }).select('title scenes.narration design').lean();
  const before = ids.map((id) => found.find((v) => v._id.equals(id))).filter(Boolean);
  const design = before.findLast((v) => v.design)?.design;
  return [
    `This is episode ${place.number} of the series "${line(place.name, 100)}".${place.blurb ? ` What ties it together: ${line(place.blurb, 300)}` : ''}`,
    before.length && storySoFar(before),
    design && `The look of the last episode. Reuse its words for every character and place that returns, and for the style and palette:\n${line(design, 1500)}`,
    before.length && 'Keep names, characters, relationships and facts the same as in the earlier episodes, and do not tell the same story again. Continue the plot only if the episodes tell one connected story; otherwise write a complete story of its own. Someone who has not seen the earlier episodes must still be able to follow.',
  ].filter(Boolean).join('\n\n');
}
