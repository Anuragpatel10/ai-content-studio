/**
 * One small job at each real service, started by hand: npm run test:real -w movie
 * A service that is not running or has no key is skipped, and the reason is shown. Runway and Gemini cost money, so they also need MOVIE_REAL_PAID=1.
 * The studio's own database is used for one thing only: the lock of the graphics card, so that this never works next to a job of the studio.
 * Results go to a temporary folder, whose path is shown, so that you can look at them.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import mongoose from 'mongoose';
import { databaseUri } from '../../../server/src/core/db.js';
import { config } from '../../src/config.ts';
import { Lock } from '../../src/db.ts';
import type { PaidJob } from '../../src/db.ts';
import { Lost } from '../../src/errors.ts';
import { withGpu } from '../../src/gpu.ts';
import { comfyui } from '../../src/providers/image.ts';
import { hunyuan3d, makeModel, trellis } from '../../src/providers/model3d.ts';
import type { ImageTo3DProvider } from '../../src/providers/model3d.ts';
import { comfyVideo, gemini, runway } from '../../src/providers/video.ts';
import type { VideoProvider } from '../../src/providers/video.ts';
import { rasterize } from '../../src/raster.ts';
import { newTrace, traced } from '../../src/trace.ts';

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'movie-real-')); const MIN = 60_000; const wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms); });
const no = async (p: { status(): Promise<{ ready: boolean; note: string }> }) => { const s = await p.status(); return s.ready ? false : s.note; };
const paid = (p: VideoProvider, key: string) => (process.env.MOVIE_REAL_PAID !== '1' ? 'This costs money. Set MOVIE_REAL_PAID=1 to allow it' : key ? false : 'Its key is not set in server/.env');
const skip = { image: await no(comfyui), clip: await no(comfyVideo), hunyuan: await no(hunyuan3d), trellis: await no(trellis), runway: paid(runway, config.runwayKey), gemini: paid(gemini, config.geminiKey) };
const local = [[skip.image, config.comfyRemote], [skip.clip, config.comfyRemote], [skip.hunyuan, config.hunyuanRemote], [skip.trellis, config.trellisRemote]].some(([s, remote]) => !s && !remote);
if (local) await mongoose.connect(databaseUri(), { serverSelectionTimeoutMS: 5000 });
after(async () => { await mongoose.disconnect(); if (fs.readdirSync(out).length) console.log(`The results are in ${out}`); else fs.rmdirSync(out); });

const costs: { usd?: number; credits?: number }[] = [];
const hooks = (signal = new AbortController().signal) => ({ signal, progress() {}, log: (m: string) => { console.log(`  ${m}`); }, cost: async (c: { usd?: number; credits?: number }) => { costs.push(c); } });
/** Measured like a task of a film. */
async function measured<T>(t: { diagnostic(m: string): void }, work: () => Promise<T>) { const x = newTrace(); const at = Date.now(); const r = await traced(x, work); t.diagnostic(`${Math.round((Date.now() - at) / 1000)} s${x.vram ? `, at most ${x.vram.peakGb} of ${x.vram.totalGb} GB of video memory` : ''}`); return r; }
async function picture() {
  const f = path.join(out, 'toy.png'); if (!fs.existsSync(f)) fs.writeFileSync(f, (await rasterize(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#fff"/><defs><radialGradient id="g" cx=".35" cy=".3"><stop offset="0" stop-color="#ffd27a"/><stop offset="1" stop-color="#c9721b"/></radialGradient></defs><ellipse cx="256" cy="340" rx="120" ry="110" fill="url(#g)"/><circle cx="256" cy="180" r="85" fill="url(#g)"/><circle cx="185" cy="110" r="32" fill="url(#g)"/><circle cx="327" cy="110" r="32" fill="url(#g)"/><circle cx="228" cy="170" r="9" fill="#222"/><circle cx="284" cy="170" r="9" fill="#222"/><ellipse cx="256" cy="205" rx="18" ry="12" fill="#5b2f0a"/></svg>'], 512))[0]);
  return f;
}
/** Stops a job after a few seconds. The next one must wait until the server is idle. */
async function stopped(t: { diagnostic(m: string): void }, start: (signal: AbortSignal) => Promise<unknown>) {
  const stop = new AbortController(); let ended = false; const job = start(stop.signal).then(() => { ended = true; }, () => {}); await wait(6000); stop.abort(new Error('stopped by the test')); await job;
  if (ended) return t.diagnostic('It was finished before it could be stopped, so the stop was not tested');
  const at = Date.now(); const said: string[] = []; await withGpu({ vramGb: 0.1, note: 'Test: the next job', signal: AbortSignal.timeout(25 * MIN), onWait: (w) => { said.push(w); } }, async () => {}, { patienceMs: 25 * MIN });
  t.diagnostic(`The next job waited ${Math.round((Date.now() - at) / 1000)} s${said.length ? `: ${said.join('; ')}` : ''}`); assert.equal((await Lock.findById('gpu').lean())?.guest ?? null, null);
}

const drawing = (steps: AbortSignal) => comfyui.generate({ subject: 'toy bear', prompt: 'a toy bear on a plain white background', negative: 'text', views: [{ name: 'front', prompt: 'front view' }], width: 512, height: 512, seed: 7, colors: [] }, hooks(steps));
test('ComfyUI: one picture', { skip: skip.image, timeout: 15 * MIN }, async (t) => { const [p] = await measured(t, () => drawing(new AbortController().signal)); assert.equal(p.png.toString('latin1', 1, 4), 'PNG'); fs.writeFileSync(path.join(out, 'comfyui.png'), p.png); });
test('ComfyUI: a stopped picture', { skip: skip.image || (config.comfyRemote && 'It runs on another computer'), timeout: 30 * MIN }, (t) => stopped(t, drawing));
const clip = { prompt: 'A toy bear waves on a wooden table, soft daylight', width: 1280, height: 720, fps: 24, seed: 7 };
test('ComfyUI: one second of video', { skip: skip.clip, timeout: 60 * MIN }, async (t) => { const r = await measured(t, () => comfyVideo.generate({ ...clip, seconds: 1, to: path.join(out, 'comfyui.mp4') }, hooks())); assert.ok(r.sec >= 0.9); });

for (const [p, why, remote] of [[hunyuan3d, skip.hunyuan, config.hunyuanRemote], [trellis, skip.trellis, config.trellisRemote]] as [ImageTo3DProvider, string | false, boolean][]) {
  const make = async (name: string, signal?: AbortSignal) => { const image = await picture(); return makeModel(p, { subject: 'toy bear', image, seed: 3, tmp: out }, path.join(out, `${name}.glb`), hooks(signal)); };
  test(`${p.name}: one model`, { skip: why, timeout: 40 * MIN }, async (t) => { const r = await measured(t, () => make(p.id)); assert.equal(r.report.ok, true); t.diagnostic(JSON.stringify(r.report).slice(0, 300)); });
  test(`${p.name}: a stopped model`, { skip: why || (remote && 'It runs on another computer'), timeout: 40 * MIN }, (t) => stopped(t, (signal) => make(`${p.id}-stopped`, signal)));
}

/** The shortest clip, stopped once as if the studio restarted, so that one price also shows that the job is followed and not paid twice. */
for (const [p, why] of [[runway, skip.runway], [gemini, skip.gemini]] as [VideoProvider, string | false][]) {
  test(`${p.name}: the shortest clip, with a restart in between`, { skip: why, timeout: 40 * MIN }, async (t) => {
    process.env.MOVIE_VIDEO_PROVIDER = p.id; costs.length = 0; const r = { ...clip, seconds: p.capabilities.seconds[0], to: path.join(out, `${p.id}.mp4`) }; const price = p.estimate(r); t.diagnostic(`Expected: $${price.usd} and ${price.credits} credits`);
    let kept: PaidJob | null = null; const jobs = new Set<string>(); let started = () => {}; const accepted = new Promise<void>((ok) => { started = ok; });
    const run = (stop: AbortController) => p.generate(r, { ...hooks(stop.signal), paid: { now: kept, async save(j) { kept = structuredClone(j); this.now = j; if (j) jobs.add(j.token); if (j?.state === 'started') started(); } } });
    const first = new AbortController(); const one = run(first).then((x) => x, (e) => { if (e instanceof Lost) return null; throw e; });
    await Promise.race([accepted, one]); first.abort(new Lost('restart', true)); const made = (await one) ?? await run(new AbortController());
    assert.ok(made.sec >= r.seconds - 0.5); assert.equal(jobs.size, 1, 'one job was sent'); assert.equal(costs.length, 1, 'and counted once'); t.diagnostic(`Counted: ${JSON.stringify(costs[0])}`);
  });
}
