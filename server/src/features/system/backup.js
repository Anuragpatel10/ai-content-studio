import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import { databaseUri } from '../../core/db.js';
import { BACKUPS, HttpError, UPLOADS } from '../../core/lib.js';
import { Channel, Character, Settings, Video, VoiceJob, VoiceSample, settings } from '../../core/models.js';
import { AUDIO, plan } from '../../engines/voice.js';
import { RENDERS } from '../../engines/render.js';
import { checkFiles, listOf, pruneFiles, saveFiles } from './files.js';

/** The names of backup files. Until 2026-12-30 they were JSON; those stay in the list until newer ones replace them. */
export const BACKUP_NAME = /^studio-[\w-]+\.(archive\.gz|json)$/;

/** Run mongodump or mongorestore. They read the address from a private file, because it can hold a password and other users can read a command line. */
async function mongoTool(tool, args, failed) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-backup-')); // only this user can open it
  const conf = path.join(dir, 'address.yaml');
  try {
    await fs.writeFile(conf, `uri: ${JSON.stringify(databaseUri())}\n`, { mode: 0o600 });
    await promisify(execFile)(tool, [`--config=${conf}`, '--gzip', '--quiet', ...args]);
  } catch (e) {
    if (e.code === 'ENOENT') throw new HttpError(500, `${tool} is missing. Install the package mongodb-database-tools`);
    const why = String(e.stderr || e.code).trim().split('\n').at(-1).replace(/mongodb(\+srv)?:\/\/\S+/g, '[address]');
    throw new HttpError(500, `${failed}: ${why}`);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

let busy = null;
/** One at a time: a second request gets the result of the first, and a check never meets a backup that is being made. */
const alone = (work) => { const mine = (busy ?? Promise.resolve()).catch(() => {}).then(work); busy = mine; return mine.finally(() => { if (busy === mine) busy = null; }); };
let making = null;
export const backup = () => (making ??= alone(make).finally(() => { making = null; }));

/** Copy the whole database to one file, then save the files it speaks of, and keep the newest 14. */
async function make() {
  await fs.mkdir(BACKUPS, { recursive: true });
  const at = new Date();
  const file = `studio-${at.toISOString().replace(/[:.]/g, '-')}.archive.gz`;
  const part = path.join(BACKUPS, `${file}.part`); // a backup that stopped halfway never looks like a good one
  try { await mongoTool('mongodump', [`--archive=${part}`], 'The backup failed'); await fs.rename(part, path.join(BACKUPS, file)); } catch (e) { await fs.rm(part, { force: true }); throw e; }
  // The database is safe now. A problem with the files is told, and does not take that away.
  let files = null; let problem = '';
  try { files = await saveFiles(file, { keepFree: (await settings()).protection.minDiskGb * 1024 ** 3 }); } catch (e) { if (!(e instanceof HttpError)) console.error('[backup]', e); problem = e instanceof HttpError ? e.message : 'The files could not be saved. Only the database is in this backup.'; }
  const old = (await fs.readdir(BACKUPS)).filter((f) => BACKUP_NAME.test(f)).sort().slice(0, -14);
  await Promise.all(old.flatMap((f) => [fs.unlink(path.join(BACKUPS, f)), ...(f.endsWith('.archive.gz') ? [fs.rm(listOf(f), { force: true })] : [])]));
  await pruneFiles();
  await Settings.updateOne({ key: 'studio' }, { 'backup.last': at, 'backup.file': file, 'backup.problem': problem }, { upsert: true });
  return { at, file, files, problem };
}

const TRIAL = /^studio_check_[0-9a-f]{12}$/;
/** Prove that a backup can be put back: restore its database under another name, look at it, remove it again, and read every saved file. */
export const checkBackup = (file) => alone(async () => {
  const client = mongoose.connection.getClient(); const name = `studio_check_${randomBytes(6).toString('hex')}`;
  const drop = async () => { for (const d of (await client.db().admin().listDatabases({ nameOnly: true })).databases) if (TRIAL.test(d.name)) await client.db(d.name).dropDatabase(); }; // also one that a crash left behind
  let records = 0; let collections = 0; let problem = ''; let files = null;
  try {
    await mongoTool('mongorestore', [`--archive=${path.join(BACKUPS, path.basename(file))}`, '--nsFrom=$db$.$col$', `--nsTo=${name}.$col$`], 'The database in this backup cannot be put back');
    for (const c of await client.db(name).listCollections().toArray()) { collections++; records += await client.db(name).collection(c.name).countDocuments(); }
    if (!records) problem = 'The database in this backup is empty.';
  } catch (e) { if (!(e instanceof HttpError)) throw e; problem = e.message; } finally { await drop(); }
  files = await checkFiles(file).catch(() => { problem ||= 'The list of files in this backup is damaged.'; return null; });
  if (files?.bad.length) problem ||= `${files.bad.length} of ${files.count} files are missing or damaged in this backup. Make a new backup.`;
  const result = { file: path.basename(file), at: new Date(), ok: !problem, problem, records, collections, files: files?.count ?? null, bad: files?.bad.slice(0, 50) ?? [] };
  await Settings.updateOne({ key: 'studio' }, { 'backup.checked': { file: result.file, at: result.at, ok: result.ok } });
  return result;
});

/** Uploads and recorded lines that no video, character or voice sample uses any more. */
export async function orphans() {
  const used = new Set([
    ...(await Video.distinct('scenes.art')), ...(await Video.distinct('art')), ...(await Video.distinct('thumbnails.art')),
    ...(await Character.distinct('art')), ...(await Character.distinct('dna.refs.url')), ...(await Channel.distinct('art')), ...(await Video.distinct('output.file')).map((f) => `/renders/${f}`), ...(await VoiceSample.distinct('url')),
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
