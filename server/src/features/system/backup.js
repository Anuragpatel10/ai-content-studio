import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { databaseUri } from '../../core/db.js';
import { BACKUPS, HttpError, UPLOADS } from '../../core/lib.js';
import { Channel, Character, Settings, Video, VoiceJob, VoiceSample, settings } from '../../core/models.js';
import { AUDIO, plan } from '../../engines/voice.js';
import { RENDERS } from '../../engines/render.js';

/** The names of backup files. Until 2026-12-30 they were JSON; those stay in the list until newer ones replace them. */
export const BACKUP_NAME = /^studio-[\w-]+\.(archive\.gz|json)$/;

/** Run mongodump. It reads the address from a private file, because it can hold a password and other users can read a command line. */
async function dump(to) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-backup-')); // only this user can open it
  const conf = path.join(dir, 'mongodump.yaml');
  try {
    await fs.writeFile(conf, `uri: ${JSON.stringify(databaseUri())}\n`, { mode: 0o600 });
    await promisify(execFile)('mongodump', [`--config=${conf}`, '--gzip', `--archive=${to}`, '--quiet']);
  } catch (e) {
    if (e.code === 'ENOENT') throw new HttpError(500, 'mongodump is missing. Install the package mongodb-database-tools');
    const why = String(e.stderr || e.code).trim().split('\n').at(-1).replace(/mongodb(\+srv)?:\/\/\S+/g, '[address]');
    throw new HttpError(500, `The backup failed: ${why}`);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

/** Copy the whole database to one file and keep the newest 14. */
export async function backup() {
  await fs.mkdir(BACKUPS, { recursive: true });
  const at = new Date();
  const file = `studio-${at.toISOString().replace(/[:.]/g, '-')}.archive.gz`;
  const part = path.join(BACKUPS, `${file}.part`); // a backup that stopped halfway never looks like a good one
  try { await dump(part); await fs.rename(part, path.join(BACKUPS, file)); } catch (e) { await fs.rm(part, { force: true }); throw e; }
  const old = (await fs.readdir(BACKUPS)).filter((f) => BACKUP_NAME.test(f)).sort().slice(0, -14);
  await Promise.all(old.map((f) => fs.unlink(path.join(BACKUPS, f))));
  await Settings.updateOne({ key: 'studio' }, { 'backup.last': at, 'backup.file': file }, { upsert: true });
  return { at, file };
}

/** Uploads and recorded lines that no video, character or voice sample uses any more. */
export async function orphans() {
  const used = new Set([
    ...(await Video.distinct('scenes.art')), ...(await Video.distinct('art')), ...(await Video.distinct('thumbnails.art')),
    ...(await Character.distinct('art')), ...(await Channel.distinct('art')), ...(await Video.distinct('output.file')).map((f) => `/renders/${f}`), ...(await VoiceSample.distinct('url')),
  ]);
  for (const take of await Video.distinct('scenes.take')) if (take) used.add(`/audio/${take}`);
  for (const file of await VoiceJob.distinct('scenes.file')) if (file) used.add(`/audio/${file}`);
  const words = (await settings()).pronunciation;
  for (const v of await Video.find().select('scenes.narration scenes.voice').lean()) for (const s of v.scenes) if (s.narration) used.add(`/audio/${plan({ text: s.narration, voice: s.voice }, words).file}`);
  const files = [];
  for (const [dir, url] of [[UPLOADS, '/uploads/'], [AUDIO, '/audio/'], [RENDERS, '/renders/']]) for (const name of await fs.readdir(dir).catch(() => [])) if (!used.has(url + name)) files.push({ name, file: path.join(dir, name) });
  const out = [];
  for (const { name, file } of files) {
    const st = await fs.stat(file).catch(() => null);
    if (!st) continue;
    // Ignore very recent files: they may belong to an edit that is not saved yet.
    if (st.isFile() && Date.now() - st.mtimeMs > 24 * 3600_000) out.push({ name, file, bytes: st.size });
  }
  return out;
}

export async function cleanUp() {
  const files = await orphans();
  await Promise.all(files.map((f) => fs.rm(f.file, { force: true })));
  return { removed: files.length, bytes: files.reduce((a, f) => a + f.bytes, 0) };
}
