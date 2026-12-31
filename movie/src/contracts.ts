/**
 * Shared contracts of the movie studio. Agents, the queue, the scene engine, the renderer and the dashboard all use these.
 * This file runs in Node and in the browser: import only zod here.
 */
import { z } from 'zod';
import { SHAPES } from '../../server/src/engines/speech/sounds.js';

// --- Tasks ------------------------------------------------------------------------------------------------------
export const TASK_STATUS = ['pending', 'queued', 'running', 'waiting_for_approval', 'completed', 'failed', 'cancelled'] as const;
export type TaskStatus = (typeof TASK_STATUS)[number];
export const PROJECT_STATUS = ['draft', 'running', 'paused', 'waiting_for_approval', 'completed', 'failed', 'cancelled'] as const;
export type ProjectStatus = (typeof PROJECT_STATUS)[number];

/** Pipeline stages, in the order the dashboard shows them. */
export const STAGES = ['script', 'storyboard', 'characters', 'images', 'models', 'animation', 'scene', 'rendering', 'qa', 'final'] as const;
export type Stage = (typeof STAGES)[number];

/** Checkpoints a person signs off, unless the project runs in automatic mode. */
export const GATES = ['creative-brief', 'script', 'character-design', 'environment-design', 'character-3d', 'animation-preview', 'final-video'] as const;
export type Gate = (typeof GATES)[number];

/** Work lanes. Each has its own concurrency, so heavy work never piles up on one machine. */
export const LANES = ['llm', 'cpu', 'gpu', 'blender', 'render'] as const;
export type Lane = (typeof LANES)[number];

export const AGENT_IDS = [
  'director', 'script-writer', 'storyboard', 'character-designer', 'environment-designer', 'image-generation', 'image-to-3d', 'technical-artist',
  'rigging', 'animation', 'scene-builder', 'cinematographer', 'animation-director', 'audio', 'rendering', 'quality-assurance',
  'media-router', 'motion-designer', 'video-generation', 'asset-library', 'film-editor',
] as const;
export type AgentId = (typeof AGENT_IDS)[number];

/** The message that travels through the queue. Results live in MongoDB and in versioned artifacts. */
export const TaskMessage = z.object({
  taskId: z.string(), projectId: z.string(), agentId: z.enum(AGENT_IDS), action: z.string(),
  input: z.record(z.string(), z.unknown()), dependencies: z.array(z.string()), status: z.enum(TASK_STATUS),
  output: z.unknown().nullable(), error: z.string().nullable(),
});
export type TaskMessage = z.infer<typeof TaskMessage>;

// --- Story ------------------------------------------------------------------------------------------------------
const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,40}$/, 'use lower-case letters, digits and dashes');
export const Vec3 = z.tuple([z.number(), z.number(), z.number()]);
export type Vec3 = z.infer<typeof Vec3>;
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const SPECIES = ['rabbit', 'bear', 'cat', 'fox', 'dog', 'mouse', 'lion', 'elephant', 'monkey', 'bird', 'tiger', 'cow', 'tortoise', 'crocodile', 'child', 'adult'] as const;
export const CLIPS = ['idle', 'walk', 'run', 'jump', 'talk', 'look', 'sit', 'dance', 'wave', 'point', 'clap', 'cheer', 'laugh', 'sad', 'surprised', 'sleep', 'nod'] as const;
export type Clip = (typeof CLIPS)[number];
export const PLACES = ['forest', 'river', 'village', 'house', 'mountains', 'interior', 'meadow', 'school', 'market'] as const;
export const PROP_KINDS = ['butterfly', 'bird', 'flower', 'lantern', 'treasure', 'tree', 'rock', 'mushroom', 'ball', 'star', 'finish-line'] as const;

export const Continuity = z.object({ checked: z.boolean(), corrected: z.number(), left: z.array(z.object({ scenes: z.array(z.string()), problem: z.string() })) });
export type Continuity = z.infer<typeof Continuity>;
export const Script = z.object({
  title: z.string(), language: z.string(), logline: z.string(),
  cast: z.array(z.object({ id, name: z.string(), species: z.enum(SPECIES), role: z.string(), look: z.string() })).min(1).max(6),
  places: z.array(z.object({ id, name: z.string(), kind: z.enum(PLACES), look: z.string() })).min(1).max(6),
  props: z.array(z.object({ id, name: z.string(), kind: z.enum(PROP_KINDS), look: z.string() })).max(8),
  scenes: z.array(z.object({
    id, title: z.string(), place: id, duration: z.number().min(2).max(120), action: z.string(),
    cast: z.array(id), props: z.array(id),
    lines: z.array(z.object({ speaker: z.string().describe('"narrator" or a cast id'), text: z.string() })),
  })).min(1).max(40),
  /** What the story check left: contradictions between scenes. Missing: it was not checked. */
  continuity: Continuity.optional(),
});
/** What a writer is asked for. */
export const ScriptDraft = Script.omit({ continuity: true });
export type Script = z.infer<typeof Script>;

export const CharacterDesign = z.object({
  id, name: z.string(), species: z.enum(SPECIES), description: z.string(), clothing: z.string(), materials: z.string(),
  /** Total height in metres, and how big the head is compared with the body (1 = natural for the species). */
  height: z.number().min(0.2).max(3), headScale: z.number().min(0.6).max(1.8),
  colors: z.object({ body: hex, belly: hex, accent: hex, clothes: hex, eyes: hex }),
  prompt: z.string(), negativePrompt: z.string(),
});
export type CharacterDesign = z.infer<typeof CharacterDesign>;

export const LIGHTS = ['day', 'golden-hour', 'sunset', 'night', 'magic', 'interior'] as const;
export const EnvironmentDesign = z.object({
  id, name: z.string(), kind: z.enum(PLACES), description: z.string(), atmosphere: z.string(), lighting: z.enum(LIGHTS),
  colors: z.object({ ground: hex, foliage: hex, accent: hex, water: hex }),
  /** 0 = open, 1 = dense. */
  density: z.number().min(0).max(1), prompt: z.string(), negativePrompt: z.string(),
});
export type EnvironmentDesign = z.infer<typeof EnvironmentDesign>;

// --- Shots and scenes -------------------------------------------------------------------------------------------
export const SHOT_TYPES = ['wide', 'medium', 'close-up', 'extreme-close-up', 'over-the-shoulder', 'tracking', 'two-shot', 'low-angle', 'high-angle'] as const;
export const MOVES = ['static', 'dolly-in', 'dolly-out', 'pan', 'tilt', 'orbit', 'crane', 'tracking', 'zoom-in', 'zoom-out'] as const;
export const TRANSITIONS = ['cut', 'fade', 'dissolve'] as const;

/**
 * World: metres, Y up. Every scene is staged around the origin; the flat play area is x -6…6, z -4…4 (the river, when there is
 * one, runs along x at z ≈ -5.5). A character with rotationY 0 faces +Z, toward the default camera side.
 * Times in a shot are seconds from the start of its scene.
 */
export const ActorCue = z.object({
  id, from: Vec3, to: Vec3, animation: z.enum(CLIPS),
  /** Degrees. Omit to face the way it moves, or `lookAt` if set. */
  rotationY: z.number().optional(), lookAt: id.optional(),
  /** For whoever slept in the shot before: the share of this shot in which they still sleep. Then they open their eyes and `animation` begins. */
  wakesAt: z.number().min(0).max(0.9).optional(),
});
export type ActorCue = z.infer<typeof ActorCue>;
export const PROP_MOTION = ['none', 'flutter', 'bob', 'spin'] as const;
export const PropCue = z.object({
  id, from: Vec3, to: Vec3, motion: z.enum(PROP_MOTION),
  heldBy: id.optional().describe('Id of the character who holds this thing in the hands during the shot. It then goes where they go'),
  /** People walk through it, as through the poles of a finish line. The studio sets this. */
  open: z.boolean().optional().describe('Leave this out'),
});
export type PropCue = z.infer<typeof PropCue>;
export const Camera = z.object({
  position: Vec3, target: Vec3, toPosition: Vec3, toTarget: Vec3,
  /** Millimetres on a 36 mm wide sensor. */
  focalLength: z.number().min(12).max(200), toFocalLength: z.number().min(12).max(200).optional(),
  /** Actor or prop id. Camera and target are then offsets from it (tracking and over-the-shoulder shots). */
  follow: id.optional(),
});
export type Camera = z.infer<typeof Camera>;
export const Shot = z.object({
  shotId: id, start: z.number().min(0), end: z.number(), type: z.enum(SHOT_TYPES), movement: z.enum(MOVES), purpose: z.string(),
  actors: z.array(ActorCue), props: z.array(PropCue), camera: Camera, lighting: z.enum(LIGHTS).optional(),
  /** Numbers of the lines of the scene (the first is 0) that are spoken in this shot, because it shows what they say. */
  says: z.array(z.number().int().min(0)).max(20).optional(),
  /** How this shot begins. The first shot of a scene can fade or dissolve from the previous scene. */
  transition: z.object({ type: z.enum(TRANSITIONS), duration: z.number().min(0).max(3) }),
});
export type Shot = z.infer<typeof Shot>;

/** A line that a character speaks. `at` is seconds from the start of its scene; `mouth` says which shape begins when, in seconds from `at`. */
export const Speech = z.object({ id, at: z.number().min(0), sec: z.number().positive(), mouth: z.array(z.tuple([z.number(), z.enum(SHAPES as [string, ...string[]])])) });
export type Speech = z.infer<typeof Speech>;

/** Model paths are relative to the project folder, for example "models/optimized/rabbit.v1.glb". */
export const SceneConfig = z.object({
  sceneId: id, title: z.string(), duration: z.number().positive(),
  environment: z.object({
    id, model: z.string(), kind: z.enum(PLACES), colors: EnvironmentDesign.shape.colors,
    /** Photographed surfaces by the name of a material of the set. Missing: smooth, as in films from before there were any. */
    surfaces: z.record(z.string(), z.object({ color: z.string(), normal: z.string(), /** Metres until it repeats. */ size: z.number().positive(), strength: z.number().min(0).max(1) })).optional(),
  }),
  characters: z.array(z.object({ id, model: z.string(), scale: z.number().positive() })),
  props: z.array(z.object({ id, model: z.string(), scale: z.number().positive() })),
  lighting: z.object({ type: z.enum(LIGHTS), shadows: z.boolean() }),
  shots: z.array(Shot).min(1),
  /** Missing in films made before mouths could move. */
  speech: z.array(Speech).optional(),
}).superRefine((s, ctx) => {
  let at = 0;
  const known = new Set([...s.characters, ...s.props].map((x) => x.id));
  for (const [i, shot] of s.shots.entries()) {
    if (Math.abs(shot.start - at) > 1e-3) ctx.addIssue({ code: 'custom', path: ['shots', i, 'start'], message: `starts at ${shot.start}, but the shot before it ends at ${at}` });
    if (shot.end <= shot.start) ctx.addIssue({ code: 'custom', path: ['shots', i, 'end'], message: 'must be after start' });
    for (const c of [...shot.actors, ...shot.props]) if (!known.has(c.id)) ctx.addIssue({ code: 'custom', path: ['shots', i], message: `"${c.id}" is not in this scene` });
    if (shot.camera.follow && !known.has(shot.camera.follow)) ctx.addIssue({ code: 'custom', path: ['shots', i, 'camera', 'follow'], message: `"${shot.camera.follow}" is not in this scene` });
    at = shot.end;
  }
  if (Math.abs(at - s.duration) > 1e-3) ctx.addIssue({ code: 'custom', path: ['duration'], message: `is ${s.duration}, but the shots end at ${at}` });
});
export type SceneConfig = z.infer<typeof SceneConfig>;

export const Cue = z.object({ start: z.number(), end: z.number(), text: z.string() });
export type Cue = z.infer<typeof Cue>;
/** Everything the engine needs to draw any moment of the film. Scenes play one after another. */
export const Movie = z.object({
  title: z.string(), fps: z.union([z.literal(24), z.literal(30)]), width: z.number().int(), height: z.number().int(),
  scenes: z.array(SceneConfig).min(1), subtitles: z.array(Cue),
});
export type Movie = z.infer<typeof Movie>;
/** Any film: scenes one after another, whichever engine draws them. */
type Timed = { scenes: { sceneId: string; duration: number }[] };
export const movieDuration = (m: Timed) => m.scenes.reduce((a, s) => a + s.duration, 0);
/** Whole frames per scene, rounded on the running total so nothing drifts. */
export const sceneFrames = (m: Timed & { fps: number }) => {
  let t = 0;
  return m.scenes.map((s) => { const first = Math.round(t * m.fps); t += s.duration; return { sceneId: s.sceneId, first, count: Math.round(t * m.fps) - first }; });
};
export const frameCount = (m: Timed & { fps: number }) => Math.round(movieDuration(m) * m.fps);
