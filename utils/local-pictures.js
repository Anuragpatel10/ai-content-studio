'use strict';
/* global AbortSignal, Blob, URLSearchParams */

/** Pictures drawn with FLUX.2 klein in ComfyUI on this computer. Nothing is sent away and nothing is paid. */
const { spawn } = require('node:child_process');
const { createHash, randomInt } = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { useGraphicsCard } = require('./graphics-card');

const MODELS = { unet: 'flux-2-klein-4b-fp8.safetensors', text: 'qwen_3_4b.safetensors', vae: 'flux2-vae.safetensors' };
const START_MS = 3 * 60_000;
const DRAW_MS = 6 * 60_000;

const home = () => process.env.COMFYUI_DIR || path.join(__dirname, '..', '.tools', 'comfyui');
const url = () => (process.env.COMFYUI_URL || 'http://127.0.0.1:8188').replace(/\/$/, '');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** FLUX.2 is installed here. ComfyUI itself is started when the first picture is needed. */
const installed = files => [path.join(home(), 'env', 'bin', 'python'), path.join(home(), 'app', 'main.py'),
  ...[['diffusion_models', files.unet], ['text_encoders', files.text], ['vae', files.vae]].map(([dir, file]) => path.join(home(), 'app', 'models', dir, file))
].every(file => fs.existsSync(file));
const localPicturesReady = () => installed(MODELS);

async function call(route, options = {}) {
  const response = await fetch(url() + route, { signal: AbortSignal.timeout(20_000), ...options });
  if (!response.ok) throw new Error(`ComfyUI answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
  return response;
}
const post = (route, body) => call(route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const running = () => call('/system_stats').then(() => true, () => false);

let child = null; // only a ComfyUI that was started here is ever stopped

/** Resolves when the memory of the graphics card is free again. */
async function stopLocalPictures() {
  const old = child;
  child = null;
  if (!old) return post('/free', { unload_models: true, free_memory: true }).catch(() => {}); // somebody else's: it only makes room
  if (old.exitCode !== null || old.signalCode) return;
  await new Promise(resolve => {
    const force = setTimeout(() => old.kill('SIGKILL'), 8000);
    old.once('exit', () => { clearTimeout(force); resolve(); });
    old.kill();
  });
}
process.once('exit', () => child?.kill());

async function start() {
  if (await running()) return;
  const { hostname, port } = new URL(url());
  if (!['127.0.0.1', 'localhost'].includes(hostname)) throw new Error(`ComfyUI is not running at ${url()}`);
  const page = path.join(home(), 'no-page'); // its own web page is not installed and not needed, but it insists on a folder
  await fsp.mkdir(page, { recursive: true });
  let last = '';
  const started = spawn(path.join(home(), 'env', 'bin', 'python'), ['main.py', '--listen', '127.0.0.1', '--port', port || '8188', '--disable-auto-launch', '--front-end-root', page],
    { cwd: path.join(home(), 'app'), stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [started.stdout, started.stderr]) stream.on('data', data => { last = (last + data).slice(-600); });
  started.on('error', error => { last = error.message; });
  started.on('exit', () => { if (child === started) child = null; });
  child = started;
  for (const end = Date.now() + START_MS; Date.now() < end;) {
    await wait(1000);
    if (await running()) return;
    if (child !== started) throw new Error(`ComfyUI stopped while starting: ${last.trim().split('\n').at(-1)}`);
  }
  await stopLocalPictures();
  throw new Error('ComfyUI did not start within 3 minutes');
}

/** The steps for ComfyUI. The reference pictures are "image 1", "image 2" and so on in the prompt. */
function workflow({ prompt, width, height, seed, references }) {
  const node = (class_type, inputs) => ({ class_type, inputs });
  const guides = {};
  let [words, nothing] = ['words', 'nothing'];
  references.forEach((image, i) => {
    guides[`image${i}`] = node('LoadImage', { image });
    guides[`scaled${i}`] = node('ImageScaleToTotalPixels', { image: [`image${i}`, 0], upscale_method: 'lanczos', megapixels: 1, resolution_steps: 16 });
    guides[`known${i}`] = node('VAEEncode', { pixels: [`scaled${i}`, 0], vae: ['vae', 0] });
    guides[`words${i}`] = node('ReferenceLatent', { conditioning: [words, 0], latent: [`known${i}`, 0] });
    guides[`nothing${i}`] = node('ReferenceLatent', { conditioning: [nothing, 0], latent: [`known${i}`, 0] });
    [words, nothing] = [`words${i}`, `nothing${i}`];
  });
  return {
    model: node('UNETLoader', { unet_name: MODELS.unet, weight_dtype: 'default' }),
    clip: node('CLIPLoader', { clip_name: MODELS.text, type: 'flux2', device: 'default' }),
    vae: node('VAELoader', { vae_name: MODELS.vae }),
    words: node('CLIPTextEncode', { clip: ['clip', 0], text: prompt }),
    nothing: node('ConditioningZeroOut', { conditioning: ['words', 0] }),
    ...guides,
    empty: node('EmptyFlux2LatentImage', { width, height, batch_size: 1 }),
    steps: node('Flux2Scheduler', { steps: 4, width, height }),
    method: node('KSamplerSelect', { sampler_name: 'euler' }),
    noise: node('RandomNoise', { noise_seed: seed }),
    guide: node('CFGGuider', { model: ['model', 0], positive: [words, 0], negative: [nothing, 0], cfg: 1 }),
    sampler: node('SamplerCustomAdvanced', { noise: ['noise', 0], guider: ['guide', 0], sampler: ['method', 0], sigmas: ['steps', 0], latent_image: ['empty', 0] }),
    decode: node('VAEDecode', { samples: ['sampler', 0], vae: ['vae', 0] }),
    save: node('SaveImage', { filename_prefix: 'yt-agent', images: ['decode', 0] })
  };
}

async function upload(file) {
  const form = new FormData();
  form.set('image', new Blob([await fsp.readFile(file)], { type: 'image/png' }), `yt-agent-${createHash('sha256').update(file).digest('hex').slice(0, 12)}.png`);
  form.set('overwrite', 'true');
  return (await (await call('/upload/image', { method: 'POST', body: form })).json()).name;
}

/** Runs the steps and saves the one file that they make. */
async function make(steps, file, limit) {
  const { prompt_id: id } = await (await post('/prompt', { prompt: steps, client_id: 'yt-agent' })).json();
  for (const end = Date.now() + limit; Date.now() < end;) {
    await wait(500);
    const job = (await (await call(`/history/${id}`)).json())[id];
    if (!job) continue;
    if (job.status?.status_str === 'error') {
      throw new Error(`ComfyUI could not finish: ${job.status.messages?.find(([kind]) => kind === 'execution_error')?.[1]?.exception_message || 'unknown error'}`);
    }
    const made = Object.values(job.outputs || {}).flatMap(output => output.images || output.videos || [])[0];
    if (!made) continue;
    const bytes = await (await call(`/view?${new URLSearchParams({ filename: made.filename, subfolder: made.subfolder || '', type: made.type })}`)).arrayBuffer();
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, Buffer.from(bytes));
    return file;
  }
  await post('/queue', { delete: [id] }).catch(() => {});
  await post('/interrupt', { prompt_id: id }).catch(() => {});
  throw new Error('ComfyUI took too long');
}

async function draw(prompt, file, { width = 1344, height = 768, seed = randomInt(2 ** 31), references = [] } = {}) {
  await start();
  const uploaded = [];
  for (const picture of references) uploaded.push(await upload(picture));
  return make(workflow({ prompt, width, height, seed, references: uploaded }), file, DRAW_MS);
}

const next = work => useGraphicsCard('pictures', stopLocalPictures, work);
const drawLocalPicture = (prompt, file, options) => next(() => draw(prompt, file, options));

module.exports = { localPicturesReady, drawLocalPicture, stopLocalPictures };
