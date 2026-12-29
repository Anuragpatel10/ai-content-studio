import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { server, testDb, tinyGlb } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>;
let I: typeof import('../src/providers/image.ts'); let M: typeof import('../src/providers/model3d.ts');
const costs: any[] = []; const hooks = (signal = new AbortController().signal) => ({ signal, progress() {}, log() {}, cost: async (c: any) => { costs.push(c); } });
const json = (s: any, body: unknown, code = 200) => { s.writeHead(code, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(body)); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let picture: string;
before(async () => { process.env.COMFYUI_POLL_MS = '5'; db = await testDb('prov'); I = await import('../src/providers/image.ts'); M = await import('../src/providers/model3d.ts'); picture = path.join(db.tmp, 'p.png'); fs.writeFileSync(picture, PNG); });
after(() => db.stop());
const req = { subject: 'rabbit', prompt: 'a rabbit', negative: 'text', views: [{ name: 'front', prompt: 'front view' }, { name: 'side', prompt: 'side view' }], width: 512, height: 512, seed: 7, colors: ['#ff0000'] };

test('workflow values are filled in with their own types', () => {
  assert.deepEqual(I.fillWorkflow({ a: '{{seed}}', b: 'x {{seed}}', c: ['n', 0] }, { seed: 5 }), { a: 5, b: 'x 5', c: ['n', 0] });
  assert.throws(() => I.fillWorkflow('{{nope}}', {}), /nope/);
});
test('ComfyUI: runs the workflow for every view, uses the first as reference, and frees the GPU', async () => {
  process.env.COMFYUI_REMOTE = '0'; let n = 0; let polls = 0;
  const s = await server((q, b, r) => {
    if (q.url === '/system_stats') return json(r, {});
    if (q.url!.startsWith('/object_info')) return json(r, { CheckpointLoaderSimple: { input: { required: { ckpt_name: [['toon.safetensors']] } } } });
    if (q.url === '/upload/image') return json(r, { name: 'ref.png', subfolder: '' });
    if (q.url === '/prompt') return json(r, { prompt_id: `job${++n}` });
    if (q.url!.startsWith('/history/')) { const id = q.url!.split('/').pop()!; return json(r, ++polls % 2 ? {} : { [id]: { status: { status_str: 'success', completed: true }, outputs: { save: { images: [{ filename: `${id}.png`, subfolder: '', type: 'output' }] } } } }); }
    if (q.url!.startsWith('/view')) { r.writeHead(200); return r.end(PNG); }
    if (q.url === '/free') { r.writeHead(200); return r.end(); }
    return json(r, {}, 404);
  });
  process.env.COMFYUI_URL = s.url; process.env.COMFYUI_VRAM_GB = '0.1';
  assert.deepEqual(await I.comfyui.status(), { ready: true, note: 'toon.safetensors' }); assert.equal((await I.imageProvider()).id, 'comfyui');
  const out = await I.comfyui.generate(req, hooks());
  assert.deepEqual(out.map((x) => x.view), ['front', 'side']); assert.deepEqual(out[0].png, PNG);
  const sent = s.seen.filter((x) => x.url === '/prompt').map((x) => JSON.parse(x.body.toString()).prompt);
  assert.equal(sent[0].sampler.inputs.seed, 7); assert.equal(sent[0].checkpoint.inputs.ckpt_name, 'toon.safetensors'); assert.match(sent[0].positive.inputs.text, /front view/); assert.equal(sent[1].reference.inputs.image, 'ref.png');
  assert.ok(s.seen.some((x) => x.url === '/free')); s.close();
});
test('ComfyUI: reports a failed job, and a cancelled one is removed from its queue', async () => {
  let mode = 'error';
  const s = await server((q, _b, r) => {
    if (q.url!.startsWith('/object_info')) return json(r, { CheckpointLoaderSimple: { input: { required: { ckpt_name: [['a']] } } } });
    if (q.url === '/prompt') return json(r, { prompt_id: 'j' });
    if (q.url!.startsWith('/history/')) return json(r, mode === 'error' ? { j: { status: { status_str: 'error', messages: [['execution_error', { exception_message: 'CUDA out of memory' }]] }, outputs: {} } } : {});
    return json(r, {});
  });
  process.env.COMFYUI_URL = s.url; process.env.COMFYUI_REMOTE = '1';
  await assert.rejects(I.comfyui.generate(req, hooks()), /CUDA out of memory/);
  mode = 'wait'; const stop = new AbortController(); setTimeout(() => stop.abort(new Error('stop')), 60);
  await assert.rejects(I.comfyui.generate(req, hooks(stop.signal))); assert.ok(s.seen.some((x) => x.url === '/queue' && x.body.toString().includes('"j"')) && s.seen.some((x) => x.url === '/interrupt')); s.close();
});
test('without any image model the colour card is used, and is labelled as such', async () => {
  process.env.COMFYUI_URL = 'http://127.0.0.1:9'; const p = await I.imageProvider(); assert.equal(p.id, 'card'); assert.equal(p.procedural, true);
  const out = await p.generate(req, hooks()); assert.equal(out.length, 2); assert.equal(out[0].png.toString('latin1', 1, 4), 'PNG');
});
const model = (more = {}) => ({ subject: 'rabbit', image: picture, views: { front: picture, back: picture }, seed: 3, tmp: db.tmp, ...more });
test('Hunyuan3D: sends one picture, follows the job and checks the model', async () => {
  let polls = 0;
  const s = await server((q, _b, r) => (q.url === '/openapi.json' ? json(r, {}) : q.url === '/send' ? json(r, { uid: 'u1' }) : json(r, ++polls < 3 ? { status: 'processing' } : { status: 'completed', model_base64: tinyGlb().toString('base64') })));
  process.env.HUNYUAN3D_URL = s.url; process.env.HUNYUAN3D_REMOTE = '1'; assert.equal((await M.modelProvider()).id, 'hunyuan3d');
  const to = path.join(db.tmp, 'h.glb'); const out = await M.makeModel(M.hunyuan3d, model(), to, hooks(), { pollMs: 5 });
  assert.equal(out.report.triangles, 1); assert.equal(JSON.parse(s.seen.find((x) => x.url === '/send')!.body.toString()).image, PNG.toString('base64')); s.close();
});
test('TRELLIS: sends all views in one request and downloads the result', async () => {
  const s = await server((q, _b, r) => { if (q.url === '/download/model') { r.writeHead(200); return r.end(tinyGlb()); } if (q.url === '/status') return json(r, { status: 'PROCESSING', progress: 50, busy: true }); setTimeout(() => json(r, { status: 'COMPLETE', model_url: '/download/model' }), 40); });
  process.env.TRELLIS_URL = s.url; process.env.TRELLIS_REMOTE = '1';
  const out = await M.makeModel(M.trellis, model(), path.join(db.tmp, 't.glb'), hooks(), { pollMs: 10 });
  assert.deepEqual(out.views, ['front', 'back']); const post = s.seen.find((x) => x.method === 'POST')!; assert.equal(post.url, '/generate_multi_no_preview'); assert.equal(post.body.toString().split('name="image_list_base64"').length - 1, 2); s.close();
});
test('Tripo: uploads the views, waits, downloads and counts the credits; without a key it refuses', async () => {
  let polls = 0; costs.length = 0;
  const s = await server((q, _b, r) => {
    if (q.url === '/files') return json(r, { code: 0, data: { file_token: 'tok' } });
    if (q.url === '/generation/multiview-to-model') return json(r, { code: 0, data: { task_id: 'k', status: 'queued' } });
    if (q.url === '/tasks/k') return json(r, { code: 0, data: ++polls < 2 ? { status: 'running', progress: 40 } : { status: 'success', progress: 100, output: { model_url: `${s.url}/m.glb` }, credits_consumed: 40 } });
    r.writeHead(200); return r.end(tinyGlb());
  });
  process.env.TRIPO_URL = s.url; delete process.env.TRIPO_API_KEY;
  await assert.rejects(M.makeModel(M.tripo, model(), path.join(db.tmp, 'x.glb'), hooks()), /TRIPO_API_KEY/);
  process.env.TRIPO_API_KEY = 'test-key'; await M.makeModel(M.tripo, model(), path.join(db.tmp, 'x.glb'), hooks(), { pollMs: 5 });
  const post = s.seen.find((x) => x.url!.startsWith('/generation'))!; assert.equal(post.headers.authorization, 'Bearer test-key'); assert.deepEqual(JSON.parse(post.body.toString()).inputs, [{ front: 'tok' }, { back: 'tok' }]); assert.deepEqual(costs, [{ credits: 40 }]);
  assert.equal(s.seen.at(-1)!.headers.authorization, undefined, 'the key is not sent to the download server'); s.close();
});
test('a damaged model from a provider is refused', async () => {
  const s = await server((q, _b, r) => (q.url === '/send' ? json(r, { uid: 'u' }) : json(r, { status: 'completed', model_base64: tinyGlb().subarray(0, 200).toString('base64') })));
  process.env.HUNYUAN3D_URL = s.url; await assert.rejects(M.makeModel(M.hunyuan3d, model(), path.join(db.tmp, 'bad.glb'), hooks(), { pollMs: 5 }), /not usable/); s.close();
});
test('Hunyuan3D 2.1: found without its docs page, and the key is sent', async () => {
  const s = await server((q, _b, r) => (q.url === '/health' ? json(r, { status: 'healthy' }) : q.url === '/openapi.json' ? json(r, {}, 404) : q.headers.authorization !== 'Bearer k' ? json(r, {}, 401) : q.url === '/send' ? json(r, { uid: 'u' }) : json(r, { status: 'completed', model_base64: tinyGlb().toString('base64') })));
  process.env.HUNYUAN3D_URL = s.url; assert.equal((await M.hunyuan3d.status()).ready, true); const to = path.join(db.tmp, 'h21.glb');
  await assert.rejects(M.makeModel(M.hunyuan3d, model(), to, hooks(), { pollMs: 5 }), /401/); process.env.HUNYUAN3D_API_KEY = 'k'; await M.makeModel(M.hunyuan3d, model(), to, hooks(), { pollMs: 5 }); s.close();
});
test('schemas for Claude have no tuples, which its command refuses', async () => {
  const { plainArrays } = await import('../src/providers/llm.ts'); const { z } = await import('zod'); const { Board } = await import('../src/cinematography.ts');
  const text = JSON.stringify(plainArrays(z.toJSONSchema(z.object({ shots: z.array(Board) }), { io: 'input' }))); assert.ok(!text.includes('prefixItems')); assert.match(text, /"minItems":3,"maxItems":3/);
});
