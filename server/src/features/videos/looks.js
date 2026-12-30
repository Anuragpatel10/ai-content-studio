/** Who is in which scene picture, for the check that characters look the same everywhere. */
import { createHash } from 'node:crypto';
import { lookText } from '../../core/dna.js';
import { inScene } from '../../core/names.js';

const MAX_PEOPLE = 8;
export const drawn = (s) => !!s.art?.startsWith('/uploads/');
const names = (s) => [...new Set(String(s.cast ?? '').split(',').map((x) => x.trim()).filter(Boolean))];

/** Who is in which scene, from the names under "Characters": saved characters with their looks, and others by their name. Those in most scenes first. */
export function peopleIn(video, characters) {
  const people = new Map();
  for (const [i, s] of video.scenes.entries()) for (const name of names(s)) {
    const saved = characters.find((c) => inScene(c, { cast: name })); const key = saved ? String(saved._id) : name.toLowerCase();
    const p = people.get(key) ?? { name: saved?.name ?? name, saved: saved ?? null, scenes: new Set() }; p.scenes.add(i); people.set(key, p);
  }
  return [...people.values()].filter((p) => [...p.scenes].some((i) => drawn(video.scenes[i]))).sort((a, b) => b.scenes.size - a.scenes.size).slice(0, MAX_PEOPLE);
}
/** Changes when a picture, who is in it, or how somebody should look changes. */
export const printOf = (video, characters) => createHash('sha256').update(JSON.stringify([video.design ?? '', video.scenes.map((s) => [String(s._id), s.art ?? '', s.cast ?? '']),
  peopleIn(video, characters).map((p) => [p.name, p.saved && [lookText(p.saved), p.saved.dna?.refs?.map((r) => r.url) ?? [], p.saved.art ?? '']])])).digest('hex').slice(0, 16);
