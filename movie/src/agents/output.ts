import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { briefOf } from '../brief.ts';
import type { Brief } from '../brief.ts';
import { castBrief, named, recordsOf } from '../cast.ts';
import { factText, wrongOnes } from '../facts.ts';
import { frameCount, movieDuration, sceneFrames, CLIPS, Speech } from '../contracts.ts';
import type { CharacterDesign, Movie, Script } from '../contracts.ts';
import { RenderJob } from '../db.ts';
import { crowds, feelsAway, onScreen, outOfSight, sleepsAway, strayThings, turnedAway, walksThrough } from '../cinematography.ts';
import { heightsOf, missingHolds, missingMoves, missingThings, smallOf } from './story.ts';
import type { AnimeScript } from '../anime.ts';
import type { MotionFilm, MotionScript } from '../media.ts';
import { mayCompare } from '../../../server/src/engines/ai.js';
import { compareLooks, patternsOf } from '../../../server/src/engines/likeness.js';
import { timing } from '../../../server/src/engines/speech/timing.js';
import { ffmpeg, probe } from '../ffmpeg.ts';
import { inspectGlb } from '../glb.ts';
import { llmReady } from '../providers/llm.ts';
import { VIDEO_PROVIDERS } from '../providers/video.ts';
import { voiceProvider } from '../providers/voice.ts';
import { checkMotionScene, encode, frameName, isMotion, missingFrames, onStage, renderScene, srt } from '../render.ts';
import { ambience, EFFECTS, mixdown, music, RATE, readWav, rng, whoosh } from '../sound.ts';
import type { Layer } from '../sound.ts';
import { mouthOf } from '../speech.ts';
import { inside, refOf } from '../storage.ts';
import { action, MIN, Ref } from './base.ts';
import type { Agent, Context, Problem } from './base.ts';
import type { Line, Placed } from './staging.ts';
import { sleepTalk } from './staging.ts';
import { used } from '../trace.ts';

const Nothing = z.object({}).passthrough();
const LineOut = z.object({ sceneId: z.string(), index: z.number(), speaker: z.string(), text: z.string(), file: z.string().nullable(), sec: z.number(), words: z.array(z.object({ text: z.string(), from: z.number(), to: z.number() })).optional(), mouth: Speech.shape.mouth.optional() });
/** The voices of the brief. Without one the narrator is Asha, and characters get the other voices in turn. */
export const castVoices = (s: { cast: { id: string }[] }, b: Brief | null = null) => Object.fromEntries([['narrator', b?.narrator ?? 'Asha'], ...s.cast.map((c, i) => [c.id, b?.characters.find((x) => x.id === c.id)?.voice ?? ['Neel', 'Mohan', 'Asha'][i % 3]])]) as Record<string, string>;

export const audio: Agent = {
  id: 'audio', name: 'Audio', tools: ['Studio voices', 'Sound synthesiser', 'Mixer'],
  responsibilities: ['Record narration and dialogue', 'Make ambience and sound effects', 'Add music', 'Match sound to picture', 'Balance the levels', 'Write the subtitles'],
  retry: { attempts: 3, backoffMs: 5000 }, lane: (a, p) => (a === 'record-voices' && voiceProvider(p.voice).id === 'ai-voice' ? 'gpu' : 'cpu'),
  actions: {
    'record-voices': action({
      input: Nothing, output: z.object({ lines: z.array(LineOut), provider: z.string() }), timeoutMs: 30 * MIN,
      async run(_, ctx) {
        const from = ctx.dep<{ script: Script | AnimeScript | MotionScript }>('script').script;
        const script: { cast: { id: string; name: string }[] } & { scenes: { id: string; lines: { speaker: string; text: string }[] }[] } = 'cast' in from ? from : { cast: [], scenes: from.scenes.map((x) => ({ id: x.id, lines: [{ speaker: 'narrator', text: x.narration }] })) };
        const p = voiceProvider(ctx.project.voice); const strangers = new Set<string>(); const cast = await castBrief(ctx.project); const who = castVoices(script, cast); const lines: Line[] = []; let found = 0;
        const all = script.scenes.flatMap((s) => s.lines.filter((l) => l.text.trim()).map((l, index) => ({ ...l, sceneId: s.id, index })));
        if (p.id === 'none') ctx.log('Voices are turned off: the film gets subtitles only.', 'warn');
        for (const [i, l] of all.entries()) {
          ctx.progress(i / all.length, `Line ${i + 1} of ${all.length}`);
          if (p.id === 'none') { lines.push({ ...l, file: null, sec: Math.max(1, l.text.split(/\s+/).length / 2.2) }); continue; }
          const to = path.join(ctx.tmp, `${i}.wav`);
          const speaker = script.cast.find((c) => c.id === l.speaker)?.name ?? 'Narrator';
          used(p.name);
          const by = await p.speak({ text: l.text, voice: who[l.speaker], speaker, character: cast?.characters.find((c) => c.id === l.speaker)?.record, to, signal: ctx.signal });
          if (by && !by.known && !strangers.has(speaker)) { strangers.add(speaker); ctx.log(`${speaker} has no voice in the AI Voice Studio yet, so the narrator speaks these lines`, 'warn'); }
          const { sec, pcm } = await readWav(to);
          const timed = await timing(to, l.text, { rules: by?.rules ?? [], signal: ctx.signal }); if (timed.by === 'sound') found++;
          const a = await ctx.save({ kind: 'audio', name: `${l.sceneId}-line-${l.index + 1}`, folder: 'audio', ext: 'wav', from: to, provider: p.id, label: p.label, meta: { role: 'voice', speaker: l.speaker, voice: by?.voice ?? who[l.speaker], text: l.text, sec } });
          lines.push({ sceneId: l.sceneId, index: l.index, speaker: l.speaker, text: l.text, file: a.file, sec, ...(timed.by === 'sound' ? { words: timed.words } : {}), ...(l.speaker !== 'narrator' ? { mouth: mouthOf(timed.mouth, pcm, RATE) } : {}) });
        }
        if (found) ctx.log(`Found when each word is spoken in ${found} of ${all.length} lines, for the subtitles`);
        return { lines, provider: p.id };
      },
    }),
    'mix-sound': action({
      input: Nothing, output: z.object({ ref: Ref, subtitles: Ref.nullable(), sec: z.number(), effects: z.number(), stems: z.object({ rest: Ref, music: Ref }) }), timeoutMs: 10 * MIN,
      async run(_, ctx) {
        const { movie, placed } = ctx.dep<{ movie: Movie | MotionFilm; placed: Placed[] }>('timeline'); const { script } = ctx.dep<{ script: { title: string } }>('script');
        const total = frameCount(movie) / movie.fps;
        const voice: Layer[] = []; const effects: Layer[] = []; const amb: Layer[] = [];
        for (const l of placed) if (l.file) voice.push({ pcm: (await readWav(inside(ctx.project, l.file))).pcm, at: l.at, gain: 1 });
        const r = rng(4242); let film = 0;
        if ('engine' in movie) {
          for (const [i, s] of movie.scenes.entries()) {
            if (i) effects.push({ pcm: whoosh(r), at: Math.max(0, film - 0.3), gain: 0.16 });
            if (s.ambience) amb.push({ pcm: ambience(s.ambience, s.duration, 100 + i), at: film, gain: 0.32 });
            for (const x of s.sounds ?? []) effects.push({ pcm: EFFECTS[x.kind](r, x.sec), at: film + x.at, gain: HEARD[x.kind] });
            if (!s.sounds && s.layers.some((l) => l.kind === 'text' && l.role === 'title') && (i === 0 || i === movie.scenes.length - 1)) effects.push({ pcm: EFFECTS.sparkle(r), at: film + 0.35, gain: 0.16 });
            film += s.duration;
          }
        } else for (const [i, s] of movie.scenes.entries()) {
          amb.push({ pcm: ambience(s.environment.kind, s.duration, 100 + i), at: film, gain: 0.32 });
          for (const shot of s.shots) {
            const sec = shot.end - shot.start;
            for (const a of shot.actors) {
              const dist = Math.hypot(a.to[0] - a.from[0], a.to[2] - a.from[2]);
              if (!['walk', 'run'].includes(a.animation) || dist < 0.1) continue;
              const steps = Math.max(1, Math.round(dist / (a.animation === 'run' ? 0.75 : 0.42))); // one soft step for each stride
              for (let k = 0; k < steps; k++) effects.push({ pcm: EFFECTS.step(r), at: film + shot.start + ((k + 0.5) / steps) * sec, gain: 0.16 });
            }
            for (const p of shot.props) if (p.motion === 'flutter') effects.push({ pcm: EFFECTS.flutter(r, sec), at: film + shot.start, gain: 0.07 });
          }
          const magic = s.lighting.type === 'magic' || s.shots.some((x) => x.lighting === 'magic');
          if (magic) effects.push({ pcm: EFFECTS.sparkle(r), at: film + 0.4, gain: 0.3 });
          film += s.duration;
        }
        // The first time something flutters into the story it gets a small chime.
        let t = 0; if (!('engine' in movie)) for (const s of movie.scenes) { const shot = s.shots.find((x) => x.props.some((p) => p.motion === 'flutter')); if (shot) { effects.push({ pcm: EFFECTS.sparkle(r), at: t + shot.start + 0.2, gain: 0.22 }); break; } t += s.duration; }
        ctx.progress(0.5, 'Mixing');
        const wish = (await briefOf(ctx.project))?.music; const usual = 'engine' in movie ? 'wonder' as const : 'calm' as const;
        if (wish === 'none' && !voice.length) ctx.log('The brief asks for no music, but this film has no voices either. It gets quiet music, so that it is not silent.', 'warn');
        const mood = wish === 'none' ? (voice.length ? null : 'calm' as const) : wish ?? usual;
        const tune = mood ? [{ pcm: music(total, script.title.length * 97 + 5, mood), at: 0, gain: 'engine' in movie ? 0.4 : 0.5 }] : [];
        const bytes = mixdown(total, { voice, effects, ambience: amb, music: tune });
        const a = await ctx.save({ kind: 'audio', name: 'mix', folder: 'audio', ext: 'wav', bytes, provider: 'synthesiser', procedural: true, label: `Voices with ambience${mood ? ', effects and music' : ' and effects'} made from code`, meta: { role: 'mix', sec: total, voices: voice.length, effects: effects.length } });
        const sub = movie.subtitles.length ? await ctx.save({ kind: 'subtitles', name: 'subtitles', folder: 'audio', ext: 'srt', bytes: srt(movie.subtitles), provider: 'audio', label: 'Subtitles from the script', meta: { cues: movie.subtitles.length } }) : null;
        // Kept apart as well, so that an edit can change the music alone.
        const stem = async (name: string, b: Buffer, label: string) => refOf(await ctx.save({ kind: 'audio', name, folder: 'audio', ext: 'wav', bytes: b, provider: 'synthesiser', procedural: true, label, meta: { role: 'stem', sec: total } }));
        const stems = { rest: await stem('mix-without-music', mixdown(total, { voice, effects, ambience: amb, music: [] }), 'The mix without music'), music: await stem('mix-music', mixdown(total, { voice: [], effects: [], ambience: [], music: tune }), mood ? 'Music made from code' : 'No music, as the brief says') };
        return { ref: refOf(a), subtitles: sub && refOf(sub), sec: total, effects: effects.length, stems };
      },
    }),
  },
};

/** How loud the sounds of an anime scene are. */
const HEARD = { plop: 0.5, hop: 0.12, thud: 0.4, flutter: 0.09, sparkle: 0.16 };
const framesOf = (dir: string) => path.join(dir, 'renders', 'frames');
export const rendering: Agent = {
  id: 'rendering', name: 'Rendering', tools: ['Three.js engine', 'Headless Chromium', 'ffmpeg'],
  responsibilities: ['Draw every frame at its exact time', 'Follow progress and draw failed frames again', 'Continue after an interruption', 'Put the MP4 together'],
  retry: { attempts: 3, backoffMs: 5000 }, lane: () => 'render',
  actions: {
    'render-scene': action({
      input: z.object({ id: z.string() }).passthrough(), output: z.object({ sceneId: z.string(), first: z.number(), count: z.number(), rendered: z.number(), reused: z.number(), retries: z.number(), ms: z.number() }), timeoutMs: 6 * 60 * MIN,
      async run({ id }, ctx) {
        const { movie } = ctx.dep<{ movie: Movie | MotionFilm }>('timeline'); const span = sceneFrames(movie).find((x) => x.sceneId === id)!;
        const where = { project: ctx.project._id, sceneId: id };
        await RenderJob.updateOne(where, { taskId: ctx.task.taskId, first: span.first, total: span.count, done: 0, status: 'running' }, { upsert: true });
        let saved = 0;
        try {
          const draw = (signal: AbortSignal) => renderScene({ movie, sceneId: id, projectDir: ctx.dir, framesDir: framesOf(ctx.dir), signal, log: (m) => ctx.log(m),
            onProgress: (p) => {
              const left = Math.round((p.total - p.done) * p.secPerFrame);
              ctx.progress(p.done / p.total, `${p.done} of ${p.total} frames${left > 5 ? `, about ${left >= 90 ? `${Math.round(left / 60)} min` : `${left} s`} left` : ''}`);
              if (Date.now() - saved > 1500 || p.done === p.total) { saved = Date.now(); RenderJob.updateOne(where, { done: p.done }).catch(() => {}); }
            } });
          const out = await (isMotion(movie) ? draw(ctx.signal) : onStage({ note: `Rendering “${id}”`, signal: ctx.signal, onWait: (w) => ctx.progress(0, w) }, draw)); // motion films are always drawn on the processor
          await RenderJob.updateOne(where, { done: out.count, status: 'done' });
          if (out.reused) ctx.log(`${out.reused} frames were already there from before`);
          return out;
        } catch (e) { await RenderJob.updateOne(where, { status: ctx.signal.aborted ? 'cancelled' : 'failed' }); throw e; }
      },
    }),
    'assemble-video': action({
      input: Nothing, output: z.object({ video: Ref, poster: Ref.nullable(), sec: z.number(), frames: z.number(), bytes: z.number() }), timeoutMs: 60 * MIN,
      async run(_, ctx) {
        const { movie } = ctx.dep<{ movie: Movie | MotionFilm }>('timeline'); const sound = ctx.dep('sound').ref; const out = path.join(ctx.tmp, 'film.mp4');
        const info = await encode({ framesDir: framesOf(ctx.dir), movie, out, audio: inside(ctx.project, sound.file), signal: ctx.signal, onProgress: (p) => ctx.progress(p * 0.95, 'Encoding') });
        const mid = path.join(framesOf(ctx.dir), frameName(Math.floor(frameCount(movie) * 0.3)));
        const poster = await ctx.save({ kind: 'image', name: 'poster', folder: 'output', ext: 'png', bytes: fs.readFileSync(mid), provider: 'engine', procedural: true, label: 'A frame of the film', meta: { role: 'poster' } });
        const v = await ctx.save({ kind: 'video', name: ctx.project.slug, folder: 'output', ext: 'mp4', from: out, provider: 'engine', label: ctx.project.mode === 'anime-3d' ? '3D anime drawn with Blender' : 'engine' in movie ? 'Film rendered with the motion engine' : '3D animation rendered with Three.js', meta: { sec: info.duration, frames: info.frames, fps: movie.fps, width: movie.width, height: movie.height, codec: info.video?.codec, audio: info.audio?.codec } });
        return { video: refOf(v), poster: refOf(poster), sec: info.duration, frames: info.frames!, bytes: info.bytes };
      },
    }),
  },
};

const Check = z.object({ name: z.string(), ok: z.boolean(), detail: z.string(), severity: z.enum(['critical', 'warning', 'info']), /** The task to do again, with this note, to repair it. */ fix: z.array(z.object({ key: z.string(), note: z.string() })).optional() });
type Check = z.infer<typeof Check>;
type Add = (name: string, bad: string[], good: string, severity?: 'critical' | 'warning', fix?: Check['fix']) => void;
const adder = (checks: Check[]): Add => (name, bad, good, severity = 'critical', fix) => { checks.push({ name, ok: !bad.length, detail: bad.length ? bad.slice(0, 6).join('; ') : good, severity, ...(bad.length && fix?.length ? { fix } : {}) }); };
const Review = z.object({ ok: z.boolean(), checks: z.array(Check), summary: z.string(), ref: Ref });
/** Critical problems without a known cause stop the film; everything with a cause is repaired first. */
const problemsOf = (o: z.output<typeof Review>): Problem[] => o.checks.filter((c) => !c.ok).flatMap((c): Problem[] => (c.fix?.length ? c.fix.map((f) => ({ check: c.name, problem: c.detail, critical: c.severity === 'critical', key: f.key, note: f.note })) : [{ check: c.name, problem: c.detail, critical: c.severity === 'critical', key: null, note: '' }]));
/** What the story check said about the script. Films whose script no AI wrote have nothing to say here. */
function story(checks: Check[], s: Script | MotionScript | AnimeScript) {
  const c = s.continuity; if (!c) return; const at = (ids: string[]) => ids.map((id) => s.scenes.findIndex((x) => x.id === id) + 1).filter(Boolean).join(', ');
  checks.push({ name: 'Story', ok: !c.left.length, severity: c.left.length ? 'warning' : 'info', detail: !c.checked ? 'The scenes were not compared with each other, because the AI did not answer.' : c.left.length ? c.left.map((x) => `Scenes ${at(x.scenes)}: ${x.problem}`).join(' | ').slice(0, 900) : `The scenes do not contradict each other${c.corrected ? `. ${c.corrected} corrected in the script` : ''}` });
}
interface Art { provider: string; fallback?: boolean; media: { file: string | null; frames: { dir: string; count: number } | null }; ref: { name: string; procedural: boolean } }
interface Compared { by: string | null; skipped: number; calls: number; people: { person: number; name: string; score: number | null; scenes: { scene: number; seen: 'yes' | 'no' | 'unclear'; score: number | null; off: boolean; note: string }[] }[] }
/** Whether the characters of the brief look the same in all pictures and clips. A comparison that does not work never stops a film. */
export async function likeness(ctx: Context, checks: Check[], script: MotionScript, all: Art[]) {
  const b = await castBrief(ctx.project); const art = all.filter((x) => !x.ref.procedural); if (!b?.characters.length || !art.length) return;
  const records = await recordsOf(b.characters.map((c) => c.record)); const known = b.characters.map((c) => ({ c, r: c.record ? records.get(c.record) : undefined }));
  const artOf = (id: string) => art.find((x) => x.ref.name === id || x.ref.name === `${id}-wide`);
  // A clip can change on its way, so two of its pictures are compared.
  const picturesIn = (x?: Art) => (!x ? [] : x.media.frames ? [...new Set([0.2, 0.8].map((k) => Math.floor(x.media.frames!.count * k)))].map((n) => `${x.media.frames!.dir}/f${String(n).padStart(6, '0')}.png`) : x.media.file ? [x.media.file] : []);
  const scenes = script.scenes.map((s) => ({ shows: s.slide.visual, pictures: picturesIn(artOf(s.id)).map((f) => inside(ctx.project, f)), who: known.flatMap(({ c, r }, i) => (named({ name: c.name, aka: r?.aka }, s.slide.visual) ? [i] : [])) }));
  if (!scenes.some((s) => s.pictures.length && s.who.length)) return; // nobody is named in a picture
  const say = (detail: string) => { checks.push({ name: 'Character consistency', ok: true, severity: 'info', detail }); };
  if (!await mayCompare()) return say('The characters in the pictures were not compared. You can turn this on under System > AI.');
  const ai = await llmReady('pictures'); if (!ai.ready) return say(`The characters in the pictures were not compared: ${ai.note}.`);
  ctx.progress(0.95, 'Comparing the characters'); let out: Compared;
  try { out = await compareLooks({ title: script.title, design: b.look ?? '', scenes, signal: ctx.signal, people: await Promise.all(known.map(async ({ c, r }) => ({ name: c.name, look: c.look, patterns: await patternsOf(r) }))) }) as Compared; } catch (e) {
    ctx.signal.throwIfAborted(); return say(`The characters in the pictures could not be compared: ${(e as Error).message}`);
  }
  if (!out.people.length) return say('The characters in the pictures were not compared: each one is in only one picture and has no description.');
  used(out.by ?? ai.note); await ctx.cost({ calls: out.calls });
  const wrong = out.people.flatMap((p) => p.scenes.filter((s) => s.off).map((s) => ({ ...s, who: known[p.person].c, id: script.scenes[s.scene].id }))).sort((x, y) => (x.score ?? 0) - (y.score ?? 0));
  const missing = out.people.flatMap((p) => p.scenes.filter((s) => s.seen === 'no').map((s) => `${p.name} was not found in scene ${s.scene + 1}`));
  // A clip from a paid service is only made again by a person.
  const again = wrong.filter((x) => { const a = artOf(x.id)!; return !a.media.frames || !!VIDEO_PROVIDERS[a.provider]?.local; });
  checks.push({ name: 'Character consistency', ok: !wrong.length, severity: wrong.length ? 'warning' : 'info',
    detail: [`${out.people.map((p) => `${p.name} ${p.score === null ? 'could not be judged' : `${p.score} of 100`}`).join(', ')}, compared by ${out.by}`, ...wrong.map((x) => `Scene ${x.scene + 1}, ${x.who.name}: ${x.note || 'looks different'}`), ...missing, ...(out.skipped ? [`${out.skipped} scenes were not compared`] : [])].join('. ').replace(/\.\./g, '.').slice(0, 900),
    ...(again.length ? { fix: again.map((x) => ({ key: `art.${x.id}`, note: `${x.who.name} looked wrong: ${x.note || 'different from the other pictures'}${/[.!?]$/.test(x.note) ? '' : '.'} ${x.who.name} must look exactly like this: ${x.who.look}` })) } : {}) });
}
async function report(ctx: Context, checks: Check[]) {
  const wrong = checks.filter((c) => !c.ok); const ok = !wrong.some((c) => c.severity === 'critical');
  const asks = (await briefOf(ctx.project))?.checks ?? [];
  if (asks.length) checks.push({ name: 'What the brief asks for', ok: true, severity: 'info', detail: `Not measured. Watch for these yourself: ${asks.join(' | ')}` });
  const summary = `${checks.filter((c) => c.ok).length} of ${checks.length} checks passed${wrong.length ? `. Look at: ${wrong.map((c) => c.name).join(', ')}` : ''}.`;
  for (const c of wrong) ctx.log(`${c.name}: ${c.detail}`, c.severity === 'critical' ? 'error' : 'warn');
  const a = await ctx.save({ kind: 'report', name: 'quality', folder: 'metadata', ext: 'json', data: { ok, checks }, provider: 'quality-assurance', label: 'Automatic checks; a person should still watch the film' });
  return { ok, checks, summary, ref: refOf(a) };
}
/** Everything that can be measured in the finished file, for any kind of film. */
async function checkFile(ctx: Context, movie: Movie | MotionFilm, placed: Placed[], add: Add, still: Check['fix']) {
  const count = frameCount(movie); const gone = missingFrames(framesOf(ctx.dir), 0, count, movie); const again = [{ key: 'timeline', note: 'Frames or the video file were damaged.' }];
  add('Frames', gone.length ? [`${gone.length} frames are missing`] : [], `All ${count} frames exist`, 'critical', again);
  const film = ctx.dep('assemble'); const file = inside(ctx.project, film.video.file); const info = await probe(file, { signal: ctx.signal }); const sec = movieDuration(movie); const redo = [{ key: 'assemble', note: 'The video file was not right.' }];
  add('Video file', [info.video?.codec !== 'h264' && `codec is ${info.video?.codec}`, info.video?.pixelFormat !== 'yuv420p' && `pixel format is ${info.video?.pixelFormat}`, (info.video?.width !== movie.width || info.video?.height !== movie.height) && `size is ${info.video?.width}×${info.video?.height}`, info.frames !== count && `${info.frames} frames instead of ${count}`].filter(Boolean) as string[], `H.264, ${movie.width}×${movie.height}, ${info.frames} frames, decoded without errors`, 'critical', redo);
  add('Length and speed', [Math.abs(info.duration - sec) > 0.15 && `${info.duration.toFixed(2)} s instead of ${sec.toFixed(2)} s`, Math.abs((info.video?.fps ?? 0) - movie.fps) > 0.01 && `${info.video?.fps} fps instead of ${movie.fps}`].filter(Boolean) as string[], `${info.duration.toFixed(2)} s at ${movie.fps} fps`, 'critical', redo);
  const off = info.duration - ctx.project.durationSec;
  add('Asked length', Math.abs(off) > Math.max(0.5, ctx.project.durationSec * 0.05) ? [`the film is ${Math.abs(off).toFixed(1)} s ${off > 0 ? 'longer' : 'shorter'} than ${ctx.project.autoLength ? 'planned' : 'asked'}`] : [], `${info.duration.toFixed(1)} s; ${ctx.project.durationSec} s were ${ctx.project.autoLength ? 'planned' : 'asked for'}`, 'warning');
  const scan = await ffmpeg(['-i', file, '-vf', 'blackdetect=d=0.7:pix_th=0.06,freezedetect=n=0.0003:d=' + ('engine' in movie ? '6' : '1.2'), '-af', 'volumedetect', '-f', 'null', '-'], { signal: ctx.signal });
  add('Black pictures', [...scan.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => `black from ${m[1]} to ${m[2]} s`), 'No black stretches', 'critical', still);
  add('Movement', [...scan.matchAll(/freeze_start: ([\d.]+)/g)].map((m) => `the picture stands still from ${m[1]} s`), 'The picture never stands still for long', 'warning', still);
  const mean = Number(scan.match(/mean_volume: (-?[\d.]+) dB/)?.[1] ?? -91); const peak = Number(scan.match(/max_volume: (-?[\d.]+) dB/)?.[1] ?? -91);
  add('Sound', [!info.audio && 'there is no sound', mean < -45 && `very quiet (${mean} dB on average)`, peak > -0.1 && 'the sound clips'].filter(Boolean) as string[], `${mean} dB on average, ${peak} dB at its loudest`, 'critical', [{ key: 'sound', note: 'The mix was silent, too quiet or clipped.' }]);
  const late: string[] = []; let t = 0;
  for (const s of movie.scenes) { for (const l of placed.filter((x) => x.sceneId === s.sceneId)) if (l.at < t - 0.01 || l.at + l.sec > t + s.duration + 0.05) late.push(`"${l.text.slice(0, 30)}" does not fit in its scene`); t += s.duration; }
  for (const [i, l] of placed.entries()) if (i && placed[i - 1].at + placed[i - 1].sec > l.at + 0.01) late.push(`"${l.text.slice(0, 30)}" starts before the last line ends`);
  add('Voice timing', late, `${placed.length} lines start and end inside their scenes`, 'critical', [{ key: 'voices', note: 'A line did not fit in its scene.' }]);
  const cues = movie.subtitles; const wrong = cues.flatMap((c, i) => [c.end <= c.start && `"${c.text.slice(0, 20)}" has no length`, i > 0 && cues[i - 1].end > c.start + 0.2 && `"${c.text.slice(0, 20)}" overlaps the one before`, c.end > sec + 0.2 && `"${c.text.slice(0, 20)}" runs past the end`].filter(Boolean) as string[]);
  add('Subtitles', wrong, `${cues.length} subtitles follow the voices`, 'warning');
}
export const qualityAssurance: Agent = {
  id: 'quality-assurance', name: 'Quality Assurance', tools: ['GLB checker', 'Framing check', 'ffmpeg analysis'],
  responsibilities: ['Check that characters stay the same', 'Check meshes, textures and clips', 'Check cameras and shot changes', 'Check frames, length and format of the video', 'Check sound and subtitles', 'Write the quality report'],
  retry: { attempts: 2, backoffMs: 2000 }, lane: () => 'cpu',
  actions: {
    'review-film': action({
      input: Nothing, output: Review, timeoutMs: 30 * MIN, problems: problemsOf,
      async run(_, ctx) {
        const { movie, placed } = ctx.dep<{ movie: Movie; placed: Placed[] }>('timeline'); const { script } = ctx.dep<{ script: Script }>('script');
        const checks: Check[] = []; const add = adder(checks);

        const models = new Map<string, string>(); for (const s of movie.scenes) for (const x of [s.environment, ...s.characters, ...s.props]) models.set(x.model, x.id);
        const reports = new Map<string, Awaited<ReturnType<typeof inspectGlb>>>(); for (const m of models.keys()) reports.set(m, await inspectGlb(inside(ctx.project, m)));
        add('3D models', [...reports].flatMap(([m, r]) => r.errors.map((e) => `${models.get(m)}: ${e}`)), `${models.size} models are complete; no textures are missing`);
        const looks = new Map<string, Set<string>>(); for (const s of movie.scenes) for (const c of s.characters) looks.set(c.id, (looks.get(c.id) ?? new Set()).add(c.model));
        const bad = [...looks].filter(([, v]) => v.size > 1).map(([k]) => `${k} uses different models in different scenes`);
        for (const c of script.cast) { const d = ctx.dep<{ design: CharacterDesign }>(`design.${c.id}`).design; const r = reports.get([...looks.get(c.id) ?? []][0]); if (r && (r.size[1] < d.height * 0.75 || r.size[1] > d.height * 1.5)) bad.push(`${c.name} is ${r.size[1].toFixed(2)} m tall, but the design says ${d.height} m`); }
        add('Character consistency', bad, 'Each character is one and the same model in all scenes, in the size of its design');
        const used = new Map<string, Set<string>>(); for (const s of movie.scenes) for (const shot of s.shots) for (const a of shot.actors) used.set(a.id, (used.get(a.id) ?? new Set()).add(a.animation));
        add('Animation', [...used].flatMap(([id, clips]) => { const r = reports.get([...looks.get(id) ?? []][0]); return [...clips].filter((c) => !r?.clips.some((k) => k.name === c && k.sec > 0)).map((c) => `${id} has no "${c}" clip`); }), `All clips in use exist: ${[...new Set([...used.values()].flatMap((x) => [...x]))].filter((c) => (CLIPS as readonly string[]).includes(c)).join(', ')}`);

        const cam: string[] = [];
        for (const s of movie.scenes) for (const shot of s.shots) {
          if (shot.type === 'over-the-shoulder') continue;
          const seen = [0.05, 0.5, 0.95].every((u) => [...shot.actors, ...shot.props].some((a) => { const p = onScreen(shot, a.id, shot.actors.includes(a as any) ? 1 : 0.3, u); return p && Math.abs(p[0]) < 1 && Math.abs(p[1]) < 1.1; }));
          if (!seen) cam.push(`${shot.shotId}: nobody is in the picture for part of the shot`);
        }
        add('Camera', cam, `${movie.scenes.reduce((a, s) => a + s.shots.length, 0)} shots keep a subject in the picture`, 'warning', [{ key: 'storyboard', note: `The camera lost the subject. Keep every subject inside its shot: ${cam.slice(0, 3).join('; ')}` }]);
        const away = movie.scenes.flatMap((s) => s.shots.flatMap((x) => [...turnedAway(x), ...sleepsAway(x), ...feelsAway(x)]));
        add('Facing', away, 'Everyone is turned to what they look at, and sleepers and feelings to the camera', 'warning', [{ key: 'storyboard', note: `Someone is turned the wrong way. Use lookAt for whoever should see another: ${away.slice(0, 3).join('; ')}` }]);
        const sizes = heightsOf(ctx, script); const through = movie.scenes.flatMap((s) => s.shots.flatMap((x) => walksThrough(x, sizes)));
        add('Paths', through, 'Nobody walks through anybody or anything', 'warning', [{ key: 'storyboard', note: `Keep the paths apart: ${through.slice(0, 3).join('; ')}` }]);
        const behind = movie.scenes.flatMap((s) => s.shots.flatMap((x) => outOfSight(x, sizes)));
        add('In sight', behind, 'Nobody hides another who does something', 'warning', [{ key: 'storyboard', note: `Put them side by side, not one before the other: ${behind.slice(0, 3).join('; ')}` }]);
        const close = movie.scenes.flatMap((s) => s.shots.flatMap((x) => crowds(x, sizes)));
        add('Before the camera', close, 'Nobody stands right before the camera when the shot is about another', 'warning', [{ key: 'storyboard', note: `Nobody stands between the camera and the one the shot is about: ${close.slice(0, 3).join('; ')}` }]);
        add('Speakers', sleepTalk(movie.scenes, placed), 'Nobody speaks in their sleep', 'warning');
        add('Actions of the script', script.scenes.flatMap((sc) => { const l = movie.scenes.find((x) => x.sceneId === sc.id)?.shots ?? []; return [...missingMoves(sc, l, script.cast), ...missingHolds(sc, l, script.props)]; }), 'Every movement that the script names is in the film', 'warning');
        const small = smallOf(script); add('Small things', movie.scenes.flatMap((s) => strayThings(s.shots, small)), 'Small things lie still or are in somebody\'s hands', 'warning');
        add('Things of the script', missingThings(script), 'Every single thing that the script names is in its scene', 'warning');
        add('Scene changes', movie.scenes.flatMap((s) => s.shots.filter((x) => x.transition.duration > (x.end - x.start)).map((x) => `${x.shotId}: the transition is longer than the shot`)), 'Every transition fits its shot', 'warning');

        await checkFile(ctx, movie, placed, add, [{ key: 'storyboard', note: 'Part of the film was black or stood still. Keep something moving in every shot.' }]);
        const made = [...reports.keys()].length; const kit = [...ctx.deps<any>('animate.')].filter((x) => /Procedural/i.test(x.ref.label)).length;
        checks.push({ name: 'Origin of the models', ok: true, severity: 'info', detail: `${kit} of ${script.cast.length} characters are procedural, not AI-generated. Sets and props are procedural. ${made} model files in use.` });
        story(checks, script); return report(ctx, checks);
      },
    }),
    'review-anime': action({
      input: Nothing, output: Review, timeoutMs: 30 * MIN, problems: problemsOf,
      async run(_, ctx) {
        const { movie, placed } = ctx.dep<{ movie: MotionFilm; placed: Placed[] }>('timeline'); const { script } = ctx.dep<{ script: AnimeScript }>('script');
        const checks: Check[] = []; const add = adder(checks); const bad: string[] = [];
        for (const [i, s] of movie.scenes.entries()) {
          ctx.progress((i / movie.scenes.length) * 0.6, `Looking at scene ${i + 1} of ${movie.scenes.length}`);
          bad.push(...(await checkMotionScene({ film: movie, sceneId: s.sceneId, projectDir: ctx.dir, signal: ctx.signal })).problems.map((p) => `${s.sceneId}: ${p}`));
        }
        add('Pictures and words', bad, `${movie.scenes.length} scenes: every picture is there, and the words fit and can be read`, 'warning');
        await checkFile(ctx, movie, placed, add, undefined);
        const names = script.cast.map((c) => c.name).join(', ');
        checks.push({ name: 'Origin of the pictures', ok: true, severity: 'info', detail: `Blender drew all pictures from code; no AI pictures or video. ${names}: always the same model${script.cast.length > 1 ? 's' : ''}.` });
        story(checks, script); return report(ctx, checks);
      },
    }),
    'review-motion': action({
      input: Nothing, output: Review, timeoutMs: 30 * MIN, problems: problemsOf,
      async run(_, ctx) {
        const { movie, placed } = ctx.dep<{ movie: MotionFilm; placed: Placed[] }>('timeline'); const { script } = ctx.dep<{ script: MotionScript }>('script');
        const checks: Check[] = []; const add = adder(checks); const bad: { id: string; problems: string[] }[] = [];
        for (const [i, s] of movie.scenes.entries()) {
          ctx.progress((i / movie.scenes.length) * 0.6, `Looking at scene ${i + 1} of ${movie.scenes.length}`);
          const { problems } = await checkMotionScene({ film: movie, sceneId: s.sceneId, projectDir: ctx.dir, signal: ctx.signal });
          if (problems.length) bad.push({ id: s.sceneId, problems });
        }
        add('Layout and text', bad.flatMap((x) => x.problems.map((p) => `${x.id}: ${p}`)), `${movie.scenes.length} scenes: all text fits, is readable and stays in the picture`, 'warning', bad.map((x) => ({ key: `scene.${x.id}`, note: `${x.problems.slice(0, 3).join('; ')}. Use fewer and shorter words.` })));
        await checkFile(ctx, movie, placed, add, undefined);
        const art = ctx.deps<Art>('art.'); const stills = art.filter((x) => x.fallback).length; const cards = art.filter((x) => x.ref.procedural).length;
        checks.push({ name: 'Origin of the pictures', ok: true, severity: 'info', detail: art.length ? `${art.length} pictures and clips from ${[...new Set(art.map((x) => x.provider))].join(', ')}. ${stills ? `${stills} clips are still pictures with a camera move, not AI video. ` : ''}${cards ? `${cards} are placeholder cards.` : ''}`.trim() : 'All scenes are drawn by the motion engine.' });
        await likeness(ctx, checks, script, art);
        const looked = script.facts.filter((f) => f.check); const wrong = wrongOnes(script.facts); const open = script.facts.filter((f) => f.check?.state === 'unproven');
        if (looked.length) checks.push({ name: 'Facts', ok: !wrong.length, severity: wrong.length ? 'warning' : 'info', detail: `${factText(looked)}.${wrong.length ? ` Wrong according to a source: ${wrong.map((f) => f.claim).join(' | ').slice(0, 500)}.` : ''}${open.length ? ` Check before you publish: ${open.map((f) => f.claim).join(' | ').slice(0, 700)}` : ''}` });
        else if (script.facts.length) checks.push({ name: 'Facts to check', ok: true, severity: 'info', detail: `${script.facts.length} claims were not looked up. Check them before you publish: ${script.facts.map((f) => f.claim).join(' | ').slice(0, 900)}` });
        story(checks, script); return report(ctx, checks);
      },
    }),
  },
};
