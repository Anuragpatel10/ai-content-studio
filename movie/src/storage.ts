/** Project folders. Files are versioned and never overwritten: `models/original/rabbit.v2.glb` appears next to v1. */
import { createHash, randomUUID } from 'node:crypto';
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

/** Give a finished file its name. Returns false when the name is taken: nothing is ever replaced. */
async function place(part: string, full: string) {
  try { await fsp.link(part, full).catch((e: any) => { if (e.code === 'EEXIST') throw e; return fsp.copyFile(part, full, fs.constants.COPYFILE_EXCL); }); return true; } catch (e: any) { if (e.code === 'EEXIST') return false; throw e; } // some disks have no links
}
/**
 * Save one result as a new version. A task that runs again after a crash finds what it saved before: the same content from a run that never ended is
 * used again, and a file whose record was not written yet gets it now.
 */
export async function saveArtifact(project: ProjectDoc, task: Pick<TaskDoc, 'taskId' | 'authorized'> & Partial<Pick<TaskDoc, 'runId' | 'finishedRuns'>>, r: SaveRequest): Promise<ArtifactDoc> {
  const Model = ARTIFACTS[r.kind];
  const last = await Model.findOne({ project: project._id, kind: r.kind, name: r.name }).sort({ version: -1 }).lean();
  if (last?.approved && !task.authorized) throw new FatalError(`${r.name} v${last.version} is approved. Redo it from the dashboard to allow a new version.`);
  const folder = inside(project, r.folder); await fsp.mkdir(folder, { recursive: true });
  for (const f of await fsp.readdir(folder)) if (/^\.[0-9a-f-]{36}\.part$/.test(f)) { // left by a crash
    const old = path.join(folder, f); const at = await fsp.stat(old).catch(() => null); if (at && Date.now() - at.mtimeMs > 24 * 3600_000) await fsp.rm(old, { force: true });
  }
  const part = path.join(folder, `.${randomUUID()}.part`);
  try {
    if (r.from) await fsp.copyFile(r.from, part); else await fsp.writeFile(part, r.bytes ?? `${JSON.stringify(r.data, null, 2)}\n`);
    const sum = await sha256(part);
    const about = { data: r.data ?? null, provider: r.provider, procedural: !!r.procedural, label: r.label, meta: r.meta ?? {}, runId: task.runId ?? null };
    const same = async (file: string) => sum === await sha256(inside(project, file)).catch(() => '');
    if (task.runId && last?.runId && last.taskId === task.taskId && last.runId !== task.runId && !last.approved && !task.finishedRuns?.includes(last.runId) && last.sha256 === sum && await same(last.file!)) {
      const doc = await Model.findOneAndUpdate({ _id: last._id, runId: last.runId, approved: false }, about, { returnDocument: 'after' }).lean();
      if (doc) { if (r.from) await fsp.rm(r.from, { force: true }); return doc as ArtifactDoc; }
    }
    for (let version = (last?.version ?? 0) + 1; ; version++) {
      const file = `${r.folder}/${r.name}.v${version}.${r.ext}`;
      const full = inside(project, file);
      if (!await place(part, full) && !await same(file)) continue; // somebody else's version
      try {
        const doc = await Model.create({ project: project._id, kind: r.kind, name: r.name, version, file, bytes: (await fsp.stat(full)).size, sha256: sum, taskId: task.taskId, ...about });
        if (r.from) await fsp.rm(r.from, { force: true });
        return doc.toObject() as ArtifactDoc;
      } catch (e: any) { if (e.code !== 11000) throw e; } // the version has a record already
    }
  } finally { await fsp.rm(part, { force: true }); }
}
/** What tasks hand to each other: a pointer, not the file. */
export interface Ref { kind: ArtifactKind; name: string; version: number; file: string; procedural: boolean; label: string }
export const refOf = (a: ArtifactDoc): Ref => ({ kind: a.kind, name: a.name, version: a.version, file: a.file!, procedural: a.procedural, label: a.label });
