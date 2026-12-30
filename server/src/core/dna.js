/** Character DNA: the part of a character that keeps it the same in videos, films and voices. Everything in it is optional. */
import { createHash } from 'node:crypto';
import { SPECIES } from '../../../movie/src/contracts.ts';
import { HttpError } from './lib.js';

/** The figures a 3D film can build. */
export const FIGURES = [...SPECIES];
export const COLOURS = { body: 'body', belly: 'belly', accent: 'accent', clothes: 'clothes', eyes: 'eyes' };
const TEXTS = { body: 300, face: 300, clothes: 300, manner: 300 };
export const MAX_REFS = 8;
const HEX = /^#[0-9a-f]{6}$/i;
const PICTURE = /^\/uploads\/[\w-][\w.-]*\.(png|jpe?g|webp)$/i;

export const dnaFields = {
  species: { type: String, enum: FIGURES }, /** Metres. */ height: { type: Number, min: 0.2, max: 3 },
  ...Object.fromEntries(Object.entries(TEXTS).map(([k, maxlength]) => [k, { type: String, trim: true, maxlength }])),
  colors: Object.fromEntries(Object.keys(COLOURS).map((k) => [k, { type: String, match: HEX }])),
  /** Pictures an image model can look at. */
  refs: { type: [{ _id: false, url: { type: String, required: true, match: PICTURE }, view: { type: String, maxlength: 40 } }], default: undefined, validate: [(v) => !v || v.length <= MAX_REFS, `A character can have up to ${MAX_REFS} reference pictures`] },
};

/** What a form sent, without the empty fields. Undefined when nothing is left. The model checks the values. */
export function cleanDna(input) {
  if (input === undefined || input === null) return undefined;
  if (typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'The character details are not valid');
  const out = {}; const full = (v) => v !== undefined && v !== null && v !== '';
  if (full(input.species)) out.species = input.species;
  if (full(input.height)) out.height = input.height;
  for (const k of Object.keys(TEXTS)) if (full(input[k])) { if (typeof input[k] !== 'string') throw new HttpError(400, 'The character details are not valid'); if (input[k].trim()) out[k] = input[k].trim(); }
  const colors = Object.fromEntries(Object.keys(COLOURS).filter((k) => full(input.colors?.[k])).map((k) => [k, input.colors[k]]));
  if (Object.keys(colors).length) out.colors = colors;
  if (Array.isArray(input.refs) && input.refs.length) out.refs = input.refs.map((r) => ({ url: r?.url, view: r?.view || undefined }));
  return Object.keys(out).length ? out : undefined;
}

const colours = (d) => Object.keys(COLOURS).filter((k) => d?.colors?.[k]).map((k) => `${COLOURS[k]} ${d.colors[k]}`).join(', ');
/** How a character looks, in one text for every writer and illustrator. Empty when nothing is known. */
export function lookText(c) {
  const d = c.dna ?? {};
  return [c.look, d.body && `Body: ${d.body}`, d.face && `Face: ${d.face}`, d.clothes && `Clothes: ${d.clothes}`, colours(d) && `Colours: ${colours(d)}`].filter(Boolean).map((x) => String(x).trim().replace(/[.\s]+$/, '')).join('. ');
}
/** Changes when the looks change. A 3D model that was made for other looks is not used by itself. */
export const looksPrint = (c) => createHash('sha256').update(JSON.stringify([lookText(c), c.dna?.species ?? null, c.dna?.height ?? null])).digest('hex').slice(0, 16);
