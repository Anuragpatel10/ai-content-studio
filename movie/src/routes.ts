/** HTTP API of the movie studio, mounted at /api/movies by the server. See CONTRACTS.md. */
import express from 'express';
import type { Request, Response } from 'express';
import { AGENTS } from './agents/index.ts';
import { blenderBin, config } from './config.ts';
import { LANES, STAGES } from './contracts.ts';
import type { Stage } from './contracts.ts';
import { AgentRecord, Approval, artifactStores, Log, Project, RenderJob, Task } from './db.ts';
import type { ArtifactDoc, ProjectDoc, TaskDoc } from './db.ts';
import { MovieError } from './errors.ts';
import { FFMPEG } from './ffmpeg.ts';
import { gpuHolder, probeGpu } from './gpu.ts';
import { latest } from './orchestrator.ts';
import type { Orchestrator } from './orchestrator.ts';
import { IMAGE_PROVIDERS } from './providers/image.ts';
import { llmReady } from './providers/llm.ts';
import { MODEL_PROVIDERS } from './providers/model3d.ts';
import { voiceProvider } from './providers/voice.ts';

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
async function summary(p: ProjectDoc) {
  const tasks = await Task.find({ project: p._id, superseded: false }).select('stage status progress').lean<TaskDoc[]>(); const v = await latest(p._id, 'video');
  return { _id: p._id, slug: p.slug, title: p.title, prompt: p.prompt, language: p.language, durationSec: p.durationSec, fps: p.fps, height: p.height, status: p.status, auto: p.auto, progress: p.status === 'completed' ? 100 : progressOf(tasks), stages: stagesOf(tasks), cost: p.cost, elapsedMs: p.elapsedMs, error: p.error, updatedAt: p.updatedAt, createdAt: p.createdAt, video: v ? { url: urlOf(p, v.file), sec: v.meta.sec } : null };
}
const taskView = (t: TaskDoc) => ({ taskId: t.taskId, agentId: t.agentId, action: t.action, title: t.title, stage: t.stage, status: t.status, gate: t.gate, dependencies: t.dependencies, input: t.input, output: t.output, error: t.error, attempts: t.attempts, maxAttempts: t.maxAttempts, progress: t.progress, note: t.note, startedAt: t.startedAt, finishedAt: t.finishedAt, elapsedMs: t.elapsedMs + (t.status === 'running' && t.startedAt ? Date.now() - t.startedAt.getTime() : 0) });

let seen: { at: number; value: unknown[] } = { at: 0, value: [] };
/** Which tools and services can be used now. Cached, because the page asks every few seconds. */
async function providers(o: Orchestrator) {
  if (Date.now() - seen.at < 15_000) return seen.value;
  const row = async (kind: string, name: string, s: Promise<{ ready: boolean; note: string }>) => ({ kind, name, ...(await s.catch((e) => ({ ready: false, note: String(e.message) }))) });
  const bin = blenderBin();
  const value = await Promise.all([
    row('llm', 'Claude Code', llmReady()), ...Object.values(IMAGE_PROVIDERS).map((p) => row('image', p.name, p.status())), ...Object.values(MODEL_PROVIDERS).map((p) => row('model3d', p.name, p.status())),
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
    const { title, prompt, language, durationSec, auto, fps, height } = q.body ?? {};
    if (!String(prompt ?? '').trim()) throw new MovieError(400, 'Describe the film first');
    s.status(201).json(await o.create({ title: String(title ?? '').trim() || String(prompt).trim().split(/\s+/).slice(0, 6).join(' ').slice(0, 80), prompt, language, durationSec, auto, fps, height }));
  });
  r.get('/agents', async (_q, s) => {
    const [records, busy, waiting, failed, gpu, holder, tools] = await Promise.all([AgentRecord.find().lean(), Task.find({ status: 'running' }).lean<TaskDoc[]>(), Task.find({ status: { $in: ['queued', 'waiting_for_approval'] } }).lean<TaskDoc[]>(), Task.distinct('agentId', { status: 'failed', superseded: false }), probeGpu(), gpuHolder(), providers(o)]);
    const titles = new Map((await Project.find({ _id: { $in: busy.map((t) => t.project) } }).select('title').lean()).map((p) => [String(p._id), p.title]));
    const agents = await Promise.all(Object.values(AGENTS).map(async (a) => {
      const rec = records.find((x) => x._id === a.id); const now = busy.find((t) => t.agentId === a.id); const names = Object.keys(a.actions);
      return { id: a.id, name: a.name, responsibilities: a.responsibilities, tools: a.tools, lane: await a.lane(names[0]), actions: names, retry: a.retry, status: now ? 'working' : waiting.some((t) => t.agentId === a.id) ? 'waiting' : failed.includes(a.id) ? 'failed' : 'idle',
        current: now ? { taskId: now.taskId, projectId: now.project, projectTitle: titles.get(String(now.project)), action: now.title, startedAt: now.startedAt } : null, done: rec?.done ?? 0, failed: rec?.failed ?? 0, avgMs: rec?.done ? Math.round(rec.totalMs / (rec.done + rec.failed)) : 0 };
    }));
    s.json({ agents, lanes: Object.fromEntries(LANES.map((l) => [l, { limit: config.lanes[l], running: busy.filter((t) => t.lane === l).length, queued: waiting.filter((t) => t.lane === l && t.status === 'queued').length }])), gpu: gpu && { ...gpu, reserved: holder }, providers: tools });
  });
  r.get('/:id', async (q, s) => {
    const p = await find(q); const own = { project: p._id };
    const [tasks, approvals, renders, files] = await Promise.all([Task.find({ ...own, superseded: false }).sort({ createdAt: 1, _id: 1 }).lean<TaskDoc[]>(), Approval.find(own).sort({ createdAt: 1 }).lean(), RenderJob.find(own).sort({ first: 1 }).lean(), Promise.all(artifactStores().map((M) => M.find(own).select('-data').lean<ArtifactDoc[]>()))]);
    const artifacts = files.flat().sort((a, b) => +b.createdAt - +a.createdAt).map((a) => ({ _id: a._id, kind: a.kind, name: a.name, version: a.version, file: a.file, url: urlOf(p, a.file), bytes: a.bytes, approved: a.approved, provider: a.provider, procedural: a.procedural, label: a.label, meta: a.meta, createdAt: a.createdAt, taskId: a.taskId }));
    const qa = tasks.find((t) => t.agentId === 'quality-assurance');
    const report = qa?.output ?? (qa?.status === 'failed' ? (await latest(p._id, 'report', 'quality'))?.data : null);
    s.json({ project: await summary(p), tasks: tasks.map(taskView), approvals, artifacts, renders: renders.map((x) => ({ sceneId: x.sceneId, done: x.done, total: x.total, status: x.status })), report: report ? { ok: report.ok, checks: report.checks } : null });
  });
  r.get('/:id/logs', async (q, s) => {
    const p = await find(q); const after = typeof q.query.after === 'string' && /^[0-9a-f]{24}$/.test(q.query.after) ? { _id: { $gt: q.query.after } } : {};
    const logs = await Log.find({ project: p._id, ...after } as any).sort({ _id: -1 }).limit(500).lean();
    s.json({ logs: logs.reverse() });
  });
  r.get('/:id/movie', async (q, s) => { const m = await latest((await find(q))._id, 'movie'); if (!m) throw new MovieError(404, 'The timeline is not ready yet'); s.json(m.data); });
  r.patch('/:id', async (q, s) => { const p = await find(q); if (typeof q.body?.auto === 'boolean') await o.setAuto(p._id, q.body.auto); if (q.body?.title) await Project.updateOne({ _id: p._id }, { title: String(q.body.title).trim() }, { runValidators: true }); did(s); });
  r.delete('/:id', async (q, s) => { await o.remove(q.params.id); did(s); });
  r.post('/:id/start', async (q, s) => { await o.begin(q.params.id); did(s); });
  r.post('/:id/pause', async (q, s) => { await o.pause(q.params.id); did(s); });
  r.post('/:id/resume', async (q, s) => { await o.resume(q.params.id); did(s); });
  r.post('/:id/cancel', async (q, s) => { await o.cancel(q.params.id); did(s); });
  r.post('/:id/tasks/:taskId/retry', async (q, s) => { await o.retry(q.params.id, q.params.taskId, q.body?.force === true); did(s); });
  r.post('/:id/tasks/:taskId/cancel', async (q, s) => { await o.cancelTask(q.params.id, q.params.taskId); did(s); });
  r.post('/:id/approvals/:approvalId', async (q, s) => {
    if (typeof q.body?.approve !== 'boolean') throw new MovieError(400, 'Say whether to approve');
    await o.decide(q.params.id, q.params.approvalId, q.body.approve, String(q.body.note ?? '').slice(0, 2000)); did(s);
  });
  return r;
}
