/** Video clips behind one interface: Wan 2.2 in a local ComfyUI, or a paid cloud (Runway, Gemini) that the user names and allows. */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config, MOVIE } from '../config.ts';
import { FatalError, Lost, sleep } from '../errors.ts';
import { ffmpeg, probe } from '../ffmpeg.ts';
import { withGpu } from '../gpu.ts';
import type { Limits } from '../media.ts';
import { call, reachable } from './http.ts';
import type { PaidJob } from '../db.ts';
import { fillWorkflow } from './image.ts';
import type { Hooks } from './image.ts';

export interface VideoRequest { prompt: string; /** The first frame. */ image?: string; seconds: number; width: number; height: number; fps: number; seed: number; to: string }
export interface VideoCost { usd: number; credits: number }
/** `sec` is the real length. The size and frame rate are the model's own and are in `meta`; the caller fits them to the film. */
export interface VideoResult { file: string; sec: number; meta: Record<string, unknown> }
export interface VideoProvider {
  id: string; name: string; label: string; procedural: boolean; local: boolean;
  capabilities: { textToVideo: boolean; imageToVideo: boolean; seconds: [number, number]; sizes: [number, number][] };
  /** What the user has to do before it works. */
  needs: string; usesGpu(): boolean; status(): Promise<{ ready: boolean; note: string }>;
  /** Throws when the price is not known; such a job is refused. */
  estimate(r: VideoRequest): VideoCost;
  generate(r: VideoRequest, h: Hooks): Promise<VideoResult>;
}

// --- Shared --------------------------------------------------------------------------------------------------------
const json = (body: unknown) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const pollMs = () => Number(process.env.MOVIE_VIDEO_POLL_MS) || 5000; // Runway asks for no more than one check in five seconds
const ceil = (n: number, digits = 2) => Math.ceil(n * 10 ** digits - 1e-6) / 10 ** digits;
/** Whole seconds inside what the model can do. */
const wholeSeconds = (p: VideoProvider, r: VideoRequest) => Math.min(p.capabilities.seconds[1], Math.max(p.capabilities.seconds[0], Math.ceil(r.seconds)));
const sayLength = (p: VideoProvider, r: VideoRequest, h: Hooks) => { if (r.seconds > p.capabilities.seconds[1]) h.log(`${p.name} makes at most ${p.capabilities.seconds[1]} seconds, and ${r.seconds} were asked for`, 'warn'); };

/** Errors from a cloud, without its key, whatever the server wrote back. */
async function hideKey<T>(key: string, work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (e) {
    if (e instanceof Error && key && e.message.includes(key)) { const text = e.message.replaceAll(key, '[key]'); throw e instanceof FatalError ? new FatalError(text) : new Error(text); }
    throw e;
  }
}
const lost = (e: unknown) => /did not answer/.test(String((e as Error)?.message)) && !/ECONNREFUSED|ENOTFOUND|EAI_AGAIN/.test(String((e as Error).message));

const MAX_BYTES = 1024 ** 3;
/** Save a file. Keys are dropped when the server sends us to another address. The address is never in an error: it can hold a token. */
async function download(name: string, url: string, to: string, signal: AbortSignal, headers: Record<string, string> = {}) {
  let at = new URL(url);
  try {
    for (let hop = 0; hop < 5; hop++) {
      const res = await fetch(at, { headers, redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(10 * 60_000)]) });
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (next) { await res.body?.cancel(); const u = new URL(next, at); if (u.origin !== at.origin) headers = {}; at = u; continue; }
      if (!res.ok || !res.body) throw new Error(`the server answered ${res.status}`);
      let bytes = 0;
      const limit = new Transform({ transform(c, _e, done) { bytes += c.length; done(bytes > MAX_BYTES ? new Error('the file is larger than 1 GB') : null, c); } });
      await pipeline(Readable.fromWeb(res.body as any), limit, fs.createWriteStream(to), { signal });
      return;
    }
    throw new Error('too many redirects');
  } catch (e) {
    if (signal.aborted) throw signal.reason;
    throw new Error(`The video from ${name} could not be downloaded: ${(e as any).cause?.code ?? (e as Error).message}`);
  }
}
/** Decode every frame before the file gets its final name. */
async function accept(name: string, part: string, r: VideoRequest, meta: Record<string, unknown>, signal: AbortSignal): Promise<VideoResult> {
  const p = await probe(part, { signal }).catch((e) => { if (signal.aborted) throw signal.reason; throw new Error(`The video from ${name} is damaged: ${(e as Error).message.replaceAll(part, 'the file')}`); });
  if (!p.video || !p.frames || !p.video.fps) throw new Error(`The file from ${name} has no video in it`);
  const sec = p.frames / p.video.fps;
  if (sec < 0.5) throw new Error(`The video from ${name} is only ${sec.toFixed(2)} seconds long`);
  await fsp.rename(part, r.to);
  return { file: r.to, sec, meta: { ...meta, width: p.video.width, height: p.video.height, fps: p.video.fps, frames: p.frames, audio: !!p.audio } };
}
async function withPart<T>(r: VideoRequest, work: (part: string) => Promise<T>) {
  const part = `${r.to}.${randomUUID()}.part`;
  await fsp.mkdir(path.dirname(r.to), { recursive: true });
  try { return await work(part); } finally { await fsp.rm(part, { force: true }); }
}
/** The job is already paid: try the download again, but never let the task start (and pay for) a new one by itself. */
async function paidDownload(name: string, url: string, part: string, h: Hooks, headers?: Record<string, string>) {
  for (let turn = 1; ; turn++) {
    try { return await download(name, url, part, h.signal, headers); } catch (e) {
      if (h.signal.aborted) throw e;
      if (turn === 3) throw new FatalError(`${(e as Error).message}. It was already charged, so it is not made again automatically.`);
      await sleep(Math.min(pollMs(), 2000), h.signal);
    }
  }
}
const fatal = (e: unknown, signal: AbortSignal) => { if (signal.aborted) throw signal.reason; throw new FatalError(`${(e as Error).message}. It was already charged, so it is not made again automatically.`); };

/**
 * The note about one paid job. It is written before the job is sent. After a crash, a job with an id is followed; one without may or may not have been
 * charged, so its price is counted and it is not sent again until a person asks for it.
 */
function ledger(provider: string, price: PaidJob['price'], h: Hooks) {
  let job: PaidJob | null = h.paid?.now?.provider === provider ? h.paid.now : null;
  const save = async (j: PaidJob | null) => { job = j; await h.paid?.save(j); };
  const count = async (cost = job?.price ?? price) => { // a crash right between the two counts it twice: too much is safer than too little
    if (job?.counted) return; if (cost.usd || cost.credits) await h.cost(cost); if (job) await save({ ...job, counted: true }); };
  return {
    /** The id of the job from before a restart, or null when a new one has to be sent. */
    async open(name: string): Promise<string | null> {
      if (!job) return null;
      if (job.state === 'started') { h.log(`Going on with the clip that ${name} was already making`); return job.id; }
      await count(); await save(null);
      throw new FatalError(`The studio stopped while it sent this clip to ${name}. It may have been charged, so it is not sent again automatically. Retry to send it again.`);
    },
    sending: () => save({ token: randomUUID(), provider, state: 'sending', id: '', price, counted: false }),
    started: (id: string) => save({ ...job!, state: 'started', id }),
    count, forget: () => save(null),
    /** The studio is only closing: the job goes on, and so does this task after the next start. */
    /** The service cannot be reached for a while. The next attempt follows the same job. */
    follows: (e: unknown) => !!h.paid && job?.state === 'started' && !h.signal.aborted && !(e instanceof FatalError),
    get waits() { return !!h.paid && !!job && h.signal.aborted && h.signal.reason instanceof Lost && h.signal.reason.resumes; },
  };
}

const typeOf = (b: Buffer) => (b.subarray(1, 4).toString('latin1') === 'PNG' ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.subarray(8, 12).toString('latin1') === 'WEBP' ? 'image/webp' : null);
/** A picture for a cloud request. Anything large or unusual becomes a JPEG: Runway takes at most 5 MB after base64. */
async function picture(file: string, part: string, signal: AbortSignal) {
  let b = await fsp.readFile(file).catch(() => { throw new FatalError('The first picture of the clip does not exist'); });
  let mime = typeOf(b);
  if (!mime || b.length > 3_300_000) {
    const jpg = `${part}.jpg`;
    try { await ffmpeg(['-i', file, '-frames:v', '1', '-vf', "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease", '-q:v', '3', jpg], { signal }); b = await fsp.readFile(jpg); mime = 'image/jpeg'; } finally { await fsp.rm(jpg, { force: true }); }
  }
  return { mime, data: b.toString('base64') };
}

// --- ComfyUI -------------------------------------------------------------------------------------------------------
/**
 * Wan 2.2 TI2V 5B (Apache 2.0), text or first picture to video at 24 frames a second. "Should fit well on 8GB vram with the ComfyUI native offloading".
 * Read 2026-12-29: https://docs.comfy.org/tutorials/video/wan/wan2_2 (files, folders), the official template video_wan2_2_5B_ti2v.json
 * (nodes and values), and ComfyUI's own nodes.py, comfy_extras/nodes_{wan,video,model_advanced}.py, execution.py and server.py (inputs and routes).
 * SaveVideo gets both `codec` (older versions) and `format.codec` (newer versions); ComfyUI ignores the one it does not know.
 */
const comfy = (route: string, init: Parameters<typeof call>[2] = {}) => call('ComfyUI', `${config.comfyUrl}${route}`, init);
const comfyFiles = () => ({ model: config.comfyVideoModel, text_encoder: config.comfyVideoTextEncoder, vae: config.comfyVideoVae });
const FOLDERS: Record<string, string> = { unet_name: 'diffusion_models', clip_name: 'text_encoders', vae_name: 'vae', ckpt_name: 'checkpoints' };
type Workflow = Record<string, { class_type: string; inputs: Record<string, unknown> }>;
/** Your own file in COMFYUI_WORKFLOWS wins; that folder may also hold only picture workflows. */
async function template(name: 'video-text' | 'video-image'): Promise<Workflow> {
  const own = process.env.COMFYUI_WORKFLOWS && path.join(process.env.COMFYUI_WORKFLOWS, `${name}.json`);
  return JSON.parse(await fsp.readFile(own && fs.existsSync(own) ? own : path.join(MOVIE, 'workflows', `${name}.json`), 'utf8'));
}
/** The Wan 2.2 5B sizes: long side at most 1280, both sides a multiple of 32. */
export function wanSize(width: number, height: number): [number, number] {
  const k = Math.min(1, 1280 / Math.max(width, height));
  return [width, height].map((n) => Math.max(256, Math.floor((n * k) / 32) * 32)) as [number, number];
}
/** Frames are 4n+1; the model is made for up to 121. */
export const wanLength = (seconds: number) => Math.min(121, Math.max(5, Math.ceil((seconds * 24) / 4) * 4 + 1));

/** What this ComfyUI lacks for the workflows, from its own list of nodes and files. */
async function missing(): Promise<string[]> {
  const values = { ...comfyFiles(), prompt: '', image: '', width: 1280, height: 704, length: 121, seed: 0, steps: 20 };
  const nodes = (await Promise.all([template('video-text'), template('video-image')])).flatMap((t) => Object.values(fillWorkflow(t, values) as Workflow));
  const info: Record<string, any> = {};
  await Promise.all([...new Set(nodes.map((n) => n.class_type))].map(async (c) => { info[c] = ((await (await comfy(`/object_info/${encodeURIComponent(c)}`, { timeoutMs: 10_000 })).json()) as any)[c]; }));
  const out = new Set<string>();
  for (const n of nodes) {
    const spec = info[n.class_type]?.input;
    if (!spec) { out.add(`the node ${n.class_type} (update ComfyUI)`); continue; }
    for (const [k, v] of Object.entries(n.inputs)) {
      const [kind, extra] = spec.required?.[k] ?? spec.optional?.[k] ?? [];
      const choices = Array.isArray(kind) ? kind : kind === 'COMBO' ? extra?.options : null; // two ways ComfyUI writes a list of choices
      if (typeof v !== 'string' || n.class_type === 'LoadImage' || !Array.isArray(choices) || choices.includes(v)) continue;
      out.add(FOLDERS[k] ? `the file ${v} in ComfyUI/models/${FOLDERS[k]}` : `"${v}" as ${k} of ${n.class_type} (update ComfyUI)`);
    }
  }
  return [...out];
}
async function comfyRun(prompt: unknown, h: Hooks): Promise<{ filename: string; subfolder: string; type: string }> {
  const j: any = await (await comfy('/prompt', { ...json({ prompt, client_id: 'movie-studio' }), signal: h.signal })).json();
  const id = j.prompt_id;
  if (!id) throw new FatalError(`ComfyUI refused the workflow: ${JSON.stringify(j.node_errors ?? j).slice(0, 300)}`);
  try {
    for (;;) {
      await sleep(Number(process.env.COMFYUI_POLL_MS) || 1000, h.signal);
      const job = ((await (await comfy(`/history/${encodeURIComponent(id)}`, { signal: h.signal })).json()) as any)[id];
      if (!job) continue;
      if (job.status?.status_str === 'error') throw new Error(`ComfyUI could not make the video: ${job.status.messages?.find((m: any[]) => m[0] === 'execution_error')?.[1]?.exception_message ?? 'unknown error'}`);
      // SaveVideo reports its file under "images".
      const file = Object.values(job.outputs ?? {}).flatMap((o: any) => [...(o.images ?? []), ...(o.videos ?? [])]).find((f: any) => f.type === 'output' && /\.(mp4|webm|mov|mkv)$/i.test(f.filename));
      if (file) return file;
      if (job.status?.completed) throw new Error('ComfyUI finished without a video');
    }
  } catch (e) {
    if (h.signal.aborted) { // this job only: out of the queue, and stopped when it is the one running
      const post = (p: string, body: unknown) => comfy(p, { ...json(body), timeoutMs: 5000 }).catch(() => {});
      await post('/queue', { delete: [id] }); await post('/interrupt', { prompt_id: id });
    }
    throw e;
  }
}
const freeComfy = async () => { await comfy('/free', { ...json({ unload_models: true, free_memory: true }), timeoutMs: 10_000 }); };

export const comfyVideo: VideoProvider = {
  id: 'comfyui', name: 'Wan 2.2 in ComfyUI', label: 'AI video from Wan 2.2 (ComfyUI)', procedural: false, local: true,
  capabilities: { textToVideo: true, imageToVideo: true, seconds: [1, 5], sizes: [[1280, 704], [704, 1280], [960, 960]] },
  needs: 'ComfyUI with the Wan 2.2 5B model, its VAE and the UMT5 text encoder (about 17 GB of files)', usesGpu: () => !config.comfyRemote,
  async status() {
    if (!(await reachable(`${config.comfyUrl}/system_stats`))) return { ready: false, note: `ComfyUI is not running at ${config.comfyUrl}` };
    try { const m = await missing(); return m.length ? { ready: false, note: `ComfyUI is running, but it does not have ${m.join('; ')}` } : { ready: true, note: config.comfyVideoModel }; } catch (e) { return { ready: false, note: (e as Error).message }; }
  },
  estimate: () => ({ usd: 0, credits: 0 }),
  async generate(r, hooks) {
    const run = async (signal = hooks.signal) => {
      const h = { ...hooks, signal };
      const s = await this.status();
      if (!s.ready) throw new FatalError(s.note);
      sayLength(comfyVideo, r, h);
      const [width, height] = wanSize(r.width, r.height); const length = wanLength(r.seconds); const steps = config.comfyVideoSteps;
      let image = '';
      if (r.image) {
        const form = new FormData();
        form.set('image', new Blob([new Uint8Array(await fsp.readFile(r.image))]), `movie-${randomUUID()}${path.extname(r.image) || '.png'}`);
        const j: any = await (await comfy('/upload/image', { method: 'POST', body: form, signal: h.signal })).json();
        image = j.subfolder ? `${j.subfolder}/${j.name}` : j.name;
      }
      const name = r.image ? 'video-image' : 'video-text';
      h.progress(0.05, `Wan 2.2 is making ${(length / 24).toFixed(1)} seconds of video. This takes several minutes`);
      const f = await comfyRun(fillWorkflow(await template(name), { ...comfyFiles(), prompt: r.prompt, image, width, height, length, seed: r.seed, steps }), h);
      return withPart(r, async (part) => {
        await download('ComfyUI', `${config.comfyUrl}/view?${new URLSearchParams({ filename: f.filename, subfolder: f.subfolder ?? '', type: f.type })}`, part, h.signal);
        return accept('ComfyUI', part, r, { provider: 'comfyui', model: config.comfyVideoModel, workflow: name, seed: r.seed, steps, prompt: r.prompt }, h.signal);
      });
    };
    if (config.comfyRemote) return run();
    return withGpu({ vramGb: config.comfyVideoVramGb, note: 'A video clip', signal: hooks.signal, onWait: (w) => hooks.progress(0, w), release: freeComfy }, run);
  },
};

// --- Runway --------------------------------------------------------------------------------------------------------
/**
 * Read 2026-12-29: https://docs.dev.runwayml.com/ai-context.md (address, headers, task life), /openapi.json (fields of gen4.5, tasks, cancelling),
 * /assets/inputs.md (pictures), /errors/task-failures.md, and /guides/pricing.md (gen4.5: 12 credits a second; a credit is bought for 0.01 USD).
 * The bill is in credits, so it counts against the credits limit, not the USD limit.
 */
const RUNWAY_CREDITS_PER_SEC: Record<string, number> = { 'gen4.5': 12 };
const RUNWAY_WAIT_MS = 30 * 60_000;
const runwayCall = (route: string, init: Parameters<typeof call>[2] = {}) => {
  if (!config.runwayKey) throw new FatalError('RUNWAYML_API_SECRET is not set in server/.env');
  return hideKey(config.runwayKey, () => call('Runway', `${config.runwayUrl}${route}`, { ...init, headers: { ...init.headers, Authorization: `Bearer ${config.runwayKey}`, 'X-Runway-Version': '2024-11-06' } }));
};
export const runway: VideoProvider = {
  id: 'runway', name: 'Runway Gen-4.5 (cloud, paid)', label: 'AI video from Runway', procedural: false, local: false,
  capabilities: { textToVideo: true, imageToVideo: true, seconds: [2, 10], sizes: [[1280, 720], [720, 1280]] },
  needs: 'MOVIE_VIDEO_PROVIDER=runway, RUNWAYML_API_SECRET, and a credits limit above 0', usesGpu: () => false,
  async status() {
    if (!config.runwayKey) return { ready: false, note: 'RUNWAYML_API_SECRET is not set' };
    if (!RUNWAY_CREDITS_PER_SEC[config.runwayModel]) return { ready: false, note: `The price of ${config.runwayModel} is not known, so it is not used` };
    return { ready: true, note: `${config.runwayModel}, ${RUNWAY_CREDITS_PER_SEC[config.runwayModel]} credits a second. Used only when chosen` };
  },
  estimate(r) {
    const rate = RUNWAY_CREDITS_PER_SEC[config.runwayModel];
    if (!rate) throw new FatalError(`The price of the Runway model "${config.runwayModel}" is not known, so it is not used`);
    return { usd: 0, credits: rate * wholeSeconds(runway, r) };
  },
  async generate(r, h) {
    const price = runway.estimate(r).credits; const book = ledger('runway', { credits: price }, h); const before = await book.open('Runway');
    if (!before) mustBeChosen(runway);
    sayLength(runway, r, h);
    return withPart(r, async (part) => {
      if (r.prompt.length > 1000 && !before) h.log('Runway reads at most 1,000 characters, so the end of the description is left out', 'warn');
      const body: Record<string, unknown> = { model: config.runwayModel, promptText: r.prompt.slice(0, 1000).toWellFormed(), ratio: r.height > r.width ? '720:1280' : '1280:720', duration: wholeSeconds(runway, r), seed: r.seed >>> 0 };
      if (r.image && !before) { const p = await picture(r.image, part, h.signal); body.promptImage = `data:${p.mime};base64,${p.data}`; }
      h.signal.throwIfAborted();
      let made: any = { id: before };
      if (!before) try {
        h.progress(0.02, 'Sending the clip to Runway'); await book.sending();
        made = await (await runwayCall(r.image ? '/v1/image_to_video' : '/v1/text_to_video', { ...json(body), signal: h.signal })).json();
      } catch (e) {
        // The answer is lost but the job may exist: count it, and do not send it again.
        const waits = book.waits; if (h.signal.aborted || lost(e)) { await book.count(); h.log('Runway may have started this clip. Its full price is counted', 'warn'); }
        if (!waits) await book.forget();
        if (lost(e)) throw new FatalError(`${(e as Error).message}. It may have been charged, so it is not sent again automatically.`);
        throw e;
      }
      if (typeof made.id !== 'string') { await book.forget(); throw new FatalError('Runway did not return a task'); }
      if (!before) await book.started(made.id);
      const route = `/v1/tasks/${encodeURIComponent(made.id)}`;
      let state = 'PENDING'; let ended = false;
      try {
        const asked = Number(made.estimatedCost?.credits);
        if (asked > price) throw new FatalError(`Runway wants ${asked} credits and this studio expected ${price}. The clip was cancelled; the price list in video.ts is out of date.`);
        const until = Date.now() + RUNWAY_WAIT_MS;
        for (let failures = 0; ;) {
          await sleep(pollMs(), h.signal);
          if (Date.now() > until) throw new FatalError('Runway did not finish the clip in 30 minutes');
          let t: any;
          try { t = await (await runwayCall(route, { signal: h.signal })).json(); failures = 0; } catch (e) { if (h.signal.aborted || e instanceof FatalError || ++failures > 5) throw e; continue; }
          state = t.status;
          if (!['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(state)) { h.progress(0.05 + 0.85 * (Number(t.progress) || 0), `Runway: ${state === 'RUNNING' ? 'working' : 'waiting in its queue'}`); continue; }
          ended = true;
          await book.count({ credits: Number(t.cost?.credits ?? (state === 'SUCCEEDED' ? price : 0)) });
          if (state !== 'SUCCEEDED') {
            await book.forget();
            const text = `Runway could not make the clip: ${t.failure ?? state.toLowerCase()}${t.failureCode ? ` (${t.failureCode})` : ''}`;
            throw /SAFETY|ASSET\.INVALID/.test(t.failureCode ?? '') ? new FatalError(text) : new Error(text); // the docs say not to repeat these
          }
          const url = t.output?.[0];
          if (typeof url !== 'string' || !URL.canParse(url) || (new URL(url).protocol !== 'https:' && new URL(url).origin !== new URL(config.runwayUrl).origin)) { await book.forget(); throw new FatalError('Runway finished without a video'); }
          await paidDownload('Runway', url, part, h);
          return await accept('Runway', part, r, { provider: 'runway', model: config.runwayModel, job: made.id, seed: body.seed, prompt: body.promptText, credits: t.cost?.credits ?? price }, h.signal).catch(async (e) => { if (!h.signal.aborted) await book.forget(); return fatal(e, h.signal); });
        }
      } catch (e) {
        if (book.waits || (!ended && book.follows(e))) throw e;
        if (ended && h.signal.aborted) await book.forget(); // cancelled by a person
        if (!ended) { // stop the paid job. Runway gives nothing back once it is running, and a cancelled task cannot be read again
          await runwayCall(route, { method: 'DELETE', timeoutMs: 10_000 }).catch(() => h.log(`Runway task ${made.id} could not be cancelled. Look at it in the Runway portal`, 'warn'));
          await book.count(); await book.forget();
          h.log('The clip was cancelled at Runway. Its full price is counted, because Runway may still charge it', 'warn');
        }
        throw e;
      }
    });
  },
};

// --- Gemini --------------------------------------------------------------------------------------------------------
/**
 * Gemini Omni Flash through the Interactions API. Veo is no longer in the Gemini API (shut down on 2026-10-22).
 * Read 2026-12-29: https://ai.google.dev/gemini-api/docs/omni (request, answer, delivery by file, lengths), /docs/pricing (per million tokens: input 1.50,
 * video 12.00, other output 9.00 USD; 5,792 tokens for a second of 720p, 1,931 for 360p), /docs/tokens (pictures), /docs/api-errors.
 * One request stays open until the clip is ready. The docs do not confirm background jobs for this model, so it cannot be cancelled at Google.
 */
const GEMINI_MODELS: Record<string, { input: number; video: number; other: number; perSec: { '360p': number; '720p': number } }> = {
  'gemini-omni-1.2-flash': { input: 1.5, video: 12, other: 9, perSec: { '360p': 1931, '720p': 5792 } },
};
const geminiSize = (r: VideoRequest) => (Math.min(r.width, r.height) <= 360 ? '360p' as const : '720p' as const);
const geminiCall = (route: string, init: Parameters<typeof call>[2] = {}) => {
  if (!config.geminiKey) throw new FatalError('GEMINI_API_KEY is not set in server/.env');
  return hideKey(config.geminiKey, () => call('Gemini', `${config.geminiUrl}${route}`, { ...init, headers: { ...init.headers, 'x-goog-api-key': config.geminiKey } }));
};
/** From the token counts in the answer. Null when they are not there. */
function geminiCost(u: any): number | null {
  const p = GEMINI_MODELS[config.geminiVideoModel];
  if (!p || !Number.isFinite(u?.total_output_tokens)) return null;
  const video = (u.output_tokens_by_modality ?? []).filter((m: any) => m.modality === 'video').reduce((n: number, m: any) => n + Number(m.tokens), 0) || u.total_output_tokens;
  return ceil(((u.total_input_tokens ?? 0) * p.input + video * p.video + (Math.max(0, u.total_output_tokens - video) + (u.total_thought_tokens ?? 0)) * p.other) / 1e6, 4);
}
export const gemini: VideoProvider = {
  id: 'gemini', name: 'Gemini Omni Flash (cloud, paid)', label: 'AI video from Gemini Omni Flash', procedural: false, local: false,
  capabilities: { textToVideo: true, imageToVideo: true, seconds: [3, 15], sizes: [[1280, 720], [720, 1280]] },
  needs: 'MOVIE_VIDEO_PROVIDER=gemini, GEMINI_API_KEY of a paid project, and a USD limit above 0', usesGpu: () => false,
  async status() {
    if (!config.geminiKey) return { ready: false, note: 'GEMINI_API_KEY is not set' };
    if (!GEMINI_MODELS[config.geminiVideoModel]) return { ready: false, note: `The price of ${config.geminiVideoModel} is not known, so it is not used` };
    return { ready: true, note: `${config.geminiVideoModel}, about $0.07 a second at 720p. Used only when chosen` };
  },
  estimate(r) {
    const p = GEMINI_MODELS[config.geminiVideoModel];
    if (!p) throw new FatalError(`The price of the Gemini model "${config.geminiVideoModel}" is not known, so it is not used`);
    const input = r.prompt.length + 200 + (r.image ? 10_000 : 0); // generous: a token is about 4 letters, and a picture takes 258 for each 768 x 768 part
    return { usd: ceil((wholeSeconds(gemini, r) * p.perSec[geminiSize(r)] * p.video + input * p.input) / 1e6), credits: 0 };
  },
  async generate(r, h) {
    const price = gemini.estimate(r).usd; const book = ledger('gemini', { usd: price }, h); const before = await book.open('Gemini');
    if (!before) mustBeChosen(gemini);
    sayLength(gemini, r, h);
    return withPart(r, async (part) => {
      const text = `${r.prompt}\n\n${r.image ? 'Start from the given picture as the first frame. ' : ''}In a single continuous shot, with no scene cuts. No dialogue.`;
      const p = r.image && !before ? await picture(r.image, part, h.signal) : null;
      const input = p ? [{ type: 'image', data: p.data, mime_type: p.mime }, { type: 'text', text }] : text;
      const format = { type: 'video', aspect_ratio: r.height > r.width ? '9:16' : '16:9', resolution: geminiSize(r), duration: `${wholeSeconds(gemini, r)}s`, delivery: 'uri' };
      h.progress(0.05, 'Gemini is making the clip');
      h.signal.throwIfAborted();
      let j: any = null; let usd = price; let id = before; let data: string | null = null;
      if (!before) {
        await book.sending();
        try { j = await (await geminiCall('/interactions', { ...json({ model: config.geminiVideoModel, input, response_format: format }), signal: h.signal, timeoutMs: 15 * 60_000 })).json(); } catch (e) {
          const waits = book.waits; if (h.signal.aborted || lost(e)) { await book.count(); h.log('Gemini may still charge this clip. Its estimated price is counted', 'warn'); }
          if (!waits) await book.forget();
          if (lost(e)) throw new FatalError(`${(e as Error).message}. It may have been charged, so it is not sent again automatically.`);
          throw e;
        }
        usd = geminiCost(j.usage) ?? (j.status === 'completed' ? price : 0);
        const clip = (j.steps ?? []).filter((s: any) => s.type === 'model_output').flatMap((s: any) => s.content ?? []).findLast((c: any) => c.type === 'video');
        if (j.status === 'completed') id = String(clip?.uri ?? '').match(/files\/([a-zA-Z0-9_-]+)/)?.[1] ?? null; // only the id is used: the key goes to Google's address and nowhere else
        data = clip?.data ? String(clip.data) : null;
        if (id) await book.started(id);
        await book.count({ usd }); if (!id) await book.forget();
        if (j.status !== 'completed' || !clip) throw new FatalError(`Gemini did not make the clip: ${hide(j.errors?.[0]?.message ?? j.error?.message ?? `status ${j.status}, no video`)}`);
      }
      if (data) await fsp.writeFile(part, Buffer.from(data, 'base64'));
      else {
        if (!id) throw new FatalError('Gemini finished without a video file');
        for (let failures = 0, until = Date.now() + 10 * 60_000; ;) {
          let state = '';
          try { state = ((await (await geminiCall(`/files/${id}`, { signal: h.signal })).json()) as any).state; failures = 0; } catch (e) {
            if (!h.signal.aborted && e instanceof FatalError) await book.forget(); // the file is gone
            if (h.signal.aborted || e instanceof FatalError || ++failures > 5) fatal(e, h.signal);
          }
          if (state === 'ACTIVE') break;
          if (state === 'FAILED') await book.forget();
          if (state === 'FAILED' || Date.now() > until) throw new FatalError('Gemini could not prepare the finished clip for download. It was already charged, so it is not made again automatically.');
          h.progress(0.8, 'Gemini is preparing the file');
          await sleep(pollMs(), h.signal);
        }
        await paidDownload('Gemini', `${config.geminiUrl}/files/${id}:download?alt=media`, part, h, { 'x-goog-api-key': config.geminiKey });
      }
      return accept('Gemini', part, r, { provider: 'gemini', model: config.geminiVideoModel, job: j?.id ?? id, prompt: text, usd }, h.signal).catch(async (e) => { if (!h.signal.aborted) await book.forget(); return fatal(e, h.signal); });
    });
  },
};
const hide = (s: unknown) => (config.geminiKey ? String(s).replaceAll(config.geminiKey, '[key]') : String(s)).slice(0, 300);

// --- Choosing ------------------------------------------------------------------------------------------------------
export const VIDEO_PROVIDERS: Record<string, VideoProvider> = { comfyui: comfyVideo, runway, gemini };
export const isPaid = (p: VideoProvider) => !p.local;
function mustBeChosen(p: VideoProvider) { if (config.videoProvider !== p.id) throw new FatalError(`${p.name} costs money and is used only with MOVIE_VIDEO_PROVIDER=${p.id}`); }
/** Why a job at this price may not start, or null. `limits` is what may still be spent. */
export function overLimit(c: VideoCost, limits: Pick<Limits, 'usd' | 'credits'>): string | null {
  if (limits.usd !== null && c.usd > limits.usd) return `it costs about $${c.usd.toFixed(2)} and the limit leaves $${limits.usd.toFixed(2)}`;
  if (limits.credits !== null && c.credits > limits.credits) return `it costs ${c.credits} credits and the limit leaves ${limits.credits}`;
  return null;
}
/** The same provider, but a clip over the limits is refused before anything is sent. */
const guarded = (p: VideoProvider, limits: Limits): VideoProvider => ({
  ...p, status: () => p.status(),
  async generate(r, h) { const no = overLimit(p.estimate(r), limits); if (no) throw new FatalError(`${p.name} was not used: ${no}`); return p.generate(r, h); },
});
/**
 * The provider to use now, or null when there is none and the agent should make a labelled still.
 * One that is named in MOVIE_VIDEO_PROVIDER is never replaced: when it cannot be used, this throws and says why. `limits` is what is left (`ctx.budget()`).
 */
export async function videoProvider(limits: Limits): Promise<VideoProvider | null> {
  const want = config.videoProvider;
  if (want === 'none') return null;
  if (want === 'auto') return (await comfyVideo.status()).ready ? guarded(comfyVideo, limits) : null; // never a paid one
  const p = Object.hasOwn(VIDEO_PROVIDERS, want) ? VIDEO_PROVIDERS[want] : null;
  if (!p) throw new FatalError(`Unknown video provider "${want}"`);
  const s = await p.status();
  if (!s.ready) throw new FatalError(`${p.name} is chosen but cannot be used: ${s.note}`);
  const [width, height] = p.capabilities.sizes[0];
  const no = overLimit(p.estimate({ prompt: '', seconds: p.capabilities.seconds[0], width, height, fps: 24, seed: 0, to: '' }), limits);
  if (no) throw new FatalError(`${p.name} is chosen but even its shortest clip is not allowed: ${no}. Raise the limit of this film, or set MOVIE_VIDEO_PROVIDER=auto`);
  return guarded(p, limits);
}
