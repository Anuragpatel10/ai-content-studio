import fsp from 'node:fs/promises';
import { z } from 'zod';
import { blender } from '../blender.ts';
import { closest } from '../clips.ts';
import { faceAt, onScreen, planCamera } from '../cinematography.ts';
import type { Board } from '../cinematography.ts';
import { frameCount, Movie, SceneConfig, Shot } from '../contracts.ts';
import type { Clip, Cue, EnvironmentDesign, Script } from '../contracts.ts';
import { inspectGlb } from '../glb.ts';
import { withGpu } from '../gpu.ts';
import type { MotionFilm } from '../media.ts';
import { checkScene, onStage } from '../render.ts';
import { speechOf } from '../speech.ts';
import type { Mouth } from '../speech.ts';
import { inside, refOf } from '../storage.ts';
import { filmSurfaces } from '../surfaces.ts';
import { cues } from '../../../server/src/engines/speech/timing.js';
import { action, MIN, Ref } from './base.ts';
import type { Agent } from './base.ts';
import { heightsOf } from './story.ts';

const Nothing = z.object({}).passthrough();
const Which = z.object({ id: z.string() }).passthrough();
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export const cinematographer: Agent = {
  id: 'cinematographer', name: 'Cinematographer', tools: ['Camera planner', 'Framing check'],
  responsibilities: ['Choose camera positions and lenses', 'Plan dolly, zoom, pan, tilt, orbit, crane and tracking moves', 'Stay on one side of the action', 'Keep the subject in the picture'],
  retry: { attempts: 2, backoffMs: 1000 }, lane: () => 'cpu',
  actions: {
    'plan-cameras': action({
      input: Nothing, output: z.object({ scenes: z.array(z.object({ sceneId: z.string(), shots: z.array(Shot) })), heights: z.record(z.string(), z.number()) }), timeoutMs: 2 * MIN,
      async run(_, ctx) {
        const { script } = ctx.dep<{ script: Script }>('script'); const { boards } = ctx.dep<{ boards: { scenes: { sceneId: string; shots: Board[] }[] } }>('storyboard');
        const heights = heightsOf(ctx, script); const faces = Object.fromEntries(script.cast.map((c) => [c.id, faceAt(c.species)])); let index = 0;
        const scenes = [];
        for (const s of boards.scenes) {
          let at = 0; const shots: z.infer<typeof Shot>[] = [];
          for (const [i, b] of s.shots.entries()) {
            const { duration, subject, ...rest } = b; const start = r3(at); at += duration;
            const shot: z.infer<typeof Shot> = { ...rest, shotId: `${s.sceneId}-shot-${i + 1}`.slice(0, 41), start, end: r3(at), camera: planCamera(b, heights, index++, faces), transition: { ...b.transition, duration: b.transition.type === 'cut' ? 0 : Math.min(b.transition.duration, duration * 0.6) } };
            for (const u of [0.1, 0.9]) {
              const p = onScreen(shot, subject, heights[subject] ?? 1, u, faces[subject]); // nobody should walk out of their own shot
              if (shot.type !== 'over-the-shoulder' && (!p || Math.abs(p[0]) > 1 || Math.abs(p[1]) > 1.05)) ctx.log(`${shot.shotId}: ${subject} leaves the picture`, 'warn');
            }
            shots.push(shot);
            await ctx.save({ kind: 'shot', name: shot.shotId, folder: 'storyboard/shots', ext: 'json', data: { ...shot, sceneId: s.sceneId, subject }, provider: 'camera-planner', label: 'Camera worked out from the storyboard' });
          }
          scenes.push({ sceneId: s.sceneId, shots });
        }
        return { scenes, heights };
      },
    }),
  },
};

const movieOf = (ctx: { project: { title: string; fps: 24 | 30; height: number } }, scenes: SceneConfig[], subtitles: Cue[]): Movie => ({ title: ctx.project.title, fps: ctx.project.fps, height: ctx.project.height, width: Math.round((ctx.project.height * 16) / 9 / 2) * 2, scenes, subtitles });
export const sceneBuilder: Agent = {
  id: 'scene-builder', name: 'Scene Builder', tools: ['Three.js engine', 'Scene checker', 'GLB checker', 'Blender'],
  responsibilities: ['Build Three.js scenes', 'Load models and place characters', 'Set materials, light and shadows', 'Check that every scene loads and draws', 'Draw the scenes of anime films'],
  retry: { attempts: 2, backoffMs: 3000 }, lane: (a) => (a === 'draw-anime' ? 'gpu' : 'render'),
  actions: {
    /** The pictures of one scene of an anime film. Those that are there from before a stop are kept. */
    'draw-anime': action({
      input: Which, output: z.object({ sceneId: z.string(), dir: z.string(), count: z.number(), made: z.number(), ref: Ref }), timeoutMs: 4 * 60 * MIN,
      async run({ id }, ctx) {
        const { movie, draws } = ctx.dep<{ movie: MotionFilm; draws: { sceneId: string; dir: string; count: number; shots: unknown[]; voice: number[] }[] }>('timeline'); const d = draws.find((x) => x.sceneId === id)!;
        const out = inside(ctx.project, d.dir); await fsp.mkdir(out, { recursive: true }); const from = Date.now();
        const note = (text: string) => { const m = [...text.matchAll(/DREW (\d+) (\d+)/g)].at(-1); if (!m) return; const [done, all] = [Number(m[1]), Number(m[2])]; const left = Math.round(((Date.now() - from) / done / 1000) * (all - done)); ctx.progress(done / all, `${done} of ${all} pictures${left > 5 ? `, about ${left >= 90 ? `${Math.round(left / 60)} min` : `${left} s`} left` : ''}`); };
        const r = await withGpu({ vramGb: 2, note: `Drawing “${id}”`, signal: ctx.signal, onWait: (w) => ctx.progress(0, w) }, (signal) => blender<{ made: number; kept: number; device: string }>('anime', { shots: d.shots, voice: d.voice, fps: movie.fps, count: d.count, width: movie.width, height: movie.height, out }, { tmp: ctx.tmp, signal, log: ctx.log, said: note }));
        if (r.kept) ctx.log(`${r.kept} pictures were already there from before`);
        if (r.device === 'CPU') ctx.log('Blender found no graphics card that it can use, so the processor drew the pictures, which is much slower', 'warn');
        const a = await ctx.save({ kind: 'scene', name: id, folder: 'scenes', ext: 'json', data: { ...d, voice: undefined }, provider: 'blender', procedural: true, label: 'Anime scene drawn by Blender from code', meta: { pictures: d.count } });
        return { sceneId: id, dir: d.dir, count: d.count, made: r.made, ref: refOf(a) };
      },
    }),
    'build-scene': action({
      input: Which, output: z.object({ scene: SceneConfig, ref: Ref }), timeoutMs: 12 * MIN,
      async validate({ scene }, ctx) {
        const bad: string[] = [];
        for (const x of [scene.environment, ...scene.characters, ...scene.props]) { const r = await inspectGlb(inside(ctx.project, x.model)); if (!r.ok) bad.push(`${x.id}: ${r.errors.join(', ')}`); }
        return bad;
      },
      async run({ id }, ctx) {
        const { script } = ctx.dep<{ script: Script }>('script'); const sc = script.scenes.find((x) => x.id === id)!; const design = ctx.dep<{ design: EnvironmentDesign }>(`design.${sc.place}`).design;
        const shots: z.infer<typeof Shot>[] = structuredClone(ctx.dep('cameras').scenes.find((x: { sceneId: string }) => x.sceneId === id).shots);
        // A character from the library, or from an earlier version of this film, may be older than a movement.
        const swapped = new Set<string>();
        for (const shot of shots) for (const a of shot.actors) {
          const clips: { name: string }[] = ctx.dep(`animate.${a.id}`).clips ?? []; const use = closest(a.animation, (n) => clips.some((c) => c.name === n));
          if (use && use !== a.animation) { swapped.add(`The model of ${a.id} has no movement "${a.animation}", so it uses "${use}"`); a.animation = use as Clip; }
        }
        for (const s of swapped) ctx.log(s, 'warn');
        const surfaces = await filmSurfaces(ctx.project._id, ctx.dir, (m) => ctx.log(m, 'warn'));
        const scene: SceneConfig = {
          sceneId: id, title: sc.title, duration: shots.at(-1)!.end,
          environment: { id: sc.place, model: ctx.dep(`check.${sc.place}`).ref.file, kind: design.kind, colors: design.colors, ...(surfaces ? { surfaces } : {}) },
          characters: sc.cast.map((c) => ({ id: c, model: ctx.dep(`animate.${c}`).ref.file, scale: 1 })),
          props: sc.props.map((p) => ({ id: p, model: ctx.dep(`check.${p}`).ref.file, scale: 1 })),
          lighting: { type: design.lighting, shadows: true }, shots,
        };
        const parsed = SceneConfig.safeParse(scene);
        if (!parsed.success) throw new Error(`Scene ${id} is not valid: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
        ctx.progress(0.3, 'Loading the scene in Three.js');
        const small = { ...movieOf(ctx, [scene], []), width: 320, height: 180 };
        await onStage({ note: `Checking the scene “${id}”`, signal: ctx.signal, onWait: (w) => ctx.progress(0.3, w) }, (signal) => checkScene({ movie: small, sceneId: id, projectDir: ctx.dir, signal }));
        return { scene, ref: refOf(await ctx.save({ kind: 'scene', name: id, folder: 'scenes', ext: 'json', data: scene, provider: 'scene-builder', label: 'Scene file, loaded and drawn once in Three.js' })) };
      },
    }),
  },
};

export interface Line { sceneId: string; index: number; speaker: string; text: string; file: string | null; sec: number; /** When each word is spoken, when that is known. */ words?: { text: string; from: number; to: number }[]; /** How the mouth of a character moves. */ mouth?: Mouth }
export interface Placed extends Line { at: number }
const LEAD = 0.35; const GAP = 0.25;
/** Give each scene the time its voices need, and at least `atLeast` seconds. Time is moved between scenes first; the film only gets longer when that is not enough. */
export function fitLengths(scenes: { sceneId: string; duration: number }[], lines: Line[], atLeast: number[] = []): { lengths: number[]; placed: Placed[]; longer: number } {
  const words = scenes.map((s) => { const l = lines.filter((x) => x.sceneId === s.sceneId); return l.length ? LEAD * 2 + l.reduce((a, x) => a + x.sec, 0) + GAP * (l.length - 1) : 0; }); const need = words.map((n, i) => Math.max(n, atLeast[i] ?? 0));
  const total = scenes.reduce((a, s) => a + s.duration, 0);
  const least = scenes.map((s, i) => Math.max(need[i], s.duration * 0.6));
  const over = scenes.reduce((a, s, i) => a + Math.max(0, need[i] - s.duration), 0);
  const spare = scenes.map((s, i) => Math.max(0, s.duration - least[i])); const sum = spare.reduce((a, b) => a + b, 0);
  const take = sum ? Math.min(1, over / sum) : 0;
  const lengths = scenes.map((s, i) => (need[i] > s.duration ? need[i] : s.duration - spare[i] * take));
  let film = 0; const placed: Placed[] = [];
  for (const [i, s] of scenes.entries()) {
    let at = film + LEAD; const mine = lines.filter((x) => x.sceneId === s.sceneId); const room = lengths[i] - words[i];
    if (mine.length && room > 1) at += Math.min(0.6, room / 3);
    for (const l of mine) { placed.push({ ...l, at: r3(at) }); at += l.sec + GAP; }
    film += lengths[i];
  }
  return { lengths, placed, longer: r3(lengths.reduce((a, b) => a + b, 0) - total) };
}
/** When the thing begins that a line is about: the shot the storyboard gave it to, and in it the moment somebody wakes. */
const eventOf = (s: SceneConfig, l: Line) => { const k = s.shots.findIndex((x) => x.says?.includes(l.index)); if (k < 0) return null; const x = s.shots[k]; const w = l.speaker === 'narrator' ? x.actors.find((a) => a.wakesAt !== undefined) : undefined; return { k, at: x.start + (w ? w.wakesAt! * (x.end - x.start) : 0), wakes: !!w }; };
/** When the words cannot wait for the picture, the picture comes earlier: the shot begins with its words, as far as the shot before can be shorter. */
function showEarlier(s: SceneConfig, lines: Placed[], film: number) {
  for (const [i, l] of lines.entries()) {
    const e = eventOf(s, l); const at = l.at - film; if (!e || e.k === 0 || e.at <= at + 0.25) continue;
    const shot = s.shots[e.k]; const before = s.shots[e.k - 1]; const goes = [...before.actors, ...shot.actors].some((a) => Math.hypot(a.to[0] - a.from[0], a.to[2] - a.from[2]) > 0.05);
    const spoken = lines.slice(0, i).reduce((a, x) => Math.max(a, x.at + x.sec - film), 0); const start = r3(Math.min(shot.start, Math.max(before.start + 1.2, spoken, at - (e.wakes ? 0.4 : 0))));
    if (!goes) { before.end = start; shot.start = start; }
    if (e.wakes) { const k = Math.min(0.9, Math.max(0.05, (at + 0.2 - shot.start) / (shot.end - shot.start))); for (const a of shot.actors) if (a.wakesAt !== undefined) a.wakesAt = Math.min(a.wakesAt, r3(k)); }
  }
}
/** Whoever comes to somebody speaks when they are there, not on the way, and nobody speaks in their sleep. Later lines of the scene wait too, as far as the scene has time.
 * Returns from when on the scene should be longer, and by how much, so that nobody has to speak too early. */
function arriveFirst(s: SceneConfig, lines: Placed[], film: number): { from: number; more: number } {
  const walks = (a?: { from: number[]; to: number[] }) => !!a && Math.hypot(a.to[0] - a.from[0], a.to[2] - a.from[2]) > 0.05;
  let free = film; const short = { from: 0, more: 0 };
  for (const [i, l] of lines.entries()) {
    const e = eventOf(s, l); const me = (k: number) => s.shots[k]?.actors.find((a) => a.id === l.speaker);
    /** The first moment from `from` on at which the speaker is awake and has arrived. */
    const ready = (from: number) => {
      for (const [k, x] of s.shots.entries()) {
        if (film + x.end <= from || film + x.start > from) continue; const now = me(k);
        if (now?.animation === 'sleep') { from = film + x.end + 0.15; continue; }
        if (now?.wakesAt) from = Math.max(from, film + x.start + now.wakesAt * (x.end - x.start) + 0.6);
        if (!walks(now)) continue;
        const next = me(k + 1); const meets = next && (walks(next) || s.shots[k + 1].actors.some((a) => a.id === next.lookAt)); if (meets) from = film + x.end + 0.15;
      }
      return from;
    };
    const from = ready(Math.max(l.at, e ? film + e.at + (e.k && !e.wakes ? 0.1 : 0) : 0));
    const last = film + s.duration - 0.2 - lines.slice(i).reduce((a, x) => a + x.sec, 0) - GAP * (lines.length - 1 - i);
    const now = Math.max(l.at, free, Math.min(from, last)); const then = ready(now); // the words may have to come so early that the speaker still sleeps
    if (then < film + s.duration && then - now > short.more) { short.more = then - now; short.from = then - film; }
    l.at = r3(now); free = l.at + l.sec + GAP;
  }
  return short;
}
/** The same scene with more time at its end: the shots from the one that is on at `from` last longer. Whoever wakes in it wakes at the same moment. */
function lengthen(s: SceneConfig, from: number, more: number): SceneConfig {
  const first = s.shots.findIndex((x) => x.end > from); const start = s.shots[first].start; const f = (s.duration - start + more) / (s.duration - start); const to = (t: number) => r3(start + (t - start) * f);
  const shots = s.shots.map((x, k) => (k < first ? x : { ...x, start: to(x.start), end: to(x.end), actors: x.actors.map((a) => (k === first && a.wakesAt !== undefined ? { ...a, wakesAt: r3(a.wakesAt / f) } : a)) }));
  return { ...s, shots, duration: shots.at(-1)!.end };
}
export function fitVoices(scenes: SceneConfig[], lines: Line[]): { scenes: SceneConfig[]; placed: Placed[]; longer: number } {
  const total = scenes.reduce((a, s) => a + s.duration, 0); let shapes = scenes; const least: number[] = scenes.map(() => 0);
  for (let round = 0; ; round++) {
    const { out, placed, short } = place(scenes, shapes, lines, least);
    // A scene in which somebody would speak in their sleep or on the way gets more time, and the others give what they can spare.
    if (round < 4 && short.some((x) => x.more > 0.05)) { shapes = out.map((s, i) => (short[i].more > 0.05 ? lengthen(s, short[i].from, short[i].more) : shapes[i])); for (const [i, x] of short.entries()) if (x.more > 0.05) least[i] = shapes[i].duration; continue; }
    let film = 0; for (const s of out) { showEarlier(s, placed.filter((l) => l.sceneId === s.sceneId), film); film += s.duration; }
    return { scenes: out, placed, longer: r3(out.reduce((a, s) => a + s.duration, 0) - total) };
  }
}
/** One try: `shapes` are the scenes with the shots as they are cut now, `scenes` how long they were asked to be. */
function place(scenes: SceneConfig[], shapes: SceneConfig[], lines: Line[], least: number[]) {
  const { lengths, placed } = fitLengths(scenes, lines, least);
  const out = shapes.map((s, i) => { const k = lengths[i] / s.duration; const shots = s.shots.map((x) => ({ ...x, actors: x.actors.map((a) => ({ ...a })), start: r3(x.start * k), end: r3(x.end * k) })); return { ...s, shots, duration: shots.at(-1)!.end }; });
  let film = 0; const short = out.map((s) => { const x = arriveFirst(s, placed.filter((l) => l.sceneId === s.sceneId), film); film += s.duration; return x; });
  return { out, placed, short };
}
/** Lines that begin while their speaker is asleep. */
export function sleepTalk(scenes: SceneConfig[], placed: Placed[]): string[] {
  let film = 0; return scenes.flatMap((s) => {
    const from = film; film += s.duration;
    return placed.filter((l) => l.sceneId === s.sceneId).flatMap((l) => { const t = l.at - from + 0.1; const x = s.shots.find((k) => k.start <= t && t < k.end); const a = x?.actors.find((k) => k.id === l.speaker); return a && (a.animation === 'sleep' || (a.wakesAt ?? 0) * (x!.end - x!.start) > t - x!.start) ? [`${x!.shotId}: ${l.speaker} speaks while asleep`] : []; });
  });
}
/** Cut a sentence into pieces of similar length, at a comma when there is one near, so that no single word is left over. */
export function splitLine(text: string, max = 44): string[] {
  const len = (w: string[]) => [...w.join(' ')].length;
  return text.trim().split(/(?<=[।?!.])\s+/).flatMap((sentence) => {
    const words = sentence.split(/\s+/).filter(Boolean); const want = len(words) / Math.ceil(len(words) / max);
    const best: { cost: number; from: number }[] = [{ cost: 0, from: 0 }];
    for (let to = 1; to <= words.length; to++) for (let from = to - 1; from >= 0; from--) {
      const n = len(words.slice(from, to)); if (n > max && from < to - 1) break;
      const cost = best[from].cost + (n - want) ** 2 + (to < words.length && !/[,;:–—]$/.test(words[to - 1]) ? 120 : 0);
      if (!best[to] || cost < best[to].cost) best[to] = { cost, from };
    }
    const parts: string[] = []; for (let to = words.length; to > 0; to = best[to].from) parts.unshift(words.slice(best[to].from, to).join(' ')); return parts;
  });
}
/** Subtitles in pieces that can be read at a glance. */
export function subtitlesOf(placed: Placed[], max = 44): Cue[] {
  return placed.flatMap((l) => {
    const parts = splitLine(l.text, max);
    const spoken = l.words && cues(parts, { by: 'sound', words: l.words }, l.sec);
    if (spoken) return spoken.map((c) => ({ start: r3(l.at + c.from), end: r3(l.at + c.to), text: c.text }));
    const sum = parts.reduce((a, p) => a + [...p].length, 0) || 1; let t = l.at;
    return parts.map((text) => { const start = t; t += ([...text].length / sum) * l.sec; return { start: r3(start), end: r3(t + (text === parts.at(-1) ? 0.15 : 0)), text }; });
  });
}
export const animationDirector: Agent = {
  id: 'animation-director', name: 'Animation Director', tools: ['Timeline', 'Movie schema'],
  responsibilities: ['Bring scenes, characters and cameras onto one timeline', 'Match the scenes to the voices', 'Let characters move their mouths when they speak', 'Manage shot changes'],
  retry: { attempts: 2, backoffMs: 1000 }, lane: () => 'cpu',
  actions: {
    'direct-timeline': action({
      input: Nothing, output: z.object({ ref: Ref, movie: Movie, placed: z.array(z.any()), frames: z.number(), sec: z.number() }), timeoutMs: 2 * MIN,
      async run(_, ctx) {
        const { script } = ctx.dep<{ script: Script }>('script'); const { lines } = ctx.dep<{ lines: Line[] }>('voices');
        const { scenes, placed, longer } = fitVoices(script.scenes.map((s) => ctx.dep(`scene.${s.id}`).scene), lines);
        if (longer > 0.05) ctx.log(`The voices need more time, so the film is ${longer.toFixed(1)} seconds longer than planned`, 'warn');
        let film = 0;
        for (const s of scenes) { // whoever speaks while standing still talks
          for (const shot of s.shots) for (const a of shot.actors) {
            const speaks = placed.some((l) => l.sceneId === s.sceneId && l.speaker === a.id && l.at < film + shot.end - 0.3 && l.at + l.sec > film + shot.start + 0.3);
            if (speaks && ['idle', 'look'].includes(a.animation)) a.animation = 'talk';
          }
          const speech = speechOf(s, film, placed); if (speech.length) s.speech = speech;
          film += s.duration;
        }
        const movie = movieOf(ctx, scenes, subtitlesOf(placed));
        const a = await ctx.save({ kind: 'movie', name: 'movie', folder: 'scenes', ext: 'json', data: movie, provider: 'animation-director', label: 'Timeline of the whole film', meta: { sec: film, frames: frameCount(movie) } });
        return { ref: refOf(a), movie, placed, frames: frameCount(movie), sec: r3(film) };
      },
    }),
  },
};
