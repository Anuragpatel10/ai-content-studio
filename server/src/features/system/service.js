/** How the studio is doing: what every page's frame shows, the System page, and its chores. */
import { Channel, Job, Plan, Video, settings } from '../../core/models.js';
import { holdReason, metrics } from '../../core/system.js';
import { rendererStatus } from '../../engines/render.js';
import { writerStatus } from '../../engines/ai.js';
import { installTiming, timingStatus } from '../../engines/speech/timing.js';
import { ensureVoices, voiceStatus } from '../../engines/voice.js';
import { currentHold, describe } from '../../worker.js';
import { orphans } from './backup.js';

export { backup, checkBackup, cleanUp } from './backup.js';

/** One line on whether videos can be made right now. */
function engines(writer, voice, renderer) {
  const note = { signin: `${writer.name} needs a sign-in`, missing: `${writer.name} is not installed` }[writer.state]
    ?? (voice.state === 'error' ? 'The voices could not be downloaded' : renderer.state === 'missing' ? 'The video encoder is missing' : voice.state === 'downloading' ? 'Downloading the voices' : voice.state === 'missing' ? 'Voices download on first use' : null);
  return { ok: !note, note };
}

/** Everything the frame around each page needs; polled every few seconds. */
export async function getSummary() {
  const [counts, recent, latest, job, channels, planned, s, writer] = await Promise.all([
    Video.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    Video.find({ status: { $ne: 'draft' } }).sort('-touchedAt').limit(3).select('title art format durationSec status touchedAt channel').populate('channel', 'name'),
    Video.findOne({ status: 'published' }).sort('-publishedAt').select('title channel art').populate('channel', 'name'),
    Job.findOne({ kind: 'produce', status: 'running' }).populate('video', 'title art'),
    Channel.aggregate([{ $group: { _id: null, n: { $sum: 1 }, connected: { $sum: { $cond: ['$connected', 1, 0] } } } }]),
    Plan.countDocuments(), settings(), writerStatus(),
  ]);
  const by = Object.fromEntries(counts.map((c) => [c._id, c.n]));
  return {
    engines: engines(writer, voiceStatus(), rendererStatus()),
    counts: { ...by, all: counts.reduce((a, c) => a + c.n, 0) }, recent, latest,
    job: job?.video ? { ...describe(job), video: job.video } : null,
    channels: { all: channels[0]?.n ?? 0, connected: channels[0]?.connected ?? 0, planned },
    metrics: metrics(), hold: currentHold(), brand: s.brand, appearance: s.appearance,
  };
}

export async function getSystem() {
  const [s, waiting, job, files, writer, artist] = await Promise.all([settings(), Job.countDocuments({ kind: 'produce', status: 'waiting' }), Job.findOne({ kind: 'produce', status: 'running' }).populate('video', 'title art'), orphans(), writerStatus('writing'), writerStatus('pictures')]);
  return {
    ...metrics(), writer, artist, voice: voiceStatus(), timing: timingStatus(), renderer: rendererStatus(), protection: s.protection, backup: s.backup, hold: holdReason(s.protection),
    job: job?.video ? { ...describe(job), video: job.video } : null,
    waiting,
    cleanup: { files: files.length, bytes: files.reduce((a, f) => a + f.bytes, 0) },
  };
}

/** Start the download of the model that finds each word in a recording. Only when somebody asks for it. */
export function downloadTiming() {
  installTiming();
  return timingStatus();
}

/** Start the one-time voice download; the System page shows its progress. */
export function downloadVoices() {
  ensureVoices().catch(() => {});
  return voiceStatus();
}
