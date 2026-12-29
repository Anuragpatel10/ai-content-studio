/** Small helpers every part of the motion engine uses: easing, repeatable randomness, colour, cached pictures. */
import type { MotionFilm } from '../src/media.ts';

export type G = CanvasRenderingContext2D;
export const TAU = Math.PI * 2;
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, u: number) => a + (b - a) * u;
export const ramp = (t: number, from: number, sec: number) => (sec > 0 ? clamp((t - from) / sec) : t >= from ? 1 : 0);
export const outCubic = (x: number) => 1 - (1 - x) ** 3;
export const outQuint = (x: number) => 1 - (1 - x) ** 5;
export const inOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
/** Goes a little too far and comes back. */
export const outBack = (x: number) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;
/** The same two numbers always give the same value from 0 to 1. This replaces Math.random. */
export function chance(a: number, b = 0) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
export const seedOf = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return h; };

// --- Colour -----------------------------------------------------------------------------------------------------
export type Rgb = [number, number, number];
export const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
export const alpha = (hex: string, a: number) => `rgba(${rgb(hex).join(',')},${a})`;
export const blend = (a: string, b: string, u: number) => { const y = rgb(b); return `#${rgb(a).map((v, i) => Math.round(mix(v, y[i], u)).toString(16).padStart(2, '0')).join('')}`; };
export const light = (c: Rgb) => { const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: Rgb, b: Rgb) => { const x = light(a); const y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export const isDark = (hex: string) => light(rgb(hex)) < 0.22;
/** The wanted colour when it can be read on `on`, otherwise near-black or white. */
export const readable = (on: string, want: string, least = 4) => (contrast(rgb(on), rgb(want)) >= least ? want : ['#ffffff', '#111827'].sort((a, b) => contrast(rgb(on), rgb(b)) - contrast(rgb(on), rgb(a)))[0]);

// --- Drawing ----------------------------------------------------------------------------------------------------
/** Where a text ended up in the picture, for the checks. */
export interface TextMark { text: string; color: string; x0: number; y0: number; x1: number; y1: number; alpha: number }
export interface Pen {
  g: G; W: number; H: number;
  /** 1 for a 1080p film, whatever its shape. Every fixed size is multiplied by it. */
  S: number; film: MotionFilm; cache: Map<string, HTMLCanvasElement>;
  /** Set while checking: texts are recorded instead of painted, and layout problems are collected. */
  marks: TextMark[] | null; report(problem: string): void;
}
export function canvasOf(w: number, h: number) {
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return { c, g: context(c) };
}
/** Drawn by the CPU: slower than a graphics card, but every computer and every run gives the same pixels. */
export function context(c: HTMLCanvasElement): G {
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('This browser cannot draw a 2D canvas');
  g.imageSmoothingQuality = 'high';
  return g;
}
/** A picture that is drawn once and reused. `key` must contain everything that shapes it. */
export function sprite(pen: Pen, key: string, w: number, h: number, draw: (g: G, w: number, h: number) => void) {
  let c = pen.cache.get(key);
  if (!c) { const made = canvasOf(w, h); draw(made.g, made.c.width, made.c.height); c = made.c; pen.cache.set(key, c); }
  return c;
}
/** Save, draw, restore. `a` multiplies the opacity that is already set. */
export function group(g: G, a: number, draw: () => void) { if (a <= 0.002) return; g.save(); g.globalAlpha *= Math.min(1, a); draw(); g.restore(); }
export const around = (g: G, x: number, y: number, scale: number, rotate = 0) => { g.translate(x, y); if (rotate) g.rotate(rotate); if (scale !== 1) g.scale(scale, scale); g.translate(-x, -y); };

/** A raised card with a soft shadow. x and y are its centre. */
export function card(pen: Pen, x: number, y: number, w: number, h: number, r: number, color: string, lift = 1) {
  const pad = Math.ceil(70 * pen.S * lift) + 2; const round = Math.max(0, Math.min(r, w / 2, h / 2)); const dark = isDark(color);
  const c = sprite(pen, `card ${w.toFixed(1)} ${h.toFixed(1)} ${round.toFixed(1)} ${color} ${lift}`, w + pad * 2, h + pad * 2, (g) => {
    const shape = () => { g.beginPath(); g.roundRect(pad, pad, w, h, round); };
    for (const [blur, down, a] of [[52, 20, 0.2], [10, 3, 0.16]]) { g.save(); g.shadowColor = `rgba(4,8,24,${a})`; g.shadowBlur = blur * pen.S * lift; g.shadowOffsetY = down * pen.S * lift; g.fillStyle = color; shape(); g.fill(); g.restore(); }
    const fill = g.createLinearGradient(0, pad, 0, pad + h); fill.addColorStop(0, blend(color, '#ffffff', dark ? 0.07 : 0.35)); fill.addColorStop(1, color);
    g.fillStyle = fill; shape(); g.fill();
    const edge = g.createLinearGradient(0, pad, 0, pad + h); edge.addColorStop(0, `rgba(255,255,255,${dark ? 0.2 : 0.8})`); edge.addColorStop(1, `rgba(255,255,255,${dark ? 0.04 : 0.1})`);
    g.strokeStyle = edge; g.lineWidth = Math.max(1, 1.5 * pen.S); g.beginPath(); g.roundRect(pad + g.lineWidth / 2, pad + g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth, Math.max(0, round - g.lineWidth / 2)); g.stroke();
  });
  pen.g.drawImage(c, x - w / 2 - pad, y - h / 2 - pad);
}
/** A round glow that fades to nothing. */
export function glow(pen: Pen, x: number, y: number, r: number, color: string, a: number, rx = r) {
  const c = sprite(pen, `glow ${color}`, 256, 256, (g) => {
    const f = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (let i = 0; i <= 10; i++) f.addColorStop(i / 10, alpha(color, (1 - i / 10) ** 2 * (1 + i / 5)));
    g.fillStyle = f; g.fillRect(0, 0, 256, 256);
  });
  group(pen.g, a, () => pen.g.drawImage(c, x - rx, y - r, rx * 2, r * 2));
}
