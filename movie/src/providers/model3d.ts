/** Image-to-3D behind one interface: Hunyuan3D and TRELLIS servers, the Tripo cloud, or the built-in model kit in Blender. */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { blender } from '../blender.ts';
import { config } from '../config.ts';
import type { CharacterDesign } from '../contracts.ts';
import { FatalError, sleep } from '../errors.ts';
import { inspectGlb } from '../glb.ts';
import type { GlbReport } from '../glb.ts';
import { withGpu } from '../gpu.ts';
import { call, reachable } from './http.ts';
import type { Hooks } from './image.ts';

export type ViewName = 'front' | 'left' | 'back' | 'right';
export interface ModelRequest { subject: string; image?: string; views?: Partial<Record<ViewName, string>>; seed: number; design?: CharacterDesign; tmp: string }
export interface JobStatus { state: 'queued' | 'running' | 'done' | 'failed'; progress: number; error?: string; result?: unknown }
export interface ImageTo3DProvider {
  id: string; name: string; procedural: boolean; label: string; multiView: boolean; /** Time between status requests. */ pollMs?: number; usesGpu(): boolean; vramGb: number;
  status(): Promise<{ ready: boolean; note: string }>;
  /** Both return a job id. */
  generateModel(r: ModelRequest, h: Hooks): Promise<string>;
  generateMultiViewModel(r: ModelRequest, h: Hooks): Promise<string>;
  getJobStatus(job: string, h: Hooks): Promise<JobStatus>;
  /** Save the finished model and return what is known about it, such as joint positions. */
  downloadModel(job: string, status: JobStatus, to: string, h: Hooks): Promise<Record<string, unknown>>;
  validateModel(file: string): Promise<GlbReport>;
}
const b64 = async (f: string) => (await fsp.readFile(f)).toString('base64');
const need = (r: ModelRequest) => { const f = r.image ?? r.views?.front; if (!f) throw new FatalError(`There is no picture of ${r.subject}`); return f; };
const json = (body: unknown) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const setting = (name: string, fallback: number) => Number(process.env[name]) || fallback;

/**
 * api_server.py of Hunyuan3D-2 and 2.1: POST /send, then GET /status/{uid}. It takes one picture.
 * 2.1 answers /health, can ask for a key, and allows 30 requests a minute. 2.0 has none of these, and after a crash it says "processing" for ever.
 */
const hunyuanAuth = (): Record<string, string> => (config.hunyuanKey ? { Authorization: `Bearer ${config.hunyuanKey}` } : {});
const hunyuanStart = new Map<string, number>();
export const hunyuan3d: ImageTo3DProvider = {
  id: 'hunyuan3d', name: 'Hunyuan3D', procedural: false, label: 'AI 3D model from Hunyuan3D', multiView: false, pollMs: 3000, usesGpu: () => !config.hunyuanRemote, vramGb: setting('HUNYUAN3D_VRAM_GB', 6),
  async status() { return (await reachable(`${config.hunyuanUrl}/health`)) || (await reachable(`${config.hunyuanUrl}/openapi.json`)) ? { ready: true, note: config.hunyuanUrl } : { ready: false, note: `Not running at ${config.hunyuanUrl}` }; },
  async generateModel(r, h) {
    const body = { image: await b64(need(r)), seed: r.seed, octree_resolution: setting('HUNYUAN3D_OCTREE', 256), num_inference_steps: setting('HUNYUAN3D_STEPS', 5), guidance_scale: 5, face_count: 40000, texture: process.env.HUNYUAN3D_TEXTURE === '1', type: 'glb' };
    const j: any = await (await call('Hunyuan3D', `${config.hunyuanUrl}/send`, { ...json(body), headers: { 'Content-Type': 'application/json', ...hunyuanAuth() }, signal: h.signal })).json();
    if (!j.uid) throw new Error('Hunyuan3D did not return a job');
    hunyuanStart.set(j.uid, Date.now());
    return j.uid;
  },
  async generateMultiViewModel(r, h) { h.log('Hunyuan3D takes one picture, so only the front view is used', 'warn'); return this.generateModel(r, h); },
  async getJobStatus(job, h) {
    const j: any = await (await call('Hunyuan3D', `${config.hunyuanUrl}/status/${encodeURIComponent(job)}`, { headers: hunyuanAuth(), signal: h.signal })).json();
    if (j.status === 'completed') return { state: 'done', progress: 1, result: j.model_base64 };
    if (j.status === 'error') return { state: 'failed', progress: 0, error: j.message ?? 'unknown error' };
    const minutes = setting('HUNYUAN3D_TIMEOUT_MIN', 20);
    if (Date.now() - (hunyuanStart.get(job) ?? Date.now()) > minutes * 60_000) return { state: 'failed', progress: 0, error: `no model after ${minutes} minutes. Look at the server's own log` };
    return { state: 'running', progress: j.status === 'texturing' ? 0.7 : 0.4 };
  },
  async downloadModel(_job, s, to) { await fsp.writeFile(to, Buffer.from(String(s.result), 'base64')); return {}; },
  validateModel: inspectGlb,
};

/** trellis-stable-projectorz (FastAPI). It works on one model at a time, and the request stays open until the model is ready. */
interface TrellisJob { done: boolean; detached?: boolean; error?: unknown; url?: string }
const trellisJobs = new Map<string, TrellisJob>();
let trellisCount = 0;
const trellisUrl = (p: string) => new URL(p, `${config.trellisUrl}/`).href;
function trellisRun(route: string, form: FormData, h: Hooks) {
  const id = `trellis-${++trellisCount}`;
  const job: TrellisJob = { done: false };
  trellisJobs.set(id, job);
  call('TRELLIS', trellisUrl(route), { method: 'POST', body: form, signal: h.signal, timeoutMs: 30 * 60_000 }).then((r) => r.json()).then((j: any) => { job.url = j.model_url ?? '/download/model'; job.done = true; }, (e) => {
    // Node stops waiting after five minutes without an answer, while the server works on. Its status then tells when it is ready.
    if (String((e as Error).message).includes('HEADERS_TIMEOUT')) job.detached = true; else { job.error = e; job.done = true; }
  });
  return id;
}
const settingsForm = (r: ModelRequest) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ seed: r.seed, ss_guidance_strength: 7.5, ss_sampling_steps: 12, slat_guidance_strength: 3, slat_sampling_steps: 12, mesh_simplify_ratio: 0.95, texture_size: 1024, output_format: 'glb' })) f.set(k, String(v));
  return f;
};
export const trellis: ImageTo3DProvider = {
  id: 'trellis', name: 'TRELLIS', procedural: false, label: 'AI 3D model from TRELLIS', multiView: true, usesGpu: () => !config.trellisRemote, vramGb: setting('TRELLIS_VRAM_GB', 7),
  async status() { return (await reachable(trellisUrl('ping'))) ? { ready: true, note: config.trellisUrl } : { ready: false, note: `Not running at ${config.trellisUrl}` }; },
  async generateModel(r, h) { const f = settingsForm(r); f.set('image_base64', await b64(need(r))); return trellisRun('generate_no_preview', f, h); },
  async generateMultiViewModel(r, h) {
    const views = Object.values(r.views ?? {});
    if (views.length < 2) return this.generateModel(r, h);
    const f = settingsForm(r);
    for (const v of views) f.append('image_list_base64', await b64(v!));
    return trellisRun('generate_multi_no_preview', f, h);
  },
  async getJobStatus(job, h) {
    const j = trellisJobs.get(job);
    if (!j) return { state: 'failed', progress: 0, error: 'the job was lost in a restart' };
    if (j.done) { trellisJobs.delete(job); return j.error ? { state: 'failed', progress: 0, error: String((j.error as Error).message) } : { state: 'done', progress: 1, result: j.url }; }
    const s: any = await call('TRELLIS', trellisUrl('status'), { signal: h.signal }).then((r) => r.json()).catch(() => ({}));
    if (j.detached && s.busy === false) { trellisJobs.delete(job); return s.progress === 100 ? { state: 'done', progress: 1, result: '/download/model' } : { state: 'failed', progress: 0, error: s.message ?? 'unknown error' }; }
    return { state: 'running', progress: (s.progress ?? 0) / 100 };
  },
  async downloadModel(_job, s, to, h) { await fsp.writeFile(to, Buffer.from(await (await call('TRELLIS', trellisUrl(String(s.result)), { signal: h.signal, timeoutMs: 5 * 60_000 })).arrayBuffer())); return {}; },
  validateModel: inspectGlb,
};

/** Tripo's paid cloud API (v3). It is only used when chosen by name, because every model costs credits. */
const tripoCall = async (p: string, h: Hooks, init: RequestInit = {}) => {
  if (!config.tripoKey) throw new FatalError('TRIPO_API_KEY is not set in server/.env');
  const j: any = await (await call('Tripo', `${config.tripoUrl}${p}`, { ...init, headers: { ...init.headers, Authorization: `Bearer ${config.tripoKey}` }, signal: h.signal })).json();
  if (j.code !== 0) throw new FatalError(`Tripo refused the request: ${j.message ?? `code ${j.code}`}`);
  return j.data;
};
const tripoFile = async (file: string, h: Hooks) => {
  const f = new FormData();
  f.set('file', new Blob([new Uint8Array(await fsp.readFile(file))], { type: 'image/png' }), path.basename(file));
  return (await tripoCall('/files', h, { method: 'POST', body: f })).file_token as string;
};
const TRIPO_FAILED = ['failed', 'cancelled', 'canceled', 'banned', 'expired', 'unknown'];
export const tripo: ImageTo3DProvider = {
  id: 'tripo', name: 'Tripo (cloud, paid)', procedural: false, label: 'AI 3D model from Tripo', multiView: true, usesGpu: () => false, vramGb: 0,
  async status() { return config.tripoKey ? { ready: true, note: `${config.tripoModel}. Costs credits; used only when chosen` } : { ready: false, note: 'TRIPO_API_KEY is not set' }; },
  async generateModel(r, h) { return (await tripoCall('/generation/image-to-model', h, json({ input: await tripoFile(need(r), h), model: config.tripoModel, texture: true, pbr: true }))).task_id; },
  async generateMultiViewModel(r, h) {
    const views = Object.entries(r.views ?? {});
    if (views.length < 2 || !r.views?.front) return this.generateModel(r, h);
    const inputs = await Promise.all(views.map(async ([k, f]) => ({ [k]: await tripoFile(f!, h) })));
    return (await tripoCall('/generation/multiview-to-model', h, json({ inputs, model: config.tripoModel, texture: true, pbr: true }))).task_id;
  },
  async getJobStatus(job, h) {
    const d = await tripoCall(`/tasks/${encodeURIComponent(job)}`, h);
    if (d.status === 'success') return { state: 'done', progress: 1, result: d };
    if (TRIPO_FAILED.includes(d.status)) return { state: 'failed', progress: 0, error: `the task was ${d.status}` };
    return { state: d.status === 'queued' ? 'queued' : 'running', progress: (d.progress ?? 0) / 100 };
  },
  async downloadModel(_job, s, to, h) {
    const d: any = s.result;
    if (!d.output?.model_url) throw new Error('Tripo finished without a model');
    await fsp.writeFile(to, Buffer.from(await (await call('Tripo', d.output.model_url, { signal: h.signal, timeoutMs: 5 * 60_000 })).arrayBuffer()));
    if (d.credits_consumed) await h.cost({ credits: Number(d.credits_consumed) });
    return { credits: d.credits_consumed };
  },
  validateModel: inspectGlb,
};

/** No AI: Blender builds the figure from the design (species, colours, proportions). */
const kitJobs = new Map<string, { file: string; landmarks: unknown }>();
export const modelKit: ImageTo3DProvider = {
  id: 'procedural', name: 'Built-in model kit', procedural: true, label: 'Procedural 3D model built from code in Blender, not AI-generated', multiView: false, usesGpu: () => false, vramGb: 0,
  async status() { return { ready: true, note: 'Used when no image-to-3D model is available' }; },
  async generateModel(r, h) {
    if (!r.design) throw new FatalError('The model kit needs a character design');
    const file = path.join(r.tmp, 'kit.glb');
    const out = await blender('procedural', { kind: 'character', design: r.design, out: file }, { tmp: r.tmp, signal: h.signal, log: h.log });
    kitJobs.set(file, { file, landmarks: out.landmarks });
    return file;
  },
  async generateMultiViewModel(r, h) { return this.generateModel(r, h); },
  async getJobStatus(job) { return kitJobs.has(job) ? { state: 'done', progress: 1 } : { state: 'failed', progress: 0, error: 'the model is gone' }; },
  async downloadModel(job, _s, to) { const j = kitJobs.get(job)!; kitJobs.delete(job); await fsp.copyFile(j.file, to); return { landmarks: j.landmarks }; },
  validateModel: inspectGlb,
};

export const MODEL_PROVIDERS: Record<string, ImageTo3DProvider> = { hunyuan3d, trellis, tripo, procedural: modelKit };
export async function modelProvider(): Promise<ImageTo3DProvider> {
  const want = config.modelProvider;
  if (want !== 'auto') { const p = MODEL_PROVIDERS[want]; if (!p) throw new FatalError(`Unknown image-to-3D provider "${want}"`); return p; }
  for (const p of [hunyuan3d, trellis]) if ((await p.status()).ready) return p;
  return modelKit;
}
/** Run one job from start to a checked file. */
export async function makeModel(p: ImageTo3DProvider, r: ModelRequest, to: string, h: Hooks, { pollMs = p.pollMs ?? 2000 } = {}) {
  const run = async () => {
    const many = p.multiView && Object.keys(r.views ?? {}).length > 1;
    const job = await (many ? p.generateMultiViewModel(r, h) : p.generateModel(r, h));
    for (;;) {
      const s = await p.getJobStatus(job, h);
      if (s.state === 'failed') throw new Error(`${p.name} could not make the model: ${s.error}`);
      if (s.state === 'done') {
        const info = await p.downloadModel(job, s, to, h);
        const report = await p.validateModel(to);
        if (!report.ok) throw new Error(`The model of ${r.subject} is not usable: ${report.errors.join('; ')}`);
        return { job, info, report, views: many ? Object.keys(r.views!) : ['front'] };
      }
      h.progress(s.progress * 0.9, `${p.name}: ${s.state}`);
      await sleep(pollMs, h.signal);
    }
  };
  return p.usesGpu() ? withGpu({ vramGb: p.vramGb, note: `3D model of ${r.subject}`, signal: h.signal, onWait: (w) => h.progress(0, w) }, run) : run();
}
