/**
 * The files of a backup. Each content is kept once, under its own SHA-256, and every backup has a list of what was where. So a night on which little
 * changed costs little space. Pictures of single film frames are left out: they are by far the largest part, and rendering makes them again.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { BACKUPS, HttpError, ROOT, UPLOADS } from '../../core/lib.js';
import { metrics } from '../../core/system.js';
import { AUDIO } from '../../engines/voice.js';
import { RENDERS } from '../../engines/render.js';
import { HOME as VOICE_STUDIO } from '../../engines/speech/paths.js';

export const PROJECTS = process.env.MOVIE_PROJECTS_DIR || path.join(ROOT, '..', 'projects');
export const LIBRARY = process.env.MOVIE_LIBRARY_DIR || path.join(PROJECTS, '..', 'library');
/** Name in the list, folder, and what is left out of it. */
const PLACES = {
  uploads: [UPLOADS], audio: [AUDIO], renders: [RENDERS], 'voice-samples': [process.env.VOICE_SAMPLES_DIR || path.join(ROOT, '.data', 'voice-samples')],
  'voice-studio': [VOICE_STUDIO, (p) => p.startsWith('tmp/')], projects: [PROJECTS, (p) => /^[^/]+\/renders\//.test(p)], library: [LIBRARY],
};
const STORE = path.join(BACKUPS, 'files');
const LIST = /^studio-[\w-]+\.files\.json$/;
export const listOf = (backup) => path.join(BACKUPS, path.basename(backup).replace(/\.archive\.gz$/, '.files.json'));
const blob = (sha) => path.join(STORE, sha.slice(0, 2), sha);
const sizeOf = async (file) => (await fs.stat(file).catch(() => null))?.size;

export async function readList(backup) {
  const text = await fs.readFile(listOf(backup), 'utf8').catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
  return text && JSON.parse(text);
}
const lists = async () => (await fs.readdir(BACKUPS).catch(() => [])).filter((f) => LIST.test(f)).sort();

async function* walk() {
  for (const [place, [dir, skip]] of Object.entries(PLACES)) {
    const all = await fs.readdir(dir, { recursive: true, withFileTypes: true }).catch((e) => { if (e.code === 'ENOENT') return []; throw e; });
    for (const f of all) {
      if (!f.isFile()) continue; // links are not followed: they may lead anywhere
      const full = path.join(f.parentPath, f.name); const rel = path.relative(dir, full).split(path.sep).join('/');
      if (!skip?.(rel)) yield { place, path: rel, full };
    }
  }
}
/** Read a file and get its SHA-256; with `to`, copy it on the way, so that the sum is that of the copy. */
async function sum(from, to) {
  const h = createHash('sha256'); let bytes = 0;
  const look = new Transform({ transform(d, _, ok) { h.update(d); bytes += d.length; ok(null, to ? d : undefined); } });
  if (to) await pipeline(createReadStream(from), look, createWriteStream(to, { flags: 'wx', mode: 0o600 })); else await pipeline(createReadStream(from), look.resume());
  return { sha: h.digest('hex'), bytes };
}

/** Save all files that belong to this backup. `keepFree` bytes must stay free on the disk. */
export async function saveFiles(backup, { keepFree = 0 } = {}) {
  const last = (await lists()).at(-1); const known = new Map();
  if (last) try { for (const f of JSON.parse(await fs.readFile(path.join(BACKUPS, last), 'utf8')).files) known.set(`${f.place}/${f.path}`, f); } catch { /* a damaged list only means that everything is read again */ }
  const found = []; let fresh = 0;
  for await (const f of walk()) {
    const st = await fs.stat(f.full).catch(() => null); if (!st) continue; // deleted meanwhile
    const old = known.get(`${f.place}/${f.path}`);
    const same = old && old.bytes === st.size && old.mtime === st.mtimeMs && await sizeOf(blob(old.sha)) === old.bytes;
    if (!same) fresh += st.size;
    found.push({ ...f, bytes: st.size, mtime: st.mtimeMs, sha: same ? old.sha : null });
  }
  await fs.mkdir(STORE, { recursive: true });
  const disk = await fs.statfs(BACKUPS); let free = disk.bavail * disk.bsize;
  // In WSL the disk of the studio is a file on drive C:, which can be fuller. A folder on another drive is only measured itself.
  const seen = metrics().disk?.freeGb; if (seen != null && (await fs.stat(BACKUPS)).dev === (await fs.stat(ROOT)).dev) free = Math.min(free, seen * 1024 ** 3);
  const room = free - keepFree;
  if (fresh > room) throw new HttpError(507, `The files were not saved: they need ${(fresh / 1024 ** 3).toFixed(1)} GB, and only ${(Math.max(0, room) / 1024 ** 3).toFixed(1)} GB may be used`);
  const files = []; let added = 0;
  for (const f of found) {
    let { sha, bytes } = f;
    if (!sha) {
      const part = path.join(STORE, `${randomUUID()}.part`);
      try {
        ({ sha, bytes } = await sum(f.full, part));
        if (await sizeOf(blob(sha)) !== bytes) { await fs.mkdir(path.dirname(blob(sha)), { recursive: true }); await fs.rename(part, blob(sha)); added += bytes; }
      } catch (e) { if (e.code === 'ENOENT' && !(await sizeOf(f.full))) continue; throw e; } finally { await fs.rm(part, { force: true }); }
    }
    files.push({ place: f.place, path: f.path, bytes, mtime: f.mtime, sha });
  }
  const to = listOf(backup); const list = { version: 1, at: new Date(), leftOut: ['projects/*/renders'], files };
  await fs.writeFile(`${to}.part`, JSON.stringify(list), { mode: 0o600 }); await fs.rename(`${to}.part`, to);
  return { count: files.length, bytes: files.reduce((a, f) => a + f.bytes, 0), added };
}

/** Remove contents that no list needs any more. When a list cannot be read, nothing is removed: it may need them. */
export async function pruneFiles() {
  const used = new Set();
  try { for (const l of await lists()) for (const f of JSON.parse(await fs.readFile(path.join(BACKUPS, l), 'utf8')).files) used.add(f.sha); } catch { return 0; }
  let gone = 0;
  for (const f of await fs.readdir(STORE, { recursive: true, withFileTypes: true }).catch(() => [])) if (f.isFile() && !used.has(f.name)) { await fs.rm(path.join(f.parentPath, f.name), { force: true }); gone++; }
  return gone;
}

/** Read every saved file again and compare. Returns the ones that are missing or damaged. A damaged copy is set aside, so that the next backup saves the file again. */
export async function checkFiles(backup) {
  const list = await readList(backup); if (!list) return null;
  const good = new Map(); const bad = [];
  for (const f of list.files) {
    if (!good.has(f.sha)) good.set(f.sha, await sum(blob(f.sha)).then(async (x) => { if (x.sha !== f.sha) await fs.rename(blob(f.sha), `${blob(f.sha)}.bad`); return x.sha === f.sha; }, () => false));
    if (!good.get(f.sha)) bad.push(`${f.place}/${f.path}`);
  }
  return { count: list.files.length, bad };
}

/** Put back files that are gone. A file that exists is never changed; the ones with another content are named. */
export async function restoreFiles(backup, { dryRun = false } = {}) {
  const list = await readList(backup); if (!list) throw new HttpError(404, 'That backup has no files, only the database');
  const out = { restored: [], same: 0, different: [], damaged: [] };
  for (const f of list.files) {
    const name = `${f.place}/${f.path}`; const dir = PLACES[f.place]?.[0]; const to = dir && path.resolve(dir, f.path);
    if (!to?.startsWith(path.resolve(dir) + path.sep)) throw new HttpError(400, `The backup names a file outside its folder: ${name}`);
    if (await fs.lstat(to).catch(() => null)) { if (await sum(to).then((x) => x.sha === f.sha, () => false)) out.same++; else out.different.push(name); continue; }
    if (dryRun) { if (await sum(blob(f.sha)).then((x) => x.sha === f.sha, () => false)) out.restored.push(name); else out.damaged.push(name); continue; }
    await fs.mkdir(path.dirname(to), { recursive: true });
    const part = `${to}.${randomUUID()}.part`;
    try {
      if ((await sum(blob(f.sha), part)).sha !== f.sha) { out.damaged.push(name); continue; }
      await fs.utimes(part, new Date(), new Date(f.mtime)); await fs.chmod(part, 0o644);
      await fs.link(part, to).catch((e) => { if (e.code === 'EEXIST') throw e; return fs.copyFile(part, to, fs.constants.COPYFILE_EXCL); }); // some disks have no links
      out.restored.push(name); // both fail when the file appeared meanwhile, so nothing is replaced
    } catch (e) { if (e.code === 'EEXIST') out.different.push(name); else if (e.code === 'ENOENT') out.damaged.push(name); else throw e; } finally { await fs.rm(part, { force: true }); }
  }
  return out;
}
