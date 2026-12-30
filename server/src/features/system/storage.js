/** What the studio keeps on the disk, and its backup files. */
import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { BACKUPS, HttpError, ROOT, UPLOADS } from '../../core/lib.js';
import { AUDIO } from '../../engines/voice.js';
import { RENDERS } from '../../engines/render.js';
import { BACKUP_NAME } from './backup.js';
import { LIBRARY, PROJECTS, readList } from './files.js';

const FOLDERS = [
  ['Finished videos', RENDERS], ['Pictures and voice samples', UPLOADS], ['Recorded lines', AUDIO],
  ['AI studio films', PROJECTS], ['AI studio library', LIBRARY],
  ['Voice model', process.env.VOICE_MODEL_DIR || path.join(ROOT, '.data', 'voices')], ['Backups', BACKUPS],
];

/** Bytes in a folder. Files that disappear meanwhile, and a folder that does not exist, count as nothing. */
async function bytesIn(dir) {
  const list = await fs.readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  let sum = 0;
  for (const f of list) if (f.isFile()) sum += (await fs.lstat(path.join(f.parentPath, f.name)).catch(() => null))?.size ?? 0;
  return sum;
}

async function backups() {
  const names = (await fs.readdir(BACKUPS).catch(() => [])).filter((f) => BACKUP_NAME.test(f)).sort().reverse();
  const all = await Promise.all(names.map(async (file) => { const st = await fs.stat(path.join(BACKUPS, file)).catch(() => null); if (!st) return null; const l = file.endsWith('.gz') ? await readList(file).catch(() => null) : null; return { file, bytes: st.size, at: st.mtime, files: l && { count: l.files.length, bytes: l.files.reduce((a, f) => a + f.bytes, 0) } }; }));
  return all.filter(Boolean);
}

/** MongoDB keeps its files in a folder of its own, so it is asked for the size. */
const database = async () => { const s = await mongoose.connection.db.stats(); return { name: 'Database', bytes: s.storageSize + s.indexSize }; };

export async function getStorage() {
  const sizes = await Promise.all([...FOLDERS.map(async ([name, dir]) => ({ name, bytes: await bytesIn(dir) })), database()]);
  return { folders: sizes.filter((f) => f.bytes).sort((a, b) => b.bytes - a.bytes), backups: await backups() };
}

/** Full path of one backup file. Only names the studio itself gives are accepted. */
export async function backupFile(name) {
  const file = path.join(BACKUPS, path.basename(String(name)));
  if (!BACKUP_NAME.test(String(name)) || !(await fs.stat(file).catch(() => null))) throw new HttpError(404, 'That backup is not there any more');
  return file;
}
