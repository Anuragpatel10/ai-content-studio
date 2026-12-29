/** Project folders. Files are versioned and never overwritten: `models/original/rabbit.v2.glb` appears next to v1. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { config } from './config.ts';
import { ARTIFACTS } from './db.ts';
import type { ArtifactDoc, ArtifactKind, ProjectDoc, TaskDoc } from './db.ts';
import { FatalError } from './errors.ts';

export const FOLDERS = ['script', 'storyboard', 'characters', 'environments', 'images', 'models/original', 'models/processed', 'models/optimized', 'animations', 'scenes', 'clips', 'edits', 'audio', 'renders', 'output', 'metadata'];
export const slugOf = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'movie';
export const projectDir = (p: Pick<ProjectDoc, 'slug'>) => path.join(config.projects, p.slug);
export const ensureProject = async (p: Pick<ProjectDoc, 'slug'>) => { for (const f of FOLDERS) await fsp.mkdir(path.join(projectDir(p), f), { recursive: true }); };

/** A path inside the project; anything that would leave it is refused. */
export function inside(p: Pick<ProjectDoc, 'slug'>, relative: string) {
  const root = projectDir(p);
  const full = path.resolve(root, relative);
  if (full !== root && !full.startsWith(root + path.sep)) throw new FatalError(`"${relative}" is outside the project folder`);
  return full;
}
export async function sha256(file: string) { const h = createHash('sha256'); await pipeline(fs.createReadStream(file), h); return h.digest('hex'); }

export interface SaveRequest {
  kind: ArtifactKind; name: string;
  /** Folder and extension of the file, with exactly one of `bytes`, `from` (a temporary file that is moved in) or `data` (saved as JSON). */
  folder: string; ext: string; bytes?: Buffer | string; from?: string; data?: unknown;
  provider: string; procedural?: boolean;
  /** One honest line about where this came from. The dashboard always shows it. */
  label: string; meta?: Record<string, unknown>;
}

export async function saveArtifact(project: ProjectDoc, task: Pick<TaskDoc, 'taskId' | 'authorized'>, r: SaveRequest): Promise<ArtifactDoc> {
  const Model = ARTIFACTS[r.kind];
  const last = await Model.findOne({ project: project._id, kind: r.kind, name: r.name }).sort({ version: -1 }).lean();
  if (last?.approved && !task.authorized) throw new FatalError(`${r.name} v${last.version} is approved. Redo it from the dashboard to allow a new version.`);
  for (let version = (last?.version ?? 0) + 1; ; version++) {
    const file = `${r.folder}/${r.name}.v${version}.${r.ext}`;
    const full = inside(project, file);
    await fsp.mkdir(path.dirname(full), { recursive: true });
    try { // 'wx' and COPYFILE_EXCL fail when the file exists, so nothing is ever replaced
      if (r.from) await fsp.copyFile(r.from, full, fs.constants.COPYFILE_EXCL);
      else await fsp.writeFile(full, r.bytes ?? `${JSON.stringify(r.data, null, 2)}\n`, { flag: 'wx' });
    } catch (e: any) { if (e.code === 'EEXIST') continue; throw e; }
    if (r.from) await fsp.rm(r.from, { force: true });
    const doc = await Model.create({
      project: project._id, kind: r.kind, name: r.name, version, file, data: r.data ?? null, bytes: (await fsp.stat(full)).size, sha256: await sha256(full),
      provider: r.provider, procedural: !!r.procedural, label: r.label, meta: r.meta ?? {}, taskId: task.taskId,
    });
    return doc.toObject() as ArtifactDoc;
  }
}
/** What tasks hand to each other: a pointer, not the file. */
export interface Ref { kind: ArtifactKind; name: string; version: number; file: string; procedural: boolean; label: string }
export const refOf = (a: ArtifactDoc): Ref => ({ kind: a.kind, name: a.name, version: a.version, file: a.file!, procedural: a.procedural, label: a.label });
