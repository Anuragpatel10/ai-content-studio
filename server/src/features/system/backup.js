import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { BACKUPS, UPLOADS } from '../../core/lib.js';
import { Channel, Character, Settings, Video, VoiceSample, settings } from '../../core/models.js';
import { AUDIO, plan } from '../../engines/voice.js';
import { RENDERS } from '../../engines/render.js';

/** Write every collection to one JSON file and keep the newest 14. */
export async function backup() {
  await fs.mkdir(BACKUPS, { recursive: true });
  const data = {};
  for (const [name, m] of Object.entries(mongoose.models)) data[name] = await m.find().lean();
  const at = new Date();
  const file = `studio-${at.toISOString().replace(/[:.]/g, '-')}.json`;
  await fs.writeFile(path.join(BACKUPS, file), JSON.stringify({ at, data }));
  const old = (await fs.readdir(BACKUPS)).filter((f) => /^studio-.*\.json$/.test(f)).sort().slice(0, -14);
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
