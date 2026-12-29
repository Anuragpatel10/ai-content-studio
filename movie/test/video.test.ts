import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before, beforeEach } from 'node:test';
import type { Limits } from '../src/media.ts';
import { server, testDb } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>;
let V: typeof import('../src/providers/video.ts');
let costs: any[] = []; let logs: string[] = [];
const hooks = (signal = new AbortController().signal) => ({ signal, progress() {}, log: (m: string) => { logs.push(m); }, cost: async (c: any) => { costs.push(c); } });
const json = (s: any, body: unknown, code = 200) => { s.writeHead(code, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(body)); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const limits = (o: Partial<Limits> = {}): Limits => ({ usd: 0, credits: 0, calls: null, minutes: null, repairs: 0, ...o });
const RUNWAY_KEY = 'key_secret-runway'; const GEMINI_KEY = 'AIza-secret-gemini';
let clip: Buffer; let picture: string; let count = 0;
const req = (more = {}) => ({ prompt: 'a crow drinks from a pot', seconds: 3, width: 1280, height: 720, fps: 24, seed: 7, to: path.join(db.tmp, 'clips', `c${++count}.mp4`), ...more });
const leftovers = () => fs.readdirSync(path.join(db.tmp, 'clips')).filter((f) => f.includes('.part'));

before(async () => {
  process.env.COMFYUI_POLL_MS = '5'; process.env.MOVIE_VIDEO_POLL_MS = '5'; process.env.COMFYUI_VIDEO_VRAM_GB = '0.1';
  db = await testDb('video'); V = await import('../src/providers/video.ts');
  const { ffmpeg } = await import('../src/ffmpeg.ts'); const f = path.join(db.tmp, 'clip.mp4');
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=64x64:rate=24:duration=1', '-pix_fmt', 'yuv420p', f]);
  clip = fs.readFileSync(f); picture = path.join(db.tmp, 'p.png'); fs.writeFileSync(picture, PNG); fs.mkdirSync(path.join(db.tmp, 'clips'));
});
after(() => db.stop());
beforeEach(() => {
  costs = []; logs = [];
  for (const k of ['MOVIE_VIDEO_PROVIDER', 'RUNWAYML_API_SECRET', 'RUNWAY_MODEL', 'GEMINI_API_KEY', 'GEMINI_VIDEO_MODEL', 'COMFYUI_WORKFLOWS']) delete process.env[k];
  // Nothing in this file may reach a real service.
  process.env.COMFYUI_URL = 'http://127.0.0.1:9'; process.env.RUNWAY_URL = 'http://127.0.0.1:9'; process.env.GEMINI_URL = 'http://127.0.0.1:9/v1beta'; process.env.COMFYUI_REMOTE = '1';
});

// --- ComfyUI -------------------------------------------------------------------------------------------------------
const NODES: Record<string, any> = {
  UNETLoader: { unet_name: [['wan2.2_ti2v_5B_fp16.safetensors']], weight_dtype: [['default']] }, CLIPLoader: { clip_name: [['umt5_xxl_fp8_e4m3fn_scaled.safetensors']], type: [['sd3', 'wan']] },
  VAELoader: { vae_name: [['wan2.2_vae.safetensors']] }, ModelSamplingSD3: { model: ['MODEL'], shift: ['FLOAT'] }, CLIPTextEncode: { text: ['STRING'], clip: ['CLIP'] }, LoadImage: { image: [['other.png']] },
  Wan22ImageToVideoLatent: { vae: ['VAE'], width: ['INT'] }, KSampler: { sampler_name: [['euler', 'uni_pc']], scheduler: ['COMBO', { options: ['simple'] }] }, VAEDecode: { samples: ['LATENT'] },
  CreateVideo: { images: ['IMAGE'], fps: ['FLOAT'] }, SaveVideo: { video: ['VIDEO'], format: ['COMFY_DYNAMICCOMBO_V3', { options: [{ key: 'mp4', inputs: {} }] }] },
};
function comfy(o: { nodes?: Record<string, any>; history?: (id: string) => unknown; file?: Buffer } = {}) {
  const nodes = o.nodes ?? NODES;
  return server((q, _b, r) => {
    const url = q.url!;
    if (url === '/system_stats') return json(r, {});
    if (url.startsWith('/object_info/')) { const c = url.split('/').pop()!; return json(r, nodes[c] ? { [c]: { input: { required: nodes[c] } } } : {}); }
    if (url === '/upload/image') return json(r, { name: 'start.png', subfolder: '', type: 'input' });
    if (url === '/prompt') return json(r, { prompt_id: 'job1', number: 1, node_errors: {} });
    if (url.startsWith('/history/')) return json(r, o.history ? o.history('job1') : { job1: { status: { status_str: 'success', completed: true }, outputs: { save: { images: [{ filename: 'movie_00001_.mp4', subfolder: 'video', type: 'output' }], animated: [true] } } } });
    if (url.startsWith('/view')) { r.writeHead(200); return r.end(o.file ?? clip); }
    return json(r, {});
  });
}
test('Wan sizes are multiples of 32 and lengths are 4n+1 frames, at most 121', () => {
  assert.deepEqual(V.wanSize(1920, 1080), [1280, 704]); assert.deepEqual(V.wanSize(1080, 1920), [704, 1280]);
  assert.equal(V.wanLength(5), 121); assert.equal(V.wanLength(60), 121); assert.equal(V.wanLength(2), 49);
});
test('ComfyUI: makes a clip from a picture, checks it, and takes and frees the GPU', async () => {
  const s = await comfy(); process.env.COMFYUI_URL = s.url; process.env.COMFYUI_REMOTE = '0';
  const p = await V.videoProvider(limits()); assert.equal(p?.id, 'comfyui');
  const r = req({ image: picture }); const out = await p!.generate(r, hooks());
  assert.equal(out.file, r.to); assert.equal(Math.round(out.sec), 1); assert.deepEqual([out.meta.width, out.meta.height, out.meta.frames], [64, 64, 24]); assert.deepEqual(fs.readFileSync(r.to), clip);
  const w = JSON.parse(s.seen.find((x) => x.url === '/prompt')!.body.toString()).prompt;
  assert.equal(w.start.inputs.image, 'start.png'); assert.deepEqual([w.latent.inputs.width, w.latent.inputs.height, w.latent.inputs.length], [1280, 704, 73]); assert.equal(w.sampler.inputs.seed, 7); assert.equal(w.positive.inputs.text, r.prompt);
  assert.match(s.seen.find((x) => x.url.startsWith('/view'))!.url, /filename=movie_00001_\.mp4&subfolder=video&type=output/); assert.ok(s.seen.some((x) => x.url === '/free')); assert.deepEqual(costs, []); assert.deepEqual(leftovers(), []); s.close();
});
test('ComfyUI: says exactly which nodes and files are missing, and then auto uses nothing', async () => {
  const { Wan22ImageToVideoLatent: _gone, ...nodes } = NODES;
  const s = await comfy({ nodes: { ...nodes, VAELoader: { vae_name: [['wan_2.1_vae.safetensors']] } } }); process.env.COMFYUI_URL = s.url;
  const st = await V.comfyVideo.status(); assert.equal(st.ready, false); assert.match(st.note, /the node Wan22ImageToVideoLatent/); assert.match(st.note, /the file wan2\.2_vae\.safetensors in ComfyUI\/models\/vae/); assert.doesNotMatch(st.note, /umt5|SaveVideo/);
  assert.equal(await V.videoProvider(limits()), null);
  await assert.rejects(V.comfyVideo.generate(req(), hooks()), /wan2\.2_vae/); assert.ok(!s.seen.some((x) => x.url === '/prompt')); s.close();
});
test('ComfyUI: a failed job says why, a damaged file is refused, and a cancelled job leaves the queue', async () => {
  let s = await comfy({ history: () => ({ job1: { status: { status_str: 'error', messages: [['execution_error', { exception_message: 'CUDA out of memory' }]] }, outputs: {} } }) }); process.env.COMFYUI_URL = s.url;
  await assert.rejects(V.comfyVideo.generate(req(), hooks()), /CUDA out of memory/); s.close();
  s = await comfy({ file: clip.subarray(0, 300) }); process.env.COMFYUI_URL = s.url; const bad = req();
  await assert.rejects(V.comfyVideo.generate(bad, hooks()), /damaged|no video/); assert.ok(!fs.existsSync(bad.to)); assert.deepEqual(leftovers(), []); s.close();
  s = await comfy({ history: () => ({}) }); process.env.COMFYUI_URL = s.url; const stop = new AbortController(); setTimeout(() => stop.abort(new Error('stop')), 150);
  await assert.rejects(V.comfyVideo.generate(req(), hooks(stop.signal)), /stop/);
  assert.ok(s.seen.some((x) => x.url === '/queue' && x.body.toString().includes('job1')) && s.seen.some((x) => x.url === '/interrupt' && x.body.toString().includes('job1'))); s.close();
});

// --- Runway --------------------------------------------------------------------------------------------------------
const TASK = '17f20503-6c24-4c16-946b-35dbbce2af2f';
const useRunway = (url: string) => { process.env.MOVIE_VIDEO_PROVIDER = 'runway'; process.env.RUNWAYML_API_SECRET = RUNWAY_KEY; process.env.RUNWAY_URL = url; };
function runway(o: { task?: (poll: number, url: string) => unknown; estimated?: number; create?: { code: number; body: unknown }; file?: Buffer } = {}) {
  let polls = 0; let url = '';
  const s = server((q, _b, r) => {
    if (q.method === 'POST') return o.create ? json(r, o.create.body, o.create.code) : json(r, { id: TASK, estimatedCost: { credits: o.estimated ?? 36 } });
    if (q.method === 'DELETE') { r.writeHead(204); return r.end(); }
    if (q.url === `/v1/tasks/${TASK}`) return json(r, o.task ? o.task(++polls, url) : ++polls < 3 ? { id: TASK, status: polls === 1 ? 'THROTTLED' : 'RUNNING', progress: 0.5, estimatedCost: { credits: 36 } } : { id: TASK, status: 'SUCCEEDED', output: [`${url}/out.mp4?_jwt=token`], cost: { credits: 36 } });
    if (q.url!.startsWith('/out.mp4')) { r.writeHead(200); return r.end(o.file ?? clip); }
    return json(r, {}, 404);
  });
  return s.then((x) => { url = x.url; useRunway(x.url); return x; });
}
test('Runway: sends the documented fields, follows the task, counts the credits and keeps the key to itself', async () => {
  const s = await runway(); const p = await V.videoProvider(limits({ credits: 100 })); assert.equal(p?.id, 'runway');
  const out = await p!.generate(req({ image: picture, height: 2000 }), hooks()); assert.equal(out.meta.job, TASK); assert.deepEqual(costs, [{ credits: 36 }]);
  const post = s.seen.find((x) => x.method === 'POST')!; assert.equal(post.url, '/v1/image_to_video'); assert.equal(post.headers.authorization, `Bearer ${RUNWAY_KEY}`); assert.equal(post.headers['x-runway-version'], '2024-11-06');
  const body = JSON.parse(post.body.toString()); assert.deepEqual({ ...body, promptImage: '' }, { model: 'gen4.5', promptText: 'a crow drinks from a pot', ratio: '720:1280', duration: 3, seed: 7, promptImage: '' }); assert.equal(body.promptImage, `data:image/png;base64,${PNG.toString('base64')}`);
  assert.equal(s.seen.at(-1)!.headers.authorization, undefined, 'the key is not sent to the download server'); assert.ok(!s.seen.some((x) => x.method === 'DELETE')); s.close();
});
test('Runway: a failed task and a wrong key give clear errors without the key', async () => {
  let s = await runway({ task: () => ({ id: TASK, status: 'FAILED', failure: 'Not allowed', failureCode: 'SAFETY.INPUT.TEXT', cost: { credits: 36 } }) });
  const { FatalError } = await import('../src/errors.ts');
  await assert.rejects(V.runway.generate(req(), hooks()), (e: Error) => e instanceof FatalError && /Not allowed \(SAFETY\.INPUT\.TEXT\)/.test(e.message)); assert.deepEqual(costs, [{ credits: 36 }]); s.close();
  costs = []; s = await runway({ create: { code: 401, body: { error: `The key ${RUNWAY_KEY} is not valid` } } });
  await assert.rejects(V.runway.generate(req(), hooks()), (e: Error) => e instanceof FatalError && /401/.test(e.message) && !e.message.includes(RUNWAY_KEY)); assert.deepEqual(costs, []); assert.ok(!logs.join().includes(RUNWAY_KEY)); s.close();
});
test('Runway: a cancelled clip is cancelled there too, and counted', async () => {
  const s = await runway({ task: () => ({ id: TASK, status: 'RUNNING', progress: 0.1 }) }); const stop = new AbortController(); setTimeout(() => stop.abort(new Error('stop')), 120);
  await assert.rejects(V.runway.generate(req(), hooks(stop.signal)), /stop/); assert.ok(s.seen.some((x) => x.method === 'DELETE' && x.url === `/v1/tasks/${TASK}`)); assert.deepEqual(costs, [{ credits: 36 }]); s.close();
});
test('Runway: a price above the expected one is cancelled at once', async () => {
  const s = await runway({ estimated: 500 }); await assert.rejects(V.runway.generate(req(), hooks()), /500 credits/); assert.ok(s.seen.some((x) => x.method === 'DELETE')); s.close();
});
test('Runway: a finished clip that cannot be used is not made again automatically', async () => {
  const s = await runway({ file: Buffer.from('not a video') }); const { FatalError } = await import('../src/errors.ts');
  await assert.rejects(V.runway.generate(req(), hooks()), (e: Error) => e instanceof FatalError && /already charged/.test(e.message)); s.close();
});

// --- Gemini --------------------------------------------------------------------------------------------------------
const useGemini = (url: string) => { process.env.MOVIE_VIDEO_PROVIDER = 'gemini'; process.env.GEMINI_API_KEY = GEMINI_KEY; process.env.GEMINI_URL = `${url}/v1beta`; };
const answer = (content: unknown, more = {}) => ({ id: 'v1_x', object: 'interaction', status: 'completed', model: 'gemini-omni-1.2-flash', steps: [{ type: 'user_input', content: [] }, { type: 'model_output', content: [content] }], usage: { total_input_tokens: 100, total_output_tokens: 17376, total_thought_tokens: 0, output_tokens_by_modality: [{ modality: 'video', tokens: 17376 }] }, ...more });
test('Gemini: makes a clip, waits for its file, counts the price from the answer, and keeps the key to its own address', async () => {
  let polls = 0; const cdn = await server((_q, _b, r) => { r.writeHead(200); r.end(clip); });
  const s = await server((q, _b, r) => {
    if (q.url === '/v1beta/interactions') return json(r, answer({ type: 'video', mime_type: 'video/mp4', uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc-1:download?alt=media' }));
    if (q.url === '/v1beta/files/abc-1') return json(r, { name: 'files/abc-1', state: ++polls < 2 ? 'PROCESSING' : 'ACTIVE' });
    if (q.url === '/v1beta/files/abc-1:download?alt=media') { r.writeHead(302, { Location: `${cdn.url}/x.mp4` }); return r.end(); }
    return json(r, {}, 404);
  });
  useGemini(s.url); const p = await V.videoProvider(limits({ usd: 1 })); assert.equal(p?.id, 'gemini');
  const out = await p!.generate(req({ image: picture }), hooks()); assert.equal(Math.round(out.sec), 1); assert.deepEqual(costs, [{ usd: 0.2087 }]);
  const post = s.seen[0]; assert.equal(post.headers['x-goog-api-key'], GEMINI_KEY); assert.ok(!s.seen.some((x) => x.url.includes(GEMINI_KEY)));
  const body = JSON.parse(post.body.toString()); assert.deepEqual(body.response_format, { type: 'video', aspect_ratio: '16:9', resolution: '720p', duration: '3s', delivery: 'uri' }); assert.deepEqual(body.input[0], { type: 'image', data: PNG.toString('base64'), mime_type: 'image/png' });
  assert.equal(s.seen.at(-1)!.headers['x-goog-api-key'], GEMINI_KEY); assert.equal(cdn.seen[0].headers['x-goog-api-key'], undefined, 'the key does not follow a redirect'); s.close(); cdn.close();
});
test('Gemini: failure, wrong key and cancel', async () => {
  let s = await server((_q, _b, r) => json(r, answer({}, { status: 'failed', steps: [], usage: undefined, errors: [{ message: `blocked for ${GEMINI_KEY}` }] }))); useGemini(s.url);
  await assert.rejects(V.gemini.generate(req(), hooks()), (e: Error) => /blocked for \[key\]/.test(e.message)); assert.deepEqual(costs, []); s.close();
  s = await server((_q, _b, r) => json(r, { error: { code: 'authentication', message: `API key ${GEMINI_KEY} is not valid` } }, 401)); useGemini(s.url);
  await assert.rejects(V.gemini.generate(req(), hooks()), (e: Error) => /401/.test(e.message) && !e.message.includes(GEMINI_KEY)); assert.deepEqual(costs, []); s.close();
  s = await server(() => {}); useGemini(s.url); const stop = new AbortController(); setTimeout(() => stop.abort(new Error('stop')), 80);
  await assert.rejects(V.gemini.generate(req(), hooks(stop.signal)), /stop/); assert.deepEqual(costs, [V.gemini.estimate(req())].map((c) => ({ usd: c.usd }))); assert.match(logs.join(), /may still charge/); s.close();
});

// --- Money and choosing --------------------------------------------------------------------------------------------
test('prices come from the documentation, and an unknown price refuses the job', async () => {
  useRunway('http://127.0.0.1:9'); process.env.GEMINI_API_KEY = GEMINI_KEY;
  assert.deepEqual(V.runway.estimate(req({ seconds: 4.2 })), { usd: 0, credits: 60 }); assert.deepEqual(V.gemini.estimate(req({ seconds: 10 })), { usd: 0.7, credits: 0 }); assert.deepEqual(V.comfyVideo.estimate(req()), { usd: 0, credits: 0 });
  process.env.RUNWAY_MODEL = 'gen9'; process.env.GEMINI_VIDEO_MODEL = 'omni-9'; assert.throws(() => V.runway.estimate(req()), /price.*gen9/); assert.throws(() => V.gemini.estimate(req()), /price.*omni-9/);
  assert.equal((await V.runway.status()).ready, false); await assert.rejects(V.runway.generate(req(), hooks()), /price/); await assert.rejects(V.videoProvider(limits({ credits: null })), /price/);
});
test('the limit is checked before anything is sent', async () => {
  const s = await runway();
  await assert.rejects(V.videoProvider(limits()), /Runway.*limit leaves 0/); await assert.rejects(V.videoProvider(limits({ usd: 100 })), /credits/);
  const p = await V.videoProvider(limits({ credits: 30 })); await assert.rejects(p!.generate(req({ seconds: 10 }), hooks()), /120 credits.*leaves 30/);
  assert.equal(s.seen.length, 0); assert.deepEqual(costs, []); s.close();
});
test('an explicit choice is never replaced, and a paid provider is never picked by itself', async () => {
  const s = await comfy(); process.env.COMFYUI_URL = s.url;
  process.env.MOVIE_VIDEO_PROVIDER = 'runway'; await assert.rejects(V.videoProvider(limits({ credits: null, usd: null })), /RUNWAYML_API_SECRET is not set/);
  process.env.MOVIE_VIDEO_PROVIDER = 'nope'; await assert.rejects(V.videoProvider(limits()), /Unknown video provider/);
  process.env.MOVIE_VIDEO_PROVIDER = 'none'; assert.equal(await V.videoProvider(limits()), null); s.close();
  process.env.COMFYUI_URL = 'http://127.0.0.1:9'; process.env.MOVIE_VIDEO_PROVIDER = 'comfyui'; await assert.rejects(V.videoProvider(limits()), /not running/);
  delete process.env.MOVIE_VIDEO_PROVIDER; process.env.RUNWAYML_API_SECRET = RUNWAY_KEY; process.env.GEMINI_API_KEY = GEMINI_KEY; assert.equal(await V.videoProvider(limits({ credits: null, usd: null })), null);
  await assert.rejects(V.runway.generate(req(), hooks()), /only with MOVIE_VIDEO_PROVIDER=runway/); await assert.rejects(V.gemini.generate(req(), hooks()), /only with MOVIE_VIDEO_PROVIDER=gemini/);
});
test('the list of all providers is complete and honest', async () => {
  process.env.HUNYUAN3D_URL = process.env.TRELLIS_URL = 'http://127.0.0.1:9'; process.env.RUNWAYML_API_SECRET = RUNWAY_KEY;
  const { providerList } = await import('../src/providers/registry.ts'); const list = await providerList(); const of = (c: string) => list.filter((p) => p.category === c);
  assert.deepEqual([...new Set(list.map((p) => p.category))], ['llm', 'image', 'video', 'image-to-3d', 'voice', 'music', 'sound-effects', 'render']);
  assert.deepEqual(of('video').map((p) => [p.id, p.paid, p.local, p.verified]), [['comfyui', false, false, 'fake-server'], ['runway', true, false, 'fake-server'], ['gemini', true, false, 'fake-server']]);
  assert.deepEqual(list.filter((p) => p.paid).map((p) => p.id), ['runway', 'gemini', 'tripo']); assert.ok(list.every((p) => p.name && p.cost && p.capabilities.length && typeof p.ready === 'boolean'));
  assert.equal(of('render').find((p) => p.id === 'ffmpeg')!.ready, true); assert.ok(!JSON.stringify(list).includes(RUNWAY_KEY));
});
