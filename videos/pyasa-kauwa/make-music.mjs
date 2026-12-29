// Background music made by code: node make-music.mjs  ->  audio/music.wav (music alone) and audio/mix-music.wav (with voice and effects)
// Raga Bhupali notes (C D E G A), to agree with the C major chime on the end title. The music dips under the voice.
import fs from 'node:fs';
import { SCENES, DURATION } from './timing.js';
const R = 44100, N = Math.round(DURATION * R), TAU = 2 * Math.PI;
const L = new Float32Array(N), Rt = new Float32Array(N), sendL = new Float32Array(N), sendR = new Float32Array(N);
let s = 11; const rnd = () => { s = (s * 16807) % 2147483647; return s / 1073741823.5 - 1; };
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const SA = [0, 2, 4, 7, 9], note = (d) => 60 + 12 * Math.floor(d / 5) + SA[((d % 5) + 5) % 5]; // scale step 0 = middle C, 5 = the C above
const add = (at, len, g, pan, wet, fn) => { const o = Math.round(at * R), n = Math.round(len * R), a = g * Math.cos((pan + 1) * Math.PI / 4), b = g * Math.sin((pan + 1) * Math.PI / 4);
  for (let i = 0; i < n && o + i < N; i++) { if (o + i < 0) continue; const v = fn(i / R, i); L[o + i] += a * v; Rt[o + i] += b * v; sendL[o + i] += a * v * wet; sendR[o + i] += b * v * wet; } };
/** A plucked string (Karplus-Strong), like a santoor. */
function pluck(at, midi, g, { pan = 0, len = 1.6, bright = 0.5, decay = 0.996, wet = 0.3 } = {}) {
  const T = R / hz(midi) - 0.5, P = Math.floor(T), fr = T - P, buf = new Float32Array(P + 1); let y = 0, sum = 0;
  for (let i = 0; i <= P; i++) { y += bright * (rnd() - y); buf[i] = y; sum += y; } for (let i = 0; i <= P; i++) buf[i] -= sum / (P + 1);
  let p = 0, last = 0;
  add(at, len, g, pan, wet, (t) => { const a = buf[p], b = buf[(p + 1) % (P + 1)], v = b + (a - b) * fr; buf[p] = decay * 0.5 * (v + last); last = v; p = (p + 1) % (P + 1); return v * 2.2 * Math.min(1, t / 0.002, (len - t) / 0.08); });
}
/** A bamboo flute: soft harmonics, breath, late vibrato and a slide from the previous note. */
function flute(at, midi, len, g, from = midi) {
  let ph = 0, n = 0; const f0 = hz(from), f1 = hz(midi);
  add(at, len + 0.12, g, 0.15, 0.55, (t) => { const vib = 0.006 * Math.min(1, Math.max(0, t - 0.25) * 3) * Math.sin(TAU * 5.1 * t), f = (f1 + (f0 - f1) * Math.exp(-t * 28)) * (1 + vib); ph += TAU * f / R; n += 0.25 * (rnd() - n);
    return (Math.sin(ph) + 0.22 * Math.sin(2 * ph) + 0.07 * Math.sin(3 * ph) + 0.1 * n) * Math.min(1, t / 0.07) * Math.min(1, Math.max(0, len + 0.12 - t) / 0.14); });
}
const tabla = { // low "ge" with its bend, ringing "na", dry "ti"
  ge: (at, g) => { let ph = 0; add(at, 0.5, g, -0.15, 0.1, (t) => { ph += TAU * (82 + 34 * Math.exp(-t * 16) + 12 * Math.min(1, t * 5)) / R; return Math.sin(ph) * Math.min(1, t / 0.004) * Math.exp(-t * 8); }); },
  na: (at, g) => add(at, 0.35, g, 0.2, 0.2, (t) => (Math.sin(TAU * 523 * t) + 0.5 * Math.sin(TAU * 1046 * t) + 0.3 * Math.sin(TAU * 1569 * t)) * 0.45 * Math.min(1, t / 0.002) * Math.exp(-t * 17)),
  ti: (at, g) => { let y = 0; add(at, 0.08, g, 0.25, 0.1, (t) => { y += 0.35 * (rnd() - y); return y * Math.exp(-t * 60); }); },
};
const drone = (at, len, g) => { for (const [m, k, pan] of [[48, 1, -0.4], [55, 0.6, 0.4], [60, 0.45, 0]]) { const f = hz(m);
  add(at, len, g * k, pan, 0.3, (t) => { let v = 0; for (let h = 1; h <= 6; h++) v += Math.sin(TAU * f * h * t * (1 + 0.0004 * h) + h) / h * (0.6 + 0.4 * Math.sin(TAU * (0.11 + 0.05 * h) * t + h)); return v * 0.35 * Math.min(1, t / 1.2, Math.max(0, len - t) / 1.2); }); } };

const [A, B, C, D] = SCENES.map((x) => x.start), beat = (k, n) => SCENES[k].frames / 30 / n;
drone(0, DURATION, 0.085);
{ const b = beat(0, 12); // heat: slow flute, a few low notes
  let prev = 9; for (const [k, d, n] of [[0.5, 4, 2], [2.5, 3, 1], [3.5, 2, 2], [6.5, 4, 1.5], [8, 5, 1], [9, 3, 2.6]]) { flute(A + k * b, note(d) + 12, n * b * 0.95, 0.13, note(prev > 5 ? d : prev) + 12); prev = d; }
  for (const [k, d] of [[0, -5], [3, -3], [6, -5], [9, -2]]) { pluck(A + k * b, note(d), 0.34, { pan: -0.2, len: 2.4, bright: 0.25 }); pluck(A + (k + 1.5) * b, note(d + 3), 0.18, { pan: 0.25, len: 2 }); } }
{ const b = beat(1, 20); // trying and failing: tiptoeing plucks
  const M = [0, null, 2, null, 3, null, 2, 1, 0, null, 2, null, 4, 3, 2, null, 0, null, 2, null, 3, null, 2, 1, -1, null, null, null, 1, 2, 3, null, 5, null, null, null, 5, 6, 7, null];
  M.forEach((d, i) => { if (d !== null) pluck(B + i * b / 2, note(d) + 12, 0.5, { pan: i % 4 ? 0.2 : -0.1, len: 0.6, bright: 0.45, decay: 0.99 }); });
  for (let i = 0; i < 14; i++) { pluck(B + i * b, note(i % 4 === 2 ? -3 : i % 2 ? -2 : -5), 0.55, { pan: -0.2, len: 0.7, bright: 0.3, decay: 0.993 }); if (i % 2) tabla.ti(B + i * b, 0.35); }
  for (const i of [0, 4, 8]) tabla.ge(B + i * b, 0.3); }
{ const b = beat(2, 20); // the idea works: the pattern fills up as the water climbs
  const O = [0, 2, 3, 5, 3, 2, 4, 3];
  for (let i = 0; i < 40; i++) { const u = i / 40; if (u < 0.3 && i % 2) continue; const up = i >= 32 ? i - 32 : 0; pluck(C + i * b / 2, note(O[i % 8] + up) + (u > 0.5 ? 12 : 0), 0.24 + 0.1 * u, { pan: 0.35 * Math.sin(i), len: 1.1, bright: 0.45 }); }
  for (let i = 0; i < 20; i += 2) pluck(C + i * b, note([-5, -5, -3, -2, -1][i / 4 | 0]), 0.34, { pan: -0.2, len: 1.6, bright: 0.3 });
  for (let i = 4; i < 20; i++) { if (i % 4 === 0) tabla.ge(C + i * b, 0.34); else if (i % 2 === 0) tabla.na(C + i * b, 0.12); if (i >= 12) tabla.ti(C + (i + 0.5) * b, 0.4); } }
{ const b = beat(3, 16); // he drinks: the full tune, then it settles under the title
  let prev = 5; for (const [k, d, n] of [[0, 5, 1], [1, 7, 1], [2, 8, 1.5], [3.5, 7, 0.5], [4, 6, 1], [5, 5, 1], [6, 7, 1.8], [8, 8, 1], [9, 9, 0.5], [9.5, 8, 0.5], [10, 7, 1], [11, 6, 0.8], [11.8, 5, 3.4]]) { flute(D + k * b, note(d), n * b * 0.96, 0.14, note(prev)); prev = d; }
  for (let i = 0; i < 24; i++) pluck(D + i * b / 2, note([0, 3, 5, 3, 2, 3, 5, 4][i % 8]), 0.2, { pan: 0.35 * Math.sin(i), len: 1.1 });
  for (let i = 0; i < 12; i++) { pluck(D + i * b, note(i % 4 === 2 ? -2 : -5), i % 2 ? 0.14 : 0.32, { pan: -0.2, len: 1.6, bright: 0.3 }); if (i % 4 === 0 || i % 4 === 2) tabla.ge(D + i * b, 0.32); else tabla.na(D + i * b, 0.13); tabla.ti(D + (i + 0.5) * b, 0.35); }
  for (const [i, d] of [-5, -2, 0, 2, 5].entries()) pluck(D + 12 * b + i * 0.05, note(d), 0.3, { len: 3, pan: (i - 2) * 0.2 }); }

// a small room
for (const [src, out, k] of [[sendL, L, 1], [sendR, Rt, 1.03]]) { const wet = new Float32Array(N);
  for (const [d, g] of [[0.0297, 0.8], [0.0371, 0.78], [0.0411, 0.76], [0.0437, 0.74]]) { const n = Math.round(d * k * R), c = new Float32Array(N); let y = 0; for (let i = 0; i < N; i++) { y += 0.55 * ((i >= n ? c[i - n] : 0) - y); c[i] = src[i] + g * y; wet[i] += 0.25 * c[i]; } }
  for (const d of [0.005, 0.0017]) { const n = Math.round(d * k * R), x = Float32Array.from(wet); for (let i = 0; i < N; i++) wet[i] = -0.7 * x[i] + (i >= n ? x[i - n] + 0.7 * wet[i - n] : 0); }
  for (let i = 0; i < N; i++) out[i] += 0.5 * wet[i]; }

const wav = (f) => { const b = fs.readFileSync(new URL(f, import.meta.url)), ch = b.readUInt16LE(22), p = b.indexOf('data') + 8; return Float32Array.from({ length: ((b.length - p) >> 1) / ch }, (_, i) => b.readInt16LE(p + i * 2 * ch) / 32768); };
const save = (f, a, b2) => { const b = Buffer.alloc(44 + N * 4); b.write('RIFF', 0); b.writeUInt32LE(36 + N * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(R, 24); b.writeUInt32LE(R * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(N * 4, 40);
  for (let i = 0; i < N; i++) { b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, a[i])) * 32767), 44 + i * 4); b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, b2[i])) * 32767), 46 + i * 4); } fs.writeFileSync(new URL(f, import.meta.url), b); };

// dip under the voice: quick down, slow up
const speech = new Float32Array(N); SCENES.forEach((sc, k) => { const w = wav(`./audio/n${k + 1}.wav`), o = Math.round(sc.from * R), p = Math.round(sc.start * R), n = Math.round((sc.to - sc.from) * R); for (let i = 0; i < n && p + i < N; i++) speech[p + i] = Math.abs(w[o + i] ?? 0); });
const LOUD = 0.75, UNDER = 0.27; let env = 0, gain = LOUD; const ahead = Math.round(0.12 * R);
for (let i = 0; i < N; i++) { env = Math.max(speech[i + ahead] ?? 0, env * Math.exp(-1 / (0.18 * R))); const want = env > 0.035 ? UNDER : LOUD; gain += (want - gain) * (1 - Math.exp(-1 / ((want < gain ? 0.06 : 0.45) * R))); const t = i / R, g = gain * Math.min(1, t / 0.4, (DURATION - t) / 1.4); L[i] *= g; Rt[i] *= g; }
save('./audio/music.wav', L, Rt);
const mix = wav('./audio/mix.wav'); let peak = 0; for (let i = 0; i < N; i++) { L[i] += mix[i] ?? 0; Rt[i] += mix[i] ?? 0; peak = Math.max(peak, Math.abs(L[i]), Math.abs(Rt[i])); }
const g = Math.min(1, 0.95 / peak); for (let i = 0; i < N; i++) { L[i] *= g; Rt[i] *= g; }
save('./audio/mix-music.wav', L, Rt); console.log(`audio/mix-music.wav ${DURATION.toFixed(2)} s, peak ${peak.toFixed(2)}`);
