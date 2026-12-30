/** Sound files with ffmpeg: measuring, changing, joining and mixing. Every function writes a new file, so originals stay as they are. */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const FFMPEG = process.env.FFMPEG_BIN || createRequire(import.meta.url)('ffmpeg-static');
/** The studio's working format: 48 kHz, one channel, 16 bits. */
export const RATE = 48000;
export class AudioError extends Error {}

/** Run ffmpeg. Resolves to { out, err }: what it wrote to stdout, and its report. */
export function ffmpeg(args, { signal, input, okay = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-y', ...args].filter((a) => !(input && a === '-nostdin')), { signal, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    const out = []; let err = '';
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-20_000); });
    child.on('error', (e) => reject(e.name === 'AbortError' ? e : new AudioError('The sound tool (ffmpeg) could not start. Run "npm install" again.')));
    child.on('close', (code) => {
      if (code === 0 || okay) return resolve({ out: Buffer.concat(out), err });
      if (signal?.aborted) return reject(signal.reason);
      console.error('[audio]', err.trim().split('\n').slice(-6).join(' | '));
      return reject(new AudioError(/No space left/i.test(err) ? 'The disk is full. Free some space and try again.' : 'The sound file could not be processed.'));
    });
    if (input) { child.stdin.on('error', () => {}); child.stdin.end(input); }
  });
}

export function wav(pcm, rate = RATE, channels = 1) {
  const b = Buffer.alloc(44);
  b.write('RIFF'); b.writeUInt32LE(36 + pcm.length, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(channels, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * channels * 2, 28); b.writeUInt16LE(channels * 2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([b, pcm]);
}
/** A file that is only half written is never seen under its own name. */
export async function save(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const part = `${file}.${process.pid}.part`;
  try { await fs.writeFile(part, data); await fs.rename(part, file); } finally { await fs.rm(part, { force: true }); }
}
/** The samples of any sound file, as 16-bit numbers. */
export async function decode(file, { rate = RATE, channels = 1, filters = [], signal } = {}) {
  const { out } = await ffmpeg(['-loglevel', 'error', '-i', file, '-vn', '-ac', String(channels), ...(filters.length ? ['-af', filters.join(',')] : []), '-ar', String(rate), '-f', 's16le', 'pipe:1'], { signal });
  return out;
}
export const secondsOf = (pcm, rate = RATE, channels = 1) => Math.round((pcm.length / 2 / channels / rate) * 1000) / 1000;

/** What the file itself says: format, sample rate, channels, length. */
export async function describeFile(file, { signal } = {}) {
  const { err } = await ffmpeg(['-i', file], { signal, okay: true });
  const a = err.match(/Stream #.*Audio: (\w+).*?(\d+) Hz, ([\w.]+)/);
  if (!a) throw new AudioError('This file has no sound that the studio can read. Use WAV, MP3, M4A, OGG or WebM.');
  const d = err.match(/Duration: (\d+):(\d+):([\d.]+)/);
  return { codec: a[1], rate: Number(a[2]), channels: a[3] === 'mono' ? 1 : a[3] === 'stereo' ? 2 : Number.parseInt(a[3], 10) || 2, sec: d ? d[1] * 3600 + d[2] * 60 + Number(d[3]) : null };
}

const dB = (x) => (x > 0 ? 20 * Math.log10(x) : -120);
/** Loudness, noise, silence and clipping, worked out from the samples in steps of 20 ms. */
export function measure(pcm, rate = RATE) {
  const x = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
  const step = Math.round(rate / 50); const levels = []; let peak = 0; let clipped = 0; let run = 0;
  for (let i = 0; i < x.length; i += step) {
    let sum = 0; const end = Math.min(x.length, i + step);
    for (let j = i; j < end; j++) {
      const a = Math.abs(x[j]); if (a > peak) peak = a; sum += a * a;
      if (a >= 32700) { run++; if (run === 3) clipped += 3; else if (run > 3) clipped++; } else run = 0; // a single full sample is only a loud one
    }
    levels.push(dB(Math.sqrt(sum / (end - i)) / 32768));
  }
  const sorted = levels.toSorted((a, b) => a - b); const at = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? -120;
  const loud = at(0.9); const floor = Math.max(-90, at(0.08)); const quiet = Math.max(-55, loud - 30);
  const speaking = levels.map((l) => l > quiet);
  const first = speaking.indexOf(true); const last = speaking.lastIndexOf(true);
  let gap = 0; let longest = 0;
  for (let i = Math.max(0, first); i <= last; i++) { gap = speaking[i] ? 0 : gap + 1; if (gap > longest) longest = gap; }
  const r = (n) => Math.round(n * 10) / 10;
  return {
    sec: secondsOf(pcm, rate), peakDb: r(dB(peak / 32768)), levelDb: r(loud), noiseDb: r(floor), snrDb: r(loud - floor), clippedPct: Math.round((clipped / Math.max(1, x.length)) * 1e4) / 100,
    silencePct: Math.round((speaking.filter((s) => !s).length / Math.max(1, speaking.length)) * 100), leadSec: first < 0 ? null : first / 50, tailSec: last < 0 ? null : (levels.length - 1 - last) / 50, gapSec: longest / 50,
  };
}

/** Points for drawing the sound, 0–100. */
export function peaks(pcm, n = 240) {
  const x = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2)); const size = Math.max(1, Math.floor(x.length / n));
  return Array.from({ length: Math.min(n, x.length) }, (_, i) => { let m = 0; for (let j = i * size; j < Math.min(x.length, (i + 1) * size); j++) { const a = Math.abs(x[j]); if (a > m) m = a; } return Math.round((m / 32768) * 100); });
}

/** The middle pitch of a voice in Hz, or null when nothing is voiced. Enough to tell a deep voice from a high one. */
export function pitchOf(pcm, rate = 48000) {
  const step = Math.round(rate / 8000); const hz = rate / step; const n = Math.floor(pcm.length / 2 / step); const x = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < step; k++) s += pcm.readInt16LE((i * step + k) * 2); x[i] = s / step / 32768; }
  const size = Math.round(hz * 0.05); const found = [];
  for (let at = 0; at + size * 3 < n && found.length < 400; at += size) {
    let power = 0; for (let i = 0; i < size; i++) power += x[at + i] ** 2;
    if (power / size < 1e-4) continue;
    const score = [];
    for (let lag = Math.floor(hz / 450); lag <= hz / 70; lag++) { let sum = 0; let other = 0; for (let i = 0; i < size; i++) { sum += x[at + i] * x[at + i + lag]; other += x[at + i + lag] ** 2; } score.push([lag, sum / Math.sqrt(power * other || 1)]); }
    const top = Math.max(...score.map((s) => s[1])); if (top < 0.6) continue;
    const first = score.findIndex((s) => s[1] > top * 0.92); let best = first; while (score[best + 1]?.[1] > score[best][1]) best++; // the first strong peak: its multiples match too
    found.push(hz / score[best][0]);
  }
  return found.length < 5 ? null : found.sort((a, b) => a - b)[found.length >> 1];
}

/** Find what is wrong with a recording that a voice should be copied from. `problems` stop it, `advice` does not. */
export function judgeReference(info, m) {
  const problems = []; const advice = [];
  if (m.leadSec === null || m.levelDb < -50) problems.push('This recording is silent or far too quiet. Record it again, closer to the microphone.');
  else {
    if (m.sec < 3) problems.push(`This recording is ${m.sec.toFixed(1)} seconds long. At least 3 seconds are needed, and 8 to 20 seconds work best.`);
    else if (m.sec < 6) advice.push(`It is only ${m.sec.toFixed(1)} seconds long. 8 to 20 seconds sound more like the person.`);
    if (m.clippedPct > 1) problems.push('The recording is badly distorted, because it was too loud. Record it again with the microphone further away.');
    else if (m.clippedPct > 0.02) advice.push('Some moments are distorted because they were too loud. A quieter recording copies better.');
    if (m.snrDb < 12) problems.push('There is too much background noise. Record in a quiet room without music.');
    else if (m.snrDb < 25) advice.push('There is some background noise, and the copy may pick it up.');
    if (m.silencePct > 60) advice.push('More than half of it is silence. Cut the pauses out.');
    if (m.levelDb < -35) advice.push('It is quiet. The studio makes it louder, but noise gets louder as well.');
  }
  if (info.rate < 16000) advice.push(`Its sample rate is ${info.rate} Hz, which sounds like a telephone. 16000 Hz or more is better.`);
  return { ok: !problems.length, problems, advice };
}

/** Get a recording ready for copying: one channel, no silence at the ends, an even level, at most 30 seconds. */
export async function prepareReference(from, to, { signal } = {}) {
  const trim = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.1';
  let pcm = await decode(from, { signal, filters: ['highpass=f=60', trim, 'areverse', trim, 'areverse'] });
  if (pcm.length > 30 * RATE * 2) pcm = pcm.subarray(0, 30 * RATE * 2);
  const m = measure(pcm);
  if (m.leadSec !== null) scale(pcm, 10 ** (Math.min(-20 - m.levelDb, -1.5 - m.peakDb) / 20));
  await save(to, wav(pcm));
  return secondsOf(pcm);
}
function scale(pcm, by) {
  const x = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
  for (let i = 0; i < x.length; i++) x[i] = Math.max(-32768, Math.min(32767, Math.round(x[i] * by)));
}

/** The changes for one line, in the order they are heard. Speed and pitch keep the voice's own colour. */
export function lineFilters({ speed = 1, pitch = 0, gain = 0, fadeIn = 0, fadeOut = 0, trimStart = 0, trimEnd = 0 }, sec) {
  const f = [];
  const end = Math.max(trimStart + 0.05, sec - trimEnd);
  if (trimStart > 0 || trimEnd > 0) f.push(`atrim=start=${trimStart}:end=${end.toFixed(3)}`, 'asetpts=PTS-STARTPTS');
  if (Math.abs(speed - 1) > 0.005 || pitch) f.push(`rubberband=tempo=${speed}:pitch=${(2 ** (pitch / 12)).toFixed(5)}:formant=preserved:pitchq=quality`);
  if (gain) f.push(`volume=${gain}dB`, 'alimiter=limit=0.97:level=false');
  const left = (end - trimStart) / speed;
  if (fadeIn > 0) f.push(`afade=t=in:d=${Math.min(fadeIn, left)}`);
  if (fadeOut > 0) f.push(`afade=t=out:st=${Math.max(0, left - fadeOut).toFixed(3)}:d=${Math.min(fadeOut, left)}`);
  return f;
}
/** Bring speech to one level: -16 LUFS needs three seconds to measure, so short lines are set by their loud parts instead. */
export function level(pcm, target = -18) {
  const m = measure(pcm);
  if (m.leadSec !== null) scale(pcm, 10 ** (Math.min(target - m.levelDb, -1.2 - m.peakDb) / 20));
  return pcm;
}
/** Cut silence off both ends, leaving a breath so that no sound is lost. */
export function tidy(pcm, rate = RATE, keep = 0.06) {
  const m = measure(pcm, rate);
  if (m.leadSec === null) return pcm;
  const from = Math.max(0, Math.round((m.leadSec - keep) * rate)) * 2; const to = pcm.length - Math.max(0, Math.round((m.tailSec - keep * 2) * rate)) * 2;
  return pcm.subarray(from, Math.max(from + 2, to));
}
export const silence = (sec, rate = RATE) => Buffer.alloc(Math.max(0, Math.round(sec * rate)) * 2);

/** Put lines one after another with their pauses. Returns the samples and when each line starts. */
export async function join(lines, { rate = RATE, signal } = {}) {
  const parts = []; const starts = []; let at = 0;
  const add = (b) => { parts.push(b); at += b.length; };
  for (const l of lines) {
    add(silence(l.pauseBefore ?? 0, rate));
    starts.push(at / 2 / rate);
    add(await decode(l.file, { rate, signal }));
    add(silence(l.pauseAfter ?? 0, rate));
  }
  return { pcm: Buffer.concat(parts), starts };
}

/** Lay music and effects under finished speech. Music goes down by itself while someone speaks. */
export async function mix(voice, { music, effects = [], normalise = true }, { signal } = {}) {
  const sec = secondsOf(await fs.readFile(voice).then((b) => b.subarray(44)));
  const inputs = ['-i', voice]; const chain = []; const heard = [];
  chain.push(`[0:a]aresample=${RATE},aformat=channel_layouts=mono${music?.file && music.duck !== false ? ',asplit=2[v][key]' : '[v]'}`); heard.push('[v]');
  if (music?.file) {
    inputs.push('-stream_loop', '-1', '-i', music.file);
    chain.push(`[1:a]aresample=${RATE},aformat=channel_layouts=mono,atrim=0:${sec},volume=${(music.volume ?? 25) / 100},afade=t=in:d=${Math.min(1.5, sec / 4)},afade=t=out:st=${Math.max(0, sec - 2)}:d=${Math.min(2, sec)}${music.duck !== false ? '[m0]' : '[m]'}`);
    if (music.duck !== false) chain.push('[m0][key]sidechaincompress=threshold=0.03:ratio=6:attack=30:release=500[m]');
    heard.push('[m]');
  }
  effects.forEach((e, i) => {
    inputs.push('-i', e.file); const n = inputs.filter((x) => x === '-i').length - 1; const ms = Math.max(0, Math.round(e.at * 1000));
    chain.push(`[${n}:a]aresample=${RATE},aformat=channel_layouts=mono,volume=${(e.volume ?? 60) / 100},adelay=${ms}:all=1[e${i}]`); heard.push(`[e${i}]`);
  });
  // loudnorm works at 192 kHz inside, so the rate is set again after it.
  chain.push(`${heard.join('')}amix=inputs=${heard.length}:duration=first:normalize=0${normalise && sec >= 5 ? ',loudnorm=I=-16:TP=-1.5:LRA=11' : ''},alimiter=limit=0.97:level=false,aresample=${RATE}[out]`);
  const { out } = await ffmpeg(['-loglevel', 'error', ...inputs, '-filter_complex', chain.join(';'), '-map', '[out]', '-t', String(sec), '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'], { signal });
  return out;
}

/** A copy for downloading. */
export async function exportAs(file, to, { format = 'wav', rate = RATE, channels = 1, signal } = {}) {
  await ffmpeg(['-loglevel', 'error', '-i', file, '-vn', '-ac', String(channels), '-ar', String(rate), ...(format === 'mp3' ? ['-c:a', 'libmp3lame', '-b:a', '192k'] : ['-c:a', 'pcm_s16le']), '-f', format, to], { signal });
}
