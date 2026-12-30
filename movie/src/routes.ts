/** HTTP API of the movie studio, mounted at /api/movies by the server. See docs/API.md. */
import fs from 'node:fs';
import express from 'express';
import type { Request, Response } from 'express';
import { AGENTS } from './agents/index.ts';
import { blenderBin, config } from './config.ts';
import { Lessons } from './brief.ts';
import { printOf, recordsOf } from './cast.ts';
import { LANES, STAGES } from './contracts.ts';
import type { Stage } from './contracts.ts';
import { frameCount, movieDuration, sceneFrames } from './contracts.ts';
import { AgentRecord, Approval, ARTIFACTS, artifactStores, LibraryItem, Log, Memory, Project, RenderJob, Repair, Task, TaskRun } from './db.ts';
import type { ArtifactDoc, LibraryDoc, MemoryDoc, ProjectDoc, RunDoc, TaskDoc } from './db.ts';
import { MovieError } from './errors.ts';
import { FFMPEG } from './ffmpeg.ts';
import { gpuHolder, probeGpu } from './gpu.ts';
import { keepInLibrary, libraryFile, linkCharacter } from './library.ts';
import { AUTONOMY, DEFAULT_LIMITS, Edit, engineOf, Limits, MODES } from './media.ts';
import { latest, usageOf } from './orchestrator.ts';
import type { Orchestrator } from './orchestrator.ts';
import { IMAGE_PROVIDERS } from './providers/image.ts';
import { llmReady } from './providers/llm.ts';
import { MODEL_PROVIDERS } from './providers/model3d.ts';
import { providerList } from './providers/registry.ts';
import { videoProvider } from './providers/video.ts';
import { newestSteps, versionOfSteps } from './steps.ts';
import { FILM_VOICES, usualVoice, voiceProvider } from './providers/voice.ts';
import { chooseMode, MODE_INFO } from './router.ts';
import { DEPARTMENTS } from './specialists.ts';
import { saveArtifact } from './storage.ts';
import { listSurfaces, loadSurfaces, surfaceFile } from './surfaces.ts';
import { HttpError } from '../../server/src/core/lib.js';
import { settings } from '../../server/src/core/models.js';

const urlOf = (p: Pick<ProjectDoc, 'slug'>, file: string | null) => file && `/movie-files/${p.slug}/${file}`;
const STATE = { pending: 'pending', queued: 'running', running: 'running', waiting_for_approval: 'waiting', completed: 'done', failed: 'failed', cancelled: 'failed' } as const;
export function stagesOf(tasks: Pick<TaskDoc, 'stage' | 'status'>[]) {
  return Object.fromEntries(STAGES.map((s) => {
    const list = tasks.filter((t) => t.stage === s).map((t) => STATE[t.status]);
    const has = (x: string) => list.includes(x as any);
    return [s, has('failed') ? 'failed' : has('running') ? 'running' : has('waiting') ? 'waiting' : !list.length || !has('done') ? 'pending' : list.every((x) => x === 'done') ? 'done' : 'running'];
  })) as Record<Stage, string>;
}
/** Finished tasks by rough weight, so that rendering counts for more than writing a file. */
const WEIGHT: Partial<Record<Stage, number>> = { images: 2, models: 2, rendering: 8 };
const progressOf = (tasks: TaskDoc[]) => { let all = 0; let got = 0; for (const t of tasks) { const w = WEIGHT[t.stage] ?? 1; all += w; got += w * (t.status === 'completed' ? 1 : t.status === 'waiting_for_approval' ? 0.95 : t.status === 'running' ? t.progress * 0.95 : 0); } return tasks.length < 3 ? Math.round((got / Math.max(1, all)) * 5) : Math.round((got / all) * 100); };
/** The film's poster, or its newest picture until there is one. */
const posterOf = async (p: ProjectDoc) => (await latest(p._id, 'image', 'poster')) ?? (await ARTIFACTS.image.findOne({ project: p._id, kind: 'image', file: { $ne: null } }).sort({ createdAt: -1 }).lean<ArtifactDoc>());
async function summary(p: ProjectDoc) {
  const tasks = await Task.find({ project: p._id, superseded: false }).select('stage status progress').lean<TaskDoc[]>(); const [v, poster] = await Promise.all([latest(p._id, 'video', p.slug), posterOf(p)]);
  return { _id: p._id, slug: p.slug, title: p.title, prompt: p.prompt, language: p.language, durationSec: p.durationSec, fps: p.fps, height: p.height, status: p.status, auto: p.auto, progress: p.status === 'completed' ? 100 : progressOf(tasks), stages: stagesOf(tasks), cost: p.cost, mode: p.mode, modeReason: p.modeReason, autonomy: p.autonomy ?? (p.auto ? 'autonomous' : 'manual'), limits: p.limits ?? null, voice: p.voice ?? null, characters: p.characters ?? [], version: p.version ?? 1, change: p.change ?? '', steps: p.status === 'draft' ? null : { version: versionOfSteps(p), newest: newestSteps().version }, repairs: { used: p.repairsUsed ?? 0, max: p.limits?.repairs ?? 0 }, usage: usageOf(p), elapsedMs: p.elapsedMs, error: p.error, updatedAt: p.updatedAt, createdAt: p.createdAt, art: poster ? urlOf(p, poster.file) : null, video: v ? { url: urlOf(p, v.file), sec: v.meta.sec } : null };
}
const taskView = (t: TaskDoc) => ({ taskId: t.taskId, agentId: t.agentId, action: t.action, title: t.title, stage: t.stage, status: t.status, gate: t.gate, dependencies: t.dependencies, input: t.input, output: t.output, error: t.error, attempts: t.attempts, maxAttempts: t.maxAttempts, progress: t.progress, note: t.note, startedAt: t.startedAt, finishedAt: t.finishedAt, elapsedMs: t.elapsedMs + (t.status === 'running' && t.startedAt ? Date.now() - t.startedAt.getTime() : 0) });

let seen: { at: number; value: unknown[] } = { at: 0, value: [] };
/** Which tools and services can be used now. Cached, because the page asks every few seconds. */
async function providers(o: Orchestrator) {
  if (Date.now() - seen.at < 15_000) return seen.value;
  const row = async (kind: string, name: string, s: Promise<{ ready: boolean; note: string }>) => ({ kind, name, ...(await s.catch((e) => ({ ready: false, note: String(e.message) }))) });
  const bin = blenderBin();
  const value = await Promise.all([
    row('llm', 'Writing AI', llmReady()), ...Object.values(IMAGE_PROVIDERS).map((p) => row('image', p.name, p.status())), ...Object.values(MODEL_PROVIDERS).map((p) => row('model3d', p.name, p.status())),
    row('voice', voiceProvider().name, voiceProvider().status()), row('blender', 'Blender', Promise.resolve(bin ? { ready: true, note: bin } : { ready: false, note: 'Not found. Set BLENDER_BIN' })),
    row('ffmpeg', 'ffmpeg', Promise.resolve({ ready: !!FFMPEG, note: 'H.264 and AAC' })), row('queue', o.queue.name, Promise.resolve({ ready: o.queue.healthy(), note: config.rabbitUrl ? 'RABBITMQ_URL' : 'Set RABBITMQ_URL to use RabbitMQ' })),
  ]);
  seen = { at: Date.now(), value };
  return value;
}

export function movieRoutes(o: Orchestrator) {
  const r = express.Router();
  const find = async (q: Request) => { const p = await Project.findById(q.params.id as string).lean<ProjectDoc>(); if (!p) throw new MovieError(404, 'Movie not found'); return p; };
  const did = (s: Response) => s.json({ ok: true });

  r.get('/', async (_q, s) => {
    const list = await Promise.all((await Project.find().sort({ updatedAt: -1 }).limit(100).lean<ProjectDoc[]>()).map(summary));
    const [failedTasks, rendering] = await Promise.all([Task.countDocuments({ status: 'failed', superseded: false }), RenderJob.countDocuments({ status: 'running' })]);
    s.json({ projects: list, totals: { active: list.filter((p) => ['running', 'waiting_for_approval', 'paused'].includes(p.status)).length, completed: list.filter((p) => p.status === 'completed').length, failedTasks, rendering, cost: list.reduce((a, p) => ({ usd: a.usd + p.cost.usd, credits: a.credits + p.cost.credits, calls: a.calls + p.cost.calls }), { usd: 0, credits: 0, calls: 0 }) } });
  });
  r.post('/', async (q, s) => {
    const { title, prompt, language, durationSec, auto, fps, height, mode, autonomy, limits, library, characters, lessons, voice } = q.body ?? {};
    if (!String(prompt ?? '').trim()) throw new MovieError(400, 'Describe the film first');
    if (mode !== undefined && mode !== 'auto' && !MODES.includes(mode)) throw new MovieError(400, `Unknown mode. Use auto or one of: ${MODES.join(', ')}`);
    if (autonomy !== undefined && !AUTONOMY.includes(autonomy)) throw new MovieError(400, `Unknown autonomy. Use one of: ${AUTONOMY.join(', ')}`);
    if (voice != null && !FILM_VOICES.includes(voice)) throw new MovieError(400, `Unknown voice. Use one of: ${FILM_VOICES.join(', ')}`);
    const max = Limits.safeParse({ ...DEFAULT_LIMITS, ...(limits ?? {}) }); if (!max.success) throw new MovieError(400, `The limits are not valid: ${max.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    const kept: string[] = Array.isArray(library) ? library.map(String) : []; if (kept.some((x) => !/^[0-9a-f]{24}$/.test(x)) || (await LibraryItem.countDocuments({ _id: { $in: kept } })) !== new Set(kept).size) throw new MovieError(400, 'A chosen library item does not exist');
    if (characters !== undefined && !Array.isArray(characters)) throw new MovieError(400, 'The characters are not valid'); const cast = [...new Set<string>((characters ?? []).map(String))];
    if (cast.length > 6) throw new MovieError(400, 'A film can have up to 6 characters'); if ((await recordsOf(cast)).size !== cast.length) throw new MovieError(400, 'One of those characters no longer exists');
    if (kept.length && cast.length) {
      const [models, people] = [(await LibraryItem.find({ _id: { $in: kept }, kind: 'character' } as any).lean<LibraryDoc[]>()), await recordsOf(cast)]; const mine = (x: LibraryDoc) => people.get(String(x.character));
      if (cast.length + models.filter((x) => !mine(x)).length > 6) throw new MovieError(400, 'A film can have up to 6 characters');
      const odd = models.find((x) => mine(x)?.dna?.species && mine(x)!.dna!.species !== x.design.species); if (odd) throw new MovieError(400, `The 3D model of ${odd.name} is a ${odd.design.species}, but the character is a ${mine(odd)!.dna!.species} now. Choose only one of the two.`);
    }
    const learned = Lessons.safeParse(lessons ?? []); if (!learned.success) throw new MovieError(400, `The lessons are not valid: ${learned.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    // Without a word about it the studio works by itself; `auto` is the older way to say so.
    const level = autonomy ?? (typeof auto === 'boolean' ? (auto ? 'autonomous' : 'manual') : 'autonomous');
    s.status(201).json(await o.create({ title: String(title ?? '').trim() || String(prompt).trim().split(/\s+/).slice(0, 6).join(' ').slice(0, 80), prompt, language, durationSec, auto: level === 'autonomous', autonomy: level, fps, height, mode: kept.length ? 'animation-3d' : mode === undefined || mode === 'auto' ? null : mode, limits: max.data, library: kept, characters: cast, lessons: learned.data, voice: voice === undefined ? await usualVoice() : voice }));
  });
  r.get('/agents', async (_q, s) => {
    const [records, busy, waiting, failed, gpu, holder, tools] = await Promise.all([AgentRecord.find().lean(), Task.find({ status: 'running' }).lean<TaskDoc[]>(), Task.find({ status: { $in: ['queued', 'waiting_for_approval'] } }).lean<TaskDoc[]>(), Task.distinct('agentId', { status: 'failed', superseded: false }), probeGpu(), gpuHolder(), providers(o)]);
    const titles = new Map((await Project.find({ _id: { $in: busy.map((t) => t.project) } }).select('title').lean()).map((p) => [String(p._id), p.title]));
    const agents = await Promise.all(Object.values(AGENTS).map(async (a) => {
      const rec = records.find((x) => x._id === a.id); const now = busy.find((t) => t.agentId === a.id); const names = Object.keys(a.actions);
      return { id: a.id, name: a.name, responsibilities: a.responsibilities, tools: a.tools, lane: await a.lane(names[0], { voice: null }), actions: names, retry: a.retry, status: now ? 'working' : waiting.some((t) => t.agentId === a.id) ? 'waiting' : failed.includes(a.id) ? 'failed' : 'idle',
        current: now ? { taskId: now.taskId, projectId: now.project, projectTitle: titles.get(String(now.project)), action: now.title, startedAt: now.startedAt } : null, done: rec?.done ?? 0, failed: rec?.failed ?? 0, avgMs: rec?.done ? Math.round(rec.totalMs / (rec.done + rec.failed)) : 0 };
    }));
    s.json({ agents, lanes: Object.fromEntries(LANES.map((l) => [l, { limit: config.lanes[l], running: busy.filter((t) => t.lane === l).length, queued: waiting.filter((t) => t.lane === l && t.status === 'queued').length }])), gpu: gpu && { ...gpu, reserved: holder }, providers: tools });
  });
  r.get('/modes', async (_q, s) => {
    const video = await videoProvider(DEFAULT_LIMITS).catch(() => null);
    s.json({ modes: MODES.map((id) => { const needs = id === 'realistic' && !video; return { id, name: MODE_INFO[id].name, description: MODE_INFO[id].description, engine: engineOf(id), ready: !needs, note: needs ? 'No video model is ready, so shots would be labelled still pictures.' : MODE_INFO[id].note }; }) });
  });
  r.post('/route', async (q, s) => { const text = String(q.body?.prompt ?? '').trim(); if (!text) throw new MovieError(400, 'Describe the film first'); const stop = new AbortController(); s.on('close', () => stop.abort()); s.json(await chooseMode(text, stop.signal)); });
  r.get('/specialists', (_q, s) => { s.json({ departments: DEPARTMENTS }); });
  r.get('/providers', async (_q, s) => { s.json({ providers: await providerList() }); });
  const fileOf = (x: LibraryDoc, name: string | null) => name && `/api/movies/library/${x._id}/${name}`;
  const itemView = (x: LibraryDoc) => ({ _id: x._id, kind: x.kind, key: x.key, name: x.name, version: x.version, source: { title: x.source.title }, url: fileOf(x, x.model), preview: fileOf(x, x.preview), label: x.label, procedural: x.procedural, createdAt: x.createdAt });
  /** What the library page shows beside the model. The prompts stay out: they are long and only for the agents. */
  const aboutItem = ({ design: d, meta }: LibraryDoc) => ({ design: { description: d?.description, clothing: d?.clothing, materials: d?.materials, atmosphere: d?.atmosphere, lighting: d?.lighting, height: d?.height, colors: d?.colors }, clips: (meta?.clips ?? []).map((c: { name: string }) => c.name) });
  const itemOf = async (id: string) => { const x = await LibraryItem.findById(id).lean<LibraryDoc>(); if (!x) throw new MovieError(404, 'Not in the library'); return x; };
  /** Photographed surfaces for the sets, from Poly Haven. The choice is a setting: PATCH /api/settings { films: { surfaces } }. */
  r.get('/surfaces', async (_q, s) => { s.json({ on: (await settings())!.films?.surfaces !== false, surfaces: (await listSurfaces()).map(({ about, ...x }) => ({ ...x, picture: about && `/api/movies/surfaces/${x.key}.jpg`, about: about && { name: about.name, authors: about.authors, url: about.url, licence: about.licence } })) }); });
  r.post('/surfaces', async (_q, s) => { await loadSurfaces().catch((e) => { throw new HttpError(502, (e as Error).message); }); did(s); }); // the server shows the words of an HttpError
  r.get('/surfaces/:name', async (q, s) => { const f = surfaceFile(q.params.name.replace(/\.jpg$/, '')); if (!f || !fs.existsSync(f)) throw new MovieError(404, 'Not found'); s.sendFile(f); });
  r.get('/library', async (_q, s) => {
    const [items, films] = await Promise.all([LibraryItem.find().sort({ createdAt: -1 }).lean<LibraryDoc[]>(), Project.find({ 'library.0': { $exists: true } }).sort({ createdAt: -1 }).select('title status library').lean<ProjectDoc[]>()]);
    const people = await recordsOf(items.map((x) => x.character && String(x.character))); const owner = (x: LibraryDoc) => { const c = x.character && people.get(String(x.character)); return c ? { _id: c._id, name: c.name, /** The record says the same as when the model was made. */ same: printOf(c) === x.print } : null; };
    s.json({ items: items.map((x) => ({ ...itemView(x), character: owner(x), ...aboutItem(x), films: films.filter((p) => p.library.some((id) => String(id) === String(x._id))).map((p) => ({ _id: p._id, title: p.title, status: p.status })) })) });
  });
  r.post('/library', async (q, s) => { s.status(201).json(itemView(await keepInLibrary(q.body?.projectId, String(q.body?.id ?? '')))); });
  r.get('/library/:item/:name', async (q, s) => { const x = await itemOf(q.params.item); if (![x.model, x.preview].includes(q.params.name)) throw new MovieError(404, 'Not found'); s.sendFile(libraryFile(x, q.params.name)); });
  r.put('/library/:item/character', async (q, s) => { const to = q.body?.character; if (to !== null && typeof to !== 'string') throw new MovieError(400, 'Say which character'); s.json({ character: (await linkCharacter(q.params.item, to)).character }); });
  r.delete('/library/:item', async (q, s) => { const x = await itemOf(q.params.item); await LibraryItem.deleteOne({ _id: x._id }); did(s); }); // films made with it have their own copy; the files stay on disk
  /** The notes of one film, or of every film, and the numbers about tools. */
  r.get('/memory', async (q, s) => {
    const id = q.query.projectId; if (id !== undefined && !(typeof id === 'string' && /^[0-9a-f]{24}$/.test(id))) throw new MovieError(400, 'projectId is not valid');
    const [notes, tools] = await Promise.all([{ scope: 'project', ...(id ? { project: id } : {}) }, { scope: 'library' }].map((w) => Memory.find(w as any).sort({ updatedAt: -1 }).limit(200).lean<MemoryDoc[]>()));
    s.json({ items: [...notes!, ...tools!].map((x) => ({ _id: x._id, scope: x.scope, project: x.project, kind: x.kind, key: x.key, value: x.value, uses: x.uses, createdAt: x.createdAt })) });
  });
  r.delete('/memory/times', async (_q, s) => { await Memory.deleteMany({ scope: 'library', kind: 'tool' }); did(s); });
  r.delete('/memory/:item', async (q, s) => { const x = await Memory.deleteOne({ _id: q.params.item }); if (!x.deletedCount) throw new MovieError(404, 'Not found'); did(s); });

  const editable = async (q: Request) => { const p = await find(q); const film = (await latest(p._id, 'movie'))?.data; if (!film || !(await latest(p._id, 'video', p.slug))) throw new MovieError(404, 'The film is not finished yet'); return { p, film }; };
  const firstEdit = (film: any): Edit => ({ clips: film.scenes.map((x: any, i: number) => ({ sceneId: x.sceneId, from: 0, to: x.duration, gain: 1, transition: { type: i ? 'cut' : 'fade', duration: 0 } })), subtitles: { show: true, cues: null }, music: { gain: 1 }, grade: { mood: 'none', amount: 1 }, shape: '16:9', note: '' });
  /** An edit made for an older version of the film may name scenes that are gone. */
  const fits = (e: Edit, film: any) => e.clips.flatMap((c) => { const sc = film.scenes.find((x: any) => x.sceneId === c.sceneId); return !sc ? [`${c.sceneId} is not in the film`] : c.to > sc.duration + 0.05 ? [`${c.sceneId} is only ${sc.duration} seconds long`] : c.to - c.from < 0.2 ? [`${c.sceneId} is cut too short`] : []; });
  r.get('/:id/edit', async (q, s) => {
    const { p, film } = await editable(q); const saved = await latest(p._id, 'edit', 'edit'); const frames = sceneFrames(film);
    const ok = saved && !fits(saved.data, film).length;
    const exports = await artifactStores().find((M) => M.modelName === 'MovieVideoOutput')!.find({ project: p._id, kind: 'video', name: `${p.slug}-edit` }).sort({ version: -1 }).lean<ArtifactDoc[]>();
    s.json({ film: { fps: film.fps, width: film.width, height: film.height, frames: frameCount(film), sec: movieDuration(film), scenes: film.scenes.map((x: any, i: number) => ({ sceneId: x.sceneId, title: x.title, duration: x.duration, first: frames[i].first, count: frames[i].count })), subtitles: film.subtitles }, edit: ok ? saved.data : firstEdit(film), version: ok ? saved.version : 0, exports: exports.map((v) => ({ version: v.meta.edit, url: urlOf(p, v.file), sec: v.meta.sec, notes: v.meta.notes ?? [], createdAt: v.createdAt })) });
  });
  r.put('/:id/edit', async (q, s) => {
    const { p, film } = await editable(q); const e = Edit.safeParse(q.body); if (!e.success) throw new MovieError(400, e.error.issues.slice(0, 4).map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    const bad = fits(e.data, film); if (bad.length) throw new MovieError(400, bad.join('; '));
    const a = await saveArtifact(p, { taskId: 'editor', authorized: false }, { kind: 'edit', name: 'edit', folder: 'edits', ext: 'json', data: e.data, provider: 'person', label: 'Your edit' }); s.json({ version: a.version });
  });
  r.post('/:id/edit/export', async (q, s) => {
    const { p, film } = await editable(q); const saved = await latest(p._id, 'edit', 'edit'); if (!saved) throw new MovieError(409, 'Save the edit first');
    const bad = fits(saved.data, film); if (bad.length) throw new MovieError(409, bad.join('; '));
    await o.addWork(p._id, { key: 'export', agentId: 'film-editor', action: 'export-edit', title: `Export edit ${saved.version}`, stage: 'final', after: ['timeline', 'sound', 'deliver'], input: { edit: saved.data, version: saved.version }, priority: 8 }); s.status(202).json({ ok: true, version: saved.version });
  });

  r.get('/:id', async (q, s) => {
    const p = await find(q); const own = { project: p._id };
    const [tasks, approvals, renders, files, repairs] = await Promise.all([Task.find({ ...own, superseded: false }).select('-paid -planned -finishedRuns').sort({ createdAt: 1, _id: 1 }).lean<TaskDoc[]>(), Approval.find(own).sort({ createdAt: 1 }).lean(), RenderJob.find(own).sort({ first: 1 }).lean(), Promise.all(artifactStores().map((M) => M.find(own).select('-data').lean<ArtifactDoc[]>())), Repair.find(own).sort({ at: 1 }).lean()]);
    const artifacts = files.flat().sort((a, b) => +b.createdAt - +a.createdAt).map((a) => ({ _id: a._id, kind: a.kind, name: a.name, version: a.version, file: a.file, url: urlOf(p, a.file), bytes: a.bytes, approved: a.approved, provider: a.provider, procedural: a.procedural, label: a.label, meta: a.meta, createdAt: a.createdAt, taskId: a.taskId }));
    const qa = tasks.find((t) => t.agentId === 'quality-assurance');
    const report = qa?.output ?? (qa?.status === 'failed' ? (await latest(p._id, 'report', 'quality'))?.data : null);
    const root = p.versionOf ?? p._id; const family = await Project.find({ $or: [{ _id: root }, { versionOf: root }] }).sort({ version: 1, createdAt: 1 }).select('title status version change createdAt').lean<ProjectDoc[]>();
    const versions = family.length > 1 ? family.map((x) => ({ _id: x._id, title: x.title, status: x.status, version: x.version ?? 1, change: x.change ?? '', createdAt: x.createdAt })) : [];
    s.json({ project: await summary(p), versions, tasks: tasks.map(taskView), approvals, artifacts, renders: renders.map((x) => ({ sceneId: x.sceneId, done: x.done, total: x.total, status: x.status })), report: report ? { ok: report.ok, checks: report.checks } : null, repairs: repairs.map((x) => ({ at: x.at, check: x.check, problem: x.problem, note: x.note, taskId: x.taskId, title: x.title, round: x.round, result: x.result })) });
  });
  r.get('/:id/logs', async (q, s) => {
    const p = await find(q); const after = typeof q.query.after === 'string' && /^[0-9a-f]{24}$/.test(q.query.after) ? { _id: { $gt: q.query.after } } : {};
    const logs = await Log.find({ project: p._id, ...after } as any).sort({ _id: -1 }).limit(500).lean();
    s.json({ logs: logs.reverse() });
  });
  r.get('/:id/movie', async (q, s) => { const m = await latest((await find(q))._id, 'movie'); if (!m) throw new MovieError(404, 'The timeline is not ready yet'); s.json(m.data); });
  r.patch('/:id', async (q, s) => { const p = await find(q); if (typeof q.body?.auto === 'boolean') await o.setAuto(p._id, q.body.auto); if (q.body?.autonomy !== undefined) { if (!AUTONOMY.includes(q.body.autonomy)) throw new MovieError(400, 'Unknown autonomy'); await o.setAutonomy(p._id, q.body.autonomy); } if (q.body?.limits) await o.setLimits(p._id, q.body.limits); if (q.body?.title) await Project.updateOne({ _id: p._id }, { title: String(q.body.title).trim() }, { runValidators: true }); did(s); });
  r.delete('/:id', async (q, s) => { await o.remove(q.params.id); did(s); });
  r.post('/:id/version', async (q, s) => {
    const { voice, change } = q.body ?? {}; if (voice != null && !FILM_VOICES.includes(voice)) throw new MovieError(400, `Unknown voice. Use one of: ${FILM_VOICES.join(', ')}`);
    const p = await o.newVersion((await find(q))._id, { change: String(change ?? ''), voice: voice ?? undefined });
    if (q.body?.start !== false) await o.begin(p._id); s.status(201).json(await summary(await Project.findById(p._id).lean<ProjectDoc>() ?? p));
  });
  r.post('/:id/start', async (q, s) => { await o.begin(q.params.id); did(s); });
  r.post('/:id/pause', async (q, s) => { await o.pause(q.params.id); did(s); });
  r.post('/:id/resume', async (q, s) => { await o.resume(q.params.id); did(s); });
  r.post('/:id/cancel', async (q, s) => { await o.cancel(q.params.id); did(s); });
  r.get('/:id/tasks/:taskId/runs', async (q, s) => {
    const own = { project: (await find(q))._id, taskId: q.params.taskId }; if (!(await Task.exists(own))) throw new MovieError(404, 'Task not found');
    const runs = await TaskRun.find(own).sort({ startedAt: -1 }).limit(50).lean<RunDoc[]>();
    s.json({ runs: runs.map((x) => ({ _id: x._id, attempt: x.attempt, status: x.status, error: x.error, lane: x.lane, waitMs: x.waitMs, startedAt: x.startedAt, finishedAt: x.finishedAt, ms: x.ms, providers: x.providers, tool: x.tool ?? null, gpuWaitMs: x.gpuWaitMs, vram: x.vram, cost: x.cost })) });
  });
  r.post('/:id/tasks/:taskId/retry', async (q, s) => { await o.retry(q.params.id, q.params.taskId, q.body?.force === true); did(s); });
  r.post('/:id/tasks/:taskId/cancel', async (q, s) => { await o.cancelTask(q.params.id, q.params.taskId); did(s); });
  r.post('/:id/approvals/:approvalId', async (q, s) => {
    if (typeof q.body?.approve !== 'boolean') throw new MovieError(400, 'Say whether to approve');
    if (q.body.brief !== undefined) { if (!q.body.approve) throw new MovieError(400, 'A changed brief is approved in the same step'); await o.approveBrief(q.params.id, q.params.approvalId, q.body.brief); return did(s); }
    await o.decide(q.params.id, q.params.approvalId, q.body.approve, String(q.body.note ?? '').slice(0, 2000)); did(s);
  });
  return r;
}
