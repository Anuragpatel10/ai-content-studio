/** MongoDB models of the movie studio. Collections start with `movie_`, because the app already has its own `characters` and `videos`. */
import mongoose from 'mongoose';
import type { Lesson } from './brief.ts';
import { AGENT_IDS, GATES, LANES, PROJECT_STATUS, STAGES, TASK_STATUS } from './contracts.ts';
import type { ToolNote } from './trace.ts';
import type { AgentId, Gate, Lane, ProjectStatus, Stage, TaskStatus } from './contracts.ts';
import { AUTONOMY, MODES } from './media.ts';
import type { Autonomy, Limits, Mode } from './media.ts';

const { Schema, Types } = mongoose;
type Id = mongoose.Types.ObjectId;
const make = <T>(name: string, collection: string, schema: mongoose.Schema): mongoose.Model<T> =>
  (mongoose.models[name] ?? mongoose.model(name, schema, collection)) as unknown as mongoose.Model<T>;
const project = { type: Schema.Types.ObjectId, ref: 'MovieProject', required: true };

export interface ProjectDoc {
  _id: Id; slug: string; title: string; prompt: string; language: string; durationSec: number; fps: 24 | 30; height: number; auto: boolean;
  /** The brief decides the length from the story. Until the plan is made, `durationSec` is only a guess. */ autoLength?: boolean;
  /** null: the media router still has to choose. Films from before the modes existed are 3D. */
  mode: Mode | null; modeReason: string; autonomy?: Autonomy | null; limits?: Limits | null; repairsUsed: number; library: string[]; /** Records under Characters that the creator chose. */ characters?: string[]; voice?: 'studio' | 'ai-voice' | null;
  /** Version of the production steps it began with (steps.ts). Null: not started, or from before the numbers. */ steps?: number | null;
  /** Versions: the first film, the one this was made from, its number, and what should be different. */
  /** What did well on the creator's channel, as chosen for this film. */ lessons?: Lesson[];
  versionOf?: Id | null; previous?: Id | null; version?: number; change?: string;
  /** Photographed surfaces in the sets: decided when the film is made, and the same for all its scenes. Null: from before there were any. */ surfaces?: boolean | null;
  status: ProjectStatus; error: string; cost: { usd: number; credits: number; calls: number }; elapsedMs: number; createdAt: Date; updatedAt: Date;
}
export const Project = make<ProjectDoc>('MovieProject', 'movie_projects', new Schema({
  slug: { type: String, required: true, unique: true }, title: { type: String, required: true, trim: true, maxlength: 100 },
  prompt: { type: String, required: true, trim: true, maxlength: 20000 }, language: { type: String, default: 'Hindi', maxlength: 40 },
  durationSec: { type: Number, default: 20, min: 4, max: 600 }, autoLength: { type: Boolean, default: false }, fps: { type: Number, enum: [24, 30], default: 24 }, height: { type: Number, enum: [144, 360, 720, 1080, 2160], default: 1080 },
  mode: { type: String, enum: [...MODES, null], default: 'animation-3d' }, modeReason: { type: String, default: '' }, autonomy: { type: String, enum: [...AUTONOMY, null], default: null },
  limits: { type: new Schema({ usd: Number, credits: Number, calls: Number, minutes: Number, repairs: { type: Number, default: 2 } }, { _id: false }), default: null }, repairsUsed: { type: Number, default: 0 }, library: { type: [String], default: [] }, characters: { type: [String], default: [] },
  /** Who speaks. Null: the provider from the settings file, as in films from before this choice. */
  voice: { type: String, enum: ['studio', 'ai-voice', null], default: null },
  steps: { type: Number, default: null }, surfaces: { type: Boolean, default: null },
  lessons: { type: [new Schema({ key: String, text: String, sure: { type: String, enum: ['clear', 'hint'] } }, { _id: false })], default: [] },
  versionOf: { type: Schema.Types.ObjectId, default: null, index: true }, previous: { type: Schema.Types.ObjectId, default: null }, version: { type: Number, default: 1 }, change: { type: String, default: '', maxlength: 1000 },
  auto: { type: Boolean, default: false }, status: { type: String, enum: PROJECT_STATUS, default: 'draft', index: true }, error: { type: String, default: '' },
  cost: { usd: { type: Number, default: 0 }, credits: { type: Number, default: 0 }, calls: { type: Number, default: 0 } }, elapsedMs: { type: Number, default: 0 },
}, { timestamps: true }));

/** Written down before a paid job is sent, so that after a crash it is followed and not paid for again. `sending`: whether it arrived is not known. */
export interface PaidJob { token: string; provider: string; state: 'sending' | 'started'; id: string; price: { usd?: number; credits?: number }; /** The price is in the film's costs already. */ counted: boolean }
export interface TaskDoc {
  _id: Id; project: Id; taskId: string; key: string; agentId: AgentId; action: string; title: string; stage: Stage; gate: Gate | null; status: TaskStatus;
  input: Record<string, any>; output: any; error: string; dependencies: string[]; spawnedBy: string | null; superseded: boolean;
  priority: number; attempts: number; maxAttempts: number; notBefore: Date | null; authorized: boolean;
  lane: Lane; runId: string | null; queuedBy: string | null; queuedAt: Date | null; worker: string | null; beatAt: Date | null; progress: number; note: string;
  /** Runs that ended well. What another run saved is a leftover of a crash or a failure. */ finishedRuns?: string[]; /** A job at a paid service that this task has started. */ paid?: PaidJob | null; /** The tasks it adds are in the film; only finishing it is left. */ planned?: { runId: string; output: any } | null;
  startedAt: Date | null; finishedAt: Date | null; elapsedMs: number; history: { at: Date; status: string; note?: string }[]; createdAt: Date;
}
const task = new Schema({
  project, taskId: { type: String, required: true, unique: true }, key: { type: String, required: true }, agentId: { type: String, enum: AGENT_IDS, required: true },
  action: { type: String, required: true }, title: String, stage: { type: String, enum: STAGES }, gate: { type: String, enum: [...GATES, null], default: null },
  status: { type: String, enum: TASK_STATUS, default: 'pending' }, input: { type: Schema.Types.Mixed, default: {} }, output: { type: Schema.Types.Mixed, default: null },
  error: { type: String, default: '' }, dependencies: { type: [String], default: [] }, spawnedBy: { type: String, default: null }, superseded: { type: Boolean, default: false },
  priority: { type: Number, default: 5, min: 0, max: 9 }, attempts: { type: Number, default: 0 }, maxAttempts: { type: Number, default: 3 }, notBefore: { type: Date, default: null },
  /** A person allowed this run to replace approved work. */
  authorized: { type: Boolean, default: false },
  lane: { type: String, enum: LANES, default: 'cpu' }, runId: { type: String, default: null }, queuedBy: { type: String, default: null }, queuedAt: { type: Date, default: null }, worker: { type: String, default: null }, beatAt: { type: Date, default: null },
  progress: { type: Number, default: 0 }, note: { type: String, default: '' }, startedAt: Date, finishedAt: Date, elapsedMs: { type: Number, default: 0 },
  finishedRuns: { type: [String], default: [] }, paid: { type: Schema.Types.Mixed, default: null }, planned: { type: Schema.Types.Mixed, default: null },
  history: [{ _id: false, at: Date, status: String, note: String }],
}, { timestamps: true, minimize: false });
task.index({ project: 1, status: 1 });
task.index({ status: 1, lane: 1, priority: -1, createdAt: 1 });
export const Task = make<TaskDoc>('MovieTask', 'movie_agent_tasks', task);

/** One run of a task: how long it waited and worked, what it used and how it ended. For people to read; nothing in a production depends on it. */
export const RUN_STATUS = ['running', 'done', 'failed', 'interrupted', 'cancelled'] as const;
export interface RunDoc {
  _id: Id; project: Id; taskId: string; runId: string; agentId: AgentId; action: string; lane: Lane; worker: string; attempt: number; status: (typeof RUN_STATUS)[number]; error: string;
  /** From the moment it could start. */ waitMs: number; startedAt: Date; finishedAt: Date | null; ms: number; providers: string[]; /** Null: the task had no choice of tools, or it ran before this was kept. */ tool: ToolNote | null; /** Part of `ms`. */ gpuWaitMs: number;
  /** Null: this run did not use the graphics card through the lock, or it could not be measured. */ vram: { peakGb: number; totalGb: number } | null; cost: { usd: number; credits: number; calls: number };
}
export const TaskRun = make<RunDoc>('MovieTaskRun', 'movie_task_runs', new Schema({
  project, taskId: { type: String, required: true }, runId: { type: String, required: true, index: true }, agentId: String, action: String, lane: String, worker: String, attempt: Number, status: { type: String, enum: RUN_STATUS, default: 'running' }, error: { type: String, default: '' },
  waitMs: { type: Number, default: 0 }, startedAt: Date, finishedAt: { type: Date, default: null }, ms: { type: Number, default: 0 }, providers: { type: [String], default: [] }, tool: { type: new Schema({ category: String, id: String, why: String }, { _id: false }), default: null }, gpuWaitMs: { type: Number, default: 0 },
  vram: { type: new Schema({ peakGb: Number, totalGb: Number }, { _id: false }), default: null }, cost: { usd: { type: Number, default: 0 }, credits: { type: Number, default: 0 }, calls: { type: Number, default: 0 } },
}).index({ taskId: 1, startedAt: -1 }).index({ 'tool.category': 1, 'tool.id': 1, startedAt: -1 }));

export interface AgentDoc { _id: string; name: string; responsibilities: string[]; tools: string[]; actions: string[]; done: number; failed: number; totalMs: number }
export const AgentRecord = make<AgentDoc>('MovieAgent', 'movie_agents', new Schema({
  _id: { type: String, enum: AGENT_IDS }, name: String, responsibilities: [String], tools: [String], actions: [String],
  done: { type: Number, default: 0 }, failed: { type: Number, default: 0 }, totalMs: { type: Number, default: 0 },
}, { timestamps: true }));

// --- Versioned results: one collection per kind of asset, all with the same shape. Files stay on disk. ------------------
export const ARTIFACT_KINDS = ['brief', 'script', 'storyboard', 'character', 'environment', 'image', 'model', 'animation', 'scene', 'shot', 'movie', 'audio', 'subtitles', 'video', 'report', 'edit', 'clip'] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];
export interface ArtifactDoc {
  _id: Id; project: Id; kind: ArtifactKind; name: string; version: number; file: string | null; data: any; bytes: number; sha256: string;
  approved: boolean; provider: string; procedural: boolean; label: string; meta: Record<string, any>; taskId: string; /** The run of the task that saved it. */ runId?: string | null; createdAt: Date;
}
const artifactSchema = () => new Schema({
  project, kind: { type: String, enum: ARTIFACT_KINDS, required: true }, name: { type: String, required: true }, version: { type: Number, required: true },
  file: { type: String, default: null }, data: { type: Schema.Types.Mixed, default: null }, bytes: Number, sha256: String, approved: { type: Boolean, default: false },
  provider: { type: String, required: true }, procedural: { type: Boolean, default: false }, label: { type: String, required: true }, meta: { type: Schema.Types.Mixed, default: {} }, taskId: { type: String, index: true }, runId: { type: String, default: null },
}, { timestamps: true, minimize: false }).index({ project: 1, kind: 1, name: 1, version: -1 }, { unique: true });
const store = (name: string, collection: string) => make<ArtifactDoc>(name, collection, artifactSchema());
const Scripts = store('MovieScript', 'movie_scripts');
const Storyboards = store('MovieStoryboard', 'movie_storyboards');
const Characters = store('MovieCharacter', 'movie_characters');
const References = store('MovieCharacterReference', 'movie_character_references');
const Environments = store('MovieEnvironment', 'movie_environments');
const Assets3D = store('MovieAsset3D', 'movie_assets3d');
const Animations = store('MovieAnimation', 'movie_animations');
const Scenes = store('MovieScene', 'movie_scenes');
const Shots = store('MovieShot', 'movie_shots');
const AudioAssets = store('MovieAudioAsset', 'movie_audio_assets');
const VideoOutputs = store('MovieVideoOutput', 'movie_video_outputs');
export const ARTIFACTS: Record<ArtifactKind, mongoose.Model<ArtifactDoc>> = {
  brief: Scripts, script: Scripts, storyboard: Storyboards, character: Characters, environment: Environments, image: References, model: Assets3D, animation: Animations, clip: Animations,
  scene: Scenes, movie: Scenes, edit: Scenes, shot: Shots, audio: AudioAssets, subtitles: AudioAssets, video: VideoOutputs, report: VideoOutputs,
};
export const artifactStores = () => [...new Set(Object.values(ARTIFACTS))];

export interface RenderDoc { _id: Id; project: Id; sceneId: string; taskId: string; first: number; done: number; total: number; status: string; updatedAt: Date }
export const RenderJob = make<RenderDoc>('MovieRenderJob', 'movie_render_jobs', new Schema({
  project, sceneId: String, taskId: String, first: Number, done: { type: Number, default: 0 }, total: Number, status: { type: String, enum: ['running', 'done', 'failed', 'cancelled'], default: 'running' },
}, { timestamps: true }).index({ project: 1, sceneId: 1 }, { unique: true }));

export interface ApprovalDoc { _id: Id; project: Id; taskId: string; /** The run of the task this is about. An approval of an older run counts for nothing. */ runId: string; gate: Gate; status: 'pending' | 'approved' | 'rejected'; note: string; by: 'person' | 'automatic' | null; at: Date | null; artifacts: string[]; createdAt: Date }
export const Approval = make<ApprovalDoc>('MovieApproval', 'movie_approvals', new Schema({
  project, taskId: String, runId: String, gate: { type: String, enum: GATES }, status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' }, note: { type: String, default: '', maxlength: 2000 },
  by: { type: String, enum: ['person', 'automatic', null], default: null }, at: { type: Date, default: null }, artifacts: [String],
}, { timestamps: true }).index({ project: 1, createdAt: 1 }).index({ taskId: 1, runId: 1 }, { unique: true, partialFilterExpression: { runId: { $type: 'string' } } }));

export interface LogDoc { _id: Id; project: Id; at: Date; level: 'info' | 'warn' | 'error'; agentId: string; taskId: string; /** What happened, for programs: production.started, task.failed, repair.started, … Empty for plain notes. */ event: string; message: string }
export const Log = make<LogDoc>('MovieLog', 'movie_production_logs', new Schema({ project, at: { type: Date, default: Date.now }, level: { type: String, default: 'info' }, agentId: String, taskId: String, event: { type: String, default: '' }, message: String }).index({ project: 1, _id: 1 }));

/** One problem the quality check found and what was done about it. */
export interface RepairDoc { _id: Id; project: Id; at: Date; check: string; problem: string; note: string; taskId: string; title: string; round: number; result: 'working' | 'fixed' | 'not-fixed' | 'gave-up' }
export const Repair = make<RepairDoc>('MovieRepair', 'movie_repairs', new Schema({
  project, at: { type: Date, default: Date.now }, check: String, problem: String, note: String, taskId: String, title: String, round: Number, result: { type: String, enum: ['working', 'fixed', 'not-fixed', 'gave-up'], default: 'working' },
}).index({ project: 1, at: 1 }));

/**
 * What the studio remembers. `project` memories never leave their film. `library` memories hold only numbers about tools
 * (time, failures), never text or files of a film.
 */
export interface MemoryDoc { _id: Id; scope: 'project' | 'library'; project: Id | null; kind: string; key: string; value: any; uses: number; createdAt: Date; updatedAt: Date }
export const Memory = make<MemoryDoc>('MovieMemory', 'movie_memory', new Schema({
  scope: { type: String, enum: ['project', 'library'], required: true }, project: { type: Schema.Types.ObjectId, ref: 'MovieProject', default: null }, kind: { type: String, required: true }, key: { type: String, required: true }, value: Schema.Types.Mixed, uses: { type: Number, default: 0 },
}, { timestamps: true }).index({ scope: 1, project: 1, kind: 1, key: 1 }, { unique: true }));

/** Characters and places the user chose to keep for other films. Files are copies in the library folder. */
export interface LibraryDoc { _id: Id; kind: 'character' | 'environment'; key: string; name: string; version: number; dir: string; model: string; preview: string | null; design: any; meta: Record<string, any>; label: string; procedural: boolean; source: { project: Id; title: string }; /** The record under Characters this is a model of, and what its looks were then. */ character?: Id | null; print?: string; createdAt: Date }
export const LibraryItem = make<LibraryDoc>('MovieLibraryItem', 'movie_library', new Schema({
  kind: { type: String, enum: ['character', 'environment'], required: true }, key: { type: String, required: true }, name: String, version: { type: Number, required: true }, dir: String, model: String, preview: { type: String, default: null },
  design: Schema.Types.Mixed, meta: { type: Schema.Types.Mixed, default: {} }, label: String, procedural: Boolean, source: { project: Schema.Types.ObjectId, title: String }, character: { type: Schema.Types.ObjectId, default: null }, print: { type: String, default: '' },
}, { timestamps: true }).index({ kind: 1, key: 1, version: 1 }, { unique: true }));

/** Locks shared by all worker processes, such as the one for the local GPU. */
/** `guest`: a server on this computer that was given work on the card. It can go on after the job that asked for it was stopped, or after a crash. */
export interface Guest { provider: string; job: string; since: Date }
export interface LockDoc { _id: string; owner: string; until: Date; note: string; guest?: Guest | null }
export const Lock = make<LockDoc>('MovieLock', 'movie_locks', new Schema({ _id: String, owner: String, until: Date, note: String, guest: { type: Schema.Types.Mixed, default: null } }));

const models = () => [Project, Task, TaskRun, AgentRecord, RenderJob, Approval, Log, Lock, Repair, Memory, LibraryItem, ...artifactStores()] as mongoose.Model<any>[];
/** Build the unique indexes before any work starts: versions and task ids depend on them. */
export const prepareDb = () => Promise.all(models().map((m) => m.init()));
export const newId = () => new Types.ObjectId();
