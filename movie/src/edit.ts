/**
 * Makes a new MP4 from the finished frames and sound of a film, following an edit list. The frames and the sound files are only
 * read. Everything is cut on whole frames and the sound on the same moments, so picture and sound cannot drift apart.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { sceneFrames, type Cue } from './contracts.ts';
import { ffmpeg, type Probe } from './ffmpeg.ts';
import { gradeOf } from './grade.ts';
import type { Edit } from './media.ts';
import { encodeSequence, frameName, missingFrames, RenderError, type Film } from './render.ts';
import { RATE, wavBytes } from './sound.ts';

export interface ExportOptions {
  film: Film; edit: Edit; framesDir: string;
  /** The finished mix, or null for a silent video. Paths may be relative to `projectDir`. */
  audio: string | null; projectDir: string; out: string;
  /** The same mix without its music. Needed only when `edit.music.gain` is not 1. */
  stems?: { rest: string; music?: string }; signal?: AbortSignal; onProgress?: (p: number) => void;
}
export interface ExportResult extends Probe {
  /** Anything in the edit that could not be done exactly as asked. */
  notes: string[]; /** The subtitles that were drawn, timed on the new video. */ cues: Cue[];
}
/** One clip on whole frames. `src` counts from the start of the film, `at` from the start of the new video. */
interface Cut { scene: number; src: number; count: number; at: number; gain: number; fade: number; joined: boolean; hold: number }

/** How long the picture of a scene is still mixed with the scene before it. */
function lead(film: Film, i: number) {
  const s = film.scenes[i]; const t = 'shots' in s ? s.shots[0].transition : s.transition;
  return t.type === 'cut' ? 0 : Math.ceil(t.duration * film.fps);
}

/** The edit on whole frames. Fails when it does not match the film. */
export function planEdit(film: Film, edit: Edit): { cuts: Cut[]; count: number } {
  const ranges = sceneFrames(film); const cuts: Cut[] = []; let at = 0;
  for (const [i, c] of edit.clips.entries()) {
    const scene = ranges.findIndex((r) => r.sceneId === c.sceneId); if (scene < 0) throw new RenderError(`The edit uses "${c.sceneId}", which is not in the film`);
    const r = ranges[scene]; const from = Math.round(c.from * film.fps); 
    // The end of a scene means its last frame, also when the scene is not a whole number of frames long.
    const to = c.to >= film.scenes[scene].duration - 0.5 / film.fps ? r.count : Math.min(r.count, Math.round(c.to * film.fps));
    if (c.to > film.scenes[scene].duration + 0.06) throw new RenderError(`Clip ${i + 1} ends at ${c.to} s, but "${c.sceneId}" is ${film.scenes[scene].duration} s long`);
    if (to <= from) throw new RenderError(`Clip ${i + 1} of "${c.sceneId}" is empty: from ${c.from} s to ${c.to} s`);
    const before = cuts.at(-1); const src = r.first + from; const joined = before ? before.src + before.count === src : src === 0;
    // Finished frames at the start of a scene already contain its own transition. That is right only after the scene it came from.
    const hold = joined ? 0 : Math.max(0, Math.min(lead(film, scene) - from, to - from - 1));
    const mixed = joined && from === 0 && lead(film, scene) > 0;
    cuts.push({ scene, src, count: to - from, at, gain: c.gain, fade: c.transition.type === 'cut' || mixed ? 0 : Math.min(to - from, Math.round(c.transition.duration * film.fps)), joined, hold });
    at += to - from;
  }
  return { cuts, count: at };
}

/** Subtitles are timed on the original film; each one moves with the picture it belongs to. */
export function moveCues(cues: Cue[], cuts: Cut[], fps: number): Cue[] {
  const out: Cue[] = [];
  for (const c of cuts) for (const q of cues) {
    const start = Math.max(q.start, c.src / fps); const end = Math.min(q.end, (c.src + c.count) / fps); const shift = (c.at - c.src) / fps;
    if (end - start < Math.min(0.15, q.end - q.start)) continue;
    const last = out.at(-1); if (last && c.joined && last.text === q.text && Math.abs(last.end - (start + shift)) < 1e-3) last.end = end + shift; else out.push({ start: start + shift, end: end + shift, text: q.text });
  }
  return out;
}

const even = (n: number) => Math.round(n / 2) * 2;
/** The part of the frame that is kept, and the size of the new picture. Its short side stays as long as the film's. */
export function reframe(width: number, height: number, shape: Edit['shape']) {
  const [a, b] = shape.split(':').map(Number); const want = a / b; if (Math.abs(width / height / want - 1) < 0.01) return null;
  const crop = width / height > want ? { width: even(height * want), height } : { width, height: even(width / want) }; const short = Math.min(width, height);
  return { crop, width: even(want >= 1 ? short * want : short), height: even(want >= 1 ? short : short / want) };
}

export async function exportEdit({ film, edit, framesDir, audio, projectDir, out, stems, signal, onProgress }: ExportOptions): Promise<ExportResult> {
  signal?.throwIfAborted();
  const { cuts, count } = planEdit(film, edit); const { fps, width, height } = film; const notes: string[] = []; const frames = path.resolve(framesDir); const target = path.resolve(out);
  const missing = cuts.flatMap((c) => missingFrames(frames, c.src, c.count, film));
  if (missing.length) throw new RenderError(`${missing.length} frames used by this edit are missing or damaged, starting with ${missing[0]}. Render the film first.`);
  await fsp.mkdir(path.dirname(target), { recursive: true });
  const dir = await fsp.mkdtemp(path.join(path.dirname(target), '.edit-'));
  try {
    // The new order as links to the finished frames. Only fades make new pictures.
    const from = (n: number) => path.join(frames, frameName(n)); const to = (n: number) => path.join(dir, frameName(n));
    for (const c of cuts) {
      if (c.hold) notes.push(`"${film.scenes[c.scene].sceneId}" no longer follows the scene it was blended with, so its first ${(c.hold / fps).toFixed(2)} s hold one still picture`);
      for (let i = 0; i < c.count; i++) await fsp.symlink(from(c.src + Math.max(i, c.hold)), to(c.at + i));
    }
    for (const [i, c] of cuts.entries()) if (c.fade) { signal?.throwIfAborted(); await fade(c, cuts[i - 1]); }
    async function fade(c: Cut, before?: Cut) {
      const under = before ? ['-loop', '1', '-framerate', String(fps), '-i', to(before.at + before.count - 1)] : ['-f', 'lavfi', '-i', `color=black:s=${width}x${height}:r=${fps}`];
      const made = path.join(dir, `fade${c.at}`); await fsp.mkdir(made);
      await ffmpeg([...under, '-framerate', String(fps), '-start_number', String(c.at), '-i', path.join(dir, 'f%06d.png'),
        '-filter_complex', `[0:v]format=gbrp[a];[1:v]format=gbrap,fade=t=in:s=0:n=${c.fade}:alpha=1[b];[a][b]overlay=format=gbrp:shortest=0,format=rgba`, '-frames:v', String(c.fade), '-start_number', '0', path.join(made, 'f%06d.png')], { signal });
      for (let i = 0; i < c.fade; i++) { await fsp.rm(to(c.at + i)); await fsp.rename(path.join(made, frameName(i)), to(c.at + i)); }
    }
    let sound: string | null = null;
    if (audio) { sound = path.join(dir, 'sound.wav'); await fsp.writeFile(sound, await cutSound()); } else if (cuts.some((c) => c.gain !== 1) || edit.music.gain !== 1) notes.push('This film has no sound, so volume changes do nothing');

    async function pcm(file: string) {
      const raw = path.join(dir, 'sound.raw'); await ffmpeg(['-i', path.resolve(projectDir, file), '-map', '0:a:0', '-f', 's16le', '-ac', '2', '-ar', String(RATE), raw], { signal });
      const b = await fsp.readFile(raw); await fsp.rm(raw); return new Int16Array(b.buffer, b.byteOffset, Math.floor(b.length / 4) * 2);
    }
    async function cutSound() {
      const mix = await pcm(audio!); const music = edit.music.gain; let rest: Int16Array | null = null; let k = 1;
      if (music !== 1 && !stems) notes.push('The music volume was not changed: this film has only one finished mix, without separate music');
      if (music !== 1 && stems) {
        // music = mix - rest, so this keeps the way the music steps back behind the voices. k undoes a different overall level.
        rest = await pcm(stems.rest); let a = 0; let b = 0; for (let i = 0; i < Math.min(rest.length, mix.length); i++) { a += mix[i] * rest[i]; b += rest[i] * rest[i]; }
        if (b > 0) k = Math.min(1.5, Math.max(0.3, a / b));
      }
      const at = (n: number) => Math.round((n / fps) * RATE); const total = at(count); const l = new Float32Array(total); const r = new Float32Array(total);
      for (const [i, c] of cuts.entries()) {
        const next = cuts[i + 1]; const start = at(c.at); const n = at(c.at + c.count) - start; const src = at(c.src);
        // A few milliseconds at every real cut, so that it does not click; longer when the picture fades.
        const ease = (x: Cut) => Math.round(RATE * Math.max(0.008, Math.min(0.25, x.fade / fps / 2))); const same = (x: Cut, y: Cut) => y.joined && x.gain === y.gain && !y.fade;
        const head = !i ? (c.joined && !c.fade ? 0 : ease(c)) : same(cuts[i - 1], c) ? 0 : ease(c); const tail = !next ? Math.round(RATE * 0.02) : same(c, next) ? 0 : ease(next);
        for (let s = 0; s < n; s++) {
          const g = (c.gain * Math.min(1, head ? s / head : 1, tail ? (n - s) / tail : 1)) / 32768; const o = (src + s) * 2;
          for (const [ch, side] of [l, r].entries()) { const m = mix[o + ch] ?? 0; side[start + s] = g * (rest ? music * m + (1 - music) * k * (rest[o + ch] ?? 0) : m); }
        }
      }
      let peak = 0; for (const side of [l, r]) for (const v of side) peak = Math.max(peak, Math.abs(v));
      if (peak > 0.99) { for (const side of [l, r]) for (let i = 0; i < total; i++) side[i] *= 0.99 / peak; notes.push(`The louder parts would have distorted, so the whole sound is ${(20 * Math.log10(peak / 0.99)).toFixed(1)} dB quieter`); }
      return wavBytes(l, r);
    }
    const cues = edit.subtitles.show ? moveCues(edit.subtitles.cues ?? film.subtitles, cuts, fps) : [];
    const made = path.join(dir, 'out.mp4');
    const info = await encodeSequence({ framesDir: dir, out: made, fps, count, width, height, audio: sound, subtitles: cues, reframe: reframe(width, height, edit.shape), grade: gradeOf(edit.grade?.mood, edit.grade?.amount), signal, onProgress });
    if (audio && !info.audio) throw new RenderError('The exported video has no sound');
    await fsp.rename(made, target);
    return { ...info, notes, cues };
  } finally { await fsp.rm(dir, { recursive: true, force: true }); }
}
