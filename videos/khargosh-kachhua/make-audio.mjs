// The whole soundtrack, made by code: node make-audio.mjs  ->  audio/mix.wav (voice, effects and music) and audio/music.wav (music alone)
// Raga Bhupali notes (C D E G A). Instruments and mixing follow make-music.mjs of the crow film.
import fs from 'node:fs';
import { SCENES, VOICE, DURATION } from './timing.js';
const R = 44100, N = Math.round(DURATION * R), TAU = 2 * Math.PI;
let s = 17; const rnd = () => { s = (s * 16807) % 2147483647; return s / 1073741823.5 - 1; };
const hz = (m) => 440 * 2 ** ((m - 69) / 12), SA = [0, 2, 4, 7, 9], note = (d) => 60 + 12 * Math.floor(d / 5) + SA[((d % 5) + 5) % 5];
const bus = () => ({ L: new Float32Array(N), R: new Float32Array(N), sL: new Float32Array(N), sR: new Float32Array(N) }), music = bus(), fx = bus(); let B = music;
const add = (at, len, g, pan, wet, fn) => { const o = Math.round(at * R), n = Math.round(len * R), a = g * Math.cos((pan + 1) * Math.PI / 4), b = g * Math.sin((pan + 1) * Math.PI / 4);
  for (let i = 0; i < n && o + i < N; i++) { const v = fn(i / R, i / n); if (o + i < 0) continue; B.L[o + i] += a * v; B.R[o + i] += b * v; B.sL[o + i] += a * v * wet; B.sR[o + i] += b * v * wet; } };
// ---- instruments
function pluck(at, midi, g, { pan = 0, len = 1.6, bright = 0.5, decay = 0.996, wet = 0.3 } = {}) {
  const T = R / hz(midi) - 0.5, P = Math.floor(T), fr = T - P, buf = new Float32Array(P + 1); let y = 0, sum = 0;
  for (let i = 0; i <= P; i++) { y += bright * (rnd() - y); buf[i] = y; sum += y; } for (let i = 0; i <= P; i++) buf[i] -= sum / (P + 1);
  let p = 0, last = 0;
  add(at, len, g, pan, wet, (t) => { const a = buf[p], b = buf[(p + 1) % (P + 1)], v = b + (a - b) * fr; buf[p] = decay * 0.5 * (v + last); last = v; p = (p + 1) % (P + 1); return v * 2.2 * Math.min(1, t / 0.002, (len - t) / 0.08); }); }
function flute(at, midi, len, g, from = midi) { let ph = 0, n = 0; const f0 = hz(from), f1 = hz(midi);
  add(at, len + 0.12, g, 0.15, 0.55, (t) => { const vib = 0.006 * Math.min(1, Math.max(0, t - 0.25) * 3) * Math.sin(TAU * 5.1 * t), f = (f1 + (f0 - f1) * Math.exp(-t * 28)) * (1 + vib); ph += TAU * f / R; n += 0.25 * (rnd() - n);
    return (Math.sin(ph) + 0.22 * Math.sin(2 * ph) + 0.07 * Math.sin(3 * ph) + 0.1 * n) * Math.min(1, t / 0.07) * Math.min(1, Math.max(0, len + 0.12 - t) / 0.14); }); }
const ge = (at, g) => { let ph = 0; add(at, 0.5, g, -0.15, 0.1, (t) => { ph += TAU * (82 + 34 * Math.exp(-t * 16) + 12 * Math.min(1, t * 5)) / R; return Math.sin(ph) * Math.min(1, t / 0.004) * Math.exp(-t * 8); }); };
const na = (at, g) => add(at, 0.35, g, 0.2, 0.2, (t) => (Math.sin(TAU * 523 * t) + 0.5 * Math.sin(TAU * 1046 * t) + 0.3 * Math.sin(TAU * 1569 * t)) * 0.45 * Math.min(1, t / 0.002) * Math.exp(-t * 17));
const ti = (at, g) => { let y = 0; add(at, 0.08, g, 0.25, 0.1, (t) => { y += 0.35 * (rnd() - y); return y * Math.exp(-t * 60); }); };
const drone = (at, len, g) => { for (const [m, k, pan] of [[48, 1, -0.4], [55, 0.6, 0.4], [60, 0.45, 0]]) { const f = hz(m); add(at, len, g * k, pan, 0.3, (t) => { let v = 0; for (let h = 1; h <= 6; h++) v += Math.sin(TAU * f * h * t * (1 + 0.0004 * h) + h) / h * (0.6 + 0.4 * Math.sin(TAU * (0.11 + 0.05 * h) * t + h)); return v * 0.35 * Math.min(1, t / 1.0, Math.max(0, len - t) / 1.0); }); } };
const tune = (at, b, list, up, g = 0.13) => { let prev = list[0][1]; for (const [k, d, n] of list) { flute(at + k * b, note(d) + up, n * b * 0.95, g, note(prev) + up); prev = d; } };

// ---- music: one mood per part of the story. sec(from, to, about how long a beat should be) fits whole beats into it
const at = (sc, ph = 0, d = 0) => SCENES[sc - 1].start + (ph ? SCENES[sc - 1].ph[ph - 1] : 0) + d, end = (sc) => SCENES[sc - 1].start + SCENES[sc - 1].len;
const sec = (a, z, beat, fn) => { const n = Math.max(4, Math.round((z - a) / beat / 4) * 4); fn(a, (z - a) / n, n); };
const bass = (a, b, n, seq, g, every = 1, len = 0.9) => { for (let i = 0; i < n; i += every) pluck(a + i * b, note(seq[(i / every | 0) % seq.length]), g, { pan: -0.2, len, bright: 0.3, decay: 0.994 }); };
const arp = (a, b, n, seq, g, up = 0, len = 0.8) => { for (let i = 0; i < n * 2; i++) { const d = seq[i % seq.length]; if (d !== null) pluck(a + i * b / 2, note(d) + up, g, { pan: 0.35 * Math.sin(i), len, bright: 0.45 }); } };
drone(0, DURATION, 0.06);
sec(0, at(1, 2, -0.15), 0.3, (a, b, n) => { arp(a, b, n, [0, 3, 5, 3], 0.24, 12, 0.3); for (let i = 0; i < n; i++) { i % 2 ? na(a + i * b, 0.12) : ge(a + i * b, 0.32); } });          // the fast rabbit...
pluck(at(1, 2, -0.1), 45, 0.5, { len: 2 }); [4, 3, 2, 0].forEach((d, i) => pluck(at(1, 2) + 0.12 + i * 0.17, note(d), 0.34, { len: 0.5, decay: 0.99 }));                              // ...lost
tune(at(1, 3, -0.1), 0.42, [[0, 5, 1], [1, 7, 1], [2, 8, 1.6], [5, 7, 1], [6, 6, 2]], 0, 0.12); arp(at(1, 3, -0.1), 0.42, 8, [0, 3, 5, 3], 0.2);
sec(8.15, end(1), 0.47, (a, b, n) => { arp(a, b, n, [0, 2, 3, 5, 7, 5, 3, 2], 0.3, 0, 1.4); bass(a, b, n, [-5, -2], 0.4, 2); tune(a, b, [[0, 5, 1.5], [1.5, 7, 0.5], [2, 8, 3]], 0, 0.14); });
sec(at(2), end(2), 0.42, (a, b, n) => { arp(a, b, n, [0, null, 3, 5, null, 3, 2, null, 4, null, 3, 2, 3, null, 0, null], 0.34, 12, 0.5); bass(a, b, n, [-5, -2, -3, -2], 0.45); for (let i = 0; i < n; i++) { if (i % 4 === 0) ge(a + i * b, 0.3); if (i % 2) ti(a + i * b, 0.4); } });   // bouncy: Chiku
sec(at(3), end(3), 0.62, (a, b, n) => { bass(a, b, n, [-5, -3, -2, -3], 0.5, 1, 1.1); tune(a, b, [[0, 2, 2], [2, 3, 1], [3, 5, 2.5], [6, 4, 1], [7, 3, 1], [8, 2, 3]], 0, 0.15); });   // warm and slow: Dhiru
sec(at(4), end(4), 0.42, (a, b, n) => arp(a, b, n, [0, null, 2, null, 3, null, 2, 1, 0, null, 2, null, 4, 3, 2, null], 0.4, 12, 0.45)); sec(at(4), end(4), 0.42, (a, b, n) => bass(a, b, n, [-5, -2, -5, -3], 0.45, 1, 0.6));
sec(at(5), end(5), 0.6, (a, b, n) => { arp(a, b, n, [0, 2, 3, 5], 0.2, 0, 1.2); tune(a, b, [[2, 3, 1], [3, 5, 1.5], [5, 6, 1], [6, 5, 1], [7, 7, 3.5]], 0, 0.12); });
sec(at(6), end(6), 0.36, (a, b, n) => { arp(a, b, n, [5, 4, 3, null, 5, 4, 3, null, 7, 5, 4, 3, 2, null, 0, null], 0.36, 0, 0.4); for (let i = 0; i < n; i += 2) ge(a + i * b, 0.25); });
{ const a = at(7), z = at(7, 5); drone(a, z - a, 0.1); bass(a, 0.62, 5, [-5], 0.5); [2, 3, 4].forEach((k) => { ge(at(7, k), 0.55); pluck(at(7, k), note(-5), 0.5, { len: 0.8 }); pluck(at(7, k), note(k - 2) + 12, 0.35, { len: 0.8 }); }); for (let i = 0; i < 8; i++) ti(at(7, 4) + 0.25 + i * 0.075, 0.2 + i * 0.05); }
const chase = (a, z, beat, k = 1, up = 0) => sec(a, z, beat, (a, b, n) => { arp(a, b, n, [0, 0, 3, 2, 5, 3, 2, 3, 0, 0, 3, 5, 7, 5, 3, 2], 0.32 * k, 12 + up, 0.35); bass(a, b, n, [-5, -5, -2, -3], 0.5 * k, 1, 0.5); for (let i = 0; i < n; i++) { i % 2 ? na(a + i * b, 0.16 * k) : ge(a + i * b, 0.42 * k); ti(a + (i + 0.5) * b, 0.5 * k); } });
chase(at(7, 5), at(8, 3, -0.3), 0.3); [5, 4, 3, 2, 1, 0].forEach((d, i) => pluck(at(8, 3, -0.2) + i * 0.2, note(d), 0.34, { len: 0.8 }));
const steady = (a, z, k = 1) => sec(a, z, 0.43, (a, b, n) => { for (let i = 0; i < n; i++) { pluck(a + i * b, note([-5, -2, -3, -2][i % 4]), 0.5 * k, { pan: -0.2, len: 0.8, bright: 0.3 }); if (i % 2 === 0) ge(a + i * b, 0.32 * k); else ti(a + i * b, 0.4 * k); } tune(a, b, [[4, 2, 2], [6, 3, 1], [7, 5, 3], [11, 3, 1], [12, 2, 3]].filter((q) => q[0] + q[2] <= n), 0, 0.13 * k); }); // one step, and another
steady(at(9, 1, 0.6), end(9));
sec(at(10), at(10, 3, -0.3), 0.4, (a, b, n) => { arp(a, b, n, [0, null, 3, null, 2, null, 4, null], 0.36, 12, 0.5); bass(a, b, n, [-5, null, -3, null].map((d) => d ?? -5), 0.3, 2); });
const lull = (a, z, k = 1) => sec(a, z, 0.72, (a, b, n) => { arp(a, b, n, [0, 3, 5, 3, 2, 3, 4, 3], 0.2 * k, 0, 1.6); bass(a, b, n, [-5, -3], 0.3 * k, 4, 2.4); tune(a, b, [[0, 7, 1.5], [1.5, 6, 0.5], [2, 5, 2], [4, 6, 1], [5, 5, 1], [6, 3, 2.5]].filter((q) => q[0] + q[2] <= n), 0, 0.1 * k); });
lull(at(10, 3, -0.3), end(11), 1.15);
steady(at(12), end(12), 1.05);
sec(at(13), end(13), 0.62, (a, b, n) => { for (let i = 0; i < n * 2; i++) if (i % 2 === 0 || i % 8 === 7) pluck(a + i * b / 2, note([0, 0, 2, 0, 3, 0, 2, 1][i % 8]) + 12, 0.26, { pan: 0.2, len: 0.35, decay: 0.98 }); bass(a, b, n, [-5, -5, -3, -5], 0.35, 2, 0.8); });  // on tiptoe
lull(at(14), at(14, 3, -0.1), 0.8); [0, 2, 3, 5, 7, 8, 10].forEach((d, i) => pluck(at(14, 3) + i * 0.045, note(d), 0.35, { len: 1 })); ge(at(14, 3), 0.7);
sec(at(14, 4, -0.2), at(14, 5, -0.2), 0.45, (a, b, n) => { for (let i = 0; i < n * 2; i++) pluck(a + i * b / 2, note(-5), 0.42, { len: 0.4 }); for (let i = 0; i < n; i++) ge(a + i * b, 0.4); });
chase(at(14, 5, -0.2), end(15), 0.29, 1.05); { const a = at(16), z = at(16, 2, 0.25); for (let i = 0; i < 26; i++) { const q = (i / 26) ** 1.3; ge(a + (z - a) * i / 26, 0.08 + 0.26 * q); ti(a + (z - a) * i / 26, 0.2 + 0.4 * q); } flute(a, note(2), z - a, 0.12); flute(a, note(5), z - a, 0.1); }
const joy = (a, z, k = 1) => sec(a, z, 0.4, (a, b, n) => { arp(a, b, n, [0, 3, 5, 3, 2, 3, 5, 4], 0.27 * k, 0, 1.1); for (let i = 0; i < n; i++) { pluck(a + i * b, note(i % 4 === 2 ? -2 : -5), i % 2 ? 0.2 : 0.42, { pan: -0.2, len: 1.2, bright: 0.3 }); i % 2 ? na(a + i * b, 0.15 * k) : ge(a + i * b, 0.36 * k); ti(a + (i + 0.5) * b, 0.4 * k); } tune(a, b, [[0, 5, 1], [1, 7, 1], [2, 8, 1.5], [3.5, 7, 0.5], [4, 6, 1], [5, 5, 1], [6, 7, 1.8], [8, 8, 1], [9, 9, 0.5], [9.5, 8, 0.5], [10, 7, 1], [11, 6, 0.8], [12, 5, 2.5]].filter((q) => q[0] + q[2] <= n), 0, 0.15 * k); });
joy(at(16, 2, 0.25), end(16));
sec(at(17), end(17), 0.7, (a, b, n) => { arp(a, b, n, [0, 2, 3, 5, 3, 2], 0.22, 0, 1.6); bass(a, b, n, [-5, -3, -2, -3], 0.38, 2, 1.8); tune(a, b, [[0, 3, 1.5], [1.5, 2, 0.5], [2, 1, 1], [3, 0, 2], [6, 2, 1], [7, 3, 1], [8, 5, 3]], 0, 0.13); });
joy(at(18), DURATION - 2.6, 0.9); [-5, -2, 0, 2, 3, 5].forEach((d, i) => pluck(DURATION - 2.55 + i * 0.06, note(d), 0.36, { len: 2.5, pan: (i - 2) * 0.2 })); flute(DURATION - 2.55, note(5), 1.9, 0.13);

// ---- sound effects
B = fx;
const noise = (a, len, g, k, env, pan = 0) => { let y = 0; add(a, len, g, pan, 0.1, (t, p) => { y += k * (rnd() - y); return y * env(t, p); }); }, hump = (_, p) => Math.sin(Math.PI * p) ** 2;
const whoosh = (a, len = 0.6, g = 0.9) => { let y = 0, z = 0; add(a, len, g, 0, 0.2, (t, p) => { const k = 0.03 + 0.25 * Math.sin(Math.PI * p); y += k * (rnd() - y); z += 0.02 * (y - z); return (y - z) * Math.sin(Math.PI * p) ** 1.5; }); };
const feet = (a, z, step, g) => { for (let t = a; t < z; t += step) noise(t, 0.07, g, 0.12, (u) => Math.exp(-u * 60)); }, stepT = (a, z) => { for (let t = a; t < z; t += 0.43) noise(t, 0.12, 0.55, 0.06, (u) => Math.min(1, u / 0.01) * Math.exp(-u * 34)); };
const thud = (a, g = 0.7) => { let ph = 0; add(a, 0.35, g, 0, 0.15, (t) => { ph += TAU * (60 + 70 * Math.exp(-t * 25)) / R; return Math.sin(ph) * Math.exp(-t * 14); }); noise(a, 0.2, g * 0.7, 0.08, (t) => Math.exp(-t * 22)); };
const boing = (a, g = 0.22, f = 260) => { let ph = 0; add(a, 0.4, g, 0, 0.1, (t) => { ph += TAU * f * (1 + 0.9 * t + 0.12 * Math.sin(TAU * 22 * t)) / R; return Math.sin(ph) * Math.min(1, t / 0.01) * Math.exp(-t * 8); }); };
const chirp = (a, g = 0.05, f = 3200, pan = 0) => { for (let k = 0; k < 3; k++) { let ph = 0; add(a + k * 0.13, 0.09, g, pan, 0.4, (t, p) => { ph += TAU * (f + 900 * Math.sin(p * 5 + k)) / R; return Math.sin(ph) * Math.sin(Math.PI * p); }); } };
const caw = (a, g = 0.22) => { let ph = 0, y = 0; add(a, 0.3, g, 0.2, 0.25, (t, p) => { ph += TAU * (620 - 160 * p) / R; y += 0.4 * (rnd() - y); const v = Math.sin(ph) + 0.6 * Math.sin(2 * ph) + 0.5 * Math.sin(3 * ph); return Math.tanh(v * 1.6 + y) * (0.75 + 0.25 * Math.sin(TAU * 70 * t)) * Math.sin(Math.PI * Math.min(1, p * 1.05)) ** 0.6; }); };
const flaps = (a, n, g = 0.35) => { for (let i = 0; i < n; i++) noise(a + i * 0.12, 0.11, g, 0.12, hump, 0.2); };
const ding = (a, d, g = 0.08) => add(a, 1.2, g, 0.1, 0.4, (t) => (Math.sin(TAU * hz(note(d) + 12) * t) + 0.3 * Math.sin(TAU * 2.76 * hz(note(d) + 12) * t)) * Math.min(1, t / 0.003) * Math.exp(-t * 5));
noise(0, DURATION, 0.09, 0.02, (t, p) => (0.7 + 0.3 * Math.sin(t * 0.7)) * Math.min(1, t, (1 - p) * 60)); for (const t of [8.6, 10.3, 13.9, 21.8, 25.3, 29.4, 38.4, 44.4, 53.6, 55.2, 97.2, 100.9]) chirp(t, 0.05, 2900 + 500 * Math.sin(t), Math.sin(t * 3) * 0.7);
feet(0.05, at(1, 2, -0.2), 0.185, 0.5); boing(at(1, 2, 0.0), 0.2, 420); thud(8.15, 0.3); [5, 7, 8, 10].forEach((d, i) => ding(8.35 + i * 0.09, d));
[0.38, 0.78].forEach((t) => { boing(at(2) + t - 0.35, 0.16); }); feet(at(2, 2, -0.2), at(2, 3, -0.25), 0.185, 0.5); whoosh(at(2, 2, -0.25), 0.7, 0.7); ding(at(2, 3, 0.5), 10, 0.09); ding(at(2, 3, 0.62), 12, 0.07);
stepT(at(3), end(3)); feet(at(4, 3), end(4), 0.42, 0.35); thud(at(6, 0, 0.05), 0.5); feet(at(6, 0, 0.2), at(6, 2, -0.6), 0.24, 0.25);
[2, 3, 4].forEach((k) => ding(at(7, k), 5 + 0 * k, 0.12)); caw(at(7, 4, 0.42)); caw(at(7, 4, 0.7)); flaps(at(7, 4, -0.05), 6); whoosh(at(7, 5, 0.05), 0.8, 1.2); feet(at(7, 5, 0.1), at(8, 3, -0.6), 0.165, 0.5); whoosh(at(8, 0, 0.6), 0.7, 0.9);
noise(at(8, 3, -0.3), 3, 0.5, 0.05, (t, p) => Math.exp(-t * 1.4)); for (const d of [0.5, 0.95, 1.9]) noise(at(8, 3, d), 0.13, 0.55, 0.3, hump);                                          // dust, coughs
for (let i = 0; i < 7; i++) noise(at(9, 0, 0.3 + i * 0.15), 0.12, 0.6, 0.25, hump, i % 2 ? 0.4 : -0.4); stepT(at(9, 0, 2.0), end(9)); feet(at(10), at(10, 0, 0.8), 0.17, 0.5); noise(at(10, 0, 0.7), 0.45, 0.8, 0.2, (t) => Math.exp(-t * 7)); // shake, skid
{ let ph = 0; add(at(10, 3, -0.1), 1.3, 0.09, 0, 0.3, (t, p) => { ph += TAU * (300 + 260 * Math.sin(Math.PI * Math.min(1, p * 1.2)) - 90 * p) / R; return (Math.sin(ph) + 0.4 * Math.sin(2 * ph)) * hump(0, p); }); }   // yawn
const snore = (a, g = 0.4) => { let y = 0; add(a, 1.0, g, -0.1, 0.15, (t, p) => { y += 0.07 * (rnd() - y); return y * (0.55 + 0.45 * Math.sin(TAU * 27 * t)) * hump(0, p) * 2; }); let ph = 0; add(a + 1.25, 0.8, g * 0.09, -0.1, 0.3, (t, p) => { ph += TAU * (900 - 380 * p) / R; return Math.sin(ph) * hump(0, p); }); };
thud(at(11, 0, 0.75), 0.4); for (let t = at(11, 2, 1.4); t < end(11) - 1; t += 3.3) snore(t); for (const t of [0.2, 3.4, 6.7]) snore(at(13) + t, 0.32); snore(at(14, 0, 0.1), 0.3); stepT(at(12), end(12)); stepT(at(13), at(13, 2, -0.3)); for (let t = at(13, 3, -0.2); t < end(13); t += 0.47) noise(t, 0.1, 0.3, 0.07, (u) => Math.exp(-u * 40));
boing(at(14, 3, -0.05), 0.3, 330); thud(at(14, 5, -0.2), 0.4); feet(at(14, 5, -0.15), end(15) - 3.7, 0.15, 0.5); whoosh(at(14, 5, 0.75), 0.6, 0.9); feet(at(15), at(15, 2, -0.25), 0.15, 0.5); stepT(at(15, 2, -0.2), end(15)); flaps(at(15, 2, 0.2), 8, 0.2);
whoosh(at(16, 0, 0.0), 0.75, 1.0); { const w = at(16, 2, -0.3); noise(w + 0.55, 0.25, 1.1, 0.4, (t) => Math.exp(-t * 18)); [5, 7, 8, 10, 12].forEach((d, i) => ding(w + 0.6 + i * 0.07, d, 0.1)); thud(w + 0.35, 0.6); noise(w + 0.35, 0.8, 0.5, 0.1, (t) => Math.exp(-t * 4)); }
flaps(at(16, 3), 16, 0.22); caw(at(16, 3, 0.95), 0.2); caw(at(16, 3, 1.25), 0.2); for (let i = 0; i < 260; i++) { const t = at(16, 3, 0.75) + (i / 260) * 2.7 + 0.03 * rnd(); noise(t, 0.03, 0.42 * Math.sin(Math.PI * Math.min(1, i / 200 + 0.12)), 0.5, (u) => Math.exp(-u * 160), rnd() * 0.8); } // small claps
stepT(at(18), DURATION - 1.2); feet(at(18), DURATION - 1.2, 0.6, 0.2); for (const t of [1, 3.3, 6.1]) chirp(at(18) + t, 0.035, 2700, 0.5);

// ---- a small room, then the mix
for (const b of [music, fx]) for (const [src, out, k] of [[b.sL, b.L, 1], [b.sR, b.R, 1.03]]) { const wet = new Float32Array(N);
  for (const [d, g] of [[0.0297, 0.8], [0.0371, 0.78], [0.0411, 0.76], [0.0437, 0.74]]) { const n = Math.round(d * k * R), c = new Float32Array(N); let y = 0; for (let i = 0; i < N; i++) { y += 0.55 * ((i >= n ? c[i - n] : 0) - y); c[i] = src[i] + g * y; wet[i] += 0.25 * c[i]; } }
  for (const d of [0.005, 0.0017]) { const n = Math.round(d * k * R), x = Float32Array.from(wet); for (let i = 0; i < N; i++) wet[i] = -0.7 * x[i] + (i >= n ? x[i - n] + 0.7 * wet[i - n] : 0); }
  for (let i = 0; i < N; i++) out[i] += 0.5 * wet[i]; }
const files = {}, read = (n) => files[n] ??= (() => { const b = fs.readFileSync(new URL(`./audio/n${n}.wav`, import.meta.url)), p = b.indexOf('data') + 8; return Float32Array.from({ length: (b.length - p) >> 1 }, (_, i) => b.readInt16LE(p + i * 2) / 32768); })();
for (const b of [fx.L, fx.R]) for (let i = 0; i < N; i++) b[i] *= 1.7; // effects a little louder
const voice = new Float32Array(N); for (const v of VOICE) { const w = read(v.file), PAD = 0.06, o = Math.round((v.from - PAD) * R), n = Math.round((v.to - v.from + PAD * 2.5) * R), p = Math.round((v.at - PAD) * R); for (let i = 0; i < n && p + i < N; i++) if (p + i >= 0) voice[p + i] += (w[o + i] ?? 0) * Math.min(1, i / (0.03 * R), (n - i) / (0.07 * R)); }
const LOUD = 0.62, UNDER = 0.2, ahead = Math.round(0.12 * R), mL = new Float32Array(N), mR = new Float32Array(N); let env = 0, gain = LOUD, peak = 0;
for (let i = 0; i < N; i++) { env = Math.max(Math.abs(voice[i + ahead] ?? 0), env * Math.exp(-1 / (0.18 * R))); const want = env > 0.035 ? UNDER : LOUD; gain += (want - gain) * (1 - Math.exp(-1 / ((want < gain ? 0.06 : 0.4) * R))); const g = gain * Math.min(1, (i / R) / 0.15, (DURATION - i / R) / 0.9), e = lerp(0.24, 1, (gain - UNDER) / (LOUD - UNDER));
  music.L[i] *= g; music.R[i] *= g; mL[i] = 0.95 * voice[i] + music.L[i] + e * fx.L[i]; mR[i] = 0.95 * voice[i] + music.R[i] + e * fx.R[i]; peak = Math.max(peak, Math.abs(mL[i]), Math.abs(mR[i])); fx.L[i] *= e; }
function lerp(a, b, k) { return a + (b - a) * k; }
const save = (f, a, b2, g) => { const b = Buffer.alloc(44 + N * 4); b.write('RIFF', 0); b.writeUInt32LE(36 + N * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(R, 24); b.writeUInt32LE(R * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(N * 4, 40);
  for (let i = 0; i < N; i++) { b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, a[i] * g)) * 32767), 44 + i * 4); b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, b2[i] * g)) * 32767), 46 + i * 4); } fs.writeFileSync(new URL(f, import.meta.url), b); };
save('./audio/mix.wav', mL, mR, Math.min(1, 0.95 / peak)); save('./audio/music.wav', music.L, music.R, 1);
const db = (a, z, x) => { let e = 0; const p = Math.round(a * R), q = Math.min(N, Math.round(z * R)); for (let i = p; i < q; i++) e += x[i] ** 2; return (10 * Math.log10(e / (q - p) + 1e-9)).toFixed(0); };
console.log(`peak ${peak.toFixed(2)}; scene: voice/music/effects dB`); console.log(SCENES.map((q, i) => `${i + 1}: ${db(q.start, q.start + q.len, voice)}/${db(q.start, q.start + q.len, music.L)}/${db(q.start, q.start + q.len, fx.L)}`).join('  '));
{ let v = 0, m = 0, n = 0; for (let i = 0; i < N; i++) if (Math.abs(voice[i]) > 0.02) { v += voice[i] ** 2; m += music.L[i] ** 2; n++; } console.log(`while the voice speaks, the music is ${(10 * Math.log10(v / m)).toFixed(1)} dB below it`); }
