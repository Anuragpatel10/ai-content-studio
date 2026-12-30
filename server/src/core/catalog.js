/** Small text helpers shared by the writer, the voices and the routes. */
import { hasSpeakers } from '../engines/speech/text.js';

export const VOICES = ['Asha', 'Mohan', 'Neel'];
/** As a video's setup stores them. */
export const NARRATORS = VOICES.map((v) => `${v} · Hindi`);
export const STYLES = ['Storybook', 'Gouache', '3D cartoon', 'Hand-drawn', 'Watercolour', 'Flat and simple'];

/** The picture that stands for a video everywhere: the chosen thumbnail, else the first scene that has a picture. */
export const coverOf = (v) => v.thumbnails?.find((t) => t.art)?.art || v.scenes?.find((s) => s.art)?.art || v.art || '';

export const words = (s = '') => s.trim().split(/\s+/).filter(Boolean).length;

/** Split a pasted script into scenes, one per paragraph (or per line when there are no blank lines). A dialogue keeps its lines, because each speaker can have a voice. */
export function splitScript(script) {
  const blocks = script.trim().split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  const parts = blocks.length > 1 ? blocks : script.split('\n').map((s) => s.trim()).filter(Boolean);
  return parts.slice(0, 60).map((text, i) => ({
    title: `दृश्य ${i + 1}`, narration: text.replace(/\s*\n\s*/g, hasSpeakers(text) ? '\n' : ' ').slice(0, 4000), speaker: 'Narrator', voice: 'Asha', durationSec: Math.max(3, Math.round(words(text) / 2.2)),
  }));
}

export const next = (list, value) => list[(list.indexOf(value) + 1) % list.length];
