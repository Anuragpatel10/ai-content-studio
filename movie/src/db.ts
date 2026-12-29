/** MongoDB models of the movie studio. Collections start with `movie_`, because the app already has its own `characters` and `videos`. */
import mongoose from 'mongoose';
import { AGENT_IDS, GATES, LANES, PROJECT_STATUS, STAGES, TASK_STATUS } from './contracts.ts';
import type { AgentId, Gate, Lane, ProjectStatus, Stage, TaskStatus } from './contracts.ts';

const { Schema, Types } = mongoose;
type Id = mongoose.Types.ObjectId;
const make = <T>(name: string, collection: string, schema: mongoose.Schema): mongoose.Model<T> =>
  (mongoose.models[name] ?? mongoose.model(name, schema, collection)) as unknown as mongoose.Model<T>;
const project = { type: Schema.Types.ObjectId, ref: 'MovieProject', required: true };

export interface ProjectDoc {
  _id: Id; slug: string; title: string; prompt: string; language: string; durationSec: number; fps: 24 | 30; height: number; auto: boolean;
  status: ProjectStatus; error: string; cost: { usd: number; credits: number; calls: number }; elapsedMs: number; createdAt: Date; updatedAt: Date;
}
export const Project = make<ProjectDoc>('MovieProject', 'movie_projects', new Schema({
  slug: { type: String, required: true, unique: true }, title: { type: String, required: true, trim: true, maxlength: 100 },
  prompt: { type: String, required: true, trim: true, maxlength: 20000 }, language: { type: String, default: 'Hindi', maxlength: 40 },
  durationSec: { type: Number, default: 20, min: 4, max: 600 }, fps: { type: Number, enum: [24, 30], default: 24 }, height: { type: Number, enum: [144, 360, 720, 1080, 2160], default: 1080 },
  auto: { type: Boolean, default: false }, status: { type: String, enum: PROJECT_STATUS, default: 'draft', index: true }, error: { type: String, default: '' },
  cost: { usd: { type: Number, default: 0 }, credits: { type: Number, default: 0 }, calls: { type: Number, default: 0 } }, elapsedMs: { type: Number, default: 0 },
}, { timestamps: true }));

export interface TaskDoc {
  _id: Id; project: Id; taskId: string; key: string; agentId: AgentId; action: string; title: string; stage: Stage; gate: Gate | null; status: TaskStatus;
  input: Record<string, any>; output: any; error: string; dependencies: string[]; spawnedBy: string | null; superseded: boolean;
  priority: number; attempts: number; maxAttempts: number; notBefore: Date | null; authorized: boolean;
  lane: Lane; runId: string | null; queuedBy: string | null; queuedAt: Date | null; worker: string | null; beatAt: Date | null; progress: number; note: string;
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
  history: [{ _id: false, at: Date, status: String, note: String }],
}, { timestamps: true, minimize: false });
task.index({ project: 1, status: 1 });
task.index({ status: 1, lane: 1, priority: -1, createdAt: 1 });
export const Task = make<TaskDoc>('MovieTask', 'movie_agent_tasks', task);

export interface AgentDoc { _id: string; name: string; responsibilities: string[]; tools: string[]; actions: string[]; done: number; failed: number; totalMs: number }
export const AgentRecord = make<AgentDoc>('MovieAgent', 'movie_agents', new Schema({
  _id: { type: String, enum: AGENT_IDS }, name: String, responsibilities: [String], tools: [String], actions: [String],
  done: { type: Number, default: 0 }, failed: { type: Number, default: 0 }, totalMs: { type: Number, default: 0 },
}, { timestamps: true }));

// --- Versioned results: one collection per kind of asset, all with the same shape. Files stay on disk. ------------------
export const ARTIFACT_KINDS = ['script', 'storyboard', 'character', 'environment', 'image', 'model', 'animation', 'scene', 'shot', 'movie', 'audio', 'subtitles', 'video', 'report'] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];
export interface ArtifactDoc {
  _id: Id; project: Id; kind: ArtifactKind; name: string; version: number; file: string | null; data: any; bytes: number; sha256: string;
  approved: boolean; provider: string; procedural: boolean; label: string; meta: Record<string, any>; taskId: string; createdAt: Date;
}
const artifactSchema = () => new Schema({
  project, kind: { type: String, enum: ARTIFACT_KINDS, required: true }, name: { type: String, required: true }, version: { type: Number, required: true },
  file: { type: String, default: null }, data: { type: Schema.Types.Mixed, default: null }, bytes: Number, sha256: String, approved: { type: Boolean, default: false },
  provider: { type: String, required: true }, procedural: { type: Boolean, default: false }, label: { type: String, required: true }, meta: { type: Schema.Types.Mixed, default: {} }, taskId: { type: String, index: true },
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
  script: Scripts, storyboard: Storyboards, character: Characters, environment: Environments, image: References, model: Assets3D, animation: Animations,
  scene: Scenes, movie: Scenes, shot: Shots, audio: AudioAssets, subtitles: AudioAssets, video: VideoOutputs, report: VideoOutputs,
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

export interface LogDoc { _id: Id; project: Id; at: Date; level: 'info' | 'warn' | 'error'; agentId: string; taskId: string; message: string }
export const Log = make<LogDoc>('MovieLog', 'movie_production_logs', new Schema({ project, at: { type: Date, default: Date.now }, level: { type: String, default: 'info' }, agentId: String, taskId: String, message: String }).index({ project: 1, _id: 1 }));

/** Locks shared by all worker processes, such as the one for the local GPU. */
export interface LockDoc { _id: string; owner: string; until: Date; note: string }
export const Lock = make<LockDoc>('MovieLock', 'movie_locks', new Schema({ _id: String, owner: String, until: Date, note: String }));

const models = () => [Project, Task, AgentRecord, RenderJob, Approval, Log, Lock, ...artifactStores()] as mongoose.Model<any>[];
/** Build the unique indexes before any work starts: versions and task ids depend on them. */
export const prepareDb = () => Promise.all(models().map((m) => m.init()));
export const newId = () => new Types.ObjectId();
