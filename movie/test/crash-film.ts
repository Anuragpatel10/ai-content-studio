/** Makes one small film, redoes a step, and prints what is left. With CRASH_AT=n the process is killed right after its n-th step of saving. Started by crash.test.ts. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import type { TaskSpec } from '../src/agents/base.ts';
import { fakeAgents, until } from './helpers.ts';

const at = Number(process.env.CRASH_AT ?? 0); let steps = 0;
const step = () => { if (++steps === at) process.kill(process.pid, 'SIGKILL'); };
// Steps are changes to films, tasks, approvals and results. Log lines and counters are left out: they do not decide what a film is.
const COUNTED = /^movie_(projects|agent_tasks|approvals|images)$/;
await mongoose.connect(process.env.CRASH_DB!, { monitorCommands: true });
const open = new Map<number, number>();
mongoose.connection.getClient().on('commandStarted', (e) => { const c = e.command; const on = c.insert ?? c.update ?? c.delete ?? c.findAndModify; const beat = c.update && c.updates?.every((u: any) => u.u?.$set?.beatAt); if (on && COUNTED.test(on) && !beat) open.set(e.requestId, 1); });
mongoose.connection.getClient().on('commandSucceeded', (e) => { if (open.delete(e.requestId) && (e.reply as any).n !== 0 && (e.reply as any).value !== null) step(); });
for (const f of ['link', 'writeFile'] as const) { const real = fsp[f] as any; (fsp as any)[f] = async (...a: any[]) => { const r = await real(...a); if (String(a[0]).includes(process.env.MOVIE_PROJECTS_DIR!)) step(); return r; }; }

const { Orchestrator } = await import('../src/orchestrator.ts'); const { LocalQueue } = await import('../src/queue.ts'); const D = await import('../src/db.ts');
const spec = (key: string, after: string[], more: Partial<TaskSpec> = {}): TaskSpec => ({ key, agentId: 'director', action: 'do', title: key, stage: 'script', after, input: { key }, ...more });
const agents = fakeAgents(async (_i, ctx) => {
  const k = ctx.task.key; let value: unknown = k;
  if (k === 'plan') ctx.spawn([spec('look', ['plan'], { gate: 'character-design' }), spec('split', ['look']), spec('end', ['split'])]);
  if (k === 'split') ctx.spawn([spec('part.1', ['look'], { gate: 'script' }), spec('part.2', ['split']), spec('join', ['part.1', 'part.2'])]); // part.1 does not wait for the task that adds it
  if (k !== 'plan') { const a = await ctx.save({ kind: 'image', name: k, folder: 'images', ext: 'txt', bytes: `picture of ${k}`, provider: 't', label: 't' }); value = a.version; }
  return { value };
}, { attempts: 1, brief: async (_i, ctx) => { await ctx.save({ kind: 'image', name: 'brief', folder: 'images', ext: 'txt', bytes: 'brief', provider: 't', label: 't' }); return {}; } }); // so an error after a crash stops the film and is seen (a killed run itself counts as an attempt)
const orch = new Orchestrator({ queue: new LocalQueue(() => ({ llm: 1, cpu: 1, gpu: 1, blender: 1, render: 1 })), agents });
await D.Task.updateMany({ status: 'running' }, { $set: { beatAt: new Date(0) } }); // as if the lease had run out
await orch.start();
const film = () => D.Project.findOne().lean();
if (!(await film())) await orch.create({ title: 'Crash', prompt: 'x', auto: true });
const id = (await film())!._id;
const ended = () => until('the film to end', async () => { const p = await film(); if (p!.status === 'failed') throw new Error(`The film failed: ${p!.error}`); return p!.status === 'completed'; }, 30_000);
if ((await film())!.status === 'draft') await orch.begin(id);
await ended();
const split = () => D.Task.findOne({ key: 'split' }).lean();
if (!(await split())!.history.some((h) => h.status === 'redo')) { await orch.retry(id, (await split())!.taskId, true); await ended(); }
await orch.stop();

const images = await D.ARTIFACTS.image.find().sort({ name: 1, version: 1 }).lean(); const dir = path.join(process.env.MOVIE_PROJECTS_DIR!, (await film())!.slug, 'images');
console.log(JSON.stringify({ steps, result: {
  film: (await film())!.status, tasks: (await D.Task.find().sort({ key: 1 }).lean()).map((t) => [t.key, t.status, t.superseded, t.output?.value, t.planned ?? null]),
  images: images.map((a) => [a.name, a.version, a.approved, a.sha256 === createHash('sha256').update(fs.readFileSync(path.join(dir, path.basename(a.file!)))).digest('hex')]),
  files: fs.readdirSync(dir).filter((f) => !f.endsWith('.part')).sort(), waiting: await D.Approval.countDocuments({ status: 'pending' }), approved: (await D.Approval.find({ status: 'approved' }).sort({ taskId: 1 }).lean()).map((a) => [a.taskId.split('.').slice(1).join('.'), a.artifacts.length]),
} }));
await mongoose.disconnect(); process.exit(0);
