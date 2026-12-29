/** Characters and places kept for other films. The user chooses each one; files are copied, so a film never changes the library. */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.ts';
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
      return (await LibraryItem.create({ kind, key: id, name: design.data.name, version, dir, model: 'model.glb', preview: picture?.file ? 'preview.png' : null, design: design.data, meta: model.meta, label: model.label, procedural: model.procedural, source: { project: p._id, title: p.title } })).toObject() as LibraryDoc;
    } catch (e: any) { if (e.code !== 11000) throw e; }
  }
}
export const libraryOf = async (p: Pick<ProjectDoc, 'library'>) => (p.library?.length ? LibraryItem.find({ _id: { $in: p.library } }).lean<LibraryDoc[]>() : []);
export const libraryFile = (x: Pick<LibraryDoc, 'dir'>, name: string) => { const root = path.join(config.library, x.dir); const f = path.resolve(root, name); if (!f.startsWith(root + path.sep)) throw new MovieError(400, 'Not a library file'); return f; };
