/** Finding characters by name in a scene. */
import { escapeRegex } from './lib.js';

const plain = (s) => String(s ?? '').normalize('NFC').toLowerCase();
/** The name and its other spellings, such as "मीकू" and "Meeku". */
const namesOf = (c) => [c.name, ...String(c.aka ?? '').split(',')].map((n) => plain(n).trim()).filter(Boolean);
/** Whole names only, so that "Mia" is not found in "Miami". \p{M} are the vowel signs of Hindi. */
const mentions = (c, text) => namesOf(c).some((n) => new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escapeRegex(n)}(?![\\p{L}\\p{M}\\p{N}])`, 'u').test(plain(text)));

export const inScene = (c, scene) => mentions(c, `${scene.cast ?? ''}, ${scene.speaker ?? ''}`);
export const speaks = (c, scene) => mentions(c, scene.speaker);
