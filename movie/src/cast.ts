/** The studio's characters in a film. The record under Characters is the one truth: name, looks, manner and voice come from there. */
import path from 'node:path';
import fsp from 'node:fs/promises';
import { looksPrint, lookText } from '../../server/src/core/dna.js';
import { UPLOADS } from '../../server/src/core/lib.js';
import { Character } from '../../server/src/core/models.js';
import { inScene } from '../../server/src/core/names.js';
import { briefOf, VOICES } from './brief.ts';
import type { Brief } from './brief.ts';
import type { CharacterDesign } from './contracts.ts';
import type { LibraryDoc, ProjectDoc } from './db.ts';

type Dna = { species?: CharacterDesign['species']; height?: number; body?: string; face?: string; clothes?: string; manner?: string; colors?: Partial<CharacterDesign['colors']>; refs?: { url: string; view?: string }[] };
export interface CastRecord { _id: unknown; name: string; aka?: string; tagline?: string; look?: string; voice?: string; art?: string; dna?: Dna }
export type Records = Map<string, CastRecord>;
const Studio = Character as any;
const known = (list: CastRecord[]): Records => new Map(list.map((c) => [String(c._id), c]));
export const recordsOf = async (ids: (string | null | undefined)[]): Promise<Records> => { const list = ids.filter((x): x is string => /^[0-9a-f]{24}$/.test(x ?? '')); return known(list.length ? await Studio.find({ _id: { $in: list } }).lean() : []); };
/** Those chosen, and others the request may mean. */
export const recordsFor = async (chosen: string[]): Promise<Records> => new Map([...(await recordsOf(chosen)), ...known(await Studio.find({ _id: { $nin: chosen } }).sort('createdAt').limit(20).lean())]);
export const named = (c: Pick<CastRecord, 'name' | 'aka'>, text: string): boolean => inScene(c, { cast: text });
const usualVoice = (c: CastRecord) => VOICES.find((v) => c.voice?.startsWith(v));
export const printOf = (c: CastRecord): string => looksPrint(c);
export const looksOf = (c: CastRecord): string => lookText(c);

/** The brief with what the records say. A record that was deleted since leaves the brief as it was. */
export const follow = (b: Brief, records: Records): Brief => ({ ...b, characters: b.characters.map((c) => {
  const r = c.record ? records.get(c.record) : undefined; if (!r) return c;
  return { ...c, name: r.name, look: lookText(r) || c.look, manner: r.dna?.manner ?? c.manner ?? null, species: r.dna?.species ?? c.species, voice: usualVoice(r) ?? c.voice };
}) });
/** Without the links to records that were deleted since. What the brief says about them stays. */
export const unlink = (b: Brief, records: Records): Brief => ({ ...b, characters: b.characters.map((c) => (c.record && !records.has(c.record) ? { ...c, record: null } : c)) });
const fits = (r: CastRecord, x: LibraryDoc) => !r.dna?.species || r.dna.species === x.design.species;
/** Library models know whose they are, and a character that has an up-to-date model uses it. */
export function attachModels(b: Brief, records: Records, items: LibraryDoc[]): Brief {
  if (b.mode !== 'animation-3d') return b;
  const reuse = [...b.reuse]; const own = (x: LibraryDoc) => (x.character ? String(x.character) : null);
  const characters = b.characters.map((c) => { const x = items.find((i) => i.kind === 'character' && i.key === c.id && reuse.includes(String(i._id))); return !c.record && x && own(x) && records.has(own(x)!) && !b.characters.some((k) => k.record === own(x)) && fits(records.get(own(x)!)!, x) ? { ...c, record: own(x) } : c; });
  for (const [i, c] of characters.entries()) {
    const r = c.record ? records.get(c.record) : undefined; if (!r) continue; const free = (key: string) => !characters.some((k, n) => n !== i && k.id === key);
    const taken = items.find((x) => x.kind === 'character' && own(x) === c.record && reuse.includes(String(x._id)));
    if (taken) { if (free(taken.key)) characters[i] = { ...c, id: taken.key, species: taken.design.species }; continue; } // the film finds the model by this id
    const model = items.filter((x) => x.kind === 'character' && own(x) === c.record && x.print === looksPrint(r) && fits(r, x)).sort((x, y) => +y.createdAt - +x.createdAt)[0];
    if (!model || reuse.length >= 12 || !free(model.key) || items.some((x) => reuse.includes(String(x._id)) && x.key === model.key)) continue;
    characters[i] = { ...c, id: model.key, species: model.design.species }; reuse.push(String(model._id));
  }
  return { ...b, characters, reuse };
}
/** The record behind one character of a film, as it is now, or null. */
export async function recordOf(p: Pick<ProjectDoc, '_id'>, id: string): Promise<CastRecord | null> {
  const link = (await briefOf(p))?.characters.find((c) => c.id === id)?.record; return link ? (await recordsOf([link])).get(link) ?? null : null;
}
/** The approved brief, with the records as they are now. */
export async function castBrief(p: Pick<ProjectDoc, '_id'>): Promise<Brief | null> { const b = await briefOf(p); return b && follow(b, await recordsOf(b.characters.map((c) => c.record))); }
/** The looks of the studio's characters that a picture names, so that every picture gets the same words. */
export async function looksIn(p: Pick<ProjectDoc, '_id'>, text: string): Promise<string> {
  const b = await briefOf(p); const list = b ? [...(await recordsOf(b.characters.map((c) => c.record))).values()] : [];
  return list.filter((c) => lookText(c) && named(c, text)).map((c) => ` ${c.name} looks like this: ${lookText(c)}.`).join('');
}
/** The parts of a design that the record decides. */
export function fixedBy(r: CastRecord): Partial<CharacterDesign> {
  const d = r.dna ?? {}; const look = lookText(r);
  return { ...(look && { description: look }), ...(d.clothes && { clothing: d.clothes }), ...(d.height && { height: d.height }) };
}
/** Reference pictures that are still there, as files. */
export async function picturesOf(r: CastRecord | null): Promise<string[]> {
  const out: string[] = []; for (const x of r?.dna?.refs ?? []) { const f = path.join(UPLOADS, path.basename(x.url)); if (await fsp.stat(f).then((s) => s.isFile(), () => false)) out.push(f); }
  return out;
}
