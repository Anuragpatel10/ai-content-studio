/** Makes the finished MP4 on this computer with ffmpeg: scene pictures with a slow move, the recorded voices and captions. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { cube, gradeOf } from '../../../movie/src/grade.ts';
import { ROOT, UPLOADS } from '../core/lib.js';
import { cues, timing } from './speech/timing.js';
import { AUDIO, lineOf, recorded, track } from './voice.js';

const require = createRequire(import.meta.url);
const FFMPEG = process.env.FFMPEG_BIN || require('ffmpeg-static');
const FONT = require.resolve('@expo-google-fonts/noto-sans-devanagari/700Bold/NotoSansDevanagari_700Bold.ttf');
export const RENDERS = process.env.RENDERS_DIR || path.join(ROOT, '.data', 'renders');
const FPS = 30;
const SHORT_SIDE = Number(process.env.RENDER_SIZE) || 1080;

export class RenderError extends Error {}
export const rendererStatus = () => ({ state: FFMPEG && fs.existsSync(FFMPEG) ? 'ready' : 'missing', name: 'ffmpeg' });
export const size = (format) => { const long = Math.round((SHORT_SIDE * 16) / 9 / 2) * 2; return format === 'short' ? [SHORT_SIDE, long] : [long, SHORT_SIDE]; };

function ffmpeg(args, { cwd, signal, onSec }) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-progress', 'pipe:1', ...args], { cwd, signal, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { const m = [...d.matchAll(/out_time_us=(\d+)/g)].at(-1); if (m) onSec?.(Number(m[1]) / 1e6); });
    child.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-2000); });
    child.on('error', (e) => reject(e.name === 'AbortError' ? e : new RenderError('The video encoder could not start. Run "npm install" again.')));
    child.on('close', (code) => {
      if (!code) return resolve();
      console.error('[render]', err.trim());
      return reject(new RenderError(/No space left/i.test(err) ? 'The disk is full. Free some space and try again.' : 'The video could not be made. Try again.'));
    });
  });
}

/** Delete a finished file that is no longer wanted. */
export const removeRender = (file) => fsp.unlink(path.join(RENDERS, path.basename(file))).catch(() => {});

/** Captions without signs that the font cannot draw or that have a meaning in a caption file. */
export const plain = (text) => text.replace(/[{}\\\p{Extended_Pictographic}\uFE0F]/gu, '');
/** Cut narration into short captions. Each gets the time in which its words are spoken, or its share of the time when that is not known. */
export function captions(text, sec, max, timed) {
  const parts = [];
  for (const phrase of plain(text).split(/(?<=[।?!.,;:—])\s+|\n+/)) {
    const len = [...phrase].length;
    const even = len / Math.ceil(len / max); // lines of similar length, so no word is left alone
    let line = '';
    for (const w of phrase.split(/\s+/).filter(Boolean)) {
      if (line && ([...line].length + [...w].length + 1 > max || [...line].length >= even)) { parts.push(line); line = w; } else line = line ? `${line} ${w}` : w;
    }
    if (line) parts.push(line);
  }
  // Join neighbours that fit together, so single words do not flash by.
  const out = [];
  for (const p of parts) { if (out.length && [...out.at(-1)].length + [...p].length + 1 <= max) out[out.length - 1] += ` ${p}`; else out.push(p); }
  const spoken = cues(out, timed, sec);
  if (spoken) return spoken;
  const total = out.reduce((a, p) => a + [...p].length, 0) || 1;
  let at = 0;
  return out.map((t) => { const from = at; at += ([...t].length / total) * sec; return { text: t, from, to: at }; });
}

const stamp = (s) => { const c = Math.round(s * 100); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, '0')}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`; };
function ass(list, [w, h], vertical) {
  const font = Math.round(vertical ? w * 0.1 : h * 0.085);
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${w}
PlayResY: ${h}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: C,Noto Sans Devanagari,${font},&H00FFFFFF,&H00FFFFFF,&H00140D08,&H90000000,-1,0,0,0,100,100,0,0,1,${(font * 0.09).toFixed(1)},${(font * 0.03).toFixed(1)},2,${Math.round(w * 0.07)},${Math.round(w * 0.07)},${Math.round(h * (vertical ? 0.2 : 0.06))},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${list.map((c) => `Dialogue: 0,${stamp(c.from)},${stamp(c.to)},C,,0,0,0,,${c.text}`).join('\n')}
`;
}

/** Slow moves, alternating so neighbouring scenes differ. The picture is enlarged first, which keeps the motion smooth. */
function move(i, frames, [w, h]) {
  const p = `(on/${Math.max(1, frames - 1)})`;
  const [z, x, y] = [
    [`1+0.10*${p}`, 'iw/2-iw/zoom/2', 'ih/2-ih/zoom/2'],
    ['1.10', `(iw-iw/zoom)*${p}`, 'ih/2-ih/zoom/2'],
    [`1.10-0.10*${p}`, 'iw/2-iw/zoom/2', 'ih/2-ih/zoom/2'],
    ['1.10', `(iw-iw/zoom)*(1-${p})`, 'ih/2-ih/zoom/2'],
  ][i % 4];
  return `zoompan=z='${z}':x='${x}':y='${y}':d=${frames}:s=${w}x${h}:fps=${FPS}`;
}

/** Render a video whose scenes all have pictures and recorded voices. `onProgress` gets 0–1 and the scene number. */
export async function render(video, words, { name, signal, pause, onProgress }) {
  const scenes = video.scenes;
  const dir = path.join(RENDERS, `tmp-${name}`);
  await fsp.rm(dir, { recursive: true, force: true });
  await fsp.mkdir(dir, { recursive: true });
  const dim = size(video.format);
  const [w, h] = dim;
  const vertical = video.format === 'short';
  const total = scenes.reduce((a, s) => a + s.durationSec, 0);
  try {
    await fsp.copyFile(FONT, path.join(dir, 'font.ttf'));
    const grade = gradeOf(video.setup?.grade);
    if (grade) await fsp.writeFile(path.join(dir, 'grade.cube'), cube(grade));
    let done = 0;
    for (const [i, s] of scenes.entries()) {
      await pause?.();
      const picture = path.join(UPLOADS, path.basename(s.art || 'none'));
      if (!fs.existsSync(picture)) throw new RenderError(`The picture for scene ${i + 1} is missing. Make a new one or upload it again.`);
      const frames = Math.round(s.durationSec * FPS);
      const voice = await recorded(lineOf(s), words);
      const chain = [...(grade ? ['format=gbrp', 'lut3d=file=grade.cube'] : []), `scale=${w * 2}:${h * 2}:force_original_aspect_ratio=increase`, `crop=${w * 2}:${h * 2}`, 'setsar=1', move(i, frames, dim)];
      if (video.setup?.captions !== 'Off' && s.narration.trim()) {
        const timed = voice && await timing(path.join(AUDIO, path.basename(voice.url)), plain(s.narration), { rules: words, signal });
        const list = captions(s.narration, Math.min(s.durationSec, voice?.sec ?? s.durationSec), vertical ? 28 : 56, timed);
        await fsp.writeFile(path.join(dir, `${i}.ass`), ass(list, dim, vertical));
        chain.push(`ass=${i}.ass:fontsdir=.`);
      }
      chain.push('format=yuv420p');
      await ffmpeg(['-i', picture, '-vf', chain.join(','), '-frames:v', String(frames), '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-threads', '6', `${i}.mp4`],
        { cwd: dir, signal, onSec: (sec) => onProgress?.(Math.min(0.97, ((done + Math.min(sec, s.durationSec)) / total) * 0.97), i + 1) });
      done += s.durationSec;
    }
    await fsp.writeFile(path.join(dir, 'list.txt'), scenes.map((_, i) => `file ${i}.mp4\n`).join(''));
    await pipeline((await track(scenes, words)).stream, fs.createWriteStream(path.join(dir, 'voice.wav')), { signal });
    // loudnorm measures three seconds at a time and fails on clips shorter than that.
    const gain = (video.mix?.voice ?? 100) / 100;
    await ffmpeg(['-f', 'concat', '-i', 'list.txt', '-i', 'voice.wav', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', `${total >= 5 ? 'loudnorm=I=-15:TP=-1.5:LRA=11,' : ''}volume=${gain},aresample=48000`,
      '-c:a', 'aac', '-b:a', '160k', '-t', String(total), '-movflags', '+faststart', 'out.mp4'], { cwd: dir, signal });
    const file = `${name}.mp4`;
    await fsp.rename(path.join(dir, 'out.mp4'), path.join(RENDERS, file));
    onProgress?.(1, scenes.length);
    return { file, bytes: (await fsp.stat(path.join(RENDERS, file))).size, sec: total, width: w, height: h, at: new Date() };
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
}
