/** The production supervisor: takes one job at a time through its stages. Finished lines are kept, so a stopped or failed job continues where it was. */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { VoiceJob, VoiceProfile, VoiceSound, settings } from '../../core/models.js';
import { currentHold } from '../../worker.js';
import { decode, lineFilters, mix, save, secondsOf, wav } from '../../engines/speech/audio.js';
import { instruction, speedOf } from '../../engines/speech/delivery.js';
import { SpeechError } from '../../engines/speech/errors.js';
import { ADAPTERS, adapter, forgetMoods } from '../../engines/speech/index.js';
import { DIRS, inside } from '../../engines/speech/paths.js';
import { assemble, chooseModel, gpu, sceneTake, voiceLine } from './agents.js';
import { STARTERS, sampleText } from './starters.js';
import { AudioError } from '../../engines/speech/audio.js';
import { sendToVideo } from './scenes.js';
import { GpuLost } from '../../../../movie/src/errors.ts';

export const ACTIVE = ['preparing', 'loading model', 'generating', 'processing audio'];
const OPEN = ['queued', ...ACTIVE];
let running = null; // { id, stop, done }
let stopping = false;

/** After a restart: what was running goes back to the queue, and half-written files are removed. */
export async function recover() {
  stopping = false;
  await fs.rm(DIRS.tmp, { recursive: true, force: true });
  await VoiceJob.updateMany({ state: { $in: ACTIVE } }, { $set: { state: 'queued', note: 'Continues after a restart' }, $inc: { restarts: 1 } });
  const making = await VoiceJob.distinct('profile', { kind: 'profile', state: { $in: OPEN } });
  await VoiceProfile.updateMany({ status: 'making', _id: { $nin: making } }, { status: 'failed', error: 'The studio stopped while this voice was made. Try again.' });
}

/** Called every second: start the next job, stop a cancelled one, and give video memory back when it is not needed. */
export async function tickVoices() {
  if (stopping) return;
  const rest = async () => gpu.rest({ idleMs: (await settings()).voiceStudio.idleMin * 60_000 });
  const now = running; // the job can end while the database is asked
  if (now) {
    if (!(await VoiceJob.exists({ _id: now.id, state: { $in: ACTIVE } }))) now.stop.abort();
    await rest(); // a job that waits for the card must not keep the memory that the other one needs
    return;
  }
  const hold = currentHold();
  // The protection limits are about heat, disk space and battery, so a small model on the processor may still work.
  const job = await VoiceJob.findOneAndUpdate({ state: 'queued', ...(hold && { model: 'supertonic3' }) }, { $set: { state: 'preparing', startedAt: new Date() }, $unset: { error: 1, note: 1, finishedAt: 1 } }, { sort: { priority: -1, createdAt: 1 }, returnDocument: 'after' });
  if (!job) { await rest(); return; }
  const stop = new AbortController();
  running = { id: job._id, stop, done: null };
  running.done = produce(job, stop.signal).catch((e) => console.error('[voice studio]', e)).finally(() => { running = null; });
}
export const speechDone = () => running?.done ?? Promise.resolve();
export async function stopSpeech() {
  stopping = true;
  running?.stop.abort();
  await speechDone();
  await Promise.all(Object.values(ADAPTERS).filter((a) => a.getResourceUsage().running).map((a) => a.unloadModel()));
}

const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 32);
const FATAL = ['missing', 'no-gpu', 'bad-model', 'memory'];

async function produce(job, signal) {
  const mine = { _id: job._id, state: { $in: ACTIVE } };
  const set = (patch) => VoiceJob.updateOne(mine, { $set: patch });
  const stage = (state, note = '') => { signal.throwIfAborted(); return set({ state, note }); };
  const step = (agent, note, ok = true) => VoiceJob.updateOne({ _id: job._id }, { $push: { steps: { $each: [{ agent, at: new Date(), note, ok }], $slice: -60 } } });
  const known = (e) => (e instanceof SpeechError || e instanceof AudioError ? e.message : 'Something went wrong. Try again: finished lines are kept.');
  try {
    const cfg = (await settings()).toObject(); const { steps, narrator } = cfg.voiceStudio; const words = cfg.pronunciation;
    const a = adapter(job.model); const can = a.getCapabilities();
    await set({ waitedSec: Math.round((job.startedAt - job.queuedAt) / 1000) });
    const line = (id, patch) => VoiceJob.updateOne({ ...mine, 'lines._id': id }, { $set: Object.fromEntries(Object.entries(patch).map(([k, v]) => [`lines.$.${k}`, v])) });

    const voices = new Map((await VoiceProfile.find({ _id: { $in: [...job.lines.map((l) => l.profile), narrator, job.profile].filter(Boolean) } }).lean()).map((p) => [String(p._id), p]));
    const pick = await chooseModel(job.model, { copies: job.lines.some((l) => l.profile) && !can.clone });
    await set({ modelVersion: pick.version }); await step('model', pick.note);

    /** Everything that decides how a line sounds before speed, pitch and cuts. The file name depends on it, so nothing is made twice. */
    const plan = (l, voice) => {
      const profile = voices.get(String(l.profile ?? '')) ?? voice;
      const request = {
        text: l.text, words, seed: l.seed, steps, cfg: 1.5 + l.strictness / 100, voice: l.voice, acting: l.acting, delivery: { emotion: l.emotion, intensity: l.intensity, style: l.style, energy: l.energy, accent: l.accent, instructions: l.instructions },
        reference: profile?.file ? inside('refs', profile.file) : undefined, design: profile?.file ? undefined : profile?.design,
      };
      const key = hash([job.model, can.version, a.prepare(l.text, words), l.voice, profile?.file, request.design, can.instructions && [instruction(request.delivery), l.style === 'laugh'], can.seed && l.seed, can.strictness && request.cfg, can.seed && steps, ...(can.clone && l.acting === 'feeling' && instruction(request.delivery) ? ['feeling'] : [])]);
      return { request, raw: `${key}.wav` };
    };

    if (job.kind === 'profile') {
      const p = await VoiceProfile.findById(job.profile);
      if (!p) return void (await VoiceJob.deleteOne({ _id: job._id }));
      await onCard((sig) => design(p, sig));
      await step('voice', `Made the voice “${p.name}”`);
      await VoiceJob.updateOne(mine, { $set: { state: 'completed', note: '', finishedAt: new Date() } });
      return;
    }

    const failed = []; let done = 0;
    let voice = narrator ? voices.get(String(narrator)) : null;
    const needsNarrator = can.clone && !voice?.file && job.lines.some((l) => !voices.get(String(l.profile ?? ''))?.file);
    const has = (l) => existsSync(inside('takes', plan(l, voice).raw));
    const todo = needsNarrator ? job.lines : job.lines.filter((l) => !has(l));
    const speakAll = async (signal) => {
      if (needsNarrator) voice = await firstVoice(signal);
      await stage('generating');
      for (const l of job.lines) {
        signal.throwIfAborted();
        const { request, raw } = plan(l, voice); const out = inside('takes', raw); const n = ++done;
        if (existsSync(out)) { if (l.raw !== raw || l.status !== 'done') await line(l.id, { raw, rawSec: secondsOf(await decode(out, { signal })), status: 'done', error: '' }); continue; }
        await set({ note: `Line ${n} of ${job.lines.length}` });
        try {
          await fs.mkdir(DIRS.takes, { recursive: true });
          let told = 0;
          const { made, note } = await voiceLine(job.model, { ...request, out }, { signal, onStep: (s) => {
            if (s.stage === 'loading') return set({ state: 'loading model' }).catch(() => {});
            if (Date.now() - told < 900) return undefined; told = Date.now();
            return set({ state: 'generating', note: `Line ${n} of ${job.lines.length}${s.parts > 1 ? `, part ${s.part} of ${s.parts}` : ''}${s.sec ? ` · ${s.sec.toFixed(0)} seconds spoken` : ''}${s.attempt > 1 ? ` · try ${s.attempt}` : ''}` }).catch(() => {});
          } });
          const { quality, sec, ...rest } = made;
          await line(l.id, { raw, rawSec: sec, status: 'done', error: '', quality, made: { ...rest, at: new Date() } });
          if (note) await step('quality', `Line ${n}: ${note}`, false);
        } catch (e) {
          if (signal.aborted) throw e;
          if (!(e instanceof SpeechError)) console.error('[voice studio]', e);
          await line(l.id, { status: 'failed', error: known(e) }); failed.push(n);
          if (FATAL.includes(e.code)) throw e;
        }
      }
    };
    if (todo.length) {
      await onCard(speakAll);
      await step('voice', `${todo.length - failed.length} of ${todo.length} lines spoken`, !failed.length);
    } else await speakAll(signal);

    await stage('processing audio');
    const now = await VoiceJob.findOne(mine); if (!now) return;
    const good = [];
    for (const l of now.lines) {
      if (l.status !== 'done') continue;
      signal.throwIfAborted();
      const raw = inside('takes', l.raw); const f = lineFilters({ ...l.toObject(), speed: speedOf({ speed: l.speed, style: can.styles ? l.style : undefined }) }, l.rawSec);
      const file = f.length ? `${l.raw.slice(0, 32)}-${hash(f).slice(0, 12)}.wav` : l.raw; const to = inside('takes', file);
      if (f.length && !existsSync(to)) await save(to, wav(await decode(raw, { filters: f, signal })));
      const sec = secondsOf((await fs.readFile(to)).subarray(44));
      await line(l.id, { file, sec }); good.push({ id: l.id, scene: l.scene, file: to, pauseBefore: l.pauseBefore, pauseAfter: l.pauseAfter });
    }
    if (good.length) {
      const { pcm, starts } = await assemble(good, { signal });
      for (const [i, l] of good.entries()) await line(l.id, { at: Math.round(starts[i] * 1000) / 1000 });
      const name = `${job.id}-${Date.now().toString(36)}.wav`; const to = inside('out', name);
      let data = pcm;
      const sounds = new Map((await VoiceSound.find({ _id: { $in: [now.mix.music?.sound, ...now.mix.effects.map((e) => e.sound)].filter(Boolean) } }).lean()).map((s) => [String(s._id), inside('assets', s.file)]));
      const music = now.mix.music?.sound && sounds.get(String(now.mix.music.sound)); const effects = now.mix.effects.filter((e) => sounds.has(String(e.sound)));
      if (music || effects.length) {
        const dry = `${to}.dry.wav`;
        try { await save(dry, wav(pcm)); data = await mix(dry, { music: music && { file: music, volume: now.mix.music.volume, duck: now.mix.music.duck }, effects: effects.map((e) => ({ file: sounds.get(String(e.sound)), at: e.at, volume: e.volume })), normalise: now.mix.normalise }, { signal }); } finally { await fs.rm(dry, { force: true }); }
      }
      await save(to, wav(data));
      await set({ output: { file: name, sec: secondsOf(data), bytes: data.length + 44, at: new Date() } });
      if (now.output?.file) await fs.rm(inside('out', now.output.file), { force: true });
      if (now.kind !== 'preview') await step('dialogue', `${good.length} ${good.length === 1 ? 'line' : 'lines'} joined${music ? ', with music' : ''}${effects.length ? `, ${effects.length} effects` : ''}`);
    }
    if (now.kind === 'video') {
      const scenes = [];
      for (const s of now.scenes.map((x) => x.toObject())) {
        const own = now.lines.filter((l) => String(l.scene) === String(s.scene));
        const files = good.filter((g) => String(g.scene) === String(s.scene));
        const take = files.length === own.length && files.length ? await sceneTake(files, { signal }) : { file: undefined, sec: undefined };
        scenes.push({ ...s, ...take, sent: take.file === s.file ? s.sent : undefined });
      }
      await set({ scenes }); await step('scene', `${scenes.filter((s) => s.file).length} of ${scenes.length} scenes have a recording`);
    }
    signal.throwIfAborted();
    if (failed.length) throw new SpeechError(`${failed.length === 1 ? `Line ${failed[0]} was` : `Lines ${failed.slice(0, 8).join(', ')} were`} not spoken. The others are ready. Try again, or reword ${failed.length === 1 ? 'it' : 'them'}.`);
    const ended = await VoiceJob.findOneAndUpdate(mine, { $set: { state: 'completed', note: '', finishedAt: new Date() } }, { returnDocument: 'after' });
    if (ended?.sendWhenDone && ended.kind === 'video') await sendToVideo(ended.id).then((r) => step('scene', r.note), (e) => step('scene', e.message, false));

    /** Wait for the graphics card, load the model and work. */
    async function onCard(work) {
      const began = Date.now(); let waited = false;
      await gpu.run(a, { note: `voices for “${job.title}”`, signal, onWait: (why) => { waited = true; set({ note: `${why[0].toUpperCase()}${why.slice(1)}` }).catch(() => {}); } }, async (sig) => {
        if (waited) await step('gpu', `Waited ${Math.round((Date.now() - began) / 1000)} seconds for the graphics card`);
        if (!a.getResourceUsage().loaded && can.device !== 'none') {
          await stage('loading model', `Loading ${can.name}`);
          const u = await a.loadModel({ signal: sig });
          if (u?.loadSec) await step('gpu', `${can.name} loaded in ${u.loadSec} seconds${u.vramGb ? `, ${u.vramGb} GB of video memory` : ''}`);
        }
        await work(sig);
      });
    }
    /** Without a narrator, the first starter voice is made once and kept. */
    async function firstVoice(sig) {
      const s = STARTERS[0];
      let p = await VoiceProfile.findOne({ starter: s.id });
      if (!p?.file) {
        p ??= await VoiceProfile.create({ name: s.name, description: s.about, kind: 'designed', design: s.design, starter: s.id, status: 'making', language: 'Hindi' });
        await set({ note: `Making the voice “${s.name}” first` });
        await design(p, sig);
      }
      const all = await settings(); if (!all.voiceStudio.narrator) { all.voiceStudio.narrator = p._id; await all.save(); }
      return p.toObject();
    }
    /** A designed voice speaks once from its description. That recording is then copied, so the voice stays the same. */
    async function design(p, sig) {
      const file = `${p.id}-${p.seed}.wav`;
      try {
        await stage('generating', `Making the voice “${p.name}”`); await fs.mkdir(DIRS.refs, { recursive: true });
        const { made } = await voiceLine(job.model, { text: sampleText(p.language), words: [], design: p.design, seed: p.seed, steps, cfg: 2, delivery: {}, out: inside('refs', file) }, { signal: sig });
        const old = p.file;
        p.set({ file, sec: made.sec, status: 'ready', error: undefined, model: job.model }); await p.save();
        if (old && old !== file) await Promise.all([fs.rm(inside('refs', old), { force: true }), forgetMoods(old)]);
      } catch (e) {
        if (!sig.aborted) await VoiceProfile.updateOne({ _id: p._id }, { status: p.file ? 'ready' : 'failed', error: known(e) });
        throw e;
      }
    }
  } catch (e) {
    if (signal.aborted) return; // cancelled, or shutting down: then the job continues after the next start
    if (e instanceof GpuLost && job.restarts < 5) { // another job has the card now: wait for it again, and keep the finished lines
      await step('gpu', e.message, false);
      await VoiceJob.updateOne(mine, { $set: { state: 'queued', note: 'Continues when the graphics card is free' }, $inc: { restarts: 1 } });
      return;
    }
    if (!(e instanceof SpeechError || e instanceof AudioError)) console.error('[voice studio]', e);
    await step('supervisor', known(e), false);
    await VoiceJob.updateOne(mine, { $set: { state: 'failed', note: '', error: known(e), finishedAt: new Date() } });
  }
}
