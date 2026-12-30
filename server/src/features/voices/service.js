/** Voice samples that people allowed us to keep, and saying one line aloud. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { VoiceSample, settings } from '../../core/models.js';
import { HttpError, UPLOADS, must } from '../../core/lib.js';
import { VoiceError, record } from '../../engines/voice.js';

const remove = (name) => fs.unlink(path.join(UPLOADS, name)).catch(() => {});

export const listSamples = () => VoiceSample.find().sort('-createdAt');

/** Keep a recording that was just received as `file`. Without permission it is deleted again. */
export async function addSample(file, { name, consent } = {}) {
  if (!file) throw new HttpError(400, 'Choose a recording');
  if (consent !== 'true') { await remove(file); throw new HttpError(400, 'Confirm that you have permission to use this voice'); }
  return VoiceSample.create({ name: String(name || 'Voice sample').slice(0, 120), url: `/uploads/${file}`, consentAt: new Date() });
}

export async function deleteSample(id) {
  const v = must(await VoiceSample.findByIdAndDelete(id), 'Voice sample');
  // The person asked for their voice to be removed, so delete the recording as well.
  await remove(v.url.split('/').pop());
}

/** Say one line. Answers at once when it was recorded before. */
export async function say({ text, voice, take, takeText } = {}) {
  if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, 'There is nothing to say');
  if (text.length > 4000) throw new HttpError(400, 'That line is too long');
  try { return await record({ text, voice, ...(typeof take === 'string' && typeof takeText === 'string' && { take, takeText }) }, (await settings()).pronunciation, { soon: true }); } catch (e) { throw e instanceof VoiceError ? new HttpError(503, e.message) : e; }
}
