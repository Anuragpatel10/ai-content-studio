/**
 * Colour moods: one colour change for a whole film, so that all its scenes feel alike.
 * Runs in Node and in the browser, so import nothing here. The export (a table for ffmpeg) and the preview (an SVG filter) use the same numbers.
 * A mood mixes the three channels first (matrix), and then bends each channel (curve). Colours are sRGB from 0 to 1.
 */
export const MOODS = ['none', 'warm', 'cool', 'bright', 'soft', 'cinema', 'vintage', 'mono'] as const;
export type Mood = (typeof MOODS)[number];
type Rgb = [number, number, number]; type Matrix = [Rgb, Rgb, Rgb]; type Curve = (x: number) => number;
export interface Grade { matrix: Matrix; /** For each channel, POINTS values between 0 and 1 at equal steps. */ tables: [number[], number[], number[]] }

const POINTS = 17; const LUMA: Rgb = [0.2126, 0.7152, 0.0722];
const clamp = (x: number) => Math.min(1, Math.max(0, x));
/** `s`: how colourful, 0 is grey and 1 as it is. `tint`: a factor for each channel. */
const mix = (s: number, tint: Rgb = [1, 1, 1]) => [0, 1, 2].map((r) => [0, 1, 2].map((c) => tint[r] * ((1 - s) * LUMA[c] + (r === c ? s : 0)))) as Matrix;
/** Contrast around the middle, without cutting off light or dark. Below 0 it is flatter. */
const contrast = (k: number): Curve => (x) => x + k * (x * x * (3 - 2 * x) - x);
/** Darkest and lightest value. */
const range = (low: number, high: number): Curve => (x) => low + (high - low) * x;
/** Moves the shadows and the lights of one channel. Black and white stay. */
const split = (shadow: number, light: number): Curve => (x) => x + 4 * x * (1 - x) * ((1 - x) * shadow + x * light);
const chain = (...f: Curve[]): Curve => (x) => f.reduce((y, g) => g(y), x);

const all = (f: Curve): [Curve, Curve, Curve] => [f, f, f];
const LOOKS: Record<Mood, { name: string; hint: string; matrix: Matrix; curves: [Curve, Curve, Curve] }> = {
  none: { name: 'As made', hint: 'The colours stay as they are', matrix: mix(1), curves: all((x) => x) },
  warm: { name: 'Warm', hint: 'Golden light', matrix: mix(1.05, [1.04, 1, 0.88]), curves: all(split(0.02, 0.02)) },
  cool: { name: 'Cool', hint: 'Fresh and blue', matrix: mix(1, [0.9, 0.99, 1.05]), curves: all(split(0.02, 0.02)) },
  bright: { name: 'Bright and colourful', hint: 'Good for children', matrix: mix(1.28), curves: all(split(0.06, 0.05)) },
  soft: { name: 'Soft', hint: 'Pale and gentle', matrix: mix(0.82), curves: all(chain(contrast(-0.25), range(0.06, 0.99))) },
  cinema: { name: 'Cinema', hint: 'Blue shadows, warm light', matrix: mix(0.95), curves: [chain(contrast(0.4), split(-0.06, 0.05)), contrast(0.4), chain(contrast(0.4), split(0.07, -0.05))] },
  vintage: { name: 'Old photo', hint: 'Faded and brownish', matrix: mix(0.45, [1.06, 0.98, 0.84]), curves: all(chain(contrast(-0.15), range(0.05, 0.96))) },
  mono: { name: 'Black and white', hint: 'No colour', matrix: mix(0), curves: all(contrast(0.35)) },
};
export const moods = MOODS.map((id) => ({ id, name: LOOKS[id].name, hint: LOOKS[id].hint }));

/** The numbers of a mood, or null when nothing changes. `amount`: 0 to 1. */
export function gradeOf(mood: string | undefined, amount = 1): Grade | null {
  const look = Object.hasOwn(LOOKS, mood ?? '') ? LOOKS[mood as Mood] : LOOKS.none; const k = clamp(amount); if (look === LOOKS.none || !k) return null;
  const matrix = look.matrix.map((row, r) => row.map((v, c) => (r === c ? 1 - k : 0) + k * v)) as Matrix;
  return { matrix, tables: look.curves.map((f) => Array.from({ length: POINTS }, (_, i) => { const x = i / (POINTS - 1); return clamp(x + k * (f(x) - x)); })) as Grade['tables'] };
}
/** One colour after the change. */
export function apply(g: Grade, rgb: Rgb): Rgb {
  return g.matrix.map((row, i) => { const x = clamp(row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2]) * (POINTS - 1); const n = Math.min(POINTS - 2, Math.floor(x)); const t = g.tables[i]; return t[n] + (t[n + 1] - t[n]) * (x - n); }) as Rgb;
}
/** The change as a .cube file, which ffmpeg reads with `lut3d`. */
export function cube(g: Grade, size = 33): string {
  const out = [`LUT_3D_SIZE ${size}`]; const at = (n: number) => n / (size - 1);
  for (let b = 0; b < size; b++) for (let gr = 0; gr < size; gr++) for (let r = 0; r < size; r++) out.push(apply(g, [at(r), at(gr), at(b)]).map((x) => x.toFixed(6)).join(' '));
  return `${out.join('\n')}\n`;
}
