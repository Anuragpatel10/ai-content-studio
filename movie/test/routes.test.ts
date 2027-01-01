import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { fakeAgents, testDb, until } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>; let base: string; let close: () => Promise<void>;
before(async () => {
  db = await testDb('routes');
  const { Orchestrator, movieRoutes, config } = await import('../src/index.ts'); const { LocalQueue } = await import('../src/queue.ts'); const { createApp } = await import('../../server/src/app.js');
  const agents = fakeAgents(async (_input, ctx) => {
    if (ctx.task.key === 'plan') ctx.spawn([{ key: 'script', agentId: 'script-writer', action: 'do', title: 'Write', stage: 'script', gate: 'script', after: ['plan'] }, { key: 'end', agentId: 'rendering', action: 'do', title: 'Render', stage: 'rendering', after: ['script'] }]);
    if (ctx.task.key === 'script') await ctx.save({ kind: 'script', name: 'script', folder: 'script', ext: 'json', data: { title: 'T' }, provider: 'test', label: 'Test' });
    return { value: 1 };
  });
  const o = new Orchestrator({ queue: new LocalQueue(), agents }); await o.start();
  fs.mkdirSync(config.projects, { recursive: true });
  const srv = createApp({ movies: { routes: movieRoutes(o), files: config.projects } } as any).listen(0, '127.0.0.1'); await new Promise((ok) => srv.once('listening', ok));
  base = `http://127.0.0.1:${(srv.address() as any).port}`; close = async () => { await o.stop(); srv.closeAllConnections(); srv.close(); };
});
after(async () => { await close(); await db.stop(); });
const api = async (p: string, method = 'GET', body?: unknown, headers = {}) => { const r = await fetch(`${base}/api/movies${p}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) as any }; };

test('a film goes from brief to finished through the API', async () => {
  const made = await api('/', 'POST', { title: 'My film', prompt: 'A bear', height: 144, autonomy: 'manual', mode: 'explainer' }); assert.equal(made.status, 201); const id = made.body._id;
  assert.equal((await api(`/${id}`)).body.project.status, 'draft'); assert.equal((await api(`/${id}/start`, 'POST', {})).status, 200); assert.equal((await api(`/${id}/start`, 'POST', {})).status, 409);
  const asks = (gate: string) => until(gate, async () => { const d = (await api(`/${id}`)).body; return d.approvals.some((x: any) => x.gate === gate && x.status === 'pending') ? d : null; });
  // The brief: it can be approved as you changed it, in one step.
  const first = await asks('creative-brief'); const b = `/${id}/approvals/${first.approvals[0]._id}`; const mine = { mode: 'explainer', reason: '', audience: 'Children', look: 'Blue', scenes: [{ title: 'One', what: 'A bear' }], characters: [], narrator: 'Neel', music: 'none', reuse: [], checks: [] };
  for (const wrong of [{ approve: false, brief: mine }, { approve: true, brief: { ...mine, scenes: [] } }, { approve: true, brief: null }, { approve: true, brief: { ...mine, mode: 'animation-3d' } }]) assert.equal((await api(b, 'POST', wrong)).status, 400);
  assert.equal((await api(`/${id}/approvals/64b000000000000000000000`, 'POST', { approve: true, brief: mine })).status, 404); assert.equal((await api(b, 'POST', { approve: true, brief: mine })).status, 200); assert.equal((await api(b, 'POST', { approve: true, brief: mine })).status, 409);
  const waiting = await asks('script'); const said = waiting.artifacts.find((x: any) => x.kind === 'brief'); assert.deepEqual([said.approved, said.label], [true, 'Changed by you']); assert.equal((await (await fetch(base + said.url)).json()).audience, 'Children');
  assert.equal(waiting.project.stages.script, 'waiting'); assert.equal(waiting.artifacts.find((x: any) => x.kind === 'script').label, 'Test'); assert.equal((await fetch(base + waiting.artifacts.find((x: any) => x.kind === 'script').url)).status, 200);
  const a = `/${id}/approvals/${waiting.approvals.find((x: any) => x.gate === 'script')._id}`; assert.equal((await api(a, 'POST', {})).status, 400); assert.equal((await api(a, 'POST', { approve: true })).status, 200); assert.equal((await api(a, 'POST', { approve: true })).status, 409);
  const done = await until('end', async () => { const d = (await api(`/${id}`)).body; return d.project.status === 'completed' ? d : null; }); assert.equal(done.project.progress, 100);
  const task = done.tasks.find((t: any) => t.title === 'Write').taskId; assert.equal((await api(`/${id}/tasks/${task}/retry`, 'POST', {})).status, 409);
  const { logs } = (await api(`/${id}/logs`)).body; assert.ok(logs.length > 3); assert.equal((await api(`/${id}/logs?after=${logs.at(-1)._id}`)).body.logs.length, 0);
  const agents = (await api('/agents')).body; assert.equal(agents.agents.length, 21); assert.ok(agents.providers.length > 8);
  const { runs } = (await api(`/${id}/tasks/${task}/runs`)).body; assert.deepEqual(runs.map((x: any) => [x.attempt, x.status, x.error]), [[1, 'done', '']]); assert.ok(runs[0].waitMs >= 0 && runs[0].ms >= 0); assert.equal((await api(`/${id}/tasks/nothing/runs`)).status, 404);
  // Another film cannot be reached through this one.
  const other = (await api('/', 'POST', { prompt: 'Another' })).body._id; assert.equal((await api(`/${other}/tasks/${task}/retry`, 'POST', { force: true })).status, 404); assert.equal((await api(`/${other}/tasks/${task}/runs`)).status, 404);
  assert.equal((await api(`/${id}`, 'DELETE')).status, 200); assert.equal((await api(`/${id}`)).status, 404); assert.ok(fs.existsSync(path.join(process.env.MOVIE_PROJECTS_DIR!, 'my-film')), 'files stay');
});
test('bad requests are refused with a reason', async () => {
  assert.equal((await api('/', 'POST', {})).status, 400); assert.equal((await api('/', 'POST', { prompt: 'x', durationSec: 9999 })).status, 400); assert.equal((await api('/', 'POST', { prompt: 'x', height: 5 })).status, 400);
  const lesson = { key: 'light', text: 'Bright pictures: 2×', sure: 'clear' };
  for (const lessons of ['x', [{ key: 'a' }], [{ ...lesson, sure: 'certain' }], [lesson, lesson], [{ ...lesson, text: { $gt: '' } }], Array.from({ length: 13 }, (_, i) => ({ ...lesson, key: `k${i}` }))]) assert.equal((await api('/', 'POST', { prompt: 'x', lessons })).status, 400);
  const taught = await api('/', 'POST', { prompt: 'Taught', lessons: [lesson] }); assert.equal(taught.status, 201); assert.deepEqual(taught.body.lessons, [lesson]); assert.deepEqual((await api('/', 'POST', { prompt: 'Plain' })).body.lessons, []);
  assert.equal((await api('/not-an-id')).status, 400); assert.equal((await api('/64b000000000000000000000')).status, 404);
  assert.equal((await api('/', 'POST', { prompt: 'x' }, { Origin: 'https://evil.example' })).status, 403);
  // Regenerate: a film of its own with the same settings, linked to the first. The first stays as it is.
  const other = (await api('/', 'POST', { prompt: 'Another' })).body._id; assert.deepEqual((await api(`/${other}`)).body.versions, []);
  const v2 = (await api(`/${other}/version`, 'POST', { change: ' Make it funnier ', voice: 'studio', start: false })); assert.equal(v2.status, 201); assert.deepEqual([v2.body.version, v2.body.change, v2.body.prompt, v2.body.status, v2.body.voice], [2, 'Make it funnier', 'Another', 'draft', 'studio']);
  const v3 = (await api(`/${v2.body._id}/version`, 'POST', { start: false })).body; assert.deepEqual([v3.version, v3.change], [3, '']); assert.notEqual(v3.slug, v2.body.slug);
  for (const x of [other, v3._id]) assert.deepEqual((await api(`/${x}`)).body.versions.map((y: any) => [y._id, y.version]), [[other, 1], [v2.body._id, 2], [v3._id, 3]]);
  assert.equal((await api(`/${other}/version`, 'POST', { voice: 'x' })).status, 400);
  const { versionBrief } = await import('../src/agents/story.ts'); const { ARTIFACTS, Project } = await import('../src/db.ts'); const film = async (x: string) => (await Project.findById(x).lean())! as any;
  await ARTIFACTS.script.create({ project: other, kind: 'script', name: 'script', version: 1, provider: 'test', label: 'x', data: { scenes: [{ title: 'Opening', lines: [{ text: 'Once upon a time' }] }] } });
  assert.equal(await versionBrief(await film(other)), ''); assert.match(await versionBrief(await film(v2.body._id)), /version 2 .*Make it funnier[\s\S]*1\. Opening \| Once upon a time/); assert.match(await versionBrief(await film(v3._id)), /clearly different way/);
  // Who speaks is chosen for each film. Without the speech model, a new film uses the provider from the settings file.
  assert.equal((await api('/', 'POST', { prompt: 'x', voice: 'command' })).status, 400);
  for (const [voice, want] of [['ai-voice', 'ai-voice'], ['studio', 'studio'], [undefined, null]]) { const { _id } = (await api('/', 'POST', { prompt: 'x', voice })).body; assert.equal((await api(`/${_id}`)).body.project.voice, want); }
  const { voiceProvider } = await import('../src/providers/voice.ts'); assert.deepEqual([voiceProvider('ai-voice').id, voiceProvider(null).id], ['ai-voice', 'studio']);
  assert.ok((await fetch(`${base}/movie-files/..%2f..%2fetc%2fpasswd`)).status >= 400);
});
test('the universal studio routes answer, validate and protect', async () => {
  const modes = (await api('/modes')).body.modes; assert.deepEqual(modes.map((m: any) => m.id), ['explainer', 'advert', 'animation-2d', 'anime-3d']); assert.ok(modes.every((m: any) => m.name && m.engine && typeof m.ready === 'boolean'));
  assert.deepEqual((await api('/route', 'POST', { prompt: 'Explain how rain is made' })).body.mode, 'explainer'); assert.equal((await api('/route', 'POST', {})).status, 400);
  assert.equal((await api('/specialists')).body.departments.length, 7); const { providers } = (await api('/providers')).body; assert.ok(providers.length > 8); assert.ok(!/"[A-Za-z_]*(key|secret|token)"\s*:\s*"[^"]/i.test(JSON.stringify(providers)));
  for (const wrong of [{ mode: 'opera' }, { mode: 'animation-3d' }, { mode: 'realistic' }, { autonomy: 'wild' }, { limits: { usd: -5 } }, { limits: { repairs: 'x' } }, { library: ['64b000000000000000000000'] }, { library: [{ $gt: '' }] }]) assert.equal((await api('/', 'POST', { prompt: 'x', ...wrong })).status, 400, JSON.stringify(wrong));
  const made = await api('/', 'POST', { prompt: 'x', title: 'Universal' }); assert.equal(made.body.mode, null); assert.equal(made.body.autonomy, 'autonomous'); assert.deepEqual([made.body.limits.usd, made.body.limits.credits], [0, 0]); const id = made.body._id;
  assert.equal((await api(`/${id}`, 'PATCH', { limits: { calls: 5 }, autonomy: 'supervised' })).status, 200); const p = (await api(`/${id}`)).body; assert.equal(p.project.limits.calls, 5); assert.equal(p.project.autonomy, 'supervised'); assert.deepEqual(p.repairs, []);
  assert.equal((await api(`/${id}`, 'PATCH', { limits: { calls: -1 } })).status, 400); assert.equal((await api(`/${id}/edit`)).status, 404); assert.equal((await api(`/${id}/edit/export`, 'POST', {})).status, 404);
  assert.deepEqual((await api('/library')).body.items, []); assert.equal((await api('/library', 'POST', { projectId: id, id: 'hero' })).status, 404); assert.equal((await api('/library/64b000000000000000000000/model.glb')).status, 404); assert.ok(Array.isArray((await api('/memory')).body.items));
});
test('the library says what an item is and which films use it', async () => {
  const { LibraryItem } = await import('../src/db.ts');
  const x = await LibraryItem.create({ kind: 'character', key: 'hero', name: 'Hero', version: 1, dir: 'characters/hero.v1', model: 'model.glb', design: { name: 'Hero', species: 'rabbit', description: 'A white rabbit', prompt: 'long' }, meta: { clips: [{ name: 'walk', sec: 1 }] }, label: 'Kit', procedural: true, source: { title: 'Old film' } } as any);
  assert.equal((await api('/', 'POST', { prompt: 'x', library: [String(x._id)] })).status, 400, 'no new film can use a 3D model');
  const made = await api('/', 'POST', { prompt: 'x', title: 'Uses it' }); await (await import('../src/db.ts')).Project.updateOne({ _id: made.body._id }, { library: [String(x._id)] });
  const [it] = (await api('/library')).body.items; assert.equal(it.design.description, 'A white rabbit'); assert.equal(it.design.prompt, undefined); assert.deepEqual(it.clips, ['walk']); assert.deepEqual(it.films, [{ _id: made.body._id, title: 'Uses it', status: 'draft' }]);
  await LibraryItem.deleteOne({ _id: x._id });
});
test('an edit is checked against the film, saved as a new version, and never replaces the film', async () => {
  const { saveArtifact } = await import('../src/storage.ts'); const { Project } = await import('../src/db.ts');
  const id = (await api('/', 'POST', { prompt: 'x', title: 'Edited' })).body._id; const p = (await Project.findById(id).lean())!; const by = { taskId: 't', authorized: false };
  const film = { engine: 'motion', title: 'E', fps: 24, width: 256, height: 144, scenes: [{ sceneId: 's1', title: 'One', duration: 3 }, { sceneId: 's2', title: 'Two', duration: 2 }], subtitles: [] };
  await saveArtifact(p, by, { kind: 'movie', name: 'movie', folder: 'scenes', ext: 'json', data: film, provider: 't', label: 't' }); await saveArtifact(p, by, { kind: 'video', name: p.slug, folder: 'output', ext: 'mp4', bytes: 'film', provider: 't', label: 't', meta: { sec: 5 } });
  await saveArtifact(p, by, { kind: 'video', name: `${p.slug}-edit`, folder: 'output', ext: 'mp4', bytes: 'edit', provider: 't', label: 't', meta: { sec: 4, edit: 1 } });
  const first = (await api(`/${id}/edit`)).body; assert.equal(first.version, 0); assert.equal(first.edit.clips.length, 2); assert.equal(first.film.sec, 5); assert.equal(first.exports.length, 1); assert.match((await api(`/${id}`)).body.project.video.url, /edited\.v1\.mp4/);
  assert.equal((await api(`/${id}`)).body.project.art, null); const picture = (name: string) => saveArtifact(p, by, { kind: 'image', name, folder: 'output', ext: 'png', bytes: name, provider: 't', label: 't' });
  await picture('poster'); await picture('later'); assert.match((await api('/')).body.projects.find((x: any) => x._id === id).art, /poster\.v1\.png$/, 'the poster stands for the film');
  const change = (f: (e: any) => void) => { const e = structuredClone(first.edit); f(e); return api(`/${id}/edit`, 'PUT', e); };
  assert.equal((await change((e) => { e.clips[0].to = 9; })).status, 400); assert.equal((await change((e) => { e.clips[0].sceneId = 'gone'; })).status, 400); assert.equal((await change((e) => { e.clips = []; })).status, 400);
  assert.equal((await change((e) => { e.clips.reverse(); })).body.version, 1); assert.equal((await change((e) => { e.clips[0].to = 1; })).body.version, 2); assert.equal((await api(`/${id}/edit`)).body.version, 2); assert.equal((await api(`/${id}/edit/export`, 'POST', {})).status, 409, 'the film is not finished');
});
test('memory lists the notes of every film, or of one, and clearing the times keeps the notes', async () => {
  const { Memory } = await import('../src/db.ts'); const [a, b] = ['64b0000000000000000000a1', '64b0000000000000000000b2'];
  await Memory.create([{ scope: 'project', project: a, kind: 'decision', key: 'k', value: { text: 'script rejected: Shorter' } }, { scope: 'project', project: b, kind: 'lesson', key: 'k', value: { text: 'x' } }, { scope: 'library', kind: 'tool', key: 'audio/mix-sound', value: { runs: 1, failed: 0, totalMs: 5 } }] as any);
  const notes = async (q = '') => (await api(`/memory${q}`)).body.items.filter((x: any) => x.scope === 'project').map((x: any) => x.project).sort();
  assert.deepEqual(await notes(), [a, b]); assert.deepEqual(await notes(`?projectId=${a}`), [a]); assert.equal((await api('/memory?projectId=x')).status, 400);
  assert.equal((await api('/memory/times', 'DELETE')).status, 200); assert.equal(await Memory.countDocuments({ scope: 'library' }), 0); assert.deepEqual(await notes(), [a, b]);
  await Memory.deleteMany({ project: { $in: [a, b] } });
});
