/**
 * Runs productions. Tasks form a graph in MongoDB; whatever is ready goes to its lane, results open the next tasks.
 * All state is in the database, so a restart (or a crash) continues where the work stopped.
 */
import { randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { settings } from '../../server/src/core/models.js';
import { AGENTS } from './agents/index.ts';
import { askedSec, Brief, briefOf, checkBrief, withLength, withLessons } from './brief.ts';
import type { Lesson } from './brief.ts';
import type { Context, Problem, TaskSpec } from './agents/base.ts';
import { follow, recordsOf, unlink } from './cast.ts';
import { LANES } from './contracts.ts';
import type { AgentId, Gate, Lane, TaskMessage } from './contracts.ts';
import { AgentRecord, Approval, ARTIFACTS, artifactStores, Log, Memory, prepareDb, Project, RenderJob, Repair, Task, TaskRun } from './db.ts';
import type { ApprovalDoc, ArtifactDoc, ArtifactKind, PaidJob, ProjectDoc, RunDoc, TaskDoc } from './db.ts';
import { FatalError, Lost, MovieError, messageOf } from './errors.ts';
import { DEFAULT_LIMITS, isOffered, Limits, OFFERED } from './media.ts';
import type { Autonomy, Mode } from './media.ts';
import { newTrace, traced } from './trace.ts';
import { libraryOf } from './library.ts';
import { learnTool, recallText, remember } from './memory.ts';
import { createQueue } from './queue.ts';
import type { TaskQueue } from './queue.ts';
import { newestSteps, stepsOf } from './steps.ts';
import { ensureProject, projectDir, refOf, saveArtifact, slugOf } from './storage.ts';

const BEAT = 4000;
/** A running task whose worker has been silent this long is given to another one. */
const LEASE = 45_000;
const TICK = 2000;
/** A message that nobody picked up for this long is sent again. */
const LOST = 10 * 60_000;
/** Lanes that make the computer hot or fill its disk. They wait while it needs a rest. */
const HEAVY: readonly Lane[] = ['gpu', 'blender', 'render'];

const held = (why: string) => `Waiting: ${why}`;

export interface NewProject { title: string; prompt: string; language?: string; /** Without one the brief decides it from the story. */ durationSec?: number | null; auto?: boolean; fps?: 24 | 30; height?: number; mode?: Mode | null; autonomy?: Autonomy; limits?: Limits; library?: string[]; characters?: string[]; lessons?: Lesson[]; voice?: 'studio' | 'ai-voice' | null; versionOf?: ProjectDoc['_id']; previous?: ProjectDoc['_id']; version?: number; change?: string }

/** Whether this film signs a checkpoint off by itself. Films made before the levels existed only have `auto`. */
export const signsItself = (p: Pick<ProjectDoc, 'auto' | 'autonomy'>, gate: Gate) => (p.autonomy === 'supervised' ? !['creative-brief', 'script', 'final-video'].includes(gate) : p.autonomy === 'manual' ? false : p.autonomy === 'autonomous' || p.auto);
export const usageOf = (p: Pick<ProjectDoc, 'cost' | 'elapsedMs'>) => ({ usd: p.cost.usd, credits: p.cost.credits, calls: p.cost.calls, minutes: Math.round(p.elapsedMs / 6000) / 10 });
/** The first limit that is used up, in words. A limit of 0 only forbids spending; it does not stop free work. */
export function limitReached(p: Pick<ProjectDoc, 'cost' | 'elapsedMs' | 'limits'>): string | null {
  const l = p.limits; const u = usageOf(p); if (!l) return null;
  if (l.usd != null && u.usd > l.usd) return `The film has cost $${u.usd.toFixed(2)}; the limit is $${l.usd.toFixed(2)}`;
  if (l.credits != null && u.credits > l.credits) return `The film has used ${u.credits} credits; the limit is ${l.credits}`;
  if (l.calls != null && u.calls >= l.calls) return `The film has used ${u.calls} AI calls; the limit is ${l.calls}`;
  if (l.minutes != null && u.minutes >= l.minutes) return `The film has used ${Math.round(u.minutes)} minutes of work; the limit is ${l.minutes}`;
  return null;
}

export class Orchestrator {
  readonly worker = `${os.hostname()}-${process.pid}-${randomUUID().slice(0, 8)}`;
  readonly queue: TaskQueue;
  private agents: typeof AGENTS;
  private running = new Map<string, { runId: string; stop: AbortController }>();
  private timer: NodeJS.Timeout | null = null;
  private pumping: Promise<void> | null = null;
  private again = false;
  private stopped = false;
  /** Why heavy work must wait now (heat, disk space, battery), or null. Tasks that already run may finish. */
  private hold: () => string | null;
  constructor({ queue = createQueue(), agents = AGENTS, hold = () => null }: { queue?: TaskQueue; agents?: typeof AGENTS; hold?: () => string | null } = {}) { this.queue = queue; this.agents = agents; this.hold = hold; }

  async start(lanes: readonly Lane[] = LANES) {
    await prepareDb();
    for (const a of Object.values(this.agents)) await AgentRecord.updateOne({ _id: a.id }, { name: a.name, responsibilities: a.responsibilities, tools: a.tools, actions: Object.keys(a.actions) }, { upsert: true });
    // Messages of a previous process may be gone. Sending one twice is harmless, because a task can only be claimed once.
    await Task.updateMany({ status: 'queued' }, { status: 'pending' });
    const busy = await Task.distinct('taskId', { status: 'running' });
    await RenderJob.updateMany({ status: 'running', taskId: { $nin: busy } }, { status: 'cancelled' });
    const alive = await Task.distinct('runId', { status: 'running' });
    await TaskRun.updateMany({ status: 'running', runId: { $nin: alive }, startedAt: { $lt: new Date(Date.now() - LEASE) } }, STOPPED); // a younger one may belong to another worker
    await this.reopen();
    if (lanes.length) await this.queue.consume(lanes, (m) => this.work(m));
    this.timer = setInterval(() => { this.pump().catch((e) => console.error('[movie]', messageOf(e))); }, TICK);
    this.timer.unref();
    await this.pump();
  }
  /** A crash can fall between redoing a step of a finished film and saying that the film runs again. */
  private async reopen() {
    const open = await Task.distinct('project', { superseded: false, status: { $in: ['pending', 'queued', 'running', 'waiting_for_approval'] } });
    await Project.updateMany({ _id: { $in: open }, status: 'completed' }, { status: 'running', error: '' });
    for (const a of await Approval.find({ status: 'pending' }).lean()) if (!(await Task.exists({ taskId: a.taskId, runId: a.runId, status: 'waiting_for_approval' }))) await Approval.deleteOne({ _id: a._id, status: 'pending' }); // its step was redone
  }
  /** Stop cleanly: running tasks are interrupted and go back in line without losing an attempt. */
  async stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    for (const r of this.running.values()) r.stop.abort(new Lost('shutting down', true));
    await this.queue.close();
    await this.pumping?.catch(() => {});
    await Task.updateMany({ status: 'queued', queuedBy: this.worker }, { status: 'pending' }); // for whoever is still running
  }

  // --- Projects -------------------------------------------------------------------------------------------------
  async create(p: NewProject): Promise<ProjectDoc> {
    const base = slugOf(p.title); const surfaces = (await settings())!.films?.surfaces !== false;
    for (let n = 1; ; n++) {
      const slug = n === 1 ? base : `${base}-${n}`;
      try {
        const doc = (await Project.create({ ...p, durationSec: p.durationSec ?? undefined, autoLength: p.durationSec == null, surfaces, slug })).toObject() as ProjectDoc;
        await ensureProject(doc);
        this.log(doc, 'info', 'director', '', 'Created', 'project.created');
        return doc;
      } catch (e: any) { if (e.code !== 11000 || n > 200) throw e; }
    }
  }
  /** The same film once more, as a film of its own next to the first. The earlier ones stay as they are. */
  async newVersion(id: unknown, { change = '', voice: other }: { change?: string; voice?: 'studio' | 'ai-voice' } = {}): Promise<ProjectDoc> {
    const p = await this.get(id); const root = p.versionOf ?? p._id;
    const last = await Project.findOne({ versionOf: root }).sort({ version: -1 }).select('version').lean<ProjectDoc>();
    const brief = await briefOf(p); // a lesson removed there stays out of the next version
    const { title, prompt, language, durationSec, auto, fps, height, mode, autonomy, limits, library, characters, voice } = p;
    return this.create({ title, prompt, language, durationSec: p.autoLength ? null : durationSec, auto, fps, height, mode, autonomy: autonomy ?? undefined, limits: limits ?? undefined, library, characters, lessons: brief ? brief.lessons ?? [] : p.lessons ?? [], voice: other ?? voice, versionOf: root, previous: p._id, version: Math.max(1, last?.version ?? 1) + 1, change: change.trim().slice(0, 1000) });
  }
  private async get(id: unknown) { const p = await Project.findById(id as string).lean<ProjectDoc>(); if (!p) throw new MovieError(404, 'Movie not found'); return p; }

  async begin(id: unknown) {
    const p = await this.get(id);
    if (!['draft', 'cancelled'].includes(p.status)) throw new MovieError(409, 'This movie has already been started');
    if (p.status === 'cancelled') {
      await Task.updateMany({ project: p._id, status: 'cancelled', superseded: false }, { status: 'pending', attempts: 0, error: '', notBefore: null });
    } else {
      const steps = p.steps ? stepsOf(p) : newestSteps();
      await Project.updateOne({ _id: p._id }, { steps: steps.version }); // before the tasks: whatever happens next, the film knows how it began
      await this.addTasks(p, steps.opening(p), null);
    }
    await Project.updateOne({ _id: p._id }, { status: 'running', error: '' }); // last: a film that runs always has its tasks
    this.log(p, 'info', 'director', '', 'Production started', 'production.started');
    await this.pump();
  }
  async pause(id: unknown) {
    const p = await this.get(id);
    if (!['running', 'waiting_for_approval'].includes(p.status)) throw new MovieError(409, 'This movie is not running');
    await Project.updateOne({ _id: p._id }, { status: 'paused' });
    await Task.updateMany({ project: p._id, status: 'queued' }, { status: 'pending' });
    this.log(p, 'info', 'director', '', 'Paused. Tasks that already run will finish.', 'production.paused');
  }
  async resume(id: unknown) {
    const p = await this.get(id);
    if (p.status !== 'paused') throw new MovieError(409, 'This movie is not paused');
    const full = limitReached(p); if (full) throw new MovieError(409, `${full}. Raise the limit first.`);
    await Project.updateOne({ _id: p._id }, { status: 'running', error: '' });
    this.log(p, 'info', 'director', '', 'Resumed', 'production.resumed');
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
    this.log(p, 'warn', 'director', '', 'Production cancelled', 'production.cancelled');
  }
  async remove(id: unknown) {
    const p = await this.get(id);
    for (const t of await Task.find({ project: p._id }).lean<TaskDoc[]>()) this.running.get(t.taskId)?.stop.abort(new Lost('deleted'));
    await Project.deleteOne({ _id: p._id });
    for (const M of [Task, TaskRun, Approval, Log, RenderJob, Repair, Memory, ...artifactStores()] as any[]) await M.deleteMany({ project: p._id });
  }

  // --- Tasks ----------------------------------------------------------------------------------------------------
  private taskId = (p: ProjectDoc, key: string) => `${p.slug}.${key}`; // safe in a URL
  /**
   * Add tasks to a film. It is one command that ends with the result of the task that adds them (`by`), so after a crash either nothing was added, or that
   * task is not run again and the ones it added keep what they have done.
   */
  private async addTasks(p: ProjectDoc, list: TaskSpec[], by: { taskId: string; runId: string; output: unknown } | null) {
    const ids = list.map((s) => this.taskId(p, s.key));
    const [known, replaced] = await Promise.all([Task.find({ project: p._id, superseded: false }).distinct('key'), Task.find({ taskId: { $in: ids }, superseded: true }).distinct('taskId')]);
    if (replaced.length) for (const M of artifactStores()) await M.updateMany({ project: p._id, taskId: { $in: replaced }, approved: true }, { approved: false }); // in case a crash cut the redo short
    const keys = new Set([...list.map((s) => s.key), ...known]);
    const writes: any[] = list.map((s, i) => {
      const agent = this.agents[s.agentId];
      if (!agent?.actions[s.action]) throw new FatalError(`The ${s.agentId} agent cannot do "${s.action}"`);
      for (const k of s.after ?? []) if (!keys.has(k)) throw new FatalError(`"${s.key}" waits for "${k}", which does not exist`);
      return { updateOne: { filter: { taskId: ids[i] }, upsert: true, update: { $set: {
        project: p._id, key: s.key, agentId: s.agentId, action: s.action, title: s.title, stage: s.stage, gate: s.gate ?? null, input: s.input ?? {}, dependencies: (s.after ?? []).map((k) => this.taskId(p, k)),
        status: 'pending', superseded: false, spawnedBy: by?.taskId ?? null, priority: s.priority ?? 5, maxAttempts: agent.retry.attempts, attempts: 0, output: null, error: '', notBefore: null, progress: 0, note: '', startedAt: null, finishedAt: null, elapsedMs: 0, runId: null, paid: null, planned: null,
        ...(replaced.includes(ids[i]) ? { authorized: true } : {}), // a redo took the old one away, so new versions are allowed
      } } } };
    });
    if (by) writes.push({ updateOne: { filter: { taskId: by.taskId, runId: by.runId, status: 'running' }, update: { $set: { planned: { runId: by.runId, output: by.output } } } } });
    await Task.bulkWrite(writes);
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
      await TaskRun.updateMany({ runId: t.runId!, status: 'running' }, STOPPED).catch(() => {});
      if (back.modifiedCount) await Log.create({ project: t.project, level: 'warn', agentId: t.agentId, taskId: t.taskId, message: 'The worker stopped responding. The task goes back in line.' });
    }
    await Task.updateMany({ status: 'queued', queuedAt: { $lt: new Date(now.getTime() - LOST) } }, { status: 'pending' });
    const active = await Project.find({ status: { $in: ['running', 'waiting_for_approval'] } }).lean<ProjectDoc[]>();
    for (const p of active) {
      const tasks = await Task.find({ project: p._id, superseded: false }).lean<TaskDoc[]>();
      const full = tasks.some((t) => t.status === 'pending') ? limitReached(p) : null;
      if (full) { // running tasks finish; nothing new starts until a person raises the limit
        const stop = await Project.updateOne({ _id: p._id, status: { $in: ['running', 'waiting_for_approval'] } }, { status: 'paused', error: `${full}. Raise the limit to continue.` });
        await Task.updateMany({ project: p._id, status: 'queued' }, { status: 'pending' });
        if (stop.modifiedCount) this.log(p, 'warn', 'director', '', `${full}. The production is paused.`, 'limit.reached');
        continue;
      }
      for (const t of tasks) if (t.status === 'waiting_for_approval') await this.healApproval(p, t);
      const done = new Set(tasks.filter((t) => t.status === 'completed').map((t) => t.taskId));
      const ready = tasks.filter((t) => t.status === 'pending' && (!t.notBefore || t.notBefore <= now) && t.dependencies.every((d) => done.has(d))).sort((a, b) => b.priority - a.priority);
      for (const t of ready) {
        if (this.stopped) return;
        const lane = await this.agents[t.agentId].lane(t.action, p);
        const why = HEAVY.includes(lane) ? this.hold() : null;
        if (why) { if (t.note !== held(why)) await Task.updateOne({ _id: t._id, status: 'pending' }, { note: held(why) }); continue; }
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
  private async settle(p: ProjectDoc, before?: TaskDoc[], sure = false): Promise<void> {
    const tasks = before && !sure && !before.some((t) => t.status === 'pending') ? before : await Task.find({ project: p._id, superseded: false }).select('status agentId title error dependencies taskId').lean<TaskDoc[]>();
    if (!tasks.length) return;
    const is = (s: string) => tasks.some((t) => t.status === s);
    const done = new Set(tasks.filter((t) => t.status === 'completed').map((t) => t.taskId));
    const moving = is('running') || is('queued') || tasks.some((t) => t.status === 'pending' && t.dependencies.every((d) => done.has(d)));
    const bad = tasks.find((t) => t.status === 'failed');
    const stop = tasks.find((t) => t.status === 'cancelled');
    const status = tasks.every((t) => t.status === 'completed') ? 'completed' : moving ? 'running' : is('waiting_for_approval') ? 'waiting_for_approval' : bad || stop ? 'failed' : 'running';
    const error = status === 'failed' ? (bad ? `${bad.title}: ${bad.error}` : `${stop!.title} was cancelled. Retry it to continue.`) : '';
    if (status !== p.status || error !== p.error) {
      // A read that overlaps with a task that finishes and adds new ones can miss the new ones. A second read starts after that, so it sees them.
      if (!sure && ['completed', 'failed'].includes(status)) return this.settle(p, undefined, true);
      const r = await Project.updateOne({ _id: p._id, status: { $in: ['running', 'waiting_for_approval'] } }, { status, error });
      if (r.modifiedCount && status === 'completed') this.log(p, 'info', 'director', '', 'The movie is finished', 'production.completed');
      if (r.modifiedCount && status === 'failed') this.log(p, 'error', 'director', '', `Production stopped. ${error}`, 'production.failed');
    }
  }

  // --- Doing the work -------------------------------------------------------------------------------------------
  private async work(m: TaskMessage) {
    if (this.stopped) return;
    // The run before a crash had added its tasks already: this one only finishes it, under the same name.
    const planned = (await Task.findOne({ taskId: m.taskId, status: 'queued' }).select('planned').lean<TaskDoc>())?.planned;
    const runId = planned?.runId ?? randomUUID();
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
    const why = HEAVY.includes(task.lane) ? this.hold() : null;
    if (why) { await Task.updateOne(mine, { status: 'pending', runId: null, note: held(why), $inc: { attempts: -1 } }); return; } // it was in line before the computer needed a rest
    const agent = this.agents[task.agentId];
    const act = agent.actions[task.action];
    if (!act) { await this.fail(project, task, runId, new FatalError(`This studio does not know the step "${task.action}". It may come from another version of the studio.`), 0); return; }
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'movie-')).catch(async (e) => { await this.fail(project, task, runId, e, 0); return null; });
    if (!tmp) return;
    const stop = new AbortController();
    this.running.set(task.taskId, { runId, stop });
    const trace = newTrace(); let ended: Pick<RunDoc, 'status' | 'error'> = { status: 'done', error: '' };
    const record = await this.openRun(task, runId, started);
    let state = { progress: 0, note: '' };
    const beat = setInterval(async () => {
      const r = await Task.updateOne(mine, { beatAt: new Date(), ...state }).catch(() => null);
      record({ ...trace, ms: Date.now() - started.getTime() });
      if (!r || r.matchedCount || stop.signal.aborted) return;
      // Cancelled from another process, or given to another worker while this one did not answer. That worker follows the same paid job, so it must live on.
      const now = await Task.findOne({ taskId: task.taskId }).select('status paid').lean<TaskDoc>().catch(() => undefined); // null: the film was removed
      stop.abort(new Lost('cancelled', now === undefined || (!!now && now.status !== 'cancelled' && !!now.paid)));
    }, BEAT);
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(act.timeoutMs)]);
    const log = (message: string, level: 'info' | 'warn' | 'error' = 'info', event = '') => this.log(project, level, task.agentId, task.taskId, message, event);
    const spawned: TaskSpec[] = []; const tooLong = `It took longer than ${Math.round(act.timeoutMs / 60000)} minutes`;
    try {
      const outputs = new Map((await Task.find({ taskId: { $in: task.dependencies } }).lean<TaskDoc[]>()).map((t) => [t.key, t.output]));
      const ctx: Context = {
        project, task, signal, tmp, dir: projectDir(project), feedback: String(task.input.feedback ?? ''), log,
        dep: (key) => { if (!outputs.has(key)) throw new FatalError(`"${task.key}" did not wait for "${key}"`); return outputs.get(key); },
        deps: (prefix) => [...outputs].filter(([k]) => k.startsWith(prefix)).map(([, o]) => o),
        progress: (p, note) => { state = { progress: Math.max(0, Math.min(1, p)), note: note ?? state.note }; },
        save: async (r) => { signal.throwIfAborted(); const a = await saveArtifact(project, task, r); log(`Saved ${a.name} v${a.version} (${a.label})`, 'info', 'asset.created'); return a; },
        cost: async (c) => { await Project.updateOne({ _id: project._id }, { $inc: { 'cost.usd': c.usd ?? 0, 'cost.credits': c.credits ?? 0, 'cost.calls': c.calls ?? 0 } }); record({}, c); },
        spawn: (list) => { spawned.push(...list); },
        paid: {
          now: task.paid ?? null,
          // A run that was stopped still has to note what became of its job, so later changes go by the job and not by the run.
          async save(j: PaidJob | null) { const old = this.now; const r = await Task.updateOne(old ? { taskId: task.taskId, 'paid.token': old.token } : mine, { paid: j }); if (j && !old && !r.matchedCount) throw new Lost('cancelled'); this.now = j; },
        },
        budget: async () => { const now = await this.get(project._id); const l = now.limits ?? { ...DEFAULT_LIMITS, calls: null, minutes: null }; const u = usageOf(now); const left = (max: number | null, used: number) => (max == null ? null : Math.max(0, max - used)); return { usd: left(l.usd, u.usd), credits: left(l.credits, u.credits), calls: left(l.calls, u.calls), minutes: left(l.minutes, u.minutes), repairs: Math.max(0, l.repairs - now.repairsUsed) }; },
        recall: () => recallText(project),
      };
      const input = act.input.safeParse(task.input);
      if (!input.success) throw new FatalError(`The input is not valid: ${issues(input.error)}`);
      log(`${task.title}${task.attempts > 1 ? ` (attempt ${task.attempts} of ${task.maxAttempts})` : ''}`, 'info', 'task.started');
      let output: any = planned?.output;
      if (!planned) {
        const raw = await race(traced(trace, () => act.run(input.data, ctx)), signal);
        const parsed = act.output.safeParse(raw);
        if (!parsed.success) throw new Error(`The result is not valid: ${issues(parsed.error)}`);
        output = parsed.data;
        const problems = (await act.validate?.(output, ctx)) ?? [];
        if (problems.length) throw new Error(`The result did not pass its checks: ${problems.join('; ')}`);
        if (spawned.length) {
          if (!(await Task.exists(mine))) throw new Lost('cancelled');
          await this.addTasks(project, spawned, { taskId: task.taskId, runId, output });
        }
      }
      const found = act.problems?.(output);
      if (found && await this.repair(project, task, found, Date.now() - started.getTime())) { setImmediate(() => { this.pump().catch((e) => console.error('[movie]', messageOf(e))); }); return; } // in line again, after the repaired work
      const stuck = found?.filter((x) => x.critical) ?? [];
      if (stuck.length) throw new FatalError(stuck.map((x) => `${x.check}: ${x.problem}`).join('; '));
      await this.finish(project, task, runId, output, Date.now() - started.getTime());
    } catch (e) {
      const why = stop.signal.aborted ? stop.signal.reason : e;
      ended = why instanceof Lost ? { status: why.resumes ? 'interrupted' : 'cancelled', error: '' } : { status: 'failed', error: signal.aborted && !stop.signal.aborted ? tooLong : messageOf(e) };
      if (why instanceof Lost) { // not a failure: go back in line, unless someone cancelled it
        await Task.updateOne(mine, { status: 'pending', runId: null, note: 'Interrupted; it will continue', $inc: { attempts: -1 } }).catch(() => {});
      } else await this.fail(project, task, runId, signal.aborted ? new Error(tooLong) : e, Date.now() - started.getTime());
    } finally {
      clearInterval(beat);
      record({ ...trace, ...ended, finishedAt: new Date(), ms: Date.now() - started.getTime() });
      if (this.running.get(task.taskId)?.runId === runId) this.running.delete(task.taskId);
      await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
    }
    this.pump().catch((e) => console.error('[movie]', messageOf(e)));
  }
  /**
   * Begin the record of one run. The function it returns adds to the record and never throws or waits: a production does not depend on it.
   * Costs are added one by one, because a stopped provider may still report one after the run has ended.
   */
  private async openRun(t: TaskDoc, runId: string, startedAt: Date) {
    const quiet = (e: unknown) => { console.error('[movie] run', messageOf(e)); return null; };
    const doc = await (async () => {
      await TaskRun.updateMany({ taskId: t.taskId, status: 'running' }, STOPPED); // from a worker that died
      const before = await Task.find({ taskId: { $in: [...t.dependencies, ...(t.spawnedBy ? [t.spawnedBy] : [])] } }).select('history').lean<TaskDoc[]>();
      return TaskRun.create({ project: t.project, taskId: t.taskId, runId, agentId: t.agentId, action: t.action, lane: t.lane, worker: this.worker, attempt: t.attempts, startedAt, waitMs: Math.max(0, startedAt.getTime() - couldStart(t, before)) });
    })().catch(quiet);
    let last: Promise<unknown> = Promise.resolve(); // in order: a late sign of life must not follow the end
    return (patch: Partial<RunDoc>, cost?: { usd?: number; credits?: number; calls?: number }) => {
      if (!doc) return;
      const change = cost ? { $inc: { 'cost.usd': cost.usd ?? 0, 'cost.credits': cost.credits ?? 0, 'cost.calls': cost.calls ?? 0 } } : { $set: structuredClone(patch) };
      last = last.then(() => TaskRun.updateOne({ _id: doc._id, ...(cost ? {} : { status: 'running' }) }, change)).catch(quiet);
    };
  }
  /**
   * Repair what a review found: do the causing task again with a note, then everything built on it, then the review.
   * Returns false when nothing (more) can be repaired. Work a person approved is never replaced here.
   */
  private async repair(project: ProjectDoc, review: TaskDoc, problems: Problem[], ms: number): Promise<boolean> {
    const p = await this.get(project._id);
    for (const r of await Repair.find({ project: p._id, result: 'working' }).lean()) {
      const still = problems.some((x) => x.check === r.check && this.taskId(p, x.key ?? '') === r.taskId);
      await Repair.updateOne({ _id: r._id }, { result: still ? 'not-fixed' : 'fixed' });
      this.log(p, still ? 'warn' : 'info', review.agentId, r.taskId, `${r.check}: ${still ? 'the repair did not help' : 'repaired'}`, still ? 'repair.failed' : 'repair.completed');
      if (!still) await remember({ scope: 'project', project: p._id, kind: 'lesson', key: `${r.taskId} ${r.check}`, value: { text: `${r.title}: ${r.note}` } });
    }
    const able = problems.filter((x) => x.key); if (!able.length) return false;
    const giveUp = async (why: string) => {
      for (const x of able) await Repair.create({ project: p._id, check: x.check, problem: x.problem, note: why, taskId: this.taskId(p, x.key!), title: x.check, round: p.repairsUsed, result: 'gave-up' });
      this.log(p, 'warn', review.agentId, review.taskId, `Not repaired: ${why}`, 'repair.failed'); return false;
    };
    if (!p.limits || p.repairsUsed >= p.limits.repairs) return p.limits ? giveUp(`all ${p.limits.repairs} repairs are used`) : false;
    if (limitReached(p)) return giveUp(limitReached(p)!);
    const tasks = await Task.find({ project: p._id, superseded: false }).lean<TaskDoc[]>();
    const keys = [...new Set(able.map((x) => x.key!))].filter((k) => tasks.some((t) => t.key === k)); if (!keys.length) return false;
    const hit = new Set(keys.flatMap((k) => [...usersOf(tasks, this.taskId(p, k))]));
    if (await Approval.exists({ project: p._id, status: 'approved', by: 'person', taskId: { $in: [...hit] } })) return giveUp('it would replace work you approved. Redo the task yourself to allow that');
    const took = await Project.updateOne({ _id: p._id, repairsUsed: p.repairsUsed }, { $inc: { repairsUsed: 1, elapsedMs: ms } }); if (!took.modifiedCount) return false;
    for (const k of keys) {
      const t = tasks.find((x) => x.key === k)!; const mine = able.filter((x) => x.key === k); const note = mine.map((x) => x.note).join(' ');
      for (const x of mine) await Repair.create({ project: p._id, check: x.check, problem: x.problem, note: x.note, taskId: t.taskId, title: t.title, round: p.repairsUsed + 1 });
      await Task.updateOne({ _id: t._id }, { 'input.feedback': note });
      this.log(p, 'info', review.agentId, t.taskId, `Repair ${p.repairsUsed + 1} of ${p.limits.repairs}: "${t.title}" is done again. ${note}`, 'repair.started');
    }
    for (const k of keys) await this.redo(p, this.taskId(p, k));
    return true;
  }
  private async finish(p: ProjectDoc, t: TaskDoc, runId: string, output: any, ms: number) {
    const done = { output, progress: 1, note: '', finishedAt: new Date(), elapsedMs: t.elapsedMs + ms, authorized: false };
    const status = t.gate ? 'waiting_for_approval' : 'completed';
    const r = await Task.updateOne({ taskId: t.taskId, runId, status: 'running' }, { ...done, status, paid: null, planned: null, $push: { history: { at: new Date(), status }, finishedRuns: runId } });
    if (!r.modifiedCount) return; // cancelled or redone meanwhile
    await Project.updateOne({ _id: p._id }, { $inc: { elapsedMs: ms } });
    await AgentRecord.updateOne({ _id: t.agentId }, { $inc: { done: 1, totalMs: ms } });
    await learnTool(`${t.agentId}/${t.action}${output?.provider ? `/${output.provider}` : ''}`, true, ms);
    this.log(p, 'info', t.agentId, t.taskId, `Finished "${t.title}"`, 'task.completed');
    if (t.gate) await this.openApproval(p, { ...t, runId });
  }
  private async openApproval(p: ProjectDoc, t: TaskDoc) {
    const files = (await Promise.all(artifactStores().map((M) => M.find({ project: p._id, taskId: t.taskId, $or: [{ runId: t.runId }, { runId: null, createdAt: { $gte: t.startedAt! } }] }).select('_id').lean()))).flat().map((a) => String(a._id));
    if (!(await Task.exists({ taskId: t.taskId, runId: t.runId, status: 'waiting_for_approval' }))) return; // cancelled or redone meanwhile
    await Approval.deleteMany({ taskId: t.taskId, status: 'pending', runId: { $ne: t.runId } });
    const approval = await Approval.create({ project: p._id, taskId: t.taskId, runId: t.runId!, gate: t.gate!, artifacts: files }).catch((e: any) => { if (e.code === 11000) return null; throw e; }); // another worker opened it
    if (!approval) return;
    if (signsItself(await this.get(p._id), t.gate!)) await this.decide(p._id, approval._id, true, 'Automatic mode', 'automatic').catch((e) => { if (!(e instanceof MovieError)) throw e; });
    else this.log(p, 'info', t.agentId, t.taskId, `${t.title}: waiting for your approval`, 'approval.requested');
  }
  /** A crash can fall between a task and its approval. Every waiting task must have one that can be decided, or that is carried out. */
  private async healApproval(p: ProjectDoc, t: TaskDoc) {
    const a = await Approval.findOne({ taskId: t.taskId, runId: t.runId! }).lean();
    if (!a) return this.openApproval(p, t);
    if (a.status === 'pending') { if (signsItself(p, a.gate)) await this.decide(p._id, a._id, true, 'Automatic mode', 'automatic').catch((e) => { if (!(e instanceof MovieError)) throw e; }); } else if (Date.now() - a.at!.getTime() > 10_000) await this.carryOut(p, a);
  }
  private async fail(p: ProjectDoc, t: TaskDoc, runId: string, e: unknown, ms: number) {
    const error = messageOf(e);
    const again = !(e instanceof FatalError) && t.attempts < t.maxAttempts;
    const backoff = this.agents[t.agentId].retry.backoffMs * 2 ** (t.attempts - 1);
    const r = await Task.updateOne({ taskId: t.taskId, runId, status: 'running' }, {
      status: again ? 'pending' : 'failed', error, elapsedMs: t.elapsedMs + ms, finishedAt: new Date(), notBefore: again ? new Date(Date.now() + backoff) : null, runId: null, planned: null, $push: { history: { at: new Date(), status: 'failed', note: error } },
    });
    if (!r.modifiedCount) return;
    await Project.updateOne({ _id: p._id }, { $inc: { elapsedMs: ms } });
    if (!again) await AgentRecord.updateOne({ _id: t.agentId }, { $inc: { failed: 1, totalMs: ms } });
    await learnTool(`${t.agentId}/${t.action}`, false, ms);
    this.log(p, again ? 'warn' : 'error', t.agentId, t.taskId, again ? `${error} Trying again in ${Math.max(1, Math.round(backoff / 1000))} s.` : error, again ? 'task.retried' : 'task.failed');
  }

  // --- Decisions of a person ------------------------------------------------------------------------------------
  async decide(projectId: unknown, approvalId: unknown, approve: boolean, note = '', by: 'person' | 'automatic' = 'person', changed?: ArtifactDoc) {
    const p = await this.get(projectId);
    const a = await Approval.findOneAndUpdate({ _id: approvalId as string, project: p._id, status: 'pending' }, { status: approve ? 'approved' : 'rejected', note, by, at: new Date(), ...(changed ? { artifacts: [String(changed._id)] } : {}) }, { returnDocument: 'after' }).lean();
    if (!a) throw new MovieError(409, 'This has already been decided');
    if (changed) await Task.updateOne({ taskId: a.taskId, runId: a.runId, status: 'waiting_for_approval' }, { 'output.ref': refOf(changed) });
    await this.carryOut(p, a as ApprovalDoc);
    if (by === 'person' && note.trim()) await remember({ scope: 'project', project: p._id, kind: 'decision', key: `${a.gate} ${a.taskId} ${a.runId}`, value: { text: `${a.gate.replaceAll('-', ' ')} ${approve ? 'approved' : 'rejected'}: ${note.trim()}` } });
    this.log(p, 'info', 'director', a.taskId, `${approve ? 'Approved' : 'Rejected'}: ${a.gate.replaceAll('-', ' ')}${changed ? ' with your changes' : ''}${by === 'automatic' ? ' (automatic mode)' : note ? ` – ${note}` : ''}`, approve ? 'approval.approved' : 'approval.rejected');
    // The pump itself approves in automatic mode; waiting for it here would then wait forever.
    const pump = this.pump();
    if (by === 'person') await pump; else pump.catch((e) => console.error('[movie]', messageOf(e)));
  }
  /** Approve the creative brief as a person changed it. The changed one is a new version; the first stays. */
  async approveBrief(projectId: unknown, approvalId: unknown, raw: unknown) {
    const p = await this.get(projectId); const a = await Approval.findOne({ _id: approvalId as string, project: p._id }).lean<ApprovalDoc>();
    if (!a) throw new MovieError(404, 'Approval not found');
    if (a.gate !== 'creative-brief') throw new MovieError(400, 'Only the creative brief can be changed here');
    const task = await Task.findOne({ taskId: a.taskId, runId: a.runId, status: 'waiting_for_approval' }).lean<TaskDoc>();
    if (a.status !== 'pending' || !task) throw new MovieError(409, 'This has already been decided');
    const read = Brief.safeParse(raw); if (!read.success) throw new MovieError(400, `The brief is not valid: ${issues(read.error)}`);
    const old = await ARTIFACTS.brief.findOne({ _id: { $in: a.artifacts }, kind: 'brief' }).lean<ArtifactDoc>();
    if (!isOffered(read.data.mode) && read.data.mode !== old?.data?.mode) throw new MovieError(400, `This kind of film is no longer made. Use one of: ${OFFERED.join(', ')}`);
    const records = await recordsOf(read.data.characters.map((c) => c.record));
    // Lessons can be removed here, not written: what is measured is not for the form to say.
    const had: Lesson[] = old?.data?.lessons ?? []; const lessons = read.data.lessons ? had.filter((x) => read.data.lessons!.some((k) => k.key === x.key)) : had;
    const brief = { ...withLength(withLessons(unlink(follow({ ...read.data, seconds: read.data.seconds ?? old?.data?.seconds ?? p.durationSec }, records), records), lessons), p), reason: read.data.mode === old?.data?.mode ? old!.data.reason : 'You chose this kind of film' };
    const bad = checkBrief(brief, { sec: askedSec(p), records, items: await libraryOf({ library: brief.reuse.filter((x) => /^[0-9a-f]{24}$/.test(x)) }) }); if (bad.length) throw new MovieError(400, bad.join('; '));
    const saved = await saveArtifact(p, { ...task, authorized: true }, { kind: 'brief', name: 'brief', folder: 'script', ext: 'json', data: brief, provider: 'person', label: 'Changed by you' });
    await this.decide(p._id, a._id, true, '', 'person', saved);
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
    const again = { attempts: 0, error: '', output: null, paid: null, planned: null, 'input.feedback': a.note, $push: { history: { at: new Date(), status: 'rejected', note: a.note } } };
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
    if (t.gate === 'final-video') return (await Task.exists({ project: p._id, key: 'storyboard', superseded: false })) ? 'storyboard' : 'script';
    if (t.gate === 'animation-preview') this.log(p, 'warn', t.agentId, t.taskId, 'The clips come from the built-in library, so a note cannot change them. Redo the design or the model for a different figure.');
    return null;
  }
  /** Turning automatic mode on also approves what is waiting. */
  setAuto(id: unknown, auto: boolean) { return this.setAutonomy(id, auto ? 'autonomous' : 'manual'); }
  async setAutonomy(id: unknown, autonomy: Autonomy) {
    const p = await this.get(id); const now = { ...p, autonomy, auto: autonomy === 'autonomous' };
    await Project.updateOne({ _id: p._id }, { autonomy, auto: now.auto });
    for (const a of await Approval.find({ project: p._id, status: 'pending' }).lean()) if (signsItself(now, a.gate)) await this.decide(p._id, a._id, true, 'Automatic mode', 'automatic');
  }
  async setLimits(id: unknown, change: Partial<Limits>) {
    const p = await this.get(id); const next = Limits.safeParse({ ...DEFAULT_LIMITS, ...p.limits, ...change });
    if (!next.success) throw new MovieError(400, `The limits are not valid: ${issues(next.error)}`);
    await Project.updateOne({ _id: p._id }, { limits: next.data });
    this.log(p, 'info', 'director', '', 'The limits were changed', 'limits.changed');
  }
  /** Add one task to a finished film, such as the export of an edit. */
  async addWork(id: unknown, spec: TaskSpec) {
    const p = await this.get(id);
    if (p.status !== 'completed') throw new MovieError(409, 'Wait until the film is finished');
    await this.addTasks(p, [spec], null);
    await Project.updateOne({ _id: p._id, status: 'completed' }, { status: 'running', error: '' });
    await this.pump();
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
    this.log(p, 'info', t.agentId, taskId, redo ? `Redoing "${t.title}" with your permission` : `Retrying "${t.title}"`, redo ? 'task.redone' : 'task.retried');
    await this.pump();
  }
  /** Set a task and everything that used its result back to the start. The person allowed new versions of approved files. */
  private async redo(p: ProjectDoc, taskId: string) {
    const tasks = await Task.find({ project: p._id, superseded: false }).lean<TaskDoc[]>();
    const hit = usersOf(tasks, taskId);
    const gone = tasks.filter((x) => x.taskId !== taskId && x.spawnedBy && hit.has(x.spawnedBy)).map((x) => x.taskId); // planned again by the task that made them
    // First the steps that run again, then the ones that are gone: after a crash between the two the film still has work to do, and never looks finished.
    await Task.bulkWrite([
      { updateMany: { filter: { taskId: { $in: [...hit].filter((x) => !gone.includes(x)) } }, update: { $set: { ...RESET, output: null, authorized: true, paid: null, planned: null }, $push: { history: { at: new Date(), status: 'redo' } } } } },
      { updateMany: { filter: { taskId: { $in: gone } }, update: { $set: { status: 'cancelled', superseded: true, runId: null } } } },
    ]);
    for (const x of hit) this.running.get(x)?.stop.abort(new Lost('replaced'));
    await Approval.deleteMany({ project: p._id, status: 'pending', taskId: { $in: [...hit] } });
    if (gone.length) for (const M of artifactStores()) await M.updateMany({ project: p._id, taskId: { $in: gone } }, { approved: false });
  }
  async cancelTask(id: unknown, taskId: string) {
    const p = await this.get(id);
    const t = await Task.findOneAndUpdate({ project: p._id, taskId, status: { $in: ['pending', 'queued', 'running'] } }, { status: 'cancelled', finishedAt: new Date(), $push: { history: { at: new Date(), status: 'cancelled' } } }).lean<TaskDoc>();
    if (!t) throw new MovieError(409, 'This task is not running');
    this.running.get(taskId)?.stop.abort(new Lost('cancelled'));
    this.log(p, 'warn', t.agentId, taskId, `Cancelled "${t.title}"`, 'task.cancelled');
    await this.pump();
  }
  private log(p: ProjectDoc, level: 'info' | 'warn' | 'error', agentId: AgentId | '', taskId: string, message: string, event = '') {
    if (process.env.MOVIE_LOG === '1') console.log(JSON.stringify({ at: new Date(), level, project: p.slug, agent: agentId, task: taskId, event, message }));
    Log.create({ project: p._id, level, agentId, taskId, event, message: message.slice(0, 2000) }).catch((e) => console.error('[movie] log', messageOf(e)));
  }
}

/** Its time is what the last sign of life said. */
const STOPPED = { status: 'interrupted', error: 'The worker stopped responding' } as const;
/** When nothing but a free place in line was missing: its own last change, the end of what it needs, and the pause after a failure. */
function couldStart(t: TaskDoc, before: TaskDoc[]) {
  const own = t.history.findLast((h) => !['queued', 'running'].includes(h.status));
  if (own?.status === 'cancelled') return t.queuedAt?.getTime() ?? Date.now(); // the time it was cancelled is not waiting
  return Math.max(+t.createdAt, own ? +own.at : 0, t.notBefore ? +t.notBefore : 0, ...before.map((b) => +(b.history.at(-1)?.at ?? 0)));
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
