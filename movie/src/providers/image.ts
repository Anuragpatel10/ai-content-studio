/** Image generation behind one interface: ComfyUI, drawings by the chosen AI, or a plain colour card when neither is available. */
import { randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { renderAsync } from '@resvg/resvg-js';
import { z } from 'zod';
import { clean } from '../../../server/src/engines/pictures.js';
import { config, MOVIE } from '../config.ts';
import { FatalError, sleep } from '../errors.ts';
import { withGpu } from '../gpu.ts';
import type { Card } from '../gpu.ts';
import type { PaidJobs } from '../agents/base.ts';
import { rasterize } from '../raster.ts';
import { ask, call, reachable } from './http.ts';
import { choose, NAMED } from './choose.ts';
import type { Candidate, Choice } from './choose.ts';
import { llmReady, think } from './llm.ts';

export interface View { name: string; prompt: string }
export interface ImageRequest {
  subject: string; prompt: string; negative: string; views: View[]; width: number; height: number; seed: number; variations?: number;
  /** Approved pictures to stay close to. Ignored, with a note, by providers that cannot use them. */
  references?: string[]; colors: string[]; feedback?: string;
  /** One figure alone, to be cut out for a 3D model: the background gets a colour that the figure does not have. */
  cutOut?: boolean;
}
export interface GeneratedImage { view: string; variation: number; png: Buffer; meta: Record<string, unknown> }
export interface Hooks { signal: AbortSignal; progress(p: number, note?: string): void; log(m: string, level?: 'info' | 'warn'): void; cost(c: { usd?: number; credits?: number; calls?: number }): Promise<void>; /** Where a paid job is written down, so that a crash does not pay for it twice. */ paid?: PaidJobs }
export interface ImageProvider {
  id: string; name: string; procedural: boolean; label: string; usesGpu(): boolean; /** Needed on the card of this computer. */ vramGb?(): number;
  capabilities: { references: boolean; variations: boolean; negativePrompt: boolean };
  status(): Promise<{ ready: boolean; note: string }>;
  generate(r: ImageRequest, h: Hooks): Promise<GeneratedImage[]>;
}

/** Put values in a workflow template. "{{seed}}" alone becomes a number; inside a longer text it is inserted as text. */
export function fillWorkflow(template: unknown, values: Record<string, string | number>): any {
  if (typeof template === 'string') {
    const one = template.match(/^\{\{(\w+)\}\}$/);
    const need = (k: string) => { if (!(k in values)) throw new FatalError(`The workflow asks for "${k}", which is not set`); return values[k]; };
    return one ? need(one[1]) : template.replace(/\{\{(\w+)\}\}/g, (_, k) => String(need(k)));
  }
  if (Array.isArray(template)) return template.map((x) => fillWorkflow(x, values));
  if (template && typeof template === 'object') return Object.fromEntries(Object.entries(template).map(([k, v]) => [k, fillWorkflow(v, values)]));
  return template;
}
export const workflow = async (name: string) => JSON.parse(await fsp.readFile(path.join(process.env.COMFYUI_WORKFLOWS || path.join(MOVIE, 'workflows'), `${name}.json`), 'utf8'));

export const comfyui: ImageProvider = {
  id: 'comfyui', name: 'ComfyUI', procedural: false, label: 'AI image from ComfyUI', usesGpu: () => !config.comfyRemote, vramGb: () => Number(process.env.COMFYUI_VRAM_GB) || 6,
  capabilities: { references: true, variations: true, negativePrompt: true },
  async status() {
    if (!(await reachable(`${config.comfyUrl}/system_stats`))) return { ready: false, note: `Not running at ${config.comfyUrl}` };
    if (config.comfyCheckpoint) return { ready: true, note: config.comfyCheckpoint };
    const list = await checkpoints().catch(() => []);
    if (list.length) return { ready: true, note: list[0] };
    return (await hasFlux2()) ? { ready: true, note: config.flux2.checkpoint } : { ready: false, note: 'Running, but it has no checkpoint. Add one to ComfyUI/models/checkpoints, or the files of FLUX.2 klein.' };
  },
  async generate(r, hooks) {
    const run = async (signal = hooks.signal, card?: Card) => {
      const h = { ...hooks, signal };
      const own = config.comfyCheckpoint || (await checkpoints())[0]; const flux2 = !own && (await hasFlux2()); const checkpoint = own || (flux2 ? config.flux2.checkpoint : '');
      if (!checkpoint) throw new FatalError('ComfyUI has no checkpoint. Add one to ComfyUI/models/checkpoints.');
      const out: GeneratedImage[] = [];
      let reference = r.references?.[0] ? await uploadImage(await fsp.readFile(r.references[0]), h.signal) : null;
      await card?.lend('comfyui');
      for (const [i, v] of r.views.entries()) {
        const name = `${flux2 ? 'flux2-' : ''}${reference ? 'reference' : 'txt2img'}`; const key = r.cutOut ? keyColour(r.colors) : null;
        const seed = r.seed; // the same seed for all views of a subject helps them match
        const text = [flux2 && reference ? 'Draw the same character as in image 1, with the same colours and clothes' : '', key ? r.prompt.replace(/plain (light |neutral |white |soft )*background/gi, `plain ${key.name} background`) : r.prompt, v.prompt, r.feedback, key ? `${v.name === 'front' ? 'Arms away from the body with a clear gap, legs slightly apart with a clear gap. If the character has a tail, it is exactly one: it curves out beside the hip on the right side of the picture, and on the left side there is no tail. ' : ''}The whole background is one flat solid saturated pure ${key.name} colour (${key.hex}), chroma key screen, without any shadow, floor or gradient` : ''];
        const values = { checkpoint, textEncoder: config.flux2.textEncoder, vae: config.flux2.vae, prompt: text.filter(Boolean).join(flux2 ? '. ' : ', '), negative: r.negative, width: r.width, height: r.height, seed, steps: Number(process.env.COMFYUI_STEPS) || 28, cfg: Number(process.env.COMFYUI_CFG) || 6.5, variations: r.variations ?? 1, denoise: 0.72, reference: reference ?? '' };
        h.progress(i / r.views.length, `Drawing: ${v.name}`);
        const images = await runWorkflow(fillWorkflow(await workflow(name), values), h.signal);
        for (const [n, png] of images.entries()) out.push({ view: v.name, variation: n + 1, png, meta: { checkpoint, workflow: name, seed, steps: values.steps, cfg: values.cfg, prompt: values.prompt, negative: r.negative, reference: !!reference } });
        reference ??= await uploadImage(images[0], h.signal); // the first view guides the others
      }
      await card?.back();
      return out;
    };
    if (config.comfyRemote) return run();
    return withGpu({ vramGb: comfyui.vramGb!(), note: `Images of ${r.subject}`, signal: hooks.signal, onWait: (w) => hooks.progress(0, w), release: freeComfy }, run);
  },
};
const loaders = async (node: string, input: string): Promise<string[]> => { const j: any = await (await call('ComfyUI', `${config.comfyUrl}/object_info/${node}`)).json(); return j[node]?.input?.required?.[input]?.[0] ?? []; };
/** Whether ComfyUI has all of these files. */
export async function comfyHas(files: [node: string, input: string, file: string][]): Promise<string | null> {
  for (const [node, input, file] of files) if (!(await loaders(node, input).catch((): string[] => [])).includes(file)) return file;
  return null;
}
const hasFlux2 = async () => { const f = config.flux2; return !(await comfyHas([['UNETLoader', 'unet_name', f.checkpoint], ['CLIPLoader', 'clip_name', f.textEncoder], ['VAELoader', 'vae_name', f.vae]])); };
const KEYS = [{ name: 'blue', hex: '#0000FF' }, { name: 'magenta', hex: '#FF00FF' }, { name: 'green', hex: '#00FF00' }]; // the best first: green light makes orange fur yellow
/** The first background colour that is unlike all colours of the figure, or else the least alike. Grey and white have no colour, so they are never close. */
export function keyColour(colors: string[]) {
  const rgb = (h: string) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); const low = Math.min(...v); return v.map((x) => x - low); };
  const like = (a: string, b: string) => { const [x, y] = [rgb(a), rgb(b)]; const n = Math.hypot(...x) * Math.hypot(...y); return n < 0.05 ? 0 : (x.reduce((s, q, i) => s + q * y[i], 0) / n) * Math.min(1, Math.hypot(...y) * 2); };
  return KEYS.map((k) => ({ ...k, worst: Math.max(0, ...colors.filter((c) => /^#[0-9a-f]{6}$/i.test(c)).map((c) => like(k.hex, c))) })).sort((a, b) => Math.max(a.worst, 0.75) - Math.max(b.worst, 0.75))[0];
}
async function checkpoints(): Promise<string[]> {
  const j: any = await (await call('ComfyUI', `${config.comfyUrl}/object_info/CheckpointLoaderSimple`)).json();
  return j.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] ?? [];
}
/** Whether ComfyUI has nothing of ours left. Work of a run that was stopped is of no use any more, so it is cancelled here once more. */
export async function comfyIdle() {
  const q = await ask(`${config.comfyUrl}/queue`); if (q === undefined) return false;
  const ours = (list: any) => (Array.isArray(list) ? list : []).filter((x) => x?.[3]?.client_id === 'movie-studio').map((x) => String(x[1]));
  const running = ours(q?.queue_running); const waiting = ours(q?.queue_pending); if (!running.length && !waiting.length) return true;
  const post = (p: string, body: unknown) => call('ComfyUI', `${config.comfyUrl}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), timeoutMs: 5000 }).catch(() => {});
  if (waiting.length) await post('/queue', { delete: waiting }); for (const id of running) await post('/interrupt', { prompt_id: id });
  return false;
}
export const freeComfy = async () => { await call('ComfyUI', `${config.comfyUrl}/free`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"unload_models":true,"free_memory":true}', timeoutMs: 10_000 }); };
export async function uploadImage(png: Buffer, signal: AbortSignal): Promise<string> {
  const form = new FormData();
  form.set('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), `movie-${randomUUID()}.png`);
  const j: any = await (await call('ComfyUI', `${config.comfyUrl}/upload/image`, { method: 'POST', body: form, signal })).json();
  return j.subfolder ? `${j.subfolder}/${j.name}` : j.name;
}
/** Runs a workflow and returns its files: pictures, or 3D models with `kind` "3d". */
export async function runWorkflow(prompt: unknown, signal: AbortSignal, kind: 'images' | '3d' = 'images'): Promise<Buffer[]> {
  const what = kind === '3d' ? 'model' : 'image';
  const j: any = await (await call('ComfyUI', `${config.comfyUrl}/prompt`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, client_id: 'movie-studio' }), signal })).json();
  const id = j.prompt_id;
  if (!id) throw new FatalError(`ComfyUI refused the workflow: ${JSON.stringify(j.node_errors ?? j).slice(0, 300)}`);
  try {
    for (;;) {
      await sleep(Number(process.env.COMFYUI_POLL_MS) || 1000, signal);
      const job = ((await (await call('ComfyUI', `${config.comfyUrl}/history/${id}`, { signal })).json()) as any)[id];
      if (!job) continue;
      if (job.status?.status_str === 'error') {
        const why = job.status.messages?.find((m: any[]) => m[0] === 'execution_error')?.[1]?.exception_message;
        throw new Error(`ComfyUI could not make the ${what}: ${why ?? 'unknown error'}`);
      }
      const files = Object.values(job.outputs ?? {}).flatMap((o: any) => o[kind] ?? []).filter((x: any) => x.type === 'output');
      if (!files.length) { if (job.status?.completed) throw new Error(`ComfyUI finished without ${kind === '3d' ? 'a model' : 'an image'}`); continue; }
      return await Promise.all(files.map(async (f: any) => Buffer.from(await (await call('ComfyUI', `${config.comfyUrl}/view?${new URLSearchParams({ filename: f.filename, subfolder: f.subfolder ?? '', type: f.type })}`, { signal })).arrayBuffer())));
    }
  } catch (e) {
    if (signal.aborted) { // stop this job only: remove it from the queue, and interrupt it when it is the one running
      const post = (p: string, body: unknown) => call('ComfyUI', `${config.comfyUrl}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), timeoutMs: 5000 }).catch(() => {});
      await post('/queue', { delete: [id] }); await post('/interrupt', { prompt_id: id });
    }
    throw e;
  }
}

const CELL = 1000;
const Sheet = z.object({ svg: z.string().describe('One complete <svg> element') });
/** All views are drawn on one sheet, so the character stays the same, and then cut apart. */
export const claudeDrawing: ImageProvider = {
  id: 'claude', name: 'AI drawing', procedural: false, label: 'AI vector drawing', usesGpu: () => false,
  capabilities: { references: false, variations: false, negativePrompt: false },
  status: () => llmReady('pictures'),
  async generate(r, h) {
    const cols = Math.min(3, r.views.length); const rows = Math.ceil(r.views.length / cols);
    const cw = CELL; const ch = Math.round((CELL * r.height) / r.width);
    const cells = r.views.map((v, i) => ({ ...v, x: (i % cols) * cw, y: Math.floor(i / cols) * ch }));
    h.progress(0.1, `The AI is drawing ${r.views.length === 1 ? 'the picture' : `${r.views.length} views`}`);
    const { svg } = await think({
      task: 'pictures', schema: Sheet, effort: 'low', timeoutMs: 8 * 60_000, signal: h.signal, check: (x) => (clean(x.svg) ? [] : ['svg: use only plain shapes, gradients and references to your own ids; it must be one complete <svg>']),
      system: `You draw polished design sheets for animated children's films as SVG code: clear silhouettes, soft gradients, shading and rim light, appealing faces.
Use only <defs>, gradients, <g>, <path>, basic shapes, <clipPath>, <use> of your own ids. Never use <image>, <script>, <style>, <foreignObject>, links, fonts, animation or any text.`,
      prompt: `Draw one sheet with viewBox="0 0 ${cols * cw} ${rows * ch}". It is cut into ${cells.length} separate picture${cells.length > 1 ? 's' : ''}, so nothing may cross a cell border:
${cells.map((c) => `- x ${c.x} to ${c.x + cw}, y ${c.y} to ${c.y + ch}: ${c.prompt}`).join('\n')}

Subject: ${r.prompt}
Colours: ${r.colors.join(', ')}
${cells.length > 1 ? 'The subject must have the same shapes, proportions, clothes and colours in every cell. Plain light background in each cell. Define shared parts once and reuse them.' : 'Paint to every edge.'}
${r.feedback ? `Change this compared with the last version: ${r.feedback}` : ''}
Aim for 80 to 180 shapes in total.`,
    });
    await h.cost({ calls: 1 });
    const body = clean(svg)!;
    const sheets = cells.map((c) => body.replace(/^<svg\b[^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${c.x} ${c.y} ${cw} ${ch}">`));
    const pngs = await rasterize(sheets, r.width, h.signal);
    return cells.map((c, i) => ({ view: c.name, variation: 1, png: pngs[i], meta: { prompt: r.prompt, sheet: cells.length > 1 } }));
  },
};

/** Not a picture of the subject: only its colours, so the production can go on without any image model. */
export const colourCard: ImageProvider = {
  id: 'card', name: 'Colour card', procedural: true, label: 'Placeholder colour card, not an AI image', usesGpu: () => false,
  capabilities: { references: false, variations: false, negativePrompt: false },
  async status() { return { ready: true, note: 'Used when no image model is available' }; },
  async generate(r) {
    const w = r.width; const hgt = r.height; const n = r.colors.length || 1;
    return Promise.all(r.views.map(async (v) => ({
      view: v.name, variation: 1, meta: { colors: r.colors },
      png: (await renderAsync(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${hgt}"><rect width="${w}" height="${hgt}" fill="#e9edf4"/>${r.colors.map((c, i) => `<rect x="${(w * i) / n}" y="${hgt * 0.35}" width="${w / n}" height="${hgt * 0.3}" fill="${/^#[0-9a-f]{6}$/i.test(c) ? c : '#888888'}"/>`).join('')}</svg>`)).asPng(),
    })));
  },
};

export const IMAGE_PROVIDERS: Record<string, ImageProvider> = { comfyui, claude: claudeDrawing, card: colourCard };
export const imageCandidate = (p: ImageProvider, ready: boolean): Candidate => ({ id: p.id, name: p.name, ready, gpuGb: p.usesGpu() ? p.vramGb?.() ?? 0 : 0 });
/** The provider to use now, and why. An explicit choice is never replaced by another one. `film` keeps the pictures of one film with one tool. */
export async function imageChoice(film?: unknown): Promise<Choice & { provider: ImageProvider }> {
  const want = config.imageProvider;
  if (want !== 'auto') { const p = IMAGE_PROVIDERS[want]; if (!p) throw new FatalError(`Unknown image provider "${want}"`); return { provider: p, id: p.id, why: NAMED, passed: false }; }
  const c = (await choose('image', await Promise.all(Object.values(IMAGE_PROVIDERS).map(async (p) => imageCandidate(p, (await p.status()).ready))), film))!; // the colour card is always ready
  return { provider: IMAGE_PROVIDERS[c.id], ...c };
}
export const imageProvider = async (film?: unknown) => (await imageChoice(film)).provider;
