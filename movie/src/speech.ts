/** How a mouth moves while a line is spoken: from the sounds of the recording when they are known, otherwise from its loudness. */
import { SHAPES } from '../../server/src/engines/speech/sounds.js';
import type { SceneConfig, Speech } from './contracts.ts';

/** From this second on, this shape. */
export type Mouth = Speech['mouth'];
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const known = new Set<string>(SHAPES);

export function mouthOf(shapes: { shape: string; from: number }[] | undefined, pcm: Float32Array, rate: number): Mouth {
  if (shapes?.length) return shapes.filter((x) => known.has(x.shape)).map((x) => [r3(x.from), x.shape] as Mouth[number]);
  const step = Math.round(rate * 0.06); const loud: number[] = [];
  for (let i = 0; i < pcm.length; i += step) { let sum = 0; const to = Math.min(pcm.length, i + step); for (let k = i; k < to; k++) sum += pcm[k] ** 2; loud.push(Math.sqrt(sum / (to - i))); }
  const full = [...loud].sort((a, b) => a - b)[Math.floor(loud.length * 0.9)] ?? 0;
  if (full < 0.003) return []; // silence
  const out: Mouth = [];
  loud.forEach((x, i) => { const k = x / full; const shape = k < 0.12 ? 'rest' : k < 0.4 ? 'narrow' : k < 0.8 ? 'mid' : 'open'; if (out.at(-1)?.[1] !== shape) out.push([r3((i * step) / rate), shape]); });
  return out;
}

/** The lines that the characters of a scene speak, in seconds from its start. */
export function speechOf(scene: Pick<SceneConfig, 'sceneId' | 'characters'>, start: number, placed: { sceneId: string; speaker: string; at: number; sec: number; mouth?: Mouth }[]): Speech[] {
  return placed.filter((l) => l.sceneId === scene.sceneId && l.mouth?.length && scene.characters.some((c) => c.id === l.speaker)).map((l) => ({ id: l.speaker, at: r3(Math.max(0, l.at - start)), sec: l.sec, mouth: l.mouth! }));
}
