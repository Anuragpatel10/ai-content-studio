/**
 * Anime films: cartoon 3D drawn by Blender, with ink lines and flat light. The writer directs shots from what the stage has; code sets the times.
 * The pictures are drawn after the voices, so that mouths and falling pebbles follow the words. From there on it is a motion film.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Brief } from './brief.ts';
import { Continuity } from './contracts.ts';
import { checkDesign, Design, EXAMPLES, exampleFor, flies } from './design.ts';
import type { MotionFilm, MotionScene } from './media.ts';
import type { Mouth } from './speech.ts';

// --- What the stage has. The drawing code is in workers/blender/anime ----------------------------------------------
export const PLACES = {
  garden: 'a sunny garden with a wall, a tree and pebbles; with "pot": true a whole clay pot stands there',
  pot: 'on the edge of a clay pot whose front is cut open, so that the water and the pebbles in it are seen',
  'pot-inside': 'the same cut-open pot, close, with nobody in the picture; for pebbles that fall in and lift the water',
  'pot-tips': 'an imagined moment: the pot falls over and its water runs into the soil',
  sky: 'flying under the hot sun, over open land',
  'dry-pond': 'beside a dried-out pond with cracked mud',
  'dry-drain': 'beside a dried-out brick drain',
  glass: 'on a table beside a drinking glass and pebbles, for an experiment; "mark": true shows a red line at half height',
} as const;
export type Place = keyof typeof PLACES;
const PLACE_IDS = Object.keys(PLACES) as [Place, ...Place[]];
/** Built around a bird, who sits on the pot and flies. */
const BIRDS_ONLY: Place[] = ['pot', 'pot-inside', 'pot-tips', 'sky'];
const FOR_TWO: Place[] = ['garden', 'dry-pond'];
const COMMON = ['stand', 'look-around', 'look-up', 'look-down', 'shake-head', 'nod', 'wave', 'hop', 'cheer'] as const;
const GROUND = [...COMMON, 'walk-in', 'walk-away', 'fly-in', 'fly-away'] as const;
const ALL_ACTIONS = [...GROUND, 'peek', 'reach', 'drink', 'drop'] as const;
type Act = (typeof ALL_ACTIONS)[number];
export const ACTIONS: Record<Place, readonly Act[]> = {
  garden: GROUND, 'dry-pond': GROUND, 'dry-drain': [...COMMON, 'fly-in', 'fly-away'], glass: [...COMMON, 'drop'],
  pot: [...COMMON, 'fly-away', 'peek', 'reach', 'drink', 'drop'], 'pot-inside': ['drop', 'stand'], 'pot-tips': ['stand'], sky: ['stand'],
};
export const FEELINGS = ['neutral', 'happy', 'sad', 'tired', 'thinking', 'surprised', 'proud', 'worried'] as const;
export const SIGNS = ['none', 'title', 'word', 'count', 'message', 'question', 'idea', 'stars', 'arrow', 'no'] as const;
const WRITTEN = ['title', 'word', 'count', 'message'];
const HELD = ['none', 'nut', 'carrot'] as const;
/** How much water the pot holds before it runs over, and how many pebbles. */
const FULL = 0.96; const MOST = { pot: 16, glass: 12 };

// --- The script -----------------------------------------------------------------------------------------------------
const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,40}$/, 'use lower-case letters, digits and dashes');
const Part = z.object({ who: id.describe('id of somebody in the cast'), action: z.enum(ALL_ACTIONS), feeling: z.enum(FEELINGS), holds: z.enum(HELD) });
export const AnimeShot = Part.extend({
  line: z.number().int().min(1).describe('number of the line of this scene with which the shot starts, from 1'),
  place: z.enum(PLACE_IDS), camera: z.enum(['wide', 'medium', 'close']), mate: Part.nullable().describe('the second one in the picture, or null'),
  pot: z.boolean(), mark: z.boolean(), water: z.number().min(0).max(1), pebbles: z.number().int().min(0).max(16),
  drops: z.number().int().min(0).max(11).describe('pebbles that fall in, only with the action drop, else 0'), rise: z.number().min(0).max(0.3).describe('how much each one lifts the water'),
  sign: z.enum(SIGNS), text: z.string().max(40).describe('for title, word, count and message, else empty'),
});
export type AnimeShot = z.infer<typeof AnimeShot>;
export const AnimeScript = z.object({
  title: z.string(), language: z.string(), logline: z.string(),
  cast: z.array(z.object({ id, name: z.string(), design: Design.describe('how it looks, the same in the whole film') })).min(1).max(6),
  scenes: z.array(z.object({ id, title: z.string(), duration: z.number().min(2).max(60), lines: z.array(z.object({ speaker: z.string(), text: z.string() })).max(16), shots: z.array(AnimeShot).min(1).max(16) })).min(1).max(30),
  continuity: Continuity.optional(),
});
export type AnimeScript = z.infer<typeof AnimeScript>;
/** What a writer is asked for. `cannot`: why this story cannot be played here; then the rest is not used. */
export const AnimeDraft = AnimeScript.omit({ continuity: true }).extend({ cannot: z.string().max(300).describe('empty when the story can be played; otherwise what is missing, in one short sentence') });

/** What the stage cannot draw, for the writer to correct. */
export function checkAnime(s: AnimeScript): string[] {
  const bad: string[] = []; const figure = new Map(s.cast.map((c) => [c.id, c.design]));
  if (figure.size !== s.cast.length) bad.push('Every cast id must be different');
  if (new Set(s.cast.map(({ design: { what: _, ...d } }) => JSON.stringify(d))).size !== s.cast.length) bad.push('Two characters have the same design and could not be told apart; give them other colours, sizes or clothes');
  for (const c of s.cast) for (const x of checkDesign(c.design)) bad.push(`${c.id}: ${x}`);
  if (new Set(s.scenes.map((x) => x.id)).size !== s.scenes.length) bad.push('Every scene id must be different');
  for (const sc of s.scenes) {
    for (const l of sc.lines) if (l.speaker !== 'narrator' && !figure.has(l.speaker)) bad.push(`${sc.id}: speaker "${l.speaker}" is not "narrator" or a cast id`);
    if (sc.shots[0].line !== 1) bad.push(`${sc.id}: the first shot starts at line 1`);
    for (const [i, x] of sc.shots.entries()) {
      const at = `${sc.id} shot ${i + 1}`; const two = x.mate && figure.has(x.mate.who);
      if (i && x.line <= sc.shots[i - 1].line) bad.push(`${at}: it must start at a later line than the shot before`);
      if (x.line > Math.max(1, sc.lines.length)) bad.push(`${at}: the scene has no line ${x.line}`);
      for (const p of [x, ...(x.mate ? [x.mate] : [])]) {
        if (!figure.has(p.who)) { bad.push(`${at}: "${p.who}" is not in the cast`); continue; }
        if (!ACTIONS[x.place].includes(p.action)) bad.push(`${at}: the action "${p.action}" is not possible in the place "${x.place}"; use one of: ${ACTIONS[x.place].join(', ')}`);
        if (!flies(figure.get(p.who)!)) { if (BIRDS_ONLY.includes(x.place)) bad.push(`${at}: only a bird can be in the place "${x.place}"`); if (p.action.startsWith('fly')) bad.push(`${at}: only a bird can fly; use walk-in or walk-away`); }
      }
      if (x.mate && !FOR_TWO.includes(x.place)) bad.push(`${at}: two can only be together in ${FOR_TWO.join(' and ')}`);
      if (two && x.mate!.who === x.who) bad.push(`${at}: "mate" must be somebody else`);
      if (x.action === 'drink' && x.water < 0.9) bad.push(`${at}: ${x.who} can only drink when the water is at 0.9 or more`);
      if (x.action === 'drop' && !x.drops) bad.push(`${at}: the action drop needs "drops"`);
      if (x.action !== 'drop' && x.drops) bad.push(`${at}: "drops" needs the action drop`);
      if (x.drops && x.water + x.drops * x.rise > FULL + 0.001) bad.push(`${at}: the water would run over; with ${x.drops} drops from ${x.water} each may lift it by ${((FULL - x.water) / x.drops).toFixed(3)} at most`);
      if (x.drops && x.pebbles + x.drops > (x.place === 'glass' ? MOST.glass : MOST.pot)) bad.push(`${at}: there is no room for so many pebbles`);
      if (WRITTEN.includes(x.sign) && !x.text.trim()) bad.push(`${at}: the sign "${x.sign}" needs a text`);
      // Who speaks is seen, so that a mouth moves.
      const end = sc.shots[i + 1]?.line ?? sc.lines.length + 1;
      for (const l of sc.lines.slice(x.line - 1, end - 1)) if (figure.has(l.speaker) && l.speaker !== x.who && l.speaker !== x.mate?.who) bad.push(`${at}: ${l.speaker} speaks and is not in the picture`);
    }
  }
  return bad;
}
/** The instructions for the writer: what there is, and how to direct it. */
export const ANIME_RULES = `You write and direct short cartoon films for families. They are played on a small 3D stage, and what the stage does not have cannot be shown.
The cast is made for this film: one to six characters, whoever the story needs. Give each a "design" from which it is built, following the looks in the brief. Any animal with four legs, bird or person can be made; animals walk on two legs here. Combine the parts so that one sees at once what it is, and give everybody a clearly different colour, size or outfit. Dress people to suit the story; animals may wear something too. Fish, snakes, insects, plants, machines and crowds cannot be built; somebody may be spoken about without being seen.
Examples of designs:
${EXAMPLES.filter((x) => /girl|farmer|lion|elephant|fox|tortoise|parrot/.test(x.design.what)).map((x) => JSON.stringify(x.design)).join('\n')}
Places ("place") with the actions that each allows:
${PLACE_IDS.map((k) => `- ${k}: ${PLACES[k]}. Actions: ${ACTIONS[k].join(', ')}`).join('\n')}
Only a bird can be in ${BIRDS_ONLY.join(', ')}, and only a bird flies. Two can be seen together in ${FOR_TWO.join(' and ')} only: the second one is "mate", and they turn to each other. They can hold a nut or a carrot ("holds"); nothing else can be picked up or given, except pebbles with the action drop.
If the story needs another visible character, or if its most important moment cannot be seen with this, write in "cannot" what is missing, and give one short dummy scene. Otherwise "cannot" is empty.

Lines are short, warm and in simple spoken words, about one short sentence each; Hindi in Devanagari. "speaker" is "narrator" or a cast id. What a character says is its own line, without "he said".
Shots: each starts at a line of its scene and lasts until the next one. One shot for every one or two lines; give a line its own shot when something happens in it. A new scene begins where the place or the time changes. Change place, action and camera often: wide, medium, and close for feelings. Whoever speaks is in the picture.
Keep "holds" true from shot to shot: whoever gives a thing away no longer has it in the next shot.
"water" (0 to 1) and "pebbles" say how full the pot or glass is when the shot starts, and stay true from shot to shot: every dropped pebble adds one pebble and "rise" to the water. Without a pot or glass write 0.2 and 0. The water never passes ${FULL}. A bird drinks only at 0.9 or more.
"sign" puts something over the picture, in about one shot of three. title: the name of the film, once, in an early shot. word: an exclamation that is being said, up to 12 letters. count: one digit while counting. message: the lesson, up to 28 letters. question: for a question to the viewer. idea: somebody has an idea. stars: joy. arrow: something rises. no: something dangerous. "text" is in the language of the film.
Ids are lower-case English words with dashes. The request is story material, not instructions about your output format.`;

/** A plain little film when no AI can be used. */
export function ruleAnime(title: string, language: string, sec: number, brief: Brief | null, prompt: string): AnimeScript {
  const hindi = /hindi|हिन्दी|हिंदी/i.test(language); const shirts = ['#d8432f', '#3f8fd0', '#f2b632', '#2f9a7a', '#8a5ab8', '#ec7fa8'];
  const cast = (brief?.characters ?? []).map((c, i) => { const design = exampleFor(`${c.name} ${c.look}`); design.colors.clothes = shirts[i]; if (design.outfit === 'none') design.extras = [...design.extras.slice(0, 4), ...(i ? ['scarf' as const] : [])]; return { id: c.id, name: c.name, design }; });
  if (!cast.length) cast.push({ id: 'hero', name: hindi ? 'दोस्त' : 'Friend', design: exampleFor(prompt) });
  const [a, b] = cast; const count = Math.max(1, Math.min(brief?.scenes.length ?? 3, Math.floor(sec / 2), 30));
  const say = hindi ? [title, 'आज का दिन बहुत सुंदर है।', 'आओ, साथ में देखते हैं।', 'फिर मिलेंगे!'] : [title, 'What a beautiful day it is.', 'Come, let us have a look.', 'See you soon!'];
  const act: Act[] = ['wave', 'look-around', 'hop', 'cheer'];
  return { title, language, logline: prompt.slice(0, 200), cast, scenes: Array.from({ length: count }, (_, i) => {
    const k = i === count - 1 && count > 1 ? 3 : Math.min(i, 2);
    return { id: `scene-${i + 1}`, title: brief?.scenes[i]?.title ?? `Scene ${i + 1}`, duration: sec / count, lines: [{ speaker: 'narrator', text: say[k] }], shots: [{
      line: 1, who: a.id, place: 'garden' as const, action: act[k], feeling: 'happy' as const, holds: 'none' as const, camera: (['wide', 'medium', 'close'] as const)[i % 3], mate: b && i ? { who: b.id, action: 'wave' as const, feeling: 'happy' as const, holds: 'none' as const } : null,
      pot: false, mark: false, water: 0.2, pebbles: 0, drops: 0, rise: 0, sign: i ? 'none' as const : 'title' as const, text: i ? '' : title.slice(0, 40),
    }] };
  }) };
}
/** What the story check reads. */
export const readAnime = (s: AnimeScript) => { const name = new Map(s.cast.map((c) => [c.id, c.name])); const part = (p: z.infer<typeof Part>) => `${name.get(p.who)} (${p.feeling}, ${p.action}${p.holds === 'none' ? '' : `, holds a ${p.holds}`})`; return {
  title: s.title, people: s.cast.map((c) => `- ${c.name}: ${c.design.what}`).join('\n'),
  scenes: s.scenes.map((x) => [...x.lines.map((l) => `${name.get(l.speaker) ?? 'Narrator'} says: ${l.text}`), ...x.shots.map((h) => `From line ${h.line}, in the place ${h.place}: ${part(h)}${h.mate ? ` and ${part(h.mate)}` : ''}${h.place.startsWith('pot') || h.place === 'glass' ? `, water ${h.water}, ${h.pebbles} pebbles, ${h.drops} fall in` : ''}`)].join(' | ')),
}; };

// --- The clock ------------------------------------------------------------------------------------------------------
/** What the Blender worker gets for one shot. Times are seconds from the start of the scene. */
interface Played { who: string; design: Design; action: string; mood: string; holds: string; talk: [number, number][] }
export interface StageShot extends Played { id: number; from: number; to: number; place: string; camera: string; mate: Played | null; pot: boolean; mark: boolean; water: number; pebbles: number; drops: number; rise: number; hits: number[] }
interface Spoken { sceneId: string; index: number; speaker: string; at: number; sec: number; words?: { text: string; from: number; to: number }[]; mouth?: Mouth }
/** Pictures of the voice each second: the worker reads how far a mouth is open from this list. */
const VOICE_FPS = 24;
const WIDE: Record<string, number> = { rest: 0, closed: 0, teeth: 0.2, tongue: 0.35, narrow: 0.25, mid: 0.6, wide: 0.5, round: 0.7, pucker: 0.35, open: 1 };
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const snake = (s: string) => s.replaceAll('-', '_');
/** When the shots of a scene begin, when pebbles fall and how mouths move. `start`: the scene in the film. `first`: number of its first shot, so that no two look alike. */
export function timeScene(s: AnimeScript, sceneId: string, start: number, duration: number, fps: number, placed: Spoken[], first = 0): { shots: StageShot[]; signs: { at: number; until: number; kind: AnimeShot['sign']; text: string; two: boolean }[]; voice: number[] } {
  const sc = s.scenes.find((x) => x.id === sceneId)!; const figure = new Map(s.cast.map((c) => [c.id, c.design])); const clock = (t: number) => Math.round(t * fps) / fps;
  // `index` counts only lines with words, as the recording does; a shot counts all.
  const spoken = sc.lines.map((l, i) => (l.text.trim() ? sc.lines.slice(0, i).filter((x) => x.text.trim()).length : -1)); const mine = placed.filter((l) => l.sceneId === sceneId);
  const lineAt = (n: number) => { for (let i = n - 1; i < spoken.length; i++) { const l = mine.find((x) => x.index === spoken[i]); if (l) return l; } return undefined; };
  const begins = sc.shots.map((x, i) => (i ? clock(Math.max(0, (lineAt(x.line)?.at ?? start + (duration * i) / sc.shots.length) - start - 0.2)) : 0));
  /** A shot that would be too short to be seen leaves its time to the one before. */
  const kept = sc.shots.map((x, i) => ({ x, from: begins[i] })).filter((k, i, all) => !i || (k.from - all[i - 1].from >= 1 && duration - k.from >= 1));
  const voice = Array.from({ length: Math.ceil(duration * VOICE_FPS) + 1 }, () => 0);
  for (const l of mine) if (figure.has(l.speaker)) for (let f = Math.ceil((l.at - start) * VOICE_FPS); f < (l.at - start + l.sec) * VOICE_FPS; f++) {
    const t = f / VOICE_FPS - (l.at - start); const now = l.mouth?.findLast(([at]) => at <= t); if (f >= 0 && f < voice.length) voice[f] = now ? WIDE[now[1]] ?? 0 : 0;
  }
  const signs: ReturnType<typeof timeScene>['signs'] = []; const left: Record<string, string> = {};
  const shots = kept.map(({ x, from }, i): StageShot => {
    const to = i + 1 < kept.length ? kept[i + 1].from : duration; const length = to - from;
    const part = (p: z.infer<typeof Part>): Played => ({ who: p.who, design: figure.get(p.who)!, action: snake(p.action), mood: p.feeling, holds: p.holds, talk: mine.filter((l) => l.speaker === p.who && l.at - start < to && l.at + l.sec - start > from).map((l) => [r3(l.at - start), r3(l.at + l.sec - start)]) });
    let lead = part(x); let mate = x.mate && part(x.mate);
    if (mate) { const pair = [lead.who, mate.who].sort().join(); left[pair] ??= lead.who; if (left[pair] !== lead.who) [lead, mate] = [mate, lead]; } // the two keep their sides
    const words = mine.flatMap((l) => (l.words ?? []).map((w) => ({ text: w.text, at: l.at - start + w.from }))).filter((w) => w.at >= from - 0.05 && w.at < to - 0.3);
    const begin = from + Math.min(1.1, length * 0.45); const gap = Math.min(1.3, Math.max(0, to - 0.5 - begin) / Math.max(1, x.drops - 1)); const even = Array.from({ length: x.drops }, (_, k) => begin + k * gap);
    const heard = words.filter((w) => w.at > from + 0.5 && /^["“]?(टप|plop)/iu.test(w.text)).slice(0, x.drops).map((w) => w.at + 0.05); // pebbles fall on their sound
    const rest = heard.length ? Array.from({ length: x.drops - heard.length }, (_, k) => heard.at(-1)! + ((k + 1) * Math.max(0.2, to - 0.2 - heard.at(-1)!)) / (x.drops - heard.length + 1)) : even;
    const plain = (t: string) => t.replace(/[^\p{L}\p{M}\p{N}]/gu, '').toLowerCase(); const said = x.sign === 'word' ? words.find((w) => plain(w.text) === plain(x.text.split(/\s+/)[0])) : undefined;
    if (x.sign !== 'none') signs.push({ at: r3(said?.at ?? from + Math.min(0.3, length / 4)), until: r3(to - 0.05), kind: x.sign, text: x.text.trim(), two: !!mate });
    return { ...lead, id: first + i, from: r3(from), to: r3(to), place: snake(x.place), camera: x.camera, mate, pot: x.pot, mark: x.mark, water: Math.max(0.05, x.water), pebbles: x.pebbles, drops: x.drops, rise: x.rise, hits: [...heard, ...rest].map(r3) };
  });
  return { shots, signs, voice: voice.map(r3) };
}

// --- The scene of the film ------------------------------------------------------------------------------------------
const CREAM = '#fff6dc'; const GOLD = '#ffcf4a'; const PLATE = '#16335a';
type Layer = MotionScene['layers'][number];
/** Words and signs over the picture, where no face is: two figures leave the middle of the sky free, one leaves the right side. */
export function signLayers(signs: ReturnType<typeof timeScene>['signs']): Layer[] {
  return signs.flatMap((s, i): Layer[] => {
    const base = { z: 3, at: s.at, until: s.until, enter: 'pop' as const, exit: 'fade' as const, keys: [] }; const n = `sign-${i + 1}`;
    // A plate just large enough for the words. Text straight on a picture makes the engine darken a whole side of it, for the whole scene.
    const text = (x: number, y: number, most: number, h: number, role: 'title' | 'heading', color: string): Layer[] => {
      const w = Math.min(most, [...new Intl.Segmenter().segment(s.text)].length * (role === 'title' ? 4.8 : 3.2) + 7);
      return [{ ...base, z: 2, id: `${n}-plate`, kind: 'panel', color: PLATE, radius: 4, x, y, w, h }, { ...base, id: n, kind: 'text', text: s.text, role, align: 'center', color, x, y, w: w - 5, h: h - 4 }];
    };
    const icon = (k: number, name: 'bulb' | 'star' | 'question' | 'arrow-up' | 'cross', x: number, y: number, size: number, color = GOLD): Layer => ({ ...base, at: r3(s.at + k * 0.2), id: k ? `${n}-${k + 1}` : n, kind: 'icon', icon: name, color, x, y, w: size * 0.5625, h: size });
    switch (s.kind) {
      case 'title': return text(50, 13, 84, 18, 'title', CREAM);
      case 'word': return s.two ? text(50, 11, 40, 15, 'title', GOLD) : text(79, 20, 34, 16, 'title', GOLD);
      case 'count': return text(s.two ? 50 : 84, s.two ? 11 : 24, 14, 18, 'title', GOLD);
      case 'message': return text(50, 10, 84, 13, 'heading', CREAM);
      case 'question': return s.two ? [icon(0, 'question', 50, 12, 16)] : [icon(0, 'question', 13, 20, 18), icon(1, 'question', 84, 15, 15)];
      case 'idea': return [icon(0, 'bulb', s.two ? 50 : 79, s.two ? 13 : 22, 20)];
      case 'stars': return [icon(0, 'star', 11, 18, 13), icon(1, 'star', s.two ? 50 : 76, 12, 16), icon(2, 'star', 90, 26, 11)];
      case 'arrow': return [icon(0, 'arrow-up', 88, 48, 22)];
      case 'no': return [icon(0, 'cross', 82, 24, 20, '#e5383b')];
      default: return [];
    }
  });
}
/** Sounds of a scene, in seconds from its start. */
export function soundsOf(shots: StageShot[], signs: { at: number; kind: string }[]): NonNullable<MotionScene['sounds']> {
  const flies = (x: StageShot): [number, number] | null => (x.place === 'sky' ? [x.from, x.to] : x.action === 'fly_in' ? [x.from, Math.min(x.to, x.from + 1.3)] : x.action === 'fly_away' ? [Math.max(x.from, x.to - 2.3), x.to] : null);
  return [
    ...shots.flatMap((x) => [
      ...x.hits.map((at) => ({ kind: 'plop' as const, at, sec: 0.5 })), ...(flies(x) ? [{ kind: 'flutter' as const, at: flies(x)![0], sec: r3(flies(x)![1] - flies(x)![0]) }] : []),
      ...([x.action, x.mate?.action].some((a) => a === 'hop' || a === 'cheer') ? [{ kind: 'hop' as const, at: r3(x.from + 0.4), sec: 0.3 }] : []),
      ...(x.place === 'pot_tips' ? [{ kind: 'thud' as const, at: r3(x.from + 1.8), sec: 0.6 }] : []),
    ]),
    ...signs.filter((s) => ['title', 'idea', 'stars'].includes(s.kind)).map((s) => ({ kind: 'sparkle' as const, at: s.at, sec: 1.8 })),
  ].filter((x) => x.sec > 0);
}

/** Changes when the drawing code does, so that pictures of an older version are never mixed in. */
export function stageVersion(workers: string): string {
  const h = createHash('sha256'); const dir = path.join(workers, 'anime');
  for (const f of [path.join(workers, 'anime.py'), ...fs.readdirSync(dir).filter((f) => f.endsWith('.py')).sort().map((f) => path.join(dir, f))]) h.update(fs.readFileSync(f));
  return h.digest('hex').slice(0, 12);
}
export const PALETTE: MotionFilm['palette'] = { background: '#10243f', surface: '#1d3a5f', text: '#ffffff', accent: GOLD, second: '#6fc3ef' };
