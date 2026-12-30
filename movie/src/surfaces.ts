/**
 * Photographed surfaces for the sets, from Poly Haven (polyhaven.com). Everything there is CC0: free, also for commercial use, without a credit.
 * Their API asks for a name in every request and for a word to the user about where the pictures come from; the Library page has it.
 * A picture is loaded once, checked, and kept in the library. A film gets its own copy, so it never changes later.
 */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.ts';
import type { SceneConfig } from './contracts.ts';
import { Project } from './db.ts';
import { FatalError } from './errors.ts';
import { call } from './providers/http.ts';

/** By the name of the material in the set. `size`: metres until it repeats. `strength`: how much of it shows on the painted colour. */
export const SURFACES = {
  ground: { id: 'leafy_grass', name: 'Ground', size: 1.8, strength: 0.8 },
  bark: { id: 'bark_brown_02', name: 'Tree bark', size: 1, strength: 0.8 },
  rock: { id: 'rock_face_03', name: 'Rock', size: 1.6, strength: 0.8 },
  wood: { id: 'rough_wood', name: 'Wood', size: 0.8, strength: 0.5 },
  wall: { id: 'white_plaster_02', name: 'Walls', size: 1.5, strength: 0.3 },
} as const;
type Wanted = NonNullable<SceneConfig['environment']['surfaces']>;
export interface SurfaceInfo { id: string; name: string; authors: string[]; url: string; licence: 'CC0'; loadedAt: string; files: Record<string, { md5: string; size: number; from: string }> }
const PARTS = { 'color.jpg': 'Diffuse', 'normal.jpg': 'nor_gl' } as const;
const MOST = 12 * 1024 * 1024;
const api = () => (process.env.POLYHAVEN_URL || 'https://api.polyhaven.com').replace(/\/$/, '');
/** Their terms ask for the name of the program. Nothing about the user is sent. */
const HEADERS = { 'User-Agent': 'content-studio/1.0' };
const home = (id: string) => path.join(config.library, 'surfaces', id);

/** What is kept in a folder, or null when something is missing or incomplete. */
export async function readSurface(dir: string): Promise<SurfaceInfo | null> {
  try {
    const x = JSON.parse(await fsp.readFile(path.join(dir, 'about.json'), 'utf8')) as SurfaceInfo;
    for (const f of Object.keys(PARTS)) if ((await fsp.stat(path.join(dir, f))).size !== x.files[f].size) return null;
    return x;
  } catch { return null; }
}
/** Put a finished folder in its place. When another task was faster, or half of an older one is there, one whole folder remains. */
async function settle(from: string, to: string) {
  await fsp.mkdir(path.dirname(to), { recursive: true });
  try { await fsp.rename(from, to); } catch (e) {
    if (await readSurface(to)) { await fsp.rm(from, { recursive: true, force: true }); return; }
    if (!fs.existsSync(to)) throw e;
    await fsp.rm(to, { recursive: true, force: true }); await fsp.rename(from, to);
  }
}
async function download(id: string): Promise<SurfaceInfo> {
  const json = async (what: string) => (await call('Poly Haven', `${api()}/${what}/${id}`, { headers: HEADERS, timeoutMs: 20_000 })).json() as Promise<any>;
  const [list, info] = await Promise.all([json('files'), json('info')]);
  const part = path.join(config.library, 'surfaces', `.${randomUUID()}`); await fsp.mkdir(part, { recursive: true });
  try {
    const files = Object.fromEntries(await Promise.all(Object.entries(PARTS).map(async ([file, map]) => {
      const f = list?.[map]?.['1k']?.jpg; if (!f?.url) throw new FatalError(`Poly Haven has no picture ${map} of ${id}`); const from = new URL(String(f.url));
      const known = from.protocol === 'https:' && /(^|\.)polyhaven\.(org|com)$/.test(from.hostname); if (!known && from.origin !== new URL(api()).origin) throw new FatalError(`Poly Haven named an unknown address for ${id}: ${from.origin}`);
      if (!(f.size > 0 && f.size <= MOST)) throw new FatalError(`The picture ${map} of ${id} has an unexpected size`);
      const bytes = Buffer.from(await (await call('Poly Haven', from.href, { headers: HEADERS, timeoutMs: 120_000 })).arrayBuffer());
      if (bytes.length !== f.size || createHash('md5').update(bytes).digest('hex') !== f.md5) throw new Error(`The picture ${map} of ${id} arrived damaged`);
      await fsp.writeFile(path.join(part, file), bytes); return [file, { md5: f.md5, size: f.size, from: from.href }];
    }))) as SurfaceInfo['files'];
    const about: SurfaceInfo = { id, name: String(info?.name ?? id).slice(0, 80), authors: Object.keys(info?.authors ?? {}).slice(0, 5), url: `https://polyhaven.com/a/${id}`, licence: 'CC0', loadedAt: new Date().toISOString(), files };
    await fsp.writeFile(path.join(part, 'about.json'), `${JSON.stringify(about, null, 2)}\n`);
    await settle(part, home(id)); return about;
  } finally { await fsp.rm(part, { recursive: true, force: true }); }
}
/** Have all surfaces in the library. Loads only what is missing, about 9 MB in all. */
export async function loadSurfaces(): Promise<SurfaceInfo[]> {
  const all: SurfaceInfo[] = []; // one after the other: their server drops connections when ten pictures are asked for at once
  for (const s of Object.values(SURFACES)) all.push((await readSurface(home(s.id))) ?? await patient(() => download(s.id)));
  return all;
}
/** Try again after a dropped connection or a damaged picture, but not when nobody is there. */
async function patient<T>(work: () => Promise<T>): Promise<T> {
  for (let n = 1; ; n++) try { return await work(); } catch (e) {
    if (n === 3 || e instanceof FatalError || /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed/.test((e as Error).message)) throw e;
    await new Promise((ok) => setTimeout(ok, n * 700));
  }
}
export const listSurfaces = () => Promise.all(Object.entries(SURFACES).map(async ([key, s]) => ({ key, title: s.name, about: await readSurface(home(s.id)) })));
export const surfaceFile = (key: string) => (Object.hasOwn(SURFACES, key) ? path.join(home(SURFACES[key as keyof typeof SURFACES].id), 'color.jpg') : null);

/** The surfaces as the scenes of a film name them, with the files in the film's own folder. */
async function surfacesFor(dir: string): Promise<Wanted> {
  const own = (id: string) => path.join(dir, 'surfaces', id); const list = Object.values(SURFACES);
  if ((await Promise.all(list.map((s) => readSurface(own(s.id))))).some((x) => !x)) {
    await loadSurfaces();
    for (const s of list) if (!(await readSurface(own(s.id)))) { const part = path.join(dir, 'surfaces', `.${randomUUID()}`); await fsp.cp(home(s.id), part, { recursive: true }); await settle(part, own(s.id)); }
  }
  return Object.fromEntries(Object.entries(SURFACES).map(([key, s]) => [key, { color: `surfaces/${s.id}/color.jpg`, normal: `surfaces/${s.id}/normal.jpg`, size: s.size, strength: s.strength }]));
}

/**
 * The surfaces of a film, or null for smooth ones. All its scenes get the same answer: scenes that ask at once share it, and when the pictures
 * cannot be had, that is written down for the scenes that come later.
 */
const asked = new Map<string, Promise<Wanted | null>>();
export function filmSurfaces(id: unknown, dir: string, warn: (text: string) => void): Promise<Wanted | null> {
  const key = String(id); const running = asked.get(key); if (running) return running;
  const answer = (async () => {
    if (!(await Project.findById(key).select('surfaces').lean())?.surfaces) return null;
    try { return await surfacesFor(dir); } catch (e) {
      warn(`The film gets smooth surfaces, because those from Poly Haven could not be loaded: ${(e as Error).message}`);
      await Project.updateOne({ _id: key }, { surfaces: false }); return null;
    }
  })().finally(() => asked.delete(key));
  asked.set(key, answer); return answer;
}
