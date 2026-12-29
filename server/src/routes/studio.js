import { Router } from 'express';
import { Channel, Job, Plan, Video, settings } from '../models.js';
import { HttpError, TIME, pick } from '../lib.js';
import { currentHold, describe } from '../worker.js';
import { rendererStatus } from '../render.js';
import { writerStatus } from '../writer.js';
import { VoiceError, ensureVoices, record, voiceStatus } from '../voice.js';
import { holdReason, metrics } from '../system.js';
import { backup, cleanUp, orphans } from '../backup.js';

const r = Router();

/** One line on whether videos can be made right now. */
function engines(writer, voice, renderer) {
  const note = { signin: 'Claude Code needs a sign-in', missing: 'Claude Code is not installed' }[writer.state]
    ?? (voice.state === 'error' ? 'The voices could not be downloaded' : renderer.state === 'missing' ? 'The video encoder is missing' : voice.state === 'downloading' ? 'Downloading the voices' : voice.state === 'missing' ? 'Voices download on first use' : null);
  return { ok: !note, note };
}

/** Everything the frame around each page needs; polled every few seconds. */
r.get('/summary', async (req, res) => {
  const [counts, recent, latest, job, channels, planned, s, writer] = await Promise.all([
    Video.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    Video.find({ status: { $ne: 'draft' } }).sort('-touchedAt').limit(3).select('title art format durationSec status touchedAt channel').populate('channel', 'name'),
    Video.findOne({ status: 'published' }).sort('-publishedAt').select('title channel art').populate('channel', 'name'),
    Job.findOne({ kind: 'produce', status: 'running' }).populate('video', 'title art'),
    Channel.aggregate([{ $group: { _id: null, n: { $sum: 1 }, connected: { $sum: { $cond: ['$connected', 1, 0] } } } }]),
    Plan.countDocuments(), settings(), writerStatus(),
  ]);
  const by = Object.fromEntries(counts.map((c) => [c._id, c.n]));
  res.json({
    engines: engines(writer, voiceStatus(), rendererStatus()),
    counts: { ...by, all: counts.reduce((a, c) => a + c.n, 0) }, recent, latest,
    job: job?.video ? { ...describe(job), video: job.video } : null,
    channels: { all: channels[0]?.n ?? 0, connected: channels[0]?.connected ?? 0, planned },
    metrics: metrics(), hold: currentHold(), brand: s.brand, appearance: s.appearance,
  });
});

r.get('/settings', async (req, res) => res.json(await settings()));
r.patch('/settings', async (req, res) => {
  const s = await settings();
  const b = req.body ?? {};
  for (const t of [b.ideaRun?.time, b.backup?.time]) if (t && !TIME.test(t)) throw new HttpError(400, 'Use a time such as 07:30');
  const ALLOW = { ideaRun: ['on', 'time'], brand: ['name', 'mark', 'colors'], protection: ['gpuLimit', 'minDiskGb', 'pauseOnBattery', 'requireReview'], backup: ['time'], appearance: ['theme', 'accent'] };
  for (const [group, keys] of Object.entries(ALLOW)) for (const [k, v] of Object.entries(pick(b[group], keys))) s.set(`${group}.${k}`, v);
  if (Array.isArray(b.pronunciation)) s.pronunciation = b.pronunciation.filter((p) => p?.word?.trim()).slice(0, 200).map((p) => pick(p, ['word', 'say']));
  res.json(await s.save());
});

r.get('/system', async (req, res) => {
  const [s, job, files, writer] = await Promise.all([settings(), Job.findOne({ kind: 'produce', status: 'running' }).populate('video', 'title art'), orphans(), writerStatus()]);
  res.json({
    ...metrics(), writer, voice: voiceStatus(), renderer: rendererStatus(), protection: s.protection, backup: s.backup, hold: holdReason(s.protection),
    job: job?.video ? { ...describe(job), video: job.video } : null,
    cleanup: { files: files.length, bytes: files.reduce((a, f) => a + f.bytes, 0) },
  });
});
/** Start the one-time voice download; the System page shows its progress. */
r.post('/system/voices', (req, res) => { ensureVoices().catch(() => {}); res.status(202).json(voiceStatus()); });

/** Say one line. Answers at once when it was recorded before. */
r.post('/speech', async (req, res) => {
  const { text, voice } = req.body ?? {};
  if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, 'There is nothing to say');
  if (text.length > 4000) throw new HttpError(400, 'That line is too long');
  try { res.json(await record({ text, voice }, (await settings()).pronunciation, { soon: true })); } catch (e) { throw e instanceof VoiceError ? new HttpError(503, e.message) : e; }
});

r.post('/system/backup', async (req, res) => res.json(await backup()));
r.post('/system/cleanup', async (req, res) => res.json(await cleanUp()));

export default r;
