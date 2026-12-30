/** Which tool `auto` takes: the rules, what is learned from the runs, and the choice inside a film. */
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import mongoose from 'mongoose';
import type { Candidate, Known, Measured } from '../src/providers/choose.ts';
import { fakeAgents, server, testDb, until } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>; let C: typeof import('../src/providers/choose.ts'); let D: typeof import('../src/db.ts'); let M: typeof import('../src/providers/model3d.ts'); let T: typeof import('../src/trace.ts');
before(async () => { db = await testDb('choose'); [C, D, M, T] = await Promise.all([import('../src/providers/choose.ts'), import('../src/db.ts'), import('../src/providers/model3d.ts'), import('../src/trace.ts')]); });
after(() => db.stop());
const now = Date.parse('2026-12-30T12:00:00Z');
const tool = (id: string, gpuGb = 0, ready = true): Candidate => ({ id, name: id, ready, gpuGb });
const past = (o: Partial<Measured>): Measured => ({ done: 0, failed: 0, row: 0, lastFailed: null, typicalMs: null, peakGb: null, totalGb: null, ...o });
const failing = past({ failed: 2, row: 2, lastFailed: new Date(now - 60_000) });
const known = (o: Partial<Known> = {}): Known => ({ measured: {}, card: null, busy: false, limit: 83, film: null, now, ...o });
const gpu = (freeGb: number, temp: number | null = 50, totalGb = 8) => ({ name: 'Test', totalGb, freeGb, temp });
const images = [tool('card'), tool('claude'), tool('comfyui', 6)]; const models = [tool('hunyuan3d', 6), tool('trellis', 7), tool('procedural')];

test('without measurements the usual order holds', () => {
  assert.equal(C.decide('image', images, known())!.id, 'comfyui'); assert.equal(C.decide('image-to-3d', models, known())!.id, 'hunyuan3d');
  assert.deepEqual(C.decide('image', [tool('comfyui', 6, false), tool('claude'), tool('card')], known()), { id: 'claude', why: C.ONLY, passed: false });
  const none = C.decide('image', [tool('claude', 0, false), tool('card')], known())!; assert.equal(none.id, 'card'); assert.match(none.why, /stands in/);
  assert.equal(C.decide('video', [tool('comfyui', 6, false)], known()), null);
  assert.equal(C.decide('video', [tool('comfyui', 6, false), tool('runway')], known()), null, 'a paid tool is never taken');
});
test('a tool that keeps failing makes room, and gets another chance later', () => {
  const c = C.decide('image', images, known({ measured: { comfyui: failing } }))!; assert.deepEqual([c.id, c.passed], ['claude', true]); assert.match(c.why, /comfyui failed the last 2 times/);
  assert.equal(C.decide('image', images, known({ measured: { comfyui: { ...failing, row: 1 } } }))!.id, 'comfyui', 'one failure can be bad luck');
  assert.equal(C.decide('image', images, known({ measured: { comfyui: { ...failing, lastFailed: new Date(now - 7 * 3600_000) } } }))!.id, 'comfyui');
});
test('a stand-in never takes the place of a real tool that is ready', () => {
  const one = C.decide('image', [tool('comfyui', 6), tool('card')], known({ measured: { comfyui: failing }, card: gpu(1, 82) }))!; assert.equal(one.id, 'comfyui'); assert.match(one.why, /failed the last 2 times/);
  assert.equal(C.decide('image-to-3d', models, known({ measured: { hunyuan3d: failing, trellis: failing } }))!.id, 'hunyuan3d');
});
test('a tool that needs more memory than the card has is passed over', () => {
  const c = C.decide('image', [tool('comfyui', 12), tool('claude'), tool('card')], known({ card: gpu(7) }))!; assert.equal(c.id, 'claude'); assert.match(c.why, /12 GB.*8 GB/);
});
test('heat and free memory decide only between tools of the same quality', () => {
  assert.equal(C.decide('image', images, known({ card: gpu(1, 82) }))!.id, 'comfyui', 'it waits; the pictures do not get worse');
  const cloud = [tool('hunyuan3d', 6), tool('trellis'), tool('procedural')];
  const hot = C.decide('image-to-3d', cloud, known({ card: gpu(7.5, 80) }))!; assert.equal(hot.id, 'trellis'); assert.match(hot.why, /80°C/);
  assert.equal(C.decide('image-to-3d', cloud, known({ card: gpu(7.5, 60) }))!.id, 'hunyuan3d');
  const full = C.decide('image-to-3d', [tool('hunyuan3d', 6), tool('trellis', 3)], known({ card: gpu(4) }))!; assert.equal(full.id, 'trellis'); assert.match(full.why, /4 GB is free/);
  assert.equal(C.decide('image-to-3d', [tool('hunyuan3d', 6), tool('trellis', 3)], known({ card: gpu(4), busy: true }))!.id, 'hunyuan3d', 'the memory is in use by the studio itself');
});
test('speed decides after enough jobs, for a clear difference, and not against quality', () => {
  const m = (a: number, b: number, done = 3) => ({ hunyuan3d: past({ done, typicalMs: a }), trellis: past({ done, typicalMs: b }) });
  const c = C.decide('image-to-3d', models, known({ measured: m(600_000, 120_000) }))!; assert.equal(c.id, 'trellis'); assert.match(c.why, /2 minutes, and hunyuan3d takes 10 minutes/);
  assert.equal(C.decide('image-to-3d', models, known({ measured: m(600_000, 120_000, 2) }))!.id, 'hunyuan3d'); assert.equal(C.decide('image-to-3d', models, known({ measured: m(130_000, 120_000) }))!.id, 'hunyuan3d');
  assert.equal(C.decide('image', images, known({ measured: { comfyui: past({ done: 9, typicalMs: 900_000 }), claude: past({ done: 9, typicalMs: 10_000 }) } }))!.id, 'comfyui');
});
test('a film keeps its tool, unless that one stops working', () => {
  assert.equal(C.decide('image', images, known({ film: 'claude' }))!.id, 'claude'); assert.equal(C.decide('image', images, known({ film: 'card' }))!.id, 'comfyui', 'but not a placeholder');
  const c = C.decide('image', images, known({ film: 'claude', measured: { claude: failing } }))!; assert.deepEqual([c.id, c.passed], ['comfyui', true]); assert.match(c.why, /claude failed/);
});
test('the runs: median without the wait, failures in a row, peak memory; stopped ones do not count', () => {
  const at = (m: number) => new Date(now + m * 60_000); const r = (m: number, status: any, ms: number, o = {}) => ({ status, ms, gpuWaitMs: 0, vram: null, startedAt: at(m), finishedAt: at(m + 1), ...o });
  const m = C.measure([r(1, 'done', 1000), r(2, 'done', 9000, { gpuWaitMs: 6000, vram: { peakGb: 6.5, totalGb: 8 } }), r(3, 'done', 5000), r(4, 'failed', 10), r(5, 'cancelled', 1), r(6, 'failed', 10), r(7, 'interrupted', 1)]);
  assert.deepEqual(m, { done: 3, failed: 2, row: 2, lastFailed: at(7), typicalMs: 3000, peakGb: 6.5, totalGb: 8 });
});
test('in a film: the second failure of a tool gives the next try to the other one, and the reason is kept', async () => {
  const up = await server((_q, _b, r) => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end('{}'); });
  Object.assign(process.env, { HUNYUAN3D_URL: up.url, TRELLIS_URL: up.url, HUNYUAN3D_REMOTE: '1', TRELLIS_REMOTE: '1' });
  const O = await import('../src/orchestrator.ts'); const Q = await import('../src/queue.ts'); const tried: string[] = [];
  const orch = new O.Orchestrator({ queue: new Q.LocalQueue(() => ({ llm: 1, cpu: 1, gpu: 1, blender: 1, render: 1 })), agents: fakeAgents(async (_i, ctx) => {
    const c = await M.modelChoice(ctx.project._id); T.choseTool({ category: 'image-to-3d', id: c.id, why: c.why }); tried.push(c.id); if (c.id === 'hunyuan3d') throw new Error('out of memory'); return { value: 1 };
  }) });
  const p = await orch.create({ title: 'Choice', prompt: 'x', auto: true }); await orch.start(); await orch.begin(p._id);
  await until('the film', async () => (await D.Project.findById(p._id).lean())!.status === 'completed'); assert.deepEqual(tried, ['hunyuan3d', 'hunyuan3d', 'trellis']);
  const last = await until('its record', () => D.TaskRun.findOne({ project: p._id, status: 'done', 'tool.id': 'trellis' }).lean()); assert.match(last.tool!.why, /Hunyuan3D failed the last 2 times/);
  // The list for the page tells the same, and a tool that was named stays, also when it fails.
  const { providerList } = await import('../src/providers/registry.ts'); const of = async (id: string) => (await providerList()).find((x) => x.category === 'image-to-3d' && x.id === id)!;
  const t = await of('trellis'); assert.ok(t.active); assert.match(t.why!, /Hunyuan3D failed/); const h = await of('hunyuan3d'); assert.deepEqual([h.active, h.why, h.measured!.failed], [false, undefined, 2]);
  process.env.MOVIE_MODEL3D_PROVIDER = 'hunyuan3d'; const named = await M.modelChoice(p._id); assert.deepEqual([named.id, named.why], ['hunyuan3d', C.NAMED]); assert.equal((await of('hunyuan3d')).why, C.NAMED); delete process.env.MOVIE_MODEL3D_PROVIDER;
  // Records that cannot be read bring back the usual order.
  const real = D.TaskRun.find; const say = console.error; console.error = () => {}; (D.TaskRun as any).find = () => { throw new Error('no database'); };
  try { assert.equal((await M.modelChoice(p._id)).id, 'hunyuan3d'); } finally { (D.TaskRun as any).find = real; console.error = say; }
  await orch.stop(); up.close(); assert.equal(mongoose.connection.readyState, 1);
});
