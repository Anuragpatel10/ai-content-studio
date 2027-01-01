/**
 * Contract of the universal studio: production modes, autonomy, limits, and the 2D/hybrid ("motion") film.
 * Runs in Node and in the browser: import only zod, contracts and grade here. 3D films keep using `Movie` in contracts.ts.
 */
import { z } from 'zod';
import { Continuity, Cue } from './contracts.ts';
import { MOODS } from './grade.ts';

export const MODES = ['animation-3d', 'explainer', 'advert', 'animation-2d', 'anime-3d', 'realistic'] as const;
export type Mode = (typeof MODES)[number];
/** What a new film can be. `animation-3d` and `realistic` are no longer offered; films that were made with them still open, play and get new versions. */
export const OFFERED = ['explainer', 'advert', 'animation-2d', 'anime-3d'] as const satisfies readonly Mode[];
export const isOffered = (m: unknown): m is (typeof OFFERED)[number] => (OFFERED as readonly unknown[]).includes(m);
/** Which engine draws the frames. Anime films are drawn by Blender and put together by the motion engine. */
export const engineOf = (m: Mode) => (m === 'animation-3d' ? 'three' as const : 'motion' as const);

/** autonomous: no approvals. supervised: brief, script and final video. manual: every gate. */
export const AUTONOMY = ['autonomous', 'supervised', 'manual'] as const;
export type Autonomy = (typeof AUTONOMY)[number];
/** Production stops with a clear reason when a limit is reached. null = no limit. */
export const Limits = z.object({
  usd: z.number().min(0).nullable(), credits: z.number().min(0).nullable(), calls: z.number().int().min(1).nullable(),
  minutes: z.number().min(1).nullable(), repairs: z.number().int().min(0).max(10),
});
export type Limits = z.infer<typeof Limits>;
/** Nothing that costs money may start unless the user raises usd or credits. */
export const DEFAULT_LIMITS: Limits = { usd: 0, credits: 0, calls: 60, minutes: 240, repairs: 2 };

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,40}$/, 'use lower-case letters, digits and dashes');
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const ICONS = ['sun', 'moon', 'cloud', 'rain', 'water', 'leaf', 'tree', 'flower', 'earth', 'fire', 'bolt', 'heart', 'star', 'person', 'book', 'bulb', 'gear', 'clock', 'home', 'phone', 'cart', 'check', 'cross', 'arrow-up', 'question'] as const;
export const EFFECTS = ['rain', 'snow', 'dust', 'sparkle', 'smoke', 'fire', 'fog', 'lightning'] as const;

// --- What a writer (AI or rules) produces: content only, never coordinates --------------------------------------
export const Slide = z.object({
  /** Fields a template does not use stay empty. */
  template: z.enum(['title', 'points', 'diagram', 'chart', 'compare', 'picture', 'clip', 'quote', 'outro']),
  heading: z.string().max(80), text: z.string().max(200),
  /** points, compare (first half left, second half right), diagram nodes, chart bars. */
  items: z.array(z.object({ label: z.string().max(48), icon: z.enum(ICONS), value: z.number().describe('chart only, else 0') })).max(8),
  /** diagram: flow = left to right, cycle = a circle, hub = the first item in the middle. chart: bar, line or donut. */
  form: z.enum(['none', 'flow', 'cycle', 'hub', 'bar', 'line', 'donut']), unit: z.string().max(12),
  /** picture and clip: what to show, in English, for the image or video model. */
  visual: z.string().max(600), effect: z.enum(['none', ...EFFECTS]),
});
export type Slide = z.infer<typeof Slide>;
export const FACT_STATES = ['sourced', 'disputed', 'unproven'] as const;
/** A claim as the writer lists it. */
const Claim = z.object({ claim: z.string(), source: z.string().describe('where it comes from, or "general knowledge, unchecked"') });
/** `check`: what the web search found (`facts.ts`). Without it nothing was looked up. */
export const Fact = Claim.extend({ check: z.object({ state: z.enum(FACT_STATES), note: z.string(), sources: z.array(z.object({ url: z.string(), title: z.string() })) }).optional() });
export type Fact = z.infer<typeof Fact>;
export const MotionScript = z.object({
  title: z.string(), language: z.string(), logline: z.string(),
  palette: z.object({ background: hex, surface: hex, text: hex, accent: hex, second: hex }),
  /** Claims a person should check before publishing. Nothing here was looked up on the web unless it has a `check`. */
  facts: z.array(Fact).max(20),
  scenes: z.array(z.object({ id, title: z.string(), duration: z.number().min(2).max(60), narration: z.string(), slide: Slide })).min(1).max(30),
  /** What the story check left: contradictions between scenes. Missing: it was not checked. */
  continuity: Continuity.optional(),
});
export type MotionScript = z.infer<typeof MotionScript>;
/** What a writer is asked for. It cannot say that something was checked. */
export const MotionDraft = MotionScript.omit({ continuity: true }).extend({ facts: z.array(Claim).max(20) });

// --- What the motion engine draws -----------------------------------------------------------------------------------
/** x, y = centre and w, h = size, in percent of the frame. Times are seconds from the start of the scene. */
const base = {
  id, x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive(), z: z.number().int().default(0),
  at: z.number().min(0).default(0), until: z.number().nullable().default(null),
  enter: z.enum(['none', 'fade', 'rise', 'pop', 'wipe', 'draw', 'type']).default('fade'), exit: z.enum(['none', 'fade', 'sink']).default('none'),
  /** Offsets from the layer's own place; eased between keys. */
  keys: z.array(z.object({ t: z.number(), x: z.number().default(0), y: z.number().default(0), scale: z.number().default(1), rotate: z.number().default(0), opacity: z.number().default(1) })).default([]),
};
const item = z.object({ label: z.string(), icon: z.enum(ICONS).nullable(), value: z.number() });
/** file: a picture in the project folder. frames: a folder of f000000.png … at `fps`; it holds its last frame. */
export const Layer = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('text'), text: z.string(), role: z.enum(['title', 'heading', 'body', 'label']), align: z.enum(['left', 'center', 'right']).default('center'), color: hex.nullable().default(null) }),
  z.object({ ...base, kind: z.literal('icon'), icon: z.enum(ICONS), color: hex.nullable().default(null) }),
  z.object({ ...base, kind: z.literal('panel'), color: hex.nullable().default(null), radius: z.number().default(3) }),
  z.object({ ...base, kind: z.literal('points'), items: z.array(item), stagger: z.number().default(0.6) }),
  z.object({ ...base, kind: z.literal('diagram'), form: z.enum(['flow', 'cycle', 'hub']), items: z.array(item), stagger: z.number().default(0.8) }),
  z.object({ ...base, kind: z.literal('chart'), form: z.enum(['bar', 'line', 'donut']), items: z.array(item), unit: z.string().default('') }),
  z.object({ ...base, kind: z.literal('media'), file: z.string().nullable(), frames: z.object({ dir: z.string(), count: z.number().int(), fps: z.number() }).nullable(), fit: z.enum(['cover', 'contain']).default('cover'), /** Slow push-in for stills. */ zoom: z.number().default(1) }),
  z.object({ ...base, kind: z.literal('effect'), effect: z.enum(EFFECTS), amount: z.number().min(0).max(1).default(0.5) }),
]);
export type Layer = z.infer<typeof Layer>;
export const MotionScene = z.object({
  sceneId: id, title: z.string(), duration: z.number().positive(),
  background: z.object({ from: hex, to: hex, pattern: z.enum(['none', 'dots', 'grid', 'rays']) }),
  layers: z.array(Layer), transition: z.object({ type: z.enum(['cut', 'fade', 'slide']), duration: z.number().min(0).max(2) }),
  /** Anime films only: what is heard in the scene, in seconds from its start, and the sound of the place. */
  sounds: z.array(z.object({ kind: z.enum(['plop', 'hop', 'thud', 'flutter', 'sparkle']), at: z.number().min(0), sec: z.number().positive() })).optional(), ambience: z.enum(['meadow']).optional(),
});
export type MotionScene = z.infer<typeof MotionScene>;
/** Same outer shape as `Movie` (title, fps, size, scenes with sceneId and duration, subtitles), so frames, sound and MP4 code is shared. */
export const MotionFilm = z.object({
  engine: z.literal('motion'), title: z.string(), fps: z.union([z.literal(24), z.literal(30)]), width: z.number().int(), height: z.number().int(),
  palette: MotionScript.shape.palette, scenes: z.array(MotionScene).min(1), subtitles: z.array(Cue),
});
export type MotionFilm = z.infer<typeof MotionFilm>;

// --- Edits: a list of changes on top of a finished film. The film itself is never changed. --------------------------
export const Edit = z.object({
  /** In playing order; a scene that is not listed is left out. Seconds from the start of the rendered scene. */
  clips: z.array(z.object({ sceneId: id, from: z.number().min(0), to: z.number().positive(), gain: z.number().min(0).max(2).default(1), transition: z.object({ type: z.enum(['cut', 'fade']), duration: z.number().min(0).max(2) }) })).min(1).max(60),
  subtitles: z.object({ show: z.boolean(), cues: z.array(Cue).nullable().describe('null = the film\'s own') }),
  music: z.object({ gain: z.number().min(0).max(2) }),
  /** The colour mood of the whole film. Edits from before it existed keep the colours. */
  grade: z.object({ mood: z.enum(MOODS), amount: z.number().min(0).max(1) }).default({ mood: 'none', amount: 1 }),
  shape: z.enum(['16:9', '9:16', '1:1']), note: z.string().max(300).default(''),
});
export type Edit = z.infer<typeof Edit>;
