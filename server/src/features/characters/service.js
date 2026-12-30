/** The studio's regular characters: keeping them, and drawing a portrait. */
import { Character, Series, Video } from '../../core/models.js';
import { HttpError, must, pick } from '../../core/lib.js';
import { cleanDna, lookText } from '../../core/dna.js';
import { inScene } from '../../core/names.js';
import { viaAi } from '../../engines/ai.js';
import { drawPortrait } from '../../engines/pictures.js';

const FIELDS = ['name', 'aka', 'tagline', 'look', 'voice', 'art'];

/** Each character with the videos it is in: named in a scene, or chosen for a script that is not written yet. */
export async function listCharacters() {
  const [list, videos] = await Promise.all([
    Character.find().sort('createdAt').lean(),
    Video.find().select('title art status characters scenes.cast scenes.speaker').sort('-touchedAt').lean(),
  ]);
  const has = (c, v) => (v.scenes?.length ? v.scenes.some((s) => inScene(c, s)) : v.characters?.some((id) => id.equals(c._id)));
  return list.map((c) => ({ ...c, videos: videos.filter((v) => has(c, v)).map((v) => pick(v, ['_id', 'title', 'art', 'status'])) }));
}

export const getCharacter = async (id) => must(await Character.findById(id), 'Character');
/** Details are replaced as a whole when they are sent, and left alone when they are not. */
const fields = (input) => ({ ...pick(input, FIELDS), ...(input?.dna !== undefined && { dna: cleanDna(input.dna) }) });
export const addCharacter = (input) => Character.create(fields(input));
export const changeCharacter = async (id, input) => (await getCharacter(id)).set(fields(input)).save();

/** Delete a character, and take it out of the series and videos that chose it. */
export async function deleteCharacter(id) {
  const c = must(await Character.findByIdAndDelete(id), 'Character');
  await Promise.all([Series.updateMany({}, { $pull: { cast: c._id } }), Video.updateMany({ characters: c._id }, { $pull: { characters: c._id } })]);
}

/** Draw a portrait from the form. A suggestion: the user still has to save it. */
export async function portrait(input, { signal } = {}) {
  const text = (k, n) => (typeof input?.[k] === 'string' ? input[k].trim().slice(0, n) : '');
  const look = lookText({ look: text('look', 600), dna: cleanDna(input?.dna) });
  if (!look) throw new HttpError(400, 'Describe the look first');
  return { art: await viaAi(drawPortrait({ name: text('name', 60), tagline: text('tagline', 120), look, signal })) };
}
