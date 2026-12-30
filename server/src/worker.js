import mongoose from 'mongoose';
import { Channel, Character, Job, Settings, Video, settings } from './core/models.js';
import { AI_NOTE, VoiceError, isDemo as silentVoices, lineOf, plan, record } from './engines/voice.js';
import { WriterError } from './engines/ai.js';
import { coverOf } from './core/catalog.js';
import { targetSec, writeScript } from './engines/writer.js';
import { seriesBrief } from './features/series/story.js';
import { castFor } from './features/characters/cast.js';
import { drawScene } from './engines/pictures.js';
import { RenderError, removeRender, render } from './engines/render.js';
import { runIdeas } from './features/ideas/finder.js';
import { syncAll } from './engines/youtube.js';
import { dayKey, inWindow } from './core/lib.js';
import { backupDue, holdReason, sample } from './core/system.js';
import { backup } from './features/system/backup.js';
import { recover, tickVoices } from './features/voice-studio/runner.js';

const TICK = 1000;
let hold = null;
let nightOpen = false;
export const currentHold = () => hold;

// Share of a production each part takes, for the progress bar. Drawing is by far the slowest.
const START = { Voice: 0, Visuals: 8, Render: 80 };
const STAGE = { Voice: 2, Visuals: 3, Render: 5 };

/** What the UI shows for a job. `left` is only given when it can be worked out from real progress. `hold` is why it does not go on; a night video in the daytime waits for the night, not for that. */
export function describe(job) {
  const base = { _id: job._id, kind: job.kind, status: job.status, scenes: job.scenes, overnight: job.overnight, note: job.note, doing: job.doing };
  if (job.kind === 'script') {
    const p = job.durationMs ? Math.min(1, job.elapsedMs / job.durationMs) : 0;
    return { ...base, phase: 'Script', stage: 0, pct: Math.round(p * 100), left: Math.max(0, Math.round((job.durationMs - job.elapsedMs) / 1000)), scene: Math.min(job.scenes, Math.max(1, Math.round(p * job.scenes))), hold: null };
  }
  return { ...base, phase: job.phase ?? 'Voice', stage: STAGE[job.phase ?? 'Voice'], pct: Math.round(job.pct), left: job.left ?? null, scene: Math.max(1, job.scene), hold: job.status === 'running' || !job.overnight || nightOpen ? hold : null };
}

export const log = (title, detail, status) => ({ activity: { $each: [{ at: new Date(), title, detail, status }], $position: 0, $slice: 100 } });

export async function enqueue(video, kind, { overnight = false, note, scenes } = {}) {
  return Job.create({
    video: video._id, kind, overnight, note, scenes: scenes ?? Math.max(1, video.scenes?.length || 8),
    // Only an estimate for the progress bar: writing ends when the writer answers.
    ...(kind === 'script' && { durationMs: 40_000 + targetSec(video) * 100 }),
  });
}

const MAX_WRITERS = 2;
const writers = new Map(); // job id -> { stop, done }

async function write(job, signal) {
  const claim = (status) => Job.updateOne({ _id: job._id, status: 'running' }, { status });
  try {
    const video = await Video.findById(job.video).populate('channel');
    if (!video) return void (await claim('cancelled'));
    if (video.status !== 'writing') return void (await claim('done')); // saved just before a restart
    const before = video.previous && (await Video.findById(video.previous).select('scenes.narration').lean());
    const script = await writeScript(video, { previous: before?.scenes.map((s) => s.narration).join('\n'), channel: video.channel, ...(await castFor(video)), series: await seriesBrief(video._id), signal });
    const now = await Video.findById(job.video);
    if (!now || !(await Job.exists({ _id: job._id, status: 'running' }))) return; // cancelled or deleted meanwhile
    const scenes = script.scenes.map((s) => ({ ...s, _id: new mongoose.Types.ObjectId() }));
    const { breaks, corrected } = script; const story = !breaks ? ' The story could not be checked.' : `${corrected ? ` ${count(corrected, 'contradiction')} corrected.` : ''}${breaks.length ? ` ${count(breaks.length, 'contradiction')} left to look at.` : ''}`;
    // Fill in only the placeholders made with the video, never details the user typed.
    const details = {};
    const { title } = video;
    if (script.description && now.description === title) details.description = script.description;
    if (script.social && now.social.reels === `${title} ✨`) details.social = script.social;
    if (script.tags && now.tags.length === 1 && now.tags[0] === video.channel?.name) details.tags = [...new Set([...now.tags, ...script.tags])];
    await Video.updateOne({ _id: now._id, status: 'writing' }, {
      $set: { ...details, scenes, ...(breaks && { continuity: { at: new Date(), old: false, found: breaks.map((b) => ({ scenes: b.scenes.map((i) => scenes[i]._id), earlier: b.earlier, problem: b.problem })) } }), altTitles: script.altTitles, design: script.design, status: 'draft', stage: 2, durationSec: script.scenes.reduce((a, s) => a + s.durationSec, 0), touchedAt: new Date() },
      $unset: { error: 1 },
      $push: log('Script written', `${script.scenes.length} scenes drafted by ${script.by ?? 'AI'}.${story}`),
    });
    await claim('done');
  } catch (e) {
    if (signal.aborted) return; // cancelled, or shutting down: the job resumes on the next start
    if (!(e instanceof WriterError)) console.error('[writer]', e);
    const detail = e instanceof WriterError ? e.message : 'Something went wrong while saving the script. Try again.';
    if (!(await claim('failed')).modifiedCount) return;
    await Video.updateOne({ _id: job.video }, { $set: { status: 'failed', stage: 0, error: { title: 'The script was not written', detail }, touchedAt: new Date() }, $push: log('Script failed', detail, 'failed') });
  }
}

/** Start waiting scripts, pick up ones a restart interrupted, and stop those whose job was cancelled or deleted. */
async function runWriters() {
  const jobs = await Job.find({ kind: 'script', status: { $in: ['waiting', 'running'] } }).sort('createdAt');
  const live = new Set(jobs.map((j) => j.id));
  for (const [id, w] of writers) if (!live.has(id)) w.stop.abort();
  for (const job of jobs) {
    if (writers.size >= MAX_WRITERS) break;
    if (writers.has(job.id)) continue;
    if (!(await Job.updateOne({ _id: job._id, status: job.status }, { status: 'running', elapsedMs: 0 })).matchedCount) continue;
    const stop = new AbortController();
    const done = write(job, stop.signal).catch((e) => console.error('[writer]', e)).finally(() => writers.delete(job.id));
    writers.set(job.id, { stop, done });
  }
}
export const writersDone = () => Promise.all([...writers.values()].map((w) => w.done));
export function stopWriters() {
  for (const w of writers.values()) w.stop.abort();
  return writersDone();
}

const makers = new Map(); // job id -> { stop, done }
const DRAW_AT_ONCE = 2;
const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const sleep = (ms, signal) => new Promise((ok, no) => {
  const stop = () => { clearTimeout(id); no(signal.reason); };
  const id = setTimeout(() => { signal.removeEventListener('abort', stop); ok(); }, ms);
  signal.addEventListener('abort', stop, { once: true });
});

/** Make one video: voices, then missing pictures, then the MP4. Finished lines and pictures are kept, so a stopped job picks up where it was. */
async function make(job, signal) {
  const mine = { _id: job._id, status: 'running' };
  const progress = (phase, part, scene, left, doing = '') => Job.updateOne(mine, { $set: { phase, scene, doing, pct: Math.min(99, START[phase] + part * ({ Voice: 8, Visuals: 72, Render: 20 }[phase])), left: left ?? null } });
  const go = async () => { // wait while renders are on hold, stop when the job was cancelled
    signal.throwIfAborted();
    while (hold) await sleep(1000, signal);
  };
  let part = 'voices';
  try {
    if (!(await Video.exists({ _id: job.video }))) return void (await Job.updateOne({ _id: job._id }, { status: 'cancelled' })); // deleted: do not block the lane
    const at = async (phase) => { signal.throwIfAborted(); if (await Job.exists(mine)) await Video.updateOne({ _id: job.video }, { status: 'working', stage: STAGE[phase] }); await progress(phase, 0, 1); };
    const words = (await settings()).pronunciation;
    let video = await Video.findById(job.video);

    await at('Voice');
    const lines = video.scenes.filter((s) => plan({ text: s.narration, voice: s.voice }, words).say); // a line of only emoji stays silent
    let felt = null;
    if (video.setup.speech === 'feeling' && lines.length) {
      await go();
      const { recordScenes } = await import('./features/voice-studio/produce.js'); // loaded here, because the voice studio needs this file
      felt = await recordScenes(job, video, lines, { signal, sleep, onStep: (part, scene, doing) => progress('Voice', part, scene, null, doing) });
      video = await Video.findById(video._id);
    }
    const longer = {}; const shorter = {};
    for (const [i, s] of (felt ? video.scenes.filter((x) => lines.some((l) => l.id === x.id)) : lines).entries()) {
      await go();
      const { sec } = await record(lineOf(s), words);
      const need = Math.ceil(sec + 0.3);
      if (need > s.durationSec) longer[s.id] = need;
      // The script's times are guesses. On the first run, take out silence they left; later the times are the user's.
      else if (!video.output?.file && need < s.durationSec) shorter[s.id] = need;
      if (!felt) await progress('Voice', (i + 1) / lines.length, i + 1);
    }
    signal.throwIfAborted();
    for (const [id, need] of Object.entries({ ...longer, ...shorter })) await Video.updateOne({ _id: video._id, 'scenes._id': id }, { 'scenes.$.durationSec': need });
    if (lines.length) {
      video = await Video.findById(video._id);
      const note = !silentVoices() && !video.description.includes(AI_NOTE);
      await Video.updateOne({ _id: video._id }, {
        $set: { durationSec: video.scenes.reduce((a, s) => a + s.durationSec, 0), ...(note && { description: `${video.description.slice(0, 4999 - AI_NOTE.length - 2)}\n\n${AI_NOTE}`.trim() }) },
        $push: log('Voices recorded', `${count(lines.length, 'line')}.${Object.keys(longer).length ? ` ${count(Object.keys(longer).length, 'scene')} made longer to fit.` : ''}${Object.keys(shorter).length ? ` ${count(Object.keys(shorter).length, 'scene')} shortened to remove silence.` : ''}${felt?.made ? ` ${count(felt.made, 'scene')} spoken by the AI Voice Studio.` : ''}${felt?.unknown.length ? ` The narrator also speaks for ${felt.unknown.join(', ')}, who ${felt.unknown.length === 1 ? 'has' : 'have'} no voice there yet.` : ''}`),
      });
    }

    part = 'pictures';
    await at('Visuals');
    const todo = video.scenes.filter((s) => !s.art?.startsWith('/uploads/'));
    if (todo.length) {
      const characters = await Character.find().lean();
      const look = (await Channel.findById(video.channel).select('look').lean())?.look;
      const t0 = Date.now(); let done = 0; const queue = [...todo.entries()];
      const draw = async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          await go();
          const [, scene] = next;
          const art = await drawScene({ video, scene, characters, look, signal });
          // Store it before looking at the signal: a picture that is finished is kept, also when the job was stopped meanwhile.
          await Video.updateOne({ _id: video._id, scenes: { $elemMatch: { _id: scene._id, art: { $in: ['', null] } } } }, { 'scenes.$.art': art });
          signal.throwIfAborted();
          done++;
          await progress('Visuals', done / todo.length, done, Math.round((((Date.now() - t0) / done) * (todo.length - done)) / 1000));
        }
      };
      const lanes = await Promise.allSettled(Array.from({ length: DRAW_AT_ONCE }, () => draw().catch((e) => { queue.length = 0; throw e; })));
      signal.throwIfAborted();
      const failed = lanes.find((l) => l.status === 'rejected')?.reason;
      if (failed) throw failed;
      await Video.updateOne({ _id: video._id }, { $push: log('Pictures drawn', `${count(todo.length, 'scene')} drawn by AI.`) });
    }
    video = await Video.findById(video._id);
    const used = video.scenes.map((s) => s.art).filter(Boolean);
    const thumbnails = video.thumbnails.some((t) => t.art) ? video.thumbnails : [...new Set(used)].slice(0, 4).map((art) => ({ art, label: `Scene ${used.indexOf(art) + 1}` }));
    await Video.updateOne({ _id: video._id }, { art: coverOf({ ...video.toObject(), thumbnails }), thumbnails });

    part = 'video';
    await at('Render');
    const t1 = Date.now(); let shown = 0;
    const output = await render(video, words, {
      name: `${video.id}-${job.id}`, signal, pause: go,
      onProgress: (p, scene) => { if (Date.now() - shown > 700) { shown = Date.now(); progress('Render', p, scene, p > 0.05 ? Math.round((((Date.now() - t1) / p) * (1 - p)) / 1000) : null).catch(() => {}); } },
    });
    signal.throwIfAborted();
    // The video first: if the studio stops in between, the job runs again instead of leaving the video stuck.
    await Video.updateOne({ _id: video._id }, {
      $set: { output, status: 'review', stage: 6, changed: false, touchedAt: new Date(), ...(job.overnight && { overnight: { state: 'watch', at: new Date() } }) },
      $unset: { error: 1, changeNote: 1 },
      $push: log('Video finished', `${output.width}×${output.height} MP4, ${(output.bytes / 1e6).toFixed(1)} MB.`, 'review'),
    });
    await Job.updateOne(mine, { status: 'done', pct: 100, left: 0 });
    if (video.output?.file && video.output.file !== output.file) await removeRender(video.output.file);
  } catch (e) {
    if (signal.aborted) return; // cancelled, moved back or shutting down
    const known = e instanceof VoiceError || e instanceof WriterError || e instanceof RenderError;
    if (!known) console.error(`[${part}]`, e);
    const detail = known ? e.message : 'Something went wrong. Try again: finished voices and pictures are kept.';
    await Video.updateOne({ _id: job.video }, { $set: { status: 'failed', stage: { voices: 2, pictures: 3, video: 5 }[part], error: { title: part === 'video' ? 'The video was not made' : `The ${part} were not made`, detail }, touchedAt: new Date() }, $push: log(part === 'video' ? 'Video failed' : `${part[0].toUpperCase()}${part.slice(1)} failed`, detail, 'failed') });
    await Job.updateOne(mine, { status: 'failed' });
  }
}

/** Videos are made one at a time. Starts the next one, resumes one a restart interrupted, and stops one that was cancelled or moved back. */
async function runMakers(night) {
  let [job, ...extra] = await Job.find({ kind: 'produce', status: 'running' }).sort({ priority: -1, createdAt: 1 });
  if (extra.length) await Job.updateMany({ _id: { $in: extra.map((j) => j._id) } }, { status: 'waiting' });
  for (const [id, m] of makers) if (id !== job?.id) m.stop.abort();
  if (makers.size || (!job && hold)) return; // let the old one stop first
  job ??= await Job.findOneAndUpdate(
    { kind: 'produce', status: 'waiting', ...(!night && { overnight: false }) },
    { status: 'running' }, { sort: { priority: -1, createdAt: 1 }, returnDocument: 'after' },
  );
  if (!job || stopping) return;
  const stop = new AbortController();
  makers.set(job.id, { stop, done: make(job, stop.signal).catch((e) => console.error('[make]', e)).finally(() => makers.delete(job.id)) });
}
export const makersDone = () => Promise.all([...makers.values()].map((m) => m.done));
export function stopMakers() {
  for (const m of makers.values()) m.stop.abort();
  return makersDone();
}
let stopping = false;

export async function tick(ms = TICK, now = new Date()) {
  const s = await settings();
  hold = holdReason(s.protection);
  await runWriters();
  nightOpen = s.overnight.on && inWindow(s.overnight.from, s.overnight.to, now);
  await runMakers(nightOpen);
  for (const job of await Job.find({ kind: 'script', status: 'running' })) {
    await Job.updateOne({ _id: job._id, status: 'running' }, { elapsedMs: Math.min(job.durationMs * 0.95, job.elapsedMs + ms) });
  }
  // A video can only be busy while it has a job: release any that a crash left behind.
  const busy = await Job.distinct('video', { status: { $in: ['running', 'waiting'] } });
  await Video.updateMany({ status: { $in: ['working', 'writing'] }, _id: { $nin: busy }, updatedAt: { $lt: new Date(Date.now() - 30_000) } }, { status: 'draft' });
  await Video.updateMany({ status: 'published', visibility: 'date', scheduledAt: { $lte: now } }, { visibility: 'public' });
}

/** Daily chores, at most once per day each. */
let synced = '';
let backupTried = 0;
async function chores(now = new Date()) {
  const s = await settings();
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (s.ideaRun.on && hm === s.ideaRun.time && s.ideaRun.last !== dayKey(now)) {
    await Settings.updateOne({ _id: s._id }, { 'ideaRun.last': dayKey(now) });
    await runIdeas().catch((e) => console.error('[ideas]', e.message));
  }
  // After a failure, wait an hour before the next try.
  if (backupDue(s.backup, now) && now - backupTried > 3600_000) { backupTried = now; await backup().catch((e) => console.error('[backup]', e.message)); }
  const slot = `${dayKey(now)} ${Math.floor(now.getHours() / 6)}`; // public view counts, every six hours
  if (synced !== slot) { synced = slot; await syncAll().catch((e) => console.error('[youtube]', e.message)); }
}

export function startWorker() {
  let stopped = false;
  const loop = (fn, every) => {
    const go = async () => {
      if (stopped) return;
      try { await fn(); } catch (e) { if (!stopped) console.error('[worker]', e.message); }
      if (!stopped) setTimeout(go, every).unref();
    };
    go();
  };
  loop(sample, 5000);
  loop(tick, TICK);
  loop(chores, 20_000);
  recover().then(() => loop(tickVoices, 700), (e) => console.error('[voice studio]', e.message));
  return () => { stopped = true; stopping = true; };
}
