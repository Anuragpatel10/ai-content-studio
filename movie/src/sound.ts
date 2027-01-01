/**
 * Sound effects, ambience and music made from code, and the final mix. Deterministic: the same film always sounds the same.
 * Everything is mono float at 48 kHz until the end, where ambience and music are spread a little in stereo.
 */
import fsp from 'node:fs/promises';
export const RATE = 48000;
export type Pcm = Float32Array;
const TAU = Math.PI * 2;
export function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const blank = (sec: number): Pcm => new Float32Array(Math.max(1, Math.round(sec * RATE)));
/** Add `src` into `out` at a time in seconds. */
export function lay(out: Pcm, src: Pcm, at: number, gain = 1) { const s = Math.round(at * RATE); for (let i = Math.max(0, -s); i < src.length && s + i < out.length; i++) out[s + i] += src[i] * gain; }
/** Noise through a low-pass and a high-pass. */
function noise(sec: number, low: number, high: number, r: () => number): Pcm {
  const o = blank(sec); const a = 1 - Math.exp((-TAU * low) / RATE); const b = 1 - Math.exp((-TAU * high) / RATE); let x = 0; let y = 0;
  for (let i = 0; i < o.length; i++) { x += a * (r() * 2 - 1 - x); y += b * (x - y); o[i] = x - y; }
  return o;
}
const shape = (p: Pcm, f: (t: number, u: number) => number) => { for (let i = 0; i < p.length; i++) p[i] *= f(i / RATE, i / p.length); return p; };
const bell = (hz: number, sec: number, parts = [1, 0.35, 0.12]) => { const o = blank(sec); for (let i = 0; i < o.length; i++) { const t = i / RATE; let v = 0; for (const [k, g] of parts.entries()) v += g * Math.sin(TAU * hz * [1, 2.01, 3.98][k] * t) * Math.exp(-t * (3 + k * 3)); o[i] = v * Math.min(1, t * 200); } return o; };

export const EFFECTS = {
  step: (r: () => number) => { const p = shape(noise(0.13, 900 + r() * 500, 120, r), (t) => Math.min(1, t * 300) * Math.exp(-t * 38)); return shape(p, () => 5); },
  chirp: (r: () => number) => { const n = 2 + Math.floor(r() * 4); const o = blank(n * 0.13 + 0.1); const f0 = 2600 + r() * 1500; for (let k = 0; k < n; k++) { const c = blank(0.09); let ph = 0; for (let i = 0; i < c.length; i++) { const u = i / c.length; ph += (TAU * (f0 + 700 * Math.sin(u * Math.PI) - 300 * u)) / RATE; c[i] = Math.sin(ph) * Math.sin(u * Math.PI) ** 2; } lay(o, c, k * 0.13 + r() * 0.02, 0.5); } return o; },
  flutter: (r: () => number, sec: number) => shape(noise(sec, 2600, 500, r), (t, u) => 1.4 * (0.5 + 0.5 * Math.sin(TAU * 11 * t)) ** 2 * Math.sin(Math.min(1, u * 1.0) * Math.PI)),
  /** A pebble that falls into water. */
  plop: (r: () => number) => { const o = blank(0.5); const f = 300 + r() * 90; let ph = 0; for (let i = 0; i < o.length; i++) { const t = i / RATE; ph += (TAU * f * (1 + 2.2 * Math.min(1, t / 0.11))) / RATE; o[i] = Math.sin(ph) * Math.min(1, t * 400) * Math.exp(-t * 17); } lay(o, shape(noise(0.16, 5000, 900, r), (t) => Math.exp(-t * 34)), 0, 1.4); return o; },
  hop: (_r: () => number) => { const o = blank(0.28); let ph = 0; for (let i = 0; i < o.length; i++) { const u = i / o.length; ph += (TAU * (260 + 330 * u)) / RATE; o[i] = Math.sin(ph) * Math.sin(Math.PI * u) * 0.8; } return o; },
  thud: (r: () => number) => { const o = shape(noise(0.6, 420, 40, r), (t) => 5 * Math.exp(-t * 15)); let ph = 0; for (let i = 0; i < o.length; i++) { const t = i / RATE; ph += (TAU * (95 - 40 * Math.min(1, t * 5))) / RATE; o[i] += Math.sin(ph) * Math.exp(-t * 11); } return o; },
  sparkle: (r: () => number) => { const o = blank(1.8); const scale = [1318.5, 1568, 1760, 2093, 2349.3, 2637]; for (let k = 0; k < 7; k++) lay(o, bell(scale[Math.floor(r() * scale.length)], 1, [1, 0.2, 0.05]), k * 0.09, 0.28); return o; },
};
/** Air moving past: for a change of scene in a motion film. */
export const whoosh = (r: () => number) => shape(noise(0.7, 1800, 250, r), (_t, u) => 1.6 * Math.sin(u * Math.PI) ** 3);
export type AmbienceKind = 'forest' | 'river' | 'village' | 'house' | 'mountains' | 'interior' | 'meadow' | 'school' | 'market';
export function ambience(kind: AmbienceKind, sec: number, seed: number): Pcm {
  const r = rng(seed); const o = blank(sec);
  const inside = kind === 'interior' || kind === 'house' || kind === 'school';
  const wind = shape(noise(sec, inside ? 250 : 520, 60, r), (t) => 0.55 + 0.45 * Math.sin(t * 0.7 + seed));
  lay(o, wind, 0, inside ? 0.25 : kind === 'mountains' ? 1.1 : 0.5);
  if (kind === 'river') {
    lay(o, shape(noise(sec, 3200, 350, r), (t) => 0.8 + 0.2 * Math.sin(t * 2.1)), 0, 0.55);
    for (let t = 0; t < sec; t += 0.05 + r() * 0.16) { const f = 500 + r() * 900; const b = blank(0.06); for (let i = 0; i < b.length; i++) { const u = i / b.length; b[i] = Math.sin((TAU * f * (1 + u * 0.6) * i) / RATE) * Math.sin(u * Math.PI); } lay(o, b, t, 0.05 * r()); }
  }
  // People talking far away, too low to understand: voices that go up and down in syllables. Many in a market, a few beside a classroom.
  const crowd = kind === 'market' ? 9 : kind === 'school' ? 3 : 0;
  for (let v = 0; v < crowd; v++) {
    const pitch = kind === 'school' ? 230 + r() * 90 : 105 + r() * 130; const vowel = 420 + r() * 380; const pace = 2.6 + r() * 1.8; const off = r() * 20; const loud = (kind === 'market' ? 0.045 : 0.02) * (0.5 + r() * 0.5); let turn = 0;
    for (let i = 0; i < o.length; i++) {
      const t = i / RATE + off; const says = Math.max(0, Math.sin(t * 0.55 + v * 1.9)) * Math.max(0, Math.sin(TAU * pace * t + 1.4 * Math.sin(t * 2.3))) ** 1.5; turn += (TAU * pitch * (1 + 0.10 * Math.sin(t * 1.7 + v) + 0.04 * Math.sin(t * 7.1))) / RATE;
      if (says > 0.001) { let s = 0; for (let h = 1; h <= 6; h++) s += Math.sin(turn * h) * Math.exp(-(((h * pitch - vowel) / 330) ** 2)); o[i] += s * says * loud; }
    }
  }
  if (!inside && kind !== 'mountains') for (let t = 0.5 + r(); t < sec - 0.6; t += 1.6 + r() * 2.8) lay(o, EFFECTS.chirp(r), t, 0.05 + r() * 0.08);
  return o;
}
/** A gentle music-box tune over soft chords, in C major pentatonic. */
export function music(sec: number, seed: number, mood: 'calm' | 'wonder' = 'calm'): Pcm {
  const r = rng(seed); const o = blank(sec); const beat = mood === 'wonder' ? 0.5 : 0.56; const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);
  const chords = [[48, 55, 64], [45, 52, 60], [53, 60, 69], [55, 62, 71]]; const tune = [72, 74, 76, 79, 81, 84];
  let k = 2;
  for (let n = 0; n * beat < sec; n++) {
    const t = n * beat;
    if (n % 8 === 0) for (const m of chords[(n / 8) % 4]) { const len = beat * 8 + 0.6; const pad = blank(len); for (let i = 0; i < pad.length; i++) { const u = i / RATE; pad[i] = (Math.sin(TAU * hz(m) * u) + 0.4 * Math.sin(TAU * hz(m) * 1.003 * u) + 0.15 * Math.sin(TAU * hz(m) * 2 * u)) * Math.min(1, u / 0.7) * Math.min(1, (len - u) / 0.7); } lay(o, pad, t, 0.05); }
    if (n % 2 === 0 || r() < 0.35) { k = Math.max(0, Math.min(tune.length - 1, k + Math.floor(r() * 3) - 1)); lay(o, bell(hz(n % 32 > 28 ? 72 : tune[k]), 1.6), t, n % 8 === 0 ? 0.2 : 0.14); }
  }
  return shape(o, (t) => Math.min(1, t / 0.8) * Math.min(1, (sec - t) / 1.6));
}

export async function readWav(file: string): Promise<{ pcm: Pcm; sec: number }> {
  const b = await fsp.readFile(file);
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') throw new Error(`${file} is not a WAV file`);
  let fmt = { type: 1, channels: 1, rate: RATE, bits: 16 }; let data: Buffer | null = null;
  for (let at = 12; at + 8 <= b.length;) {
    const id = b.toString('latin1', at, at + 4); const n = Math.min(b.readUInt32LE(at + 4), b.length - at - 8);
    if (id === 'fmt ') fmt = { type: b.readUInt16LE(at + 8), channels: b.readUInt16LE(at + 10), rate: b.readUInt32LE(at + 12), bits: b.readUInt16LE(at + 22) };
    if (id === 'data') data = b.subarray(at + 8, at + 8 + n);
    at += 8 + n + (n % 2);
  }
  if (!data || fmt.bits !== 16) throw new Error('Only 16-bit WAV files are supported');
  const frames = Math.floor(data.length / 2 / fmt.channels); const out = new Float32Array(Math.round((frames * RATE) / fmt.rate));
  const at = (i: number) => { let v = 0; for (let c = 0; c < fmt.channels; c++) v += data!.readInt16LE((Math.min(i, frames - 1) * fmt.channels + c) * 2); return v / fmt.channels / 32768; };
  if (frames) for (let i = 0; i < out.length; i++) { const x = (i * fmt.rate) / RATE; const k = Math.floor(x); out[i] = at(k) + (at(k + 1) - at(k)) * (x - k); }
  return { pcm: out, sec: frames / fmt.rate };
}
export function wavBytes(l: Pcm, r: Pcm = l): Buffer {
  const n = l.length; const b = Buffer.alloc(44 + n * 4);
  b.write('RIFF'); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, l[i])) * 32767), 44 + i * 4); b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, r[i])) * 32767), 46 + i * 4); }
  return b;
}
export interface Layer { pcm: Pcm; at: number; gain: number }
/** Voices stay on top: music and ambience get quieter while someone speaks. The result peaks at −1.5 dB. */
export function mixdown(sec: number, tracks: { voice: Layer[]; effects: Layer[]; ambience: Layer[]; music: Layer[] }): Buffer {
  const sum = (list: Layer[]) => { const o = blank(sec); for (const x of list) lay(o, x.pcm, x.at, x.gain); return o; };
  const voice = sum(tracks.voice); const fx = sum(tracks.effects); const amb = sum(tracks.ambience); const mus = sum(tracks.music);
  const l = blank(sec); const r = blank(sec); let env = 0; let peak = 0; const delay = Math.round(0.011 * RATE);
  for (let i = 0; i < l.length; i++) {
    const v = Math.abs(voice[Math.min(voice.length - 1, i + 2400)]); env += (v > env ? 0.002 : 0.00005) * (v - env);
    const duck = 1 - 0.65 * Math.min(1, env * 14);
    const late = i >= delay ? i - delay : 0; const mid = voice[i] + fx[i];
    l[i] = mid + (amb[i] + mus[i]) * duck; r[i] = mid + (amb[late] * 0.9 + mus[late]) * duck;
    peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
  }
  const g = peak > 0.84 ? 0.84 / peak : 1; const fade = Math.min(l.length, Math.round(0.4 * RATE));
  for (let i = 0; i < l.length; i++) { const e = g * Math.min(1, (l.length - i) / fade); l[i] *= e; r[i] *= e; }
  return wavBytes(l, r);
}
