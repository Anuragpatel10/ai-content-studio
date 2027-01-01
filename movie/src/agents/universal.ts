/** Agents of the 2D, explainer, advert and realistic modes, and of the library and the editor. */
import { createHash } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { askedSec, betterAsThings, BriefDraft, briefOf, briefPrompt, checkBrief, ruleBrief, withLength, withLessons } from '../brief.ts';
import { attachModels, follow, looksIn, named, recordsFor, unlink } from '../cast.ts';
import type { Brief } from '../brief.ts';
import { PALETTE, signLayers, soundsOf, stageVersion, timeScene } from '../anime.ts';
import type { AnimeScript, StageShot } from '../anime.ts';
import { CharacterDesign, EnvironmentDesign, sceneFrames } from '../contracts.ts';
import type { Cue } from '../contracts.ts';
import { ARTIFACTS, LibraryItem, Project } from '../db.ts';
import type { LibraryDoc } from '../db.ts';
import { exportEdit } from '../edit.ts';
import { FatalError } from '../errors.ts';
import { ffmpeg, probe } from '../ffmpeg.ts';
import { inspectGlb } from '../glb.ts';
import { checkSlide, layoutSlide, trimSlide } from '../layout.ts';
import type { Media } from '../layout.ts';
import { libraryFile, libraryOf } from '../library.ts';
import { DEFAULT_LIMITS, Edit, isOffered, MODES, OFFERED, MotionFilm, MotionScene, Slide } from '../media.ts';
import type { MotionScript } from '../media.ts';
import { config, MOVIE } from '../config.ts';
import { NAMED, ONLY } from '../providers/choose.ts';
import { think } from '../providers/llm.ts';
import { VIDEO_PROVIDERS, videoProvider } from '../providers/video.ts';
import { chooseMode } from '../router.ts';
import { inside, refOf } from '../storage.ts';
import { action, MIN, Ref } from './base.ts';
import type { Agent, Context } from './base.ts';
import { draw, seedOf } from './design.ts';
import { fitLengths, subtitlesOf } from './staging.ts';
import type { Line } from './staging.ts';
import { origin, thinkOr, versionBrief } from './story.ts';
import { choseTool, used } from '../trace.ts';

const Nothing = z.object({}).passthrough();
const Which = z.object({ id: z.string() }).passthrough();
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const scriptOf = (ctx: Context) => ctx.dep<{ script: MotionScript }>('script').script;
const sceneOf = (ctx: Context, id: string) => { const s = scriptOf(ctx).scenes.find((x) => x.id === id); if (!s) throw new FatalError(`${id} is not in the script`); return s; };

export const mediaRouter: Agent = {
  id: 'media-router', name: 'Media Router', tools: ['Claude or Codex', 'Mode rules'], responsibilities: ['Read the request', 'Write the creative brief: kind of film, audience, look, scenes, characters, voices and music', 'Say why'],
  retry: { attempts: 2, backoffMs: 3000 }, lane: () => 'llm',
  actions: {
    'write-brief': action({
      input: z.object({ mode: z.enum(MODES).nullable().default(null), library: z.array(z.string()).default([]), characters: z.array(z.string()).default([]), feedback: z.string().optional() }).passthrough(), output: z.object({ mode: z.enum(MODES), reason: z.string(), ref: Ref }), timeoutMs: 18 * MIN,
      async run({ mode, library, characters }, ctx) {
        const p = ctx.project; const chosen = await libraryOf({ library });
        const own: Brief | null = (await ARTIFACTS.brief.findOne({ project: p._id, kind: 'brief' }).sort({ version: -1 }).lean())?.data ?? null;
        const lessons = own ? own.lessons ?? [] : p.lessons ?? []; // one that was removed from this film's brief stays out
        const before: Brief | null = ctx.feedback ? own : p.previous ? await briefOf({ _id: p.previous }) : null;
        const records = await recordsFor([...characters, ...(before?.characters.flatMap((c) => (c.record ? [c.record] : [])) ?? []), ...chosen.flatMap((x) => (x.character ? [String(x.character)] : []))]); const keep = { mode, library: chosen.map((x) => String(x._id)), characters: characters.filter((x) => records.has(x)) }; // one that was removed since cannot be kept
        const items = [...chosen, ...(mode === 'animation-3d' ? await LibraryItem.find({ _id: { $nin: chosen.map((x) => x._id) } }).sort({ createdAt: -1 }).limit(30).lean<LibraryDoc[]>() : [])];
        const old = before && unlink(before, records); ctx.progress(0.1, 'Writing the brief');
        const models = mode !== 'animation-3d' ? [] : await LibraryItem.find({ kind: 'character', character: { $in: [...records.keys()] } } as any).lean<LibraryDoc[]>(); // of these characters, however old
        for (const x of models) if (!items.some((k) => String(k._id) === String(x._id))) items.push(x);
        const check = (b: Brief) => [...(isOffered(b.mode) || b.mode === mode || b.mode === before?.mode ? [] : [`the mode ${b.mode} is not offered; use one of: ${OFFERED.join(', ')}`]), ...checkBrief(follow(b, records), { sec: askedSec(p), items, records, keep: ctx.feedback ? undefined : keep })];
        let first = true; const checkAi = (b: Brief) => { const more = first ? betterAsThings(b) : []; first = false; return [...check(b), ...more]; };
        const { value: said, ai } = await thinkOr(ctx, async () => think({ schema: BriefDraft, signal: ctx.signal, check: checkAi, ...briefPrompt(p, { ...keep, records, items, feedback: ctx.feedback, old, lessons, extra: await versionBrief(p) }) }), () => {
          if (lessons.length) ctx.log('The built-in rules cannot use the lessons from your channel. They stay in the brief for the script writer.', 'warn');
          if (ctx.feedback) ctx.log('The built-in rules cannot follow a note. Change the brief yourself, then approve it.', 'warn');
          return old && !check(old).length ? old : ruleBrief(p, mode, chosen, keep.characters.length ? keep.characters.map((x) => records.get(x)!) : [...records.values()].filter((c) => named(c, `${p.title}, ${p.prompt}`)));
        });
        // After a note the reuse stays as it was asked for. Otherwise a character with an up-to-date 3D model uses it.
        const value = withLength(withLessons(ctx.feedback ? follow(said, records) : follow(attachModels(follow(said, records), records, items), records), lessons), p);
        const bad = check(value); if (bad.length) throw new FatalError(bad.join('; '));
        const a = await ctx.save({ kind: 'brief', name: 'brief', folder: 'script', ext: 'json', data: value, ...origin(ai) });
        ctx.log(`Proposed as ${value.mode}${value.seconds ? `, ${value.seconds} seconds` : ''}: ${value.reason}`);
        return { mode: value.mode, reason: value.reason, ref: refOf(a) };
      },
    }),
    /** Films that were started before the brief existed still have this step. */
    'choose-mode': action({
      input: Nothing, output: z.object({ mode: z.enum(MODES), reason: z.string(), by: z.string() }), timeoutMs: 4 * MIN,
      async run(_, ctx) {
        const x = await chooseMode(ctx.project.prompt, ctx.signal); if (x.by === 'ai') await ctx.cost({ calls: 1 });
        await Project.updateOne({ _id: ctx.project._id }, { mode: x.mode, modeReason: x.reason });
        ctx.log(`Made as ${x.mode}: ${x.reason}`);
        return x;
      },
    }),
  },
};

export const motionDesigner: Agent = {
  id: 'motion-designer', name: 'Motion Designer', tools: ['Slide layout', 'Motion engine', 'Claude or Codex'], responsibilities: ['Lay out every scene', 'Animate text, diagrams and charts', 'Reword what does not fit', 'Match the scenes to the voices'],
  retry: { attempts: 3, backoffMs: 3000 }, lane: (a) => (a === 'build-slide' ? 'llm' : 'cpu'),
  actions: {
    'build-slide': action({
      input: Which, output: z.object({ scene: MotionScene, slide: Slide, ref: Ref }), timeoutMs: 8 * MIN,
      async run({ id }, ctx) {
        const script = scriptOf(ctx); const sc = sceneOf(ctx, id); let slide = sc.slide;
        if (ctx.feedback) { // sent back by the quality check or a person
          const { value } = await thinkOr(ctx, () => think({
            schema: Slide, effort: 'low', signal: ctx.signal, check: (x) => checkSlide(x),
            system: `You fix one slide of an explainer film. Keep its meaning, language (${script.language}) and template. Change only what the note asks. Shorter is better.`,
            prompt: `Slide:\n${JSON.stringify(sc.slide)}\n\nNote: ${ctx.feedback}`,
          }), () => trimSlide(sc.slide));
          slide = { ...value, template: sc.slide.template };
        }
        const visual = ['picture', 'clip'].includes(slide.template);
        const scene = MotionScene.parse(layoutSlide({ ...sc, slide }, script.scenes.indexOf(sc), script.palette, visual ? ctx.dep<{ media: Media }>(`art.${id}`).media : null));
        return { scene, slide, ref: refOf(await ctx.save({ kind: 'scene', name: id, folder: 'scenes', ext: 'json', data: scene, provider: 'motion-designer', label: 'Scene laid out by code from the script' })) };
      },
    }),
    'direct-motion': action({
      input: Nothing, output: z.object({ ref: Ref, movie: MotionFilm, placed: z.array(z.any()), frames: z.number(), sec: z.number() }), timeoutMs: 2 * MIN,
      async run(_, ctx) {
        const script = scriptOf(ctx); const { lines } = ctx.dep<{ lines: Line[] }>('voices'); const p = ctx.project;
        const from = script.scenes.map((s) => ctx.dep<{ scene: MotionScene }>(`scene.${s.id}`).scene);
        const { lengths, placed, longer } = fitLengths(from.map((s) => ({ sceneId: s.sceneId, duration: s.duration })), lines);
        if (longer > 0.05) ctx.log(`The voices need more time, so the film is ${longer.toFixed(1)} seconds longer than planned`, 'warn');
        const scenes = from.map((s, i) => { // a shorter scene shows its parts sooner; a longer one keeps its pace
          const k = Math.min(1, lengths[i] / s.duration);
          return { ...s, duration: r3(lengths[i]), layers: s.layers.map((l) => ({ ...l, at: r3(l.at * k), ...('stagger' in l ? { stagger: r3(l.stagger * k) } : {}) })) } as MotionScene;
        });
        const height = p.height; const movie: MotionFilm = { engine: 'motion', title: script.title, fps: p.fps, height, width: Math.round((height * 16) / 9 / 2) * 2, palette: script.palette, scenes, subtitles: subtitlesOf(placed) as Cue[] };
        const sec = scenes.reduce((a, s) => a + s.duration, 0); const frames = Math.round(sec * p.fps);
        const a = await ctx.save({ kind: 'movie', name: 'movie', folder: 'scenes', ext: 'json', data: movie, provider: 'motion-designer', label: 'Timeline of the whole film', meta: { sec, frames } });
        return { ref: refOf(a), movie, placed, frames, sec: r3(sec) };
      },
    }),
    'direct-anime': action({
      input: Nothing, output: z.object({ ref: Ref, movie: MotionFilm, placed: z.array(z.any()), draws: z.array(z.object({ sceneId: z.string(), dir: z.string(), count: z.number(), shots: z.array(z.any()), voice: z.array(z.number()) })), frames: z.number(), sec: z.number() }), timeoutMs: 2 * MIN,
      async run(_, ctx) {
        const { script } = ctx.dep<{ script: AnimeScript }>('script'); const { lines } = ctx.dep<{ lines: Line[] }>('voices'); const p = ctx.project; const height = p.height; const width = Math.round((height * 16) / 9 / 2) * 2;
        const { lengths, placed, longer } = fitLengths(script.scenes.map((s) => ({ sceneId: s.id, duration: s.duration })), lines);
        if (longer > 0.05) ctx.log(`The voices need more time, so the film is ${longer.toFixed(1)} seconds longer than planned`, 'warn');
        const shape = { engine: 'motion' as const, title: script.title, fps: p.fps, height, width, palette: PALETTE, subtitles: subtitlesOf(placed) as Cue[] };
        const counts = sceneFrames({ fps: p.fps, scenes: script.scenes.map((s, i) => ({ sceneId: s.id, duration: r3(lengths[i]) })) } as MotionFilm); const version = stageVersion(path.join(MOVIE, 'workers', 'blender'));
        let start = 0; let first = 0; const draws: { sceneId: string; dir: string; count: number; shots: StageShot[]; voice: number[] }[] = [];
        const scenes = script.scenes.map((s, i): MotionScene => {
          const duration = r3(lengths[i]); const { shots, signs, voice } = timeScene(script, s.id, start, duration, p.fps, placed, first); start += duration; first += shots.length; const count = counts[i].count;
          // The folder is named after everything that decides the pictures: a changed scene gets a new one, and an unchanged one keeps what is drawn.
          const print = createHash('sha256').update(JSON.stringify([version, shots, voice, p.fps, width, height])).digest('hex').slice(0, 10); const dir = `clips/${s.id}.${print}-frames`;
          draws.push({ sceneId: s.id, dir, count, shots, voice });
          return MotionScene.parse({
            sceneId: s.id, title: s.title, duration, background: { from: PALETTE.background, to: PALETTE.surface, pattern: 'none' }, transition: i ? { type: 'slide', duration: 0.5 } : { type: 'fade', duration: 0.4 }, sounds: soundsOf(shots, signs), ambience: 'meadow',
            layers: [{ id: 'picture', kind: 'media', file: null, frames: { dir, count, fps: p.fps }, fit: 'cover', x: 50, y: 50, w: 100, h: 100, z: 0, at: 0, enter: 'none' }, ...signLayers(signs)],
          });
        });
        const movie: MotionFilm = { ...shape, scenes }; const sec = scenes.reduce((a, s) => a + s.duration, 0); const frames = counts.reduce((a, c) => a + c.count, 0);
        const a = await ctx.save({ kind: 'movie', name: 'movie', folder: 'scenes', ext: 'json', data: movie, provider: 'motion-designer', label: 'Timeline of the whole film', meta: { sec, frames } });
        return { ref: refOf(a), movie, placed, draws, frames, sec: r3(sec) };
      },
    }),
  },
};

/** Paid clips wait for each other: each is checked against what the one before left, so together they cannot pass the limit. Holds within one worker process. */
let paying: Promise<unknown> = Promise.resolve();
const oneByOne = <T>(f: () => Promise<T>): Promise<T> => { const next = paying.then(f, f); paying = next.catch(() => {}); return next; };
const MediaOut = z.object({ file: z.string().nullable(), frames: z.object({ dir: z.string(), count: z.number(), fps: z.number() }).nullable() });
export const videoGeneration: Agent = {
  id: 'video-generation', name: 'Video Generation', tools: ['ComfyUI video', 'Cloud video models', 'Still picture with a camera move'], responsibilities: ['Make shots with an AI video model', 'Stay inside the budget', 'Fall back to a labelled still when there is no model'],
  retry: { attempts: 2, backoffMs: 10_000 }, lane: async () => { const p = await videoProvider(DEFAULT_LIMITS).catch(() => null); return p ? (p.usesGpu() ? 'gpu' : 'cpu') : 'llm'; },
  actions: {
    'generate-clip': action({
      input: Which, output: z.object({ media: MediaOut, provider: z.string(), fallback: z.boolean(), ref: Ref }), timeoutMs: 60 * MIN,
      async run({ id }, ctx) {
        // A clip that was already being made before a restart is fetched, whatever is left of the limits: it is paid.
        const open = ctx.paid.now ? VIDEO_PROVIDERS[ctx.paid.now.provider] : null;
        const sc = sceneOf(ctx, id); const p = open ?? await videoProvider(await ctx.budget());
        if (!p) {
          ctx.log(`"${sc.title}": no video model can be used, so this shot is a still picture with a slow camera move. It is not AI video.`, 'warn');
          const { provider, images } = await slidePicture(ctx, id);
          return { media: { file: images[0].ref.file, frames: null }, provider, fallback: true, ref: images[0].ref };
        }
        const out = path.join(ctx.tmp, 'clip.mp4'); const { width, height } = { width: Math.round((ctx.project.height * 16) / 9 / 2) * 2, height: ctx.project.height };
        const look = (await briefOf(ctx.project))?.look; const request = { prompt: `${sc.slide.visual}${look ? ` Look: ${look}.` : ''}${await looksIn(ctx.project, sc.slide.visual)}${ctx.feedback ? ` ${ctx.feedback}` : ''}`, seconds: Math.max(p.capabilities.seconds[0], Math.min(p.capabilities.seconds[1], Math.ceil(sc.duration))), width, height, fps: ctx.project.fps, seed: seedOf(`${id}${ctx.task.history.length}`), to: out };
        const hooks = { signal: ctx.signal, progress: ctx.progress, log: ctx.log, cost: ctx.cost, paid: ctx.paid }; // the provider reports what it really cost
        const made = await (p.local ? (used(p.name), choseTool({ category: 'video', id: p.id, why: config.videoProvider === 'auto' ? ONLY : NAMED }), p.generate(request, hooks)) : oneByOne(async () => { ctx.signal.throwIfAborted(); const now = open ?? await videoProvider(await ctx.budget()); if (!now) throw new Error('The video model is no longer available'); used(now.name); choseTool({ category: 'video', id: now.id, why: NAMED }); return now.generate(request, hooks); }));
        const a = await ctx.save({ kind: 'clip', name: id, folder: 'clips', ext: 'mp4', from: out, provider: p.id, procedural: p.procedural, label: p.label, meta: { ...made.meta, prompt: request.prompt, sec: made.sec, role: 'clip' } });
        const dir = `clips/${id}.v${a.version}-frames`; await fsp.mkdir(inside(ctx.project, dir), { recursive: true });
        await ffmpeg(['-i', inside(ctx.project, a.file!), '-vf', `fps=${ctx.project.fps},scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`, '-start_number', '0', path.join(inside(ctx.project, dir), 'f%06d.png')], { signal: ctx.signal });
        const count = (await fsp.readdir(inside(ctx.project, dir))).filter((f) => f.endsWith('.png')).length; if (!count) throw new Error('The clip has no frames');
        return { media: { file: null, frames: { dir, count, fps: ctx.project.fps } }, provider: p.id, fallback: false, ref: refOf(a) };
      },
    }),
  },
};
const STYLE: Record<string, string> = { explainer: 'Clean modern educational illustration, flat shapes with soft depth', advert: 'Premium product photography look, studio light, one clear hero object', 'animation-2d': 'Warm storybook illustration, rich layered scenery', realistic: 'Cinematic, natural light, realistic proportions' };
/** One wide picture for a scene. */
export async function slidePicture(ctx: Context, id: string) {
  const look = (await briefOf(ctx.project))?.look; const s = scriptOf(ctx); const sc = sceneOf(ctx, id);
  return draw(ctx, { id, folder: 'images', role: 'slide', prompt: `${look ?? STYLE[ctx.project.mode ?? 'explainer'] ?? ''}. ${sc.slide.visual}${await looksIn(ctx.project, sc.slide.visual)}${sc.slide.heading ? ' Keep the upper left calm and simple: text goes there.' : ''} No text or letters in the picture`, negative: 'text, letters, watermark, logo, blurry, deformed', colors: Object.values(s.palette), views: [{ name: 'wide', prompt: 'wide 16:9 picture that fills the frame' }], width: 1600, height: 900 });
}

const item = async (id: string): Promise<LibraryDoc> => { const x = await LibraryItem.findById(id).lean<LibraryDoc>(); if (!x) throw new FatalError('This library item was removed'); return x; };
const Reuse = z.object({ id: z.string(), item: z.string() }).passthrough();
export const assetLibrary: Agent = {
  id: 'asset-library', name: 'Asset Library', tools: ['Library folder', 'GLB checker'], responsibilities: ['Bring kept characters and places into a film', 'Copy files, never share them', 'Check them again'],
  retry: { attempts: 2, backoffMs: 1000 }, lane: () => 'cpu',
  actions: {
    'reuse-design': action({
      input: Reuse, output: z.object({ design: z.union([CharacterDesign, EnvironmentDesign]), ref: Ref }), timeoutMs: MIN,
      async run(x, ctx) {
        const it = await item(x.item); const design = { ...it.design, id: x.id };
        return { design, ref: refOf(await ctx.save({ kind: it.kind, name: x.id, folder: `${it.kind}s`, ext: 'json', data: design, provider: 'library', procedural: it.procedural, label: `From the library: ${it.name} v${it.version}`, ...(it.character ? { meta: { record: String(it.character), print: it.print } } : {}) })) };
      },
    }),
    'reuse-model': action({
      input: Reuse, output: z.object({ ref: Ref, clips: z.array(z.object({ name: z.string(), sec: z.number() })), triangles: z.number(), height: z.number(), preview: Ref.nullable() }), timeoutMs: 3 * MIN,
      async run(x, ctx) {
        const it = await item(x.item); const copy = path.join(ctx.tmp, 'model.glb'); await fsp.copyFile(libraryFile(it, it.model), copy);
        const r = await inspectGlb(copy); if (!r.ok) throw new FatalError(`The library model of ${it.name} is damaged: ${r.errors.join('; ')}`);
        const hero = it.kind === 'character';
        const a = await ctx.save({ kind: hero ? 'animation' : 'model', name: hero ? x.id : `${x.id}-optimized`, folder: hero ? 'animations' : 'models/optimized', ext: 'glb', from: copy, provider: 'library', procedural: it.procedural, label: `${it.label}; from the library, v${it.version}`, meta: { ...it.meta, role: hero ? 'character' : 'set', library: String(it._id) } });
        return { ref: refOf(a), clips: r.clips, triangles: r.triangles, height: r.size[1], preview: null };
      },
    }),
  },
};

export const filmEditor: Agent = {
  id: 'film-editor', name: 'Film Editor', tools: ['Edit list', 'ffmpeg'], responsibilities: ['Cut, reorder and trim scenes', 'Fade and change levels', 'Change subtitles and the shape', 'Leave the original film as it is'],
  retry: { attempts: 2, backoffMs: 3000 }, lane: () => 'render',
  actions: {
    'export-edit': action({
      input: z.object({ edit: Edit, version: z.number() }).passthrough(), output: z.object({ video: Ref, sec: z.number(), version: z.number() }), timeoutMs: 60 * MIN,
      async run({ edit, version }, ctx) {
        const film = ctx.dep('timeline').movie; const out = path.join(ctx.tmp, 'edit.mp4'); const sound = ctx.dep('sound');
        const { notes } = await exportEdit({ film, edit, framesDir: path.join(ctx.dir, 'renders', 'frames'), audio: inside(ctx.project, sound.ref.file), projectDir: ctx.dir, out, signal: ctx.signal, onProgress: (p: number) => ctx.progress(p, 'Exporting'), ...(sound.stems ? { stems: { rest: inside(ctx.project, sound.stems.rest.file), music: inside(ctx.project, sound.stems.music.file) } } : {}) });
        const info = await probe(out, { signal: ctx.signal });
        const v = await ctx.save({ kind: 'video', name: `${ctx.project.slug}-edit`, folder: 'output', ext: 'mp4', from: out, provider: 'film-editor', label: `Edit ${version} of the finished film`, meta: { role: 'edit', edit: version, notes, sec: info.duration, width: info.video?.width, height: info.video?.height } });
        for (const n of notes) ctx.log(n, 'warn');
        return { video: refOf(v), sec: info.duration, version };
      },
    }),
  },
};
