// Mixes the four recordings with sound effects made by code: node make-audio.mjs  ->  audio/mix.wav
import fs from 'node:fs';
import { SCENES, DURATION, PLOPS, RAIN, GULPS } from './timing.js';
const R = 44100, N = Math.round(DURATION * R), out = new Float32Array(N);
let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 1073741823.5 - 1; };
const read = (f) => { const b = fs.readFileSync(new URL(f, import.meta.url)); const p = b.indexOf('data') + 8; return Float32Array.from({ length: (b.length - p) >> 1 }, (_, i) => b.readInt16LE(p + i * 2) / 32768); };
const put = (at, len, fn) => { const o = Math.round(at * R), n = Math.round(len * R); for (let i = 0; i < n; i++) if (o + i >= 0 && o + i < N) out[o + i] += fn(i / R, i / n); };
SCENES.forEach((sc, k) => { const w = read(`./audio/n${k + 1}.wav`), len = Math.min(sc.to - sc.from, w.length / R - sc.from), o = Math.round(sc.from * R);
  put(sc.start, len, (t) => 0.95 * (w[o + Math.round(t * R)] ?? 0) * Math.min(1, t / 0.02, (len - t) / 0.08)); });
const plop = (at, g, f = 420) => { let ph = 0;
  put(at, 0.32, (t) => { ph += 2 * Math.PI * (f + 900 * Math.max(0, t - 0.03) * 2.4) / R; return g * Math.sin(ph) * Math.min(1, t / 0.004) * Math.exp(-t * 15); });
  put(at, 0.12, (t) => g * 0.35 * rnd() * Math.exp(-t * 45));
  let p2 = 0; put(at + 0.11, 0.16, (t) => { p2 += 2 * Math.PI * (f * 1.9 + 2600 * t) / R; return g * 0.35 * Math.sin(p2) * Math.min(1, t / 0.004) * Math.exp(-t * 26); }); };
const noise = (at, len, g, k, env) => { let y = 0; put(at, len, (t, p) => { y += k * (rnd() - y); return g * y * env(t, p); }); };
const flap = (at, n = 4, g = 0.3) => { for (let i = 0; i < n; i++) noise(at + i * 0.12, 0.11, g, 0.12, (_, p) => Math.sin(Math.PI * p) ** 2); };
const [A, B, C, D] = SCENES.map((x) => x.start);
noise(0, DURATION, 0.05, 0.02, (t, p) => (0.7 + 0.3 * Math.sin(t * 0.9)) * Math.min(1, t, (1 - p) * 20));                                  // warm wind
flap(B + 2.3, 3); noise(B + 3.95, 0.35, 0.5, 0.05, (t) => Math.exp(-t * 14)); for (let i = 0; i < 9; i++) noise(B + 4.3 + i * 0.28, 0.16, 0.16, 0.3, (_, p) => Math.sin(Math.PI * p)); // push, scrabbling feet
noise(B + 7.55, 0.3, 0.7, 0.04, (t) => Math.exp(-t * 16));                                                                                  // sits down
[1100, 1650].forEach((f, i) => put(B + 9.15 + i * 0.09, 0.7, (t) => 0.07 * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 7)));                // notices
PLOPS.forEach((t) => plop(C + t, 0.5)); flap(C + 3.9, 4); flap(C + 5.0, 4); flap(C + 7.62, 3); flap(C + 8.35, 3);
RAIN.forEach((t, i) => { if (i % 4 === 0) plop(C + t, 0.13, 420 + i * 6); });
GULPS.forEach((t) => plop(D + t + 0.1, 0.16, 190)); flap(D + 4.6, 5);
[523, 659, 784, 1047].forEach((f, i) => put(D + 7.75 + i * 0.13, 2, (t) => 0.06 * (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t)) * Math.min(1, t / 0.01) * Math.exp(-t * 2.6)));
let peak = 0; for (const v of out) peak = Math.max(peak, Math.abs(v));
const g = Math.min(1, 0.89 / peak), b = Buffer.alloc(44 + N * 2);
b.write('RIFF', 0); b.writeUInt32LE(36 + N * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
b.writeUInt32LE(R, 24); b.writeUInt32LE(R * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(N * 2, 40);
out.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * g)) * 32767), 44 + i * 2));
fs.writeFileSync(new URL('./audio/mix.wav', import.meta.url), b);
console.log(`audio/mix.wav ${DURATION.toFixed(2)} s, peak ${peak.toFixed(2)}`);
