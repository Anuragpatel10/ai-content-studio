/** The voice step of "Produce video", for videos that use the AI Voice Studio. The recording is a normal one there, so single lines can be changed later. */
import { Character, Job, Video, VoiceJob, settings } from '../../core/models.js';
import { HttpError } from '../../core/lib.js';
import { VoiceError, ownTake, plan } from '../../engines/voice.js';
import { cancelJob, createVideoVoices, open, retryJob, sceneLines } from './jobs.js';

/** An earlier recording that has these words and voices: one that still runs after a restart, or one that stopped halfway. */
async function earlier(job, video, need) {
  const v = await VoiceJob.findOne({ video: video._id, auto: true }).sort('-createdAt');
  if (!v || !need.every((s) => v.scenes.some((x) => String(x.scene) === s.id && x.text === s.narration))) return null;
  if (open(v)) return v;
  if (v.state === 'completed') return v.queuedAt >= job.createdAt ? v : null; // one from an earlier production: the user wants a new one
  if (await Character.exists({ updatedAt: { $gt: v.createdAt } })) return null; // voices may have changed
  const narrator = String((await settings()).voiceStudio.narrator ?? '');
  if (v.lines.some((l) => !l.character && l.profile && String(l.profile) !== narrator)) return null;
  return retryJob(v.id);
}

/**
 * Record the scenes that have no recording of their own yet, and give it to them. `lines` are the scenes that say something.
 * `onStep` gets the part that is done, the number of the scene, and what it waits for. Returns how many scenes were recorded.
 */
export async function recordScenes(job, video, lines, { signal, sleep, onStep }) {
  const need = [];
  for (const s of lines) if (!(await ownTake({ text: s.narration, take: s.take, takeText: s.takeText }))) need.push(s);
  if (!need.length) return { made: 0, unknown: [] };
  if (need.some((s) => !plan({ text: s.narration, voice: s.voice }).lang)) throw new VoiceError('The studio voices speak Hindi and English only.');
  let id; let unknown = [];
  try {
    let v = await earlier(job, video, need);
    if (!v) {
      const l = await sceneLines(video._id, { only: need.map((s) => s.id), signal });
      signal.throwIfAborted();
      // Another seed for each version, or it would get the same recordings.
      unknown = l.unknown; v = await createVideoVoices(video._id, { lines: l.lines.map((x) => ({ ...x, seed: video.version ?? 1 })), model: 'voxcpm2' }, { auto: true, priority: 1 });
    }
    id = v._id;
    for (;;) {
      signal.throwIfAborted();
      v = await VoiceJob.findById(id).lean();
      if (!v) throw new VoiceError('The recording was deleted in the AI Voice Studio. Produce the video again.');
      if (v.state === 'cancelled') throw new VoiceError('The recording was stopped in the AI Voice Studio. Produce the video again to go on.');
      if (v.state === 'failed') throw new VoiceError(v.error || 'The voices could not be recorded.');
      if (v.state === 'completed') break;
      const done = v.lines.filter((l) => l.status === 'done').length; const now = v.lines.find((l) => l.status !== 'done') ?? v.lines.at(-1);
      await onStep(done / v.lines.length, video.scenes.findIndex((s) => s.id === String(now.scene)) + 1, v.state === 'generating' ? '' : v.note || 'Preparing the voices');
      await sleep(700, signal);
    }
  } catch (e) {
    // Cancelled by the user, not only moved back in the queue or shutting down: then the voices stop too.
    if (id && signal.aborted && !(await Job.exists({ _id: job._id, status: { $in: ['running', 'waiting'] } }))) await cancelJob(id).catch(() => {});
    throw e instanceof HttpError ? new VoiceError(e.message) : e;
  }
  const done = await VoiceJob.findById(id); let made = 0;
  for (const s of done.scenes.filter((x) => x.file && need.some((y) => y.id === String(x.scene)))) {
    const { matchedCount } = await Video.updateOne({ _id: video._id, scenes: { $elemMatch: { _id: s.scene, narration: s.text } } }, { 'scenes.$.take': s.file, 'scenes.$.takeText': s.text });
    if (matchedCount) { s.sent = new Date(); made++; }
  }
  await done.save();
  return { made, unknown };
}
