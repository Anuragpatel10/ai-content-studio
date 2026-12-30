/** Characters and places kept for other films. The user chooses each one; files are copied, so a film never changes the library. */
import { randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.ts';
import { Character } from '../../server/src/core/models.js';
import { UPLOADS } from '../../server/src/core/lib.js';
import { briefOf } from './brief.ts';
import { printOf } from './cast.ts';
import { ARTIFACTS, LibraryItem, Project } from './db.ts';
import type { ArtifactDoc, ArtifactKind, LibraryDoc, ProjectDoc } from './db.ts';
import { MovieError } from './errors.ts';
import { inside } from './storage.ts';

export async function keepInLibrary(projectId: unknown, id: string): Promise<LibraryDoc> {
  const p = await Project.findById(projectId as string).lean<ProjectDoc>(); if (!p) throw new MovieError(404, 'Movie not found');
  const last = (kind: ArtifactKind, name: string) => ARTIFACTS[kind].findOne({ project: p._id, kind, name }).sort({ version: -1 }).lean<ArtifactDoc>();
  const character = await last('character', id); const environment = character ? null : await last('environment', id);
  const design = character ?? environment; if (!design) throw new MovieError(404, `This film has no character or place "${id}"`);
  const kind = character ? 'character' as const : 'environment' as const;
  const model = character ? await last('animation', id) : (await last('model', `${id}-optimized`)) ?? await last('model', id);
  if (!model?.file) throw new MovieError(409, 'Its 3D model is not finished yet');
  const picture = await last('image', character ? `${id}-front` : `${id}-wide`);
  for (let version = ((await LibraryItem.findOne({ kind, key: id }).sort({ version: -1 }).lean())?.version ?? 0) + 1; ; version++) {
    const dir = path.join(`${kind}s`, `${id}.v${version}`); const full = path.join(config.library, dir);
    await fsp.mkdir(full, { recursive: true });
    await fsp.copyFile(inside(p, model.file), path.join(full, 'model.glb'));
    if (picture?.file) await fsp.copyFile(inside(p, picture.file), path.join(full, 'preview.png'));
    try {
      return (await LibraryItem.create({ kind, key: id, name: design.data.name, version, dir, model: 'model.glb', preview: picture?.file ? 'preview.png' : null, design: design.data, meta: model.meta, label: model.label, procedural: model.procedural, source: { project: p._id, title: p.title }, ...(design.meta?.record ? { character: design.meta.record, print: design.meta.print } : {}) })).toObject() as LibraryDoc;
    } catch (e: any) { if (e.code !== 11000) throw e; }
  }
}
/**
 * Say which record under Characters a 3D model belongs to: an id, null for none, or 'new' to make a record from its design.
 * Nothing in an existing record is changed.
 */
export async function linkCharacter(itemId: string, to: string | null): Promise<LibraryDoc> {
  const x = await LibraryItem.findById(itemId).lean<LibraryDoc>(); if (!x) throw new MovieError(404, 'Not in the library');
  if (x.kind !== 'character') throw new MovieError(400, 'Only characters can be linked');
  const Studio = Character as any; const save = async (where: object, change: object) => LibraryItem.findOneAndUpdate({ _id: x._id, ...where }, change, { returnDocument: 'after' }).lean<LibraryDoc>();
  const alive = x.character && await Studio.exists({ _id: x.character });
  if (to === null) return (await save({}, { character: null, print: '' }))!;
  if (to !== 'new') { const c = /^[0-9a-f]{24}$/.test(to) && await Studio.findById(to).lean(); if (!c) throw new MovieError(400, 'This character no longer exists'); return (await save({}, { character: c._id, print: printOf(c) }))!; }
  if (alive) throw new MovieError(409, `${x.name} belongs to a character already`);
  const d = x.design; const text = (s: unknown, n: number) => String(s ?? '').trim().slice(0, n).trim(); const voice = (await briefOf({ _id: x.source.project }))?.characters.find((c) => c.id === x.key)?.voice ?? 'Asha';
  // A colour card stands in when no image model is there. It is no picture of the character.
  const seen = x.preview && await ARTIFACTS.image.findOne({ project: x.source.project, kind: 'image', name: `${x.key}-front` }).sort({ version: -1 }).lean<ArtifactDoc>();
  let art = ''; if (seen && !seen.procedural) { const name = `${randomUUID()}.png`; await fsp.mkdir(UPLOADS, { recursive: true }); await fsp.copyFile(libraryFile(x, x.preview!), path.join(UPLOADS, name)); art = `/uploads/${name}`; }
  const colors = Object.fromEntries(['body', 'belly', 'accent', 'clothes', 'eyes'].filter((k) => /^#[0-9a-f]{6}$/i.test(d.colors?.[k] ?? '')).map((k) => [k, d.colors[k]]));
  const c = (await Studio.create({ name: text(x.name, 60) || 'Character', look: text(d.description, 600), voice: `${voice} · Hindi`, art, dna: { species: d.species, ...(d.height >= 0.2 && d.height <= 3 ? { height: d.height } : {}), ...(text(d.clothing, 300) ? { clothes: text(d.clothing, 300) } : {}), ...(Object.keys(colors).length ? { colors } : {}), ...(art ? { refs: [{ url: art, view: 'front' }] } : {}) } })).toObject();
  const done = await save({ character: x.character ?? null }, { character: c._id, print: printOf(c) });
  if (!done) { await Studio.deleteOne({ _id: c._id }); if (art) await fsp.rm(path.join(UPLOADS, path.basename(art)), { force: true }); throw new MovieError(409, `${x.name} belongs to a character already`); } // two clicks
  return done;
}
export const libraryOf = async (p: Pick<ProjectDoc, 'library'>) => (p.library?.length ? LibraryItem.find({ _id: { $in: p.library } }).lean<LibraryDoc[]>() : []);
export const libraryFile = (x: Pick<LibraryDoc, 'dir'>, name: string) => { const root = path.join(config.library, x.dir); const f = path.resolve(root, name); if (!f.startsWith(root + path.sep)) throw new MovieError(400, 'Not a library file'); return f; };
