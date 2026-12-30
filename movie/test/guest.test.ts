/** The next job on the graphics card waits until a local server has really finished with a job that was stopped. Stand-in servers, no real card. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before, beforeEach } from 'node:test';
import { server, testDb, tinyGlb, until } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>; let G: typeof import('../src/gpu.ts'); let D: typeof import('../src/db.ts'); let M: typeof import('../src/providers/model3d.ts'); let I: typeof import('../src/providers/image.ts'); let picture: string;
before(async () => {
  Object.assign(process.env, { HUNYUAN3D_VRAM_GB: '0.1', TRELLIS_VRAM_GB: '0.1', COMFYUI_VRAM_GB: '0.1', COMFYUI_POLL_MS: '5' }); for (const k of ['HUNYUAN3D', 'TRELLIS', 'COMFYUI']) process.env[`${k}_REMOTE`] = '0';
  db = await testDb('guest'); [G, D, M, I] = await Promise.all([import('../src/gpu.ts'), import('../src/db.ts'), import('../src/providers/model3d.ts'), import('../src/providers/image.ts')]); picture = path.join(db.tmp, 'p.png'); fs.writeFileSync(picture, 'x');
});
after(() => db.stop());
beforeEach(async () => { await D.Lock.deleteMany({}); });
const json = (r: any, x: unknown, code = 200) => { r.writeHead(code, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(x)); };
const hooks = (signal: AbortSignal) => ({ signal, progress() {}, log() {}, cost: async () => {} });
const model = () => ({ subject: 'rabbit', image: picture, seed: 3, tmp: db.tmp }); const wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms); });
const guest = async () => (await D.Lock.findById('gpu').lean())?.guest ?? null;
/** The next job, and what it said while it waited. */
function next(signal = new AbortController().signal) { const waits: string[] = []; let ran = false; const done = G.withGpu({ vramGb: 0.1, note: 'Next', signal, onWait: (w) => { waits.push(w); } }, async () => { ran = true; }, { probe: async () => null, pollMs: 10 }); return { waits, done, ran: () => ran }; }

/** Hunyuan3D: no way to cancel. `busy` is what the server really does. */
async function hunyuan() {
  const st = { busy: false, forgets: false, finish: false }; const glb = tinyGlb().toString('base64');
  const s = await server((q, _b, r) => { if (q.url === '/send') { st.busy = true; return json(r, { uid: 'u-1' }); } if (q.url!.startsWith('/status/')) return st.forgets ? json(r, { detail: 'Task not found' }, 404) : json(r, st.busy && !st.finish ? { status: 'processing' } : { status: 'completed', model_base64: glb }); return json(r, {}); });
  process.env.HUNYUAN3D_URL = s.url; return { s, st };
}
const cancelled = async (p: import('../src/providers/model3d.ts').ImageTo3DProvider, busy: () => boolean) => { const stop = new AbortController(); const job = M.makeModel(p, model(), path.join(db.tmp, `${p.id}-${Date.now()}.glb`), hooks(stop.signal), { pollMs: 10 }); const end = assert.rejects(job, /stop/); await until('the server works', async () => busy() && !!(await guest())); await wait(30); stop.abort(new Error('stop')); await end; };

test('Hunyuan3D: after a cancel the next job waits until the server is done, and says why', async () => {
  const { s, st } = await hunyuan(); await cancelled(M.hunyuan3d, () => st.busy); assert.equal((await guest())!.job, 'u-1');
  const n = next(); await until('the reason', async () => n.waits.length > 0); await wait(80); assert.equal(n.ran(), false); assert.match(n.waits[0], /Hunyuan3D is still busy/);
  st.busy = false; await n.done; assert.equal(n.ran(), true); assert.equal(await guest(), null); s.close();
});
test('Hunyuan3D: a server that forgot the job, stopped, or never answers rightly does not block for ever', async () => {
  const a = await hunyuan(); await cancelled(M.hunyuan3d, () => a.st.busy); a.st.forgets = true; await next().done; a.s.close();
  const b = await hunyuan(); await cancelled(M.hunyuan3d, () => b.st.busy); b.s.close(); await next().done; // it was closed: nothing uses the card
  const c = await hunyuan(); await D.Lock.create({ _id: 'gpu', owner: 'dead', until: new Date(0), note: '', guest: { provider: 'hunyuan3d', job: 'old', since: new Date(Date.now() - 21 * 60_000) } }).catch(() => D.Lock.updateOne({ _id: 'gpu' }, { guest: { provider: 'hunyuan3d', job: 'old', since: new Date(Date.now() - 21 * 60_000) } }));
  c.st.busy = true; await next().done; c.s.close();
});
test('after a crash the note is still there, and a waiting job can be cancelled without losing it', async () => {
  const { s, st } = await hunyuan(); st.busy = true; await D.Lock.create({ _id: 'gpu', owner: 'dead', until: new Date(Date.now() - 1), note: 'x', guest: { provider: 'hunyuan3d', job: 'u-1', since: new Date() } });
  const stop = new AbortController(); const n = next(stop.signal); const end = assert.rejects(n.done, /enough/); await until('waiting', async () => n.waits.length > 0); stop.abort(new Error('enough')); await end; assert.equal(n.ran(), false); assert.equal((await guest())!.job, 'u-1'); assert.equal(await G.gpuHolder(), null, 'the lock is free again');
  st.busy = false; await next().done; assert.equal(await guest(), null); s.close();
});
test('a job that ends normally, or is refused, leaves nothing to wait for', async () => {
  const { s, st } = await hunyuan(); st.finish = true; await M.makeModel(M.hunyuan3d, model(), path.join(db.tmp, 'ok.glb'), hooks(new AbortController().signal), { pollMs: 5 }); assert.equal(await guest(), null); s.close();
  const no = await server((_q, _b, r) => json(r, { detail: 'too many' }, 422)); process.env.HUNYUAN3D_URL = no.url; await assert.rejects(M.makeModel(M.hunyuan3d, model(), path.join(db.tmp, 'no.glb'), hooks(new AbortController().signal), { pollMs: 5 }), /422/); assert.equal(await guest(), null); no.close();
});
test('TRELLIS: a cancel interrupts it, and the next job waits until it is no longer busy', async () => {
  let busy = false; const s = await server((q, _b, r) => { if (q.url === '/generate_no_preview') { busy = true; return; } if (q.url === '/interrupt') { setTimeout(() => { busy = false; }, 120); return json(r, {}); } return json(r, { status: 'running', busy, progress: 10 }); }); process.env.TRELLIS_URL = s.url;
  await cancelled(M.trellis, () => busy); assert.ok(s.seen.some((x) => x.url === '/interrupt' && x.method === 'POST')); assert.equal(busy, true);
  const n = next(); await n.done; assert.equal(busy, false); assert.match(n.waits[0], /TRELLIS is still busy/); s.close();
});
test('ComfyUI: work left by a crash is cancelled, other people’s work is not touched', async () => {
  let running: any[] = [[1, 'mine', {}, { client_id: 'movie-studio' }, []]]; let pending: any[] = [[2, 'mine2', {}, { client_id: 'movie-studio' }, []], [3, 'theirs', {}, { client_id: 'browser' }, []]]; const bodies: any[] = [];
  const s = await server((q, b, r) => { if (q.method === 'POST') { const x = JSON.parse(b.toString()); bodies.push(x); if (x.delete) pending = pending.filter((p) => !x.delete.includes(p[1])); if (x.prompt_id) setTimeout(() => { running = []; }, 60); return json(r, {}); } return json(r, { queue_running: running, queue_pending: pending }); }); process.env.COMFYUI_URL = s.url;
  await D.Lock.create({ _id: 'gpu', owner: 'dead', until: new Date(0), note: '', guest: { provider: 'comfyui', job: '', since: new Date() } });
  const n = next(); await n.done; assert.equal(running.length, 0); assert.deepEqual(pending.map((p) => p[1]), ['theirs']); assert.ok(bodies.every((x) => !JSON.stringify(x).includes('theirs'))); assert.match(n.waits[0], /ComfyUI is still busy/); s.close();
});
test('3D scenes take the lock only when the browser draws on the card', async () => {
  const R = await import('../src/render.ts'); const signal = new AbortController().signal; const r = { note: 'Rendering', signal };
  assert.deepEqual(['ANGLE (Mesa, llvmpipe (LLVM 22.1.2 256 bits), OpenGL ES 3.2)', 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4060)', 'ANGLE (Microsoft Corporation, D3D12 (NVIDIA GeForce RTX 4060), OpenGL 4.6)'].map(R.software), [true, true, false, false]);
  await D.Lock.updateOne({ _id: 'gpu' }, { owner: 'x', note: 'a clip', until: new Date(Date.now() + 300) }, { upsert: true });
  assert.equal(await R.onStage(r, async () => 'now', async () => false), 'now'); assert.equal(await G.gpuHolder(), 'a clip', 'drawing on the processor waits for nobody');
  assert.equal(await R.onStage(r, async () => G.gpuHolder(), async () => true), 'Rendering');
});
