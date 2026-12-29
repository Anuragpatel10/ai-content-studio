/**
 * Runs productions. Tasks form a graph in MongoDB; whatever is ready goes to its lane, results open the next tasks.
 * All state is in the database, so a restart (or a crash) continues where the work stopped.
 */
import { randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AGENTS } from './agents/index.ts';
import type { Context, TaskSpec } from './agents/base.ts';
import { LANES } from './contracts.ts';
import type { AgentId, Lane, TaskMessage } from './contracts.ts';
import { AgentRecord, Approval, ARTIFACTS, artifactStores, Log, prepareDb, Project, RenderJob, Task } from './db.ts';
import type { ApprovalDoc, ArtifactKind, ProjectDoc, TaskDoc } from './db.ts';
import { FatalError, MovieError, messageOf } from './errors.ts';
import { createQueue } from './queue.ts';
import type { TaskQueue } from './queue.ts';
import { ensureProject, projectDir, saveArtifact, slugOf } from './storage.ts';

const BEAT = 4000;
/** A running task whose worker has been silent this long is given to another one. */
const LEASE = 45_000;
const TICK = 2000;
/** A message that nobody picked up for this long is sent again. */
const LOST = 10 * 60_000;
class Lost extends Error {}

export interface NewProject { title: string; prompt: string; language?: string; durationSec?: number; auto?: boolean; fps?: 24 | 30; height?: number }

export class Orchestrator {
  readonly worker = `${os.hostname()}-${process.pid}-${randomUUID().slice(0, 8)}`;
  readonly queue: TaskQueue;
  private agents: typeof AGENTS;
  private running = new Map<string, { runId: string; stop: AbortController }>();
  private timer: NodeJS.Timeout | null = null;
  private pumping: Promise<void> | null = null;
  private again = false;
  private stopped = false;
  constructor({ queue = createQueue(), agents = AGENTS }: { queue?: TaskQueue; agents?: typeof AGENTS } = {}) { this.queue = queue; this.agents = agents; }

  async start(lanes: readonly Lane[] = LANES) {
    await prepareDb();
    for (const a of Object.values(this.agents)) await AgentRecord.updateOne({ _id: a.id }, { name: a.name, responsibilities: a.responsibilities, tools: a.tools, actions: Object.keys(a.actions) }, { upsert: true });
    // Messages of a previous process may be gone. Sending one twice is harmless, because a task can only be claimed once.
    await Task.updateMany({ status: 'queued' }, { status: 'pending' });
    const busy = await Task.distinct('taskId', { status: 'running' });
    await RenderJob.updateMany({ status: 'running', taskId: { $nin: busy } }, { status: 'cancelled' });
    if (lanes.length) await this.queue.consume(lanes, (m) => this.work(m));
    this.timer = setInterval(() => { this.pump().catch((e) => console.error('[movie]', messageOf(e))); }, TICK);
    this.timer.unref();
    await this.pump();
  }
  /** Stop cleanly: running tasks are interrupted and go back in line without losing an attempt. */
  async stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    for (const r of this.running.values()) r.stop.abort(new Lost('shutting down'));
    await this.queue.close();
    await this.pumping?.catch(() => {});
    await Task.updateMany({ status: 'queued', queuedBy: this.worker }, { status: 'pending' }); // for whoever is still running
  }

  // --- Projects -------------------------------------------------------------------------------------------------
  async create(p: NewProject): Promise<ProjectDoc> {
    const base = slugOf(p.title);
    for (let n = 1; ; n++) {
      const slug = n === 1 ? base : `${base}-${n}`;
      try {
        const doc = (await Project.create({ ...p, slug })).toObject() as ProjectDoc;
        await ensureProject(doc);
        return doc;
      } catch (e: any) { if (e.code !== 11000 || n > 200) throw e; }
    }
  }
  private async get(id: unknown) { const p = await Project.findById(id as string).lean<ProjectDoc>(); if (!p) throw new MovieError(404, 'Movie not found'); return p; }

  async begin(id: unknown) {
    const p = await this.get(id);
    if (!['draft', 'cancelled'].includes(p.status)) throw new MovieError(409, 'This movie has already been started');
    if (p.status === 'cancelled') {
      await Project.updateOne({ _id: p._id }, { status: 'running', error: '' });
      await Task.updateMany({ project: p._id, status: 'cancelled', superseded: false }, { status: 'pending', attempts: 0, error: '', notBefore: null });
    } else {
      await Project.updateOne({ _id: p._id }, { status: 'running', error: '' });
      await this.addTasks(p, [{ key: 'plan', agentId: 'director', action: 'plan-production', title: 'Plan the production', stage: 'script', priority: 9 }], null);
    }
    this.log(p, 'info', 'director', '', 'Production started');
    await this.pump();
  }
  async pause(id: unknown) {
    const p = await this.get(id);
    if (!['running', 'waiting_for_approval'].includes(p.status)) throw new MovieError(409, 'This movie is not running');
    await Project.updateOne({ _id: p._id }, { status: 'paused' });
    await Task.updateMany({ project: p._id, status: 'queued' }, { status: 'pending' });
    this.log(p, 'info', 'director', '', 'Paused. Tasks that already run will finish.');
  }
  async resume(id: unknown) {
    const p = await this.get(id);
    if (p.status !== 'paused') throw new MovieError(409, 'This movie is not paused');
    await Project.updateOne({ _id: p._id }, { status: 'running' });
    this.log(p, 'info', 'director', '', 'Resumed');
    await this.pump();
  }
  async cancel(id: unknown) {
    const p = await this.get(id);
    if (['cancelled', 'completed', 'draft'].includes(p.status)) throw new MovieError(409, 'There is nothing to cancel');
    await Project.updateOne({ _id: p._id }, { status: 'cancelled' });
    const open = await Task.find({ project: p._id, status: { $in: ['pending', 'queued', 'running', 'waiting_for_approval'] } }).lean<TaskDoc[]>();
    await Task.updateMany({ _id: { $in: open.map((t) => t._id) }, status: { $ne: 'completed' } }, { status: 'cancelled', finishedAt: new Date() });
    await Approval.deleteMany({ project: p._id, status: 'pending' });
    for (const t of open) this.running.get(t.taskId)?.stop.abort(new Lost('cancelled'));
    this.log(p, 'warn', 'director', '', 'Production cancelled');
  }
  async remove(id: unknown) {
    const p = await this.get(id);
    for (const t of await Task.find({ project: p._id }).lean<TaskDoc[]>()) this.running.get(t.taskId)?.stop.abort(new Lost('deleted'));
    await Project.deleteOne({ _id: p._id });
    for (const M of [Task, Approval, Log, RenderJob, ...artifactStores()] as any[]) await M.deleteMany({ project: p._id });
  }

  // --- Tasks ----------------------------------------------------------------------------------------------------
  private taskId = (p: ProjectDoc, key: string) => `${p.slug}.${key}`; // safe in a URL
  private async addTasks(p: ProjectDoc, list: TaskSpec[], spawnedBy: string | null) {
    const keys = new Set([...list.map((s) => s.key), ...(await Task.find({ project: p._id, superseded: false }).distinct('key'))]);
    for (const s of list) {
      const agent = this.agents[s.agentId];
      if (!agent?.actions[s.action]) throw new FatalError(`The ${s.agentId} agent cannot do "${s.action}"`);
      for (const k of s.after ?? []) if (!keys.has(k)) throw new FatalError(`"${s.key}" waits for "${k}", which does not exist`);
      await Task.updateOne({ taskId: this.taskId(p, s.key) }, {
        $set: {
          project: p._id, key: s.key, agentId: s.agentId, action: s.action, title: s.title, stage: s.stage, gate: s.gate ?? null, input: s.input ?? {}, dependencies: (s.after ?? []).map((k) => this.taskId(p, k)),
          status: 'pending', superseded: false, spawnedBy, priority: s.priority ?? 5, maxAttempts: agent.retry.attempts, attempts: 0, output: null, error: '', notBefore: null, progress: 0, note: '', startedAt: null, finishedAt: null, elapsedMs: 0, runId: null,
        },
      }, { upsert: true });
    }
  }

  /** Send every task that can run now to its lane. */
  pump(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    if (this.pumping) { this.again = true; return this.pumping; }
    this.pumping = (async () => { do { this.again = false; await this.pumpOnce(); } while (this.again && !this.stopped); })().finally(() => { this.pumping = null; });
    return this.pumping;
  }
  private async pumpOnce() {
    const now = new Date();
    for (const t of await Task.find({ status: 'running', beatAt: { $lt: new Date(now.getTime() - LEASE) } }).lean<TaskDoc[]>()) {
      if (this.running.get(t.taskId)?.runId === t.runId) continue; // ours, and alive: this process was only asleep or busy
      const back = await Task.updateOne({ _id: t._id, runId: t.runId, status: 'running' }, { status: 'pending', runId: null, note: 'Its worker stopped; starting again', $push: { history: { at: now, status: 'recovered' } } });
      if (back.modifiedCount) await Log.create({ project: t.project, level: 'warn', agentId: t.agentId, taskId: t.taskId, message: 'The worker stopped responding. The task goes back in line.' });
    }
    await Task.updateMany({ status: 'queued', queuedAt: { $lt: new Date(now.getTime() - LOST) } }, { status: 'pending' });
    const active = await Project.find({ status: { $in: ['running', 'waiting_for_approval'] } }).lean<ProjectDoc[]>();
    for (const p of active) {
      const tasks = await Task.find({ project: p._id, superseded: false }).lean<TaskDoc[]>();
      for (const t of tasks) if (t.status === 'waiting_for_approval') await this.healApproval(p, t);
      const done = new Set(tasks.filter((t) => t.status === 'completed').map((t) => t.taskId));
      const ready = tasks.filter((t) => t.status === 'pending' && (!t.notBefore || t.notBefore <= now) && t.dependencies.every((d) => done.has(d))).sort((a, b) => b.priority - a.priority);
      for (const t of ready) {
        if (this.stopped) return;
        const lane = await this.agents[t.agentId].lane(t.action);
        const got = await Task.findOneAndUpdate({ _id: t._id, status: 'pending' }, { status: 'queued', lane, queuedBy: this.worker, queuedAt: now, $push: { history: { at: now, status: 'queued' } } }).lean();
        if (!got) continue;
        const message: TaskMessage = { taskId: t.taskId, projectId: String(p._id), agentId: t.agentId, action: t.action, input: t.input, dependencies: t.dependencies, status: 'queued', output: null, error: null };
        try { await this.queue.publish(lane, message, t.priority); } catch (e) {
          await Task.updateOne({ _id: t._id, status: 'queued' }, { status: 'pending', notBefore: new Date(Date.now() + 5000), note: `The queue is not reachable: ${messageOf(e)}` });
          return;
        }
      }
      await this.settle(p, tasks);
    }
  }
  /** Work out the state of the whole movie from its tasks. */
  private async settle(p: ProjectDoc, before?: TaskDoc[]): Promise<void> {
    const tasks = before && !before.some((t) => t.status === 'pending') ? before : await Task.find({ project: p._id, superseded: false }).select('status agentId title error dependencies taskId').lean<TaskDoc[]>();
    if (!tasks.length) return;
    const is = (s: string) => tasks.some((t) => t.status === s);
    const done = new Set(tasks.filter((t) => t.status === 'completed').map((t) => t.taskId));
    const moving = is('running') || is('queued') || tasks.some((t) => t.status === 'pending' && t.dependencies.every((d) => done.has(d)));
    const bad = tasks.find((t) => t.status === 'failed');
    const stop = tasks.find((t) => t.status === 'cancelled');
    const status = tasks.every((t) => t.status === 'completed') ? 'completed' : moving ? 'running' : is('waiting_for_approval') ? 'waiting_for_approval' : bad || stop ? 'failed' : 'running';
    const error = status === 'failed' ? (bad ? `${bad.title}: ${bad.error}` : `${stop!.title} was cancelled. Retry it to continue.`) : '';
    if (status !== p.status || error !== p.error) {
      if (before && tasks === before && ['completed', 'failed'].includes(status)) return this.settle(p); // look again before calling it final
      const r = await Project.updateOne({ _id: p._id, status: { $in: ['running', 'waiting_for_approval'] } }, { status, error });
      if (r.modifiedCount && status === 'completed') this.log(p, 'info', 'director', '', 'The movie is finished');
      if (r.modifiedCount && status === 'failed') this.log(p, 'error', 'director', '', `Production stopped. ${error}`);
    }
  }

  // --- Doing the work -------------------------------------------------------------------------------------------
  private async work(m: TaskMessage) {
    if (this.stopped) return;
    const runId = randomUUID();
    const started = new Date();
    const task = await Task.findOneAndUpdate({ taskId: m.taskId, status: 'queued' }, {
      status: 'running', runId, worker: this.worker, beatAt: started, startedAt: started, finishedAt: null, progress: 0, note: '', error: '', $inc: { attempts: 1 }, $push: { history: { at: started, status: 'running' } },
    }, { returnDocument: 'after' }).lean<TaskDoc>();
    if (!task) return; // cancelled, paused, or taken by another worker
    const mine = { taskId: task.taskId, runId, status: 'running' as const };
    const project = await Project.findById(task.project).lean<ProjectDoc>();
    if (!project) return;
    if (!['running', 'waiting_for_approval'].includes(project.status)) { // paused or cancelled while the message was on its way
      await Task.updateOne(mine, { status: project.status === 'cancelled' ? 'cancelled' : 'pending', runId: null, $inc: { attempts: -1 } });
      return;
    }
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'movie-')).catch(async (e) => { await this.fail(project, task, runId, e, 0); return null; });
    if (!tmp) return;
    const agent = this.agents[task.agentId];
    const act = agent.actions[task.action];
    const stop = new AbortController();
    this.running.set(task.taskId, { runId, stop });
    let state = { progress: 0, note: '' };
    const beat = setInterval(async () => {
      const r = await Task.updateOne(mine, { beatAt: new Date(), ...state }).catch(() => null);
      if (r && !r.matchedCount) stop.abort(new Lost('cancelled')); // cancelled from another process
    }, BEAT);
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(act.timeoutMs)]);
    const log = (message: string, level: 'info' | 'warn' | 'error' = 'info') => this.log(project, level, task.agentId, task.taskId, message);
    const spawned: TaskSpec[] = [];
    try {
      const outputs = new Map((await Task.find({ taskId: { $in: task.dependencies } }).lean<TaskDoc[]>()).map((t) => [t.key, t.output]));
      const ctx: Context = {
        project, task, signal, tmp, dir: projectDir(project), feedback: String(task.input.feedback ?? ''), log,
        dep: (key) => { if (!outputs.has(key)) throw new FatalError(`"${task.key}" did not wait for "${key}"`); return outputs.get(key); },
        deps: (prefix) => [...outputs].filter(([k]) => k.startsWith(prefix)).map(([, o]) => o),
        progress: (p, note) => { state = { progress: Math.max(0, Math.min(1, p)), note: note ?? state.note }; },
        save: async (r) => { signal.throwIfAborted(); const a = await saveArtifact(project, task, r); log(`Saved ${a.name} v${a.version} (${a.label})`); return a; },
        cost: async (c) => { await Project.updateOne({ _id: project._id }, { $inc: { 'cost.usd': c.usd ?? 0, 'cost.credits': c.credits ?? 0, 'cost.calls': c.calls ?? 0 } }); },
        spawn: (list) => { spawned.push(...list); },
      };
      const input = act.input.safeParse(task.input);
      if (!input.success) throw new FatalError(`The input is not valid: ${issues(input.error)}`);
      log(`${task.title}${task.attempts > 1 ? ` (attempt ${task.attempts} of ${task.maxAttempts})` : ''}`);
      const raw = await race(act.run(input.data, ctx), signal);
      const parsed = act.output.safeParse(raw);
      if (!parsed.success) throw new Error(`The result is not valid: ${issues(parsed.error)}`);
      const problems = (await act.validate?.(parsed.data, ctx)) ?? [];
      if (problems.length) throw new Error(`The result did not pass its checks: ${problems.join('; ')}`);
      if (spawned.length) {
        if (!(await Task.exists(mine))) throw new Lost('cancelled');
        await this.addTasks(project, spawned, task.taskId);
      }
      await this.finish(project, task, runId, parsed.data, Date.now() - started.getTime());
    } catch (e) {
      const why = stop.signal.aborted ? stop.signal.reason : e;
      if (why instanceof Lost) { // not a failure: go back in line, unless someone cancelled it
        await Task.updateOne(mine, { status: 'pending', runId: null, note: 'Interrupted; it will continue', $inc: { attempts: -1 } }).catch(() => {});
      } else await this.fail(project, task, runId, signal.aborted ? new Error(`It took longer than ${Math.round(act.timeoutMs / 60000)} minutes`) : e, Date.now() - started.getTime());
    } finally {
      clearInterval(beat);
      if (this.running.get(task.taskId)?.runId === runId) this.running.delete(task.taskId);
      await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
    }
    this.pump().catch((e) => console.error('[movie]', messageOf(e)));
  }
  private async finish(p: ProjectDoc, t: TaskDoc, runId: string, output: any, ms: number) {
    const done = { output, progress: 1, note: '', finishedAt: new Date(), elapsedMs: t.elapsedMs + ms, authorized: false };
    const status = t.gate ? 'waiting_for_approval' : 'completed';
    const r = await Task.updateOne({ taskId: t.taskId, runId, status: 'running' }, { ...done, status, $push: { history: { at: new Date(), status } } });
    if (!r.modifiedCount) return; // cancelled or redone meanwhile
    await Project.updateOne({ _id: p._id }, { $inc: { elapsedMs: ms } });
    await AgentRecord.updateOne({ _id: t.agentId }, { $inc: { done: 1, totalMs: ms } });
    if (t.gate) await this.openApproval(p, { ...t, runId });
  }
  private async openApproval(p: ProjectDoc, t: TaskDoc) {
    const files = (await Promise.all(artifactStores().map((M) => M.find({ project: p._id, taskId: t.taskId, createdAt: { $gte: t.startedAt! } }).select('_id').lean()))).flat().map((a) => String(a._id));
    if (!(await Task.exists({ taskId: t.taskId, runId: t.runId, status: 'waiting_for_approval' }))) return; // cancelled or redone meanwhile
    await Approval.deleteMany({ taskId: t.taskId, status: 'pending', runId: { $ne: t.runId } });
    const approval = await Approval.create({ project: p._id, taskId: t.taskId, runId: t.runId!, gate: t.gate!, artifacts: files }).catch((e: any) => { if (e.code === 11000) return null; throw e; }); // another worker opened it
    if (!approval) return;
    if ((await Project.findById(p._id).select('auto').lean())?.auto) await this.decide(p._id, approval._id, true, 'Automatic mode', 'automatic').catch((e) => { if (!(e instanceof MovieError)) throw e; });
    else this.log(p, 'info', t.agentId, t.taskId, `${t.title}: waiting for your approval`);
  }
  /** A crash can fall between a task and its approval. Every waiting task must have one that can be decided, or that is carried out. */
  private async healApproval(p: ProjectDoc, t: TaskDoc) {
    const a = await Approval.findOne({ taskId: t.taskId, runId: t.runId! }).lean();
    if (!a) return this.openApproval(p, t);
    if (a.status === 'pending') { if (p.auto) await this.decide(p._id, a._id, true, 'Automatic mode', 'automatic').catch((e) => { if (!(e instanceof MovieError)) throw e; }); } else if (Date.now() - a.at!.getTime() > 10_000) await this.carryOut(p, a);
  }
  private async fail(p: ProjectDoc, t: TaskDoc, runId: string, e: unknown, ms: number) {
    const error = messageOf(e);
    const again = !(e instanceof FatalError) && t.attempts < t.maxAttempts;
    const backoff = this.agents[t.agentId].retry.backoffMs * 2 ** (t.attempts - 1);
    const r = await Task.updateOne({ taskId: t.taskId, runId, status: 'running' }, {
      status: again ? 'pending' : 'failed', error, elapsedMs: t.elapsedMs + ms, finishedAt: new Date(), notBefore: again ? new Date(Date.now() + backoff) : null, runId: null, $push: { history: { at: new Date(), status: 'failed', note: error } },
    });
    if (!r.modifiedCount) return;
    await Project.updateOne({ _id: p._id }, { $inc: { elapsedMs: ms } });
    if (!again) await AgentRecord.updateOne({ _id: t.agentId }, { $inc: { failed: 1, totalMs: ms } });
    this.log(p, again ? 'warn' : 'error', t.agentId, t.taskId, again ? `${error} Trying again in ${Math.max(1, Math.round(backoff / 1000))} s.` : error);
  }

  // --- Decisions of a person ------------------------------------------------------------------------------------
  async decide(projectId: unknown, approvalId: unknown, approve: boolean, note = '', by: 'person' | 'automatic' = 'person') {
    const p = await this.get(projectId);
    const a = await Approval.findOneAndUpdate({ _id: approvalId as string, project: p._id, status: 'pending' }, { status: approve ? 'approved' : 'rejected', note, by, at: new Date() }, { returnDocument: 'after' }).lean();
    if (!a) throw new MovieError(409, 'This has already been decided');
    await this.carryOut(p, a as ApprovalDoc);
    this.log(p, 'info', 'director', a.taskId, `${approve ? 'Approved' : 'Rejected'}: ${a.gate.replaceAll('-', ' ')}${by === 'automatic' ? ' (automatic mode)' : note ? ` – ${note}` : ''}`);
    // The pump itself approves in automatic mode; waiting for it here would then wait forever.
    const pump = this.pump();
    if (by === 'person') await pump; else pump.catch((e) => console.error('[movie]', messageOf(e)));
  }
  private async carryOut(p: ProjectDoc, a: ApprovalDoc) {
    const mine = { taskId: a.taskId, status: 'waiting_for_approval' as const, runId: a.runId };
    const t = await Task.findOne(mine).lean<TaskDoc>();
    if (!t) return;
    if (a.status === 'approved') {
      for (const M of artifactStores()) await M.updateMany({ _id: { $in: a.artifacts } }, { approved: true });
      await Task.updateMany({ taskId: { $in: [t.taskId, ...t.dependencies] } }, { $unset: { 'input.feedback': 1 } });
      await Task.updateOne(mine, { status: 'completed', $push: { history: { at: new Date(), status: 'approved', note: a.note } } });
      return;
    }
    const again = { attempts: 0, error: '', output: null, 'input.feedback': a.note, $push: { history: { at: new Date(), status: 'rejected', note: a.note } } };
    const key = await this.cause(p, t);
    const source = key ? await Task.findOne({ project: p._id, key, superseded: false }).lean<TaskDoc>() : null;
    if (source) {
      this.log(p, 'info', 'director', source.taskId, `To change this, "${source.title}" is done again with your note, and what is built on it follows`);
      await Task.updateOne({ _id: source._id }, { 'input.feedback': a.note });
      await this.redo(p, source.taskId);
    }
    await Task.updateOne({ taskId: t.taskId, status: { $in: ['waiting_for_approval', 'pending'] } }, { status: 'pending', ...again });
  }
  /** Repeating the rejected step alone often gives the same result. This is the step whose result has to change. */
  private async cause(p: ProjectDoc, t: TaskDoc): Promise<string | null> {
    const id = String(t.input.id ?? '');
    if (t.gate === 'character-design' || t.gate === 'environment-design') return `design.${id}`;
    if (t.gate === 'character-3d') return (await Task.findOne({ project: p._id, key: `model.${id}` }).lean())?.output?.provider === 'procedural' ? `design.${id}` : `model.${id}`;
    if (t.gate === 'final-video') return 'storyboard';
    if (t.gate === 'animation-preview') this.log(p, 'warn', t.agentId, t.taskId, 'The clips come from the built-in library, so a note cannot change them. Redo the design or the model for a different figure.');
    return null;
  }
  /** Turning automatic mode on also approves what is waiting. */
  async setAuto(id: unknown, auto: boolean) {
    const p = await this.get(id);
    await Project.updateOne({ _id: p._id }, { auto });
    if (auto) for (const a of await Approval.find({ project: p._id, status: 'pending' }).lean()) await this.decide(p._id, a._id, true, 'Automatic mode', 'automatic');
  }

  /** Run a task again. Redoing finished work, and everything built on it, needs `force`: approved assets are never replaced by accident. */
  async retry(id: unknown, taskId: string, force = false) {
    const p = await this.get(id);
    const tasks = await Task.find({ project: p._id, superseded: false }).lean<TaskDoc[]>();
    const t = tasks.find((x) => x.taskId === taskId);
    if (!t) throw new MovieError(404, 'Task not found');
    if (['running', 'queued'].includes(t.status)) throw new MovieError(409, 'This task is already running');
    const redo = ['completed', 'waiting_for_approval'].includes(t.status);
    if (p.status === 'cancelled') throw new MovieError(409, 'This movie was cancelled. Start it again first.');
    if (redo && !force) {
      const later = tasks.filter((x) => x.taskId !== taskId && usersOf(tasks, taskId).has(x.taskId) && x.status !== 'pending').length;
      throw new MovieError(409, `This replaces finished work${later ? ` and redoes ${later} later ${later === 1 ? 'task' : 'tasks'}` : ''}. Confirm to continue.`);
    }
    if (redo) await this.redo(p, taskId);
    else await Task.updateOne({ taskId }, { ...RESET, $push: { history: { at: new Date(), status: 'retry' } } });
    await Project.updateOne({ _id: p._id, status: { $in: ['failed', 'completed', 'running', 'waiting_for_approval'] } }, { status: 'running', error: '' });
    this.log(p, 'info', t.agentId, taskId, redo ? `Redoing "${t.title}" with your permission` : `Retrying "${t.title}"`);
    await this.pump();
  }
  /** Set a task and everything that used its result back to the start. The person allowed new versions of approved files. */
  private async redo(p: ProjectDoc, taskId: string) {
    const tasks = await Task.find({ project: p._id, superseded: false }).lean<TaskDoc[]>();
    const hit = usersOf(tasks, taskId);
    const gone = tasks.filter((x) => x.taskId !== taskId && x.spawnedBy && hit.has(x.spawnedBy)).map((x) => x.taskId); // planned again by the task that made them
    await Task.updateMany({ taskId: { $in: gone } }, { status: 'cancelled', superseded: true, runId: null });
    await Task.updateMany({ taskId: { $in: [...hit].filter((x) => !gone.includes(x)) } }, { ...RESET, output: null, authorized: true, $push: { history: { at: new Date(), status: 'redo' } } });
    for (const x of hit) this.running.get(x)?.stop.abort(new Lost('replaced'));
    await Approval.deleteMany({ project: p._id, status: 'pending', taskId: { $in: [...hit] } });
    if (gone.length) for (const M of artifactStores()) await M.updateMany({ project: p._id, taskId: { $in: gone } }, { approved: false });
  }
  async cancelTask(id: unknown, taskId: string) {
    const p = await this.get(id);
    const t = await Task.findOneAndUpdate({ project: p._id, taskId, status: { $in: ['pending', 'queued', 'running'] } }, { status: 'cancelled', finishedAt: new Date(), $push: { history: { at: new Date(), status: 'cancelled' } } }).lean<TaskDoc>();
    if (!t) throw new MovieError(409, 'This task is not running');
    this.running.get(taskId)?.stop.abort(new Lost('cancelled'));
    this.log(p, 'warn', t.agentId, taskId, `Cancelled "${t.title}"`);
    await this.pump();
  }
  private log(p: ProjectDoc, level: 'info' | 'warn' | 'error', agentId: AgentId | '', taskId: string, message: string) {
    if (process.env.MOVIE_LOG === '1') console.log(JSON.stringify({ at: new Date(), level, project: p.slug, agent: agentId, task: taskId, message }));
    Log.create({ project: p._id, level, agentId, taskId, message: message.slice(0, 2000) }).catch((e) => console.error('[movie] log', messageOf(e)));
  }
}

const RESET = { status: 'pending', attempts: 0, error: '', notBefore: null, runId: null, progress: 0, note: '' } as const;
/** A task and all tasks that used its result, directly or not. */
function usersOf(tasks: TaskDoc[], taskId: string) {
  const hit = new Set([taskId]);
  for (let grew = true; grew;) { grew = false; for (const x of tasks) if (!hit.has(x.taskId) && (x.dependencies.some((d) => hit.has(d)) || (x.spawnedBy && hit.has(x.spawnedBy)))) { hit.add(x.taskId); grew = true; } }
  return hit;
}
const issues = (e: { issues: { path: PropertyKey[]; message: string }[] }) => e.issues.slice(0, 5).map((i) => `${i.path.join('.') || 'value'}: ${i.message}`).join('; ');
/** Give up waiting when the signal fires, even if the handler does not notice it. */
const race = <T>(work: Promise<T>, signal: AbortSignal) => new Promise<T>((ok, no) => {
  const stop = () => no(signal.reason);
  if (signal.aborted) stop();
  signal.addEventListener('abort', stop, { once: true });
  work.then(ok, no).finally(() => signal.removeEventListener('abort', stop));
});
export const latest = (projectId: unknown, kind: ArtifactKind, name?: string) => ARTIFACTS[kind].findOne({ project: projectId as any, kind, ...(name ? { name } : {}) }).sort({ createdAt: -1 }).lean();
