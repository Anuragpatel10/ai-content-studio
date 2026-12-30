/** What every agent is made of. An agent is code that runs a task: typed input, typed output, tools, limits and checks. */
import { z } from 'zod';
import type { AgentId, Gate, Lane, Stage } from '../contracts.ts';
import type { ArtifactDoc, PaidJob, ProjectDoc, TaskDoc } from '../db.ts';
import type { Limits } from '../media.ts';
import type { SaveRequest } from '../storage.ts';

export interface TaskSpec {
  /** Unique inside the project, for example "model.rabbit". */
  key: string; agentId: AgentId; action: string; title: string; stage: Stage; input?: Record<string, unknown>;
  /** Keys of the tasks that must be completed first. */
  after?: string[]; gate?: Gate; priority?: number;
}
/** `save` keeps the job in the database; null forgets it. */
export interface PaidJobs { now: PaidJob | null; save(j: PaidJob | null): Promise<void> }
export interface Context {
  project: ProjectDoc; task: TaskDoc; signal: AbortSignal; dir: string; tmp: string;
  /** Output of a finished task this one depends on, by key. */
  dep<T = any>(key: string): T; deps<T = any>(prefix: string): T[];
  /** What the person wrote when they rejected the last version. */
  feedback: string;
  log(message: string, level?: 'info' | 'warn' | 'error'): void;
  progress(p: number, note?: string): void;
  save(r: SaveRequest): Promise<ArtifactDoc>;
  cost(c: { usd?: number; credits?: number; calls?: number }): Promise<void>;
  /** The paid job this task has open, also from a run before a crash. */
  paid: PaidJobs;
  /** What may still be spent in this film. */
  budget(): Promise<Limits>;
  /** What was decided earlier in this film, as text for a prompt. Empty when nothing was. */
  recall(): Promise<string>;
  /** Add tasks to the production. Only the director uses this. */
  spawn(list: TaskSpec[]): void;
}
/** A problem a review found. `key` is the task whose result has to change; null when repeating work cannot help. */
export interface Problem { check: string; problem: string; critical: boolean; key: string | null; note: string }
export interface Action<I extends z.ZodType = any, O extends z.ZodType = any> {
  input: I; output: O; timeoutMs: number;
  /** Checks beyond the output schema. Return problems; any problem fails the attempt. */
  validate?(output: z.output<O>, ctx: Context): Promise<string[]> | string[];
  run(input: z.output<I>, ctx: Context): Promise<z.input<O>>;
  /** Only for reviews: what is wrong. The orchestrator repairs it within the film's limits and runs the review again. */
  problems?(output: z.output<O>): Problem[];
}
export interface Agent {
  id: AgentId; name: string; responsibilities: string[]; tools: string[];
  retry: { attempts: number; backoffMs: number };
  /** Where the work runs. It can depend on the provider in use: a local model needs the GPU lane, a cloud one does not. */
  lane(action: string, project: Pick<ProjectDoc, 'voice'> & { _id?: ProjectDoc['_id'] }): Lane | Promise<Lane>;
  actions: Record<string, Action>;
}
/** Keeps input and output types connected inside one action. */
export const action = <I extends z.ZodType, O extends z.ZodType>(a: Action<I, O>): Action => a as unknown as Action;
export const Ref = z.object({ kind: z.string(), name: z.string(), version: z.number(), file: z.string(), procedural: z.boolean(), label: z.string() });
export const MIN = 60_000;
