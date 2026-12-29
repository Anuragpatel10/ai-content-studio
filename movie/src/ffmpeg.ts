/** ffmpeg from ffmpeg-static: a spawn helper and a file check. There is no ffprobe, so the check reads what ffmpeg prints. */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const FFMPEG: string = process.env.FFMPEG_BIN || require('ffmpeg-static');

export class VideoError extends Error {}
export interface RunOptions { cwd?: string; signal?: AbortSignal; onSec?: (sec: number) => void }

/** Run ffmpeg to the end. Returns the last part of what it printed. */
export function ffmpeg(args: string[], { cwd, signal, onSec }: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-y', '-progress', 'pipe:1', ...args], { cwd, signal, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = ''; let tail = '';
    child.stdout.setEncoding('utf8').on('data', (d: string) => {
      tail = (tail + d).slice(-600);
      const m = [...d.matchAll(/out_time_us=(\d+)/g)].at(-1);
      if (m) onSec?.(Number(m[1]) / 1e6);
    });
    child.stderr.setEncoding('utf8').on('data', (d: string) => { err = (err + d).slice(-8000); });
    child.on('error', (e) => reject(e.name === 'AbortError' ? e : new VideoError(`ffmpeg could not start: ${e.message}`)));
    child.on('close', (code) => {
      if (code === 0) return resolve(`${err}\n${tail}`);
      return reject(new VideoError(/No space left/i.test(err) ? 'The disk is full.' : `ffmpeg stopped with an error: ${err.trim().split('\n').slice(-4).join(' | ')}`));
    });
  });
}

export interface Probe {
  duration: number; bytes: number; frames: number | null;
  video: { codec: string; width: number; height: number; fps: number; pixelFormat: string } | null;
  audio: { codec: string; rate: number } | null; subtitles: boolean;
}

/** What is really in a media file. `count` decodes every frame, which also proves the file is not damaged. */
export async function probe(file: string, { count = true, signal }: { count?: boolean; signal?: AbortSignal } = {}): Promise<Probe> {
  const { size } = await fs.stat(file);
  // With no output ffmpeg only describes the file, and exits with an error.
  const info = await new Promise<string>((resolve, reject) => {
    const child = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-i', file], { signal, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.setEncoding('utf8').on('data', (d: string) => { err += d; });
    child.on('error', reject);
    child.on('close', () => resolve(err));
  });
  const d = info.match(/Duration: (\d+):(\d+):([\d.]+)/);
  if (!d) throw new VideoError(`${file} is not a media file that ffmpeg can read`);
  const v = info.match(/Stream #.*Video: (\w+).*/); const a = info.match(/Stream #.*Audio: (\w+).*?(\d+) Hz/);
  const size2 = v?.[0].match(/, (\d{2,5})x(\d{2,5})/); const fps = v?.[0].match(/([\d.]+) fps/); const pix = v?.[0].match(/\b(yuvj?\d{3}p\w*|gbrp|rgb24|rgba)\b/);
  let frames: number | null = null;
  if (count && v) {
    const out = await ffmpeg(['-xerror', '-i', file, '-map', '0:v:0', '-fps_mode', 'passthrough', '-f', 'null', '-'], { signal });
    const n = [...out.matchAll(/^frame=\s*(\d+)/gm)].at(-1);
    frames = n ? Number(n[1]) : null;
  }
  return {
    duration: Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]), bytes: size, frames,
    video: v && size2 ? { codec: v[1], width: Number(size2[1]), height: Number(size2[2]), fps: Number(fps?.[1] ?? 0), pixelFormat: pix?.[1] ?? '' } : null,
    audio: a ? { codec: a[1], rate: Number(a[2]) } : null, subtitles: /Stream #.*Subtitle:/.test(info),
  };
}
