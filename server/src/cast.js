/** The studio's regular characters: finding them in a script, and choosing them for a video. */
import { Character } from './models.js';
import { HttpError, escapeRegex } from './lib.js';

const plain = (s) => String(s ?? '').normalize('NFC').toLowerCase();
/** The name and its other spellings, such as "मीकू" and "Meeku". */
const namesOf = (c) => [c.name, ...String(c.aka ?? '').split(',')].map((n) => plain(n).trim()).filter(Boolean);
/** Whole names only, so that "Mia" is not found in "Miami". \p{M} are the vowel signs of Hindi. */
const mentions = (c, text) => namesOf(c).some((n) => new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escapeRegex(n)}(?![\\p{L}\\p{M}\\p{N}])`, 'u').test(plain(text)));

export const inScene = (c, scene) => mentions(c, `${scene.cast ?? ''}, ${scene.speaker ?? ''}`);
export const speaks = (c, scene) => mentions(c, scene.speaker);

/** Ids sent by the browser, without repeats, or an error when one is not a saved character. */
export async function pickCast(ids) {
  if (!Array.isArray(ids)) return [];
  const list = [...new Set(ids.map(String))];
  if (list.length > 20) throw new HttpError(400, 'Choose up to 20 characters');
  if ((await Character.countDocuments({ _id: { $in: list } })) !== list.length) throw new HttpError(400, 'One of those characters no longer exists');
  return list;
}

/** Who the writer may use. `chosen` means the user picked them, so they must appear. */
export async function castFor(video) {
  const chosen = video.characters?.length ? await Character.find({ _id: { $in: video.characters } }).lean() : [];
  return chosen.length ? { chosen: true, characters: chosen } : { chosen: false, characters: await Character.find().limit(20).lean() };
}
