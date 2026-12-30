/**
 * The arithmetic of the editor: an Edit (movie/src/media.ts) laid out over the finished film. No React here.
 * Three clocks: scene time (clip.from, clip.to), film time (the finished film; subtitle cues use it) and cut time (what the viewer sees).
 */
export const SHAPES = [['16:9', 'Wide, 16:9'], ['9:16', 'Tall, 9:16'], ['1:1', 'Square, 1:1']];
/** The server refuses clips under 0.2 seconds. */
export const SHORTEST = 0.25;
export const r3 = (n) => Math.round(n * 1000) / 1000;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

let made = 0;
/** Clips get a key of their own, so that a moved clip stays the same element on the page. */
export const keyed = (clip) => ({ ...clip, k: `c${++made}` });

/** An edit that fits the film as it is now: scenes can change after an edit was saved. */
export function open(film, edit) {
  const scenes = new Map(film.scenes.map((s) => [s.sceneId, s]));
  const whole = (s) => ({ sceneId: s.sceneId, from: 0, to: r3(s.duration), gain: 1, transition: { type: 'cut', duration: 0 } });
  const clips = (edit?.clips ?? []).filter((c) => scenes.has(c.sceneId)).map((c) => {
    const s = scenes.get(c.sceneId); const to = r3(Math.min(c.to ?? s.duration, s.duration));
    return { ...whole(s), ...c, from: r3(clamp(c.from ?? 0, 0, Math.max(0, to - SHORTEST))), to };
  });
  const shape = edit?.shape ?? (film.height > film.width ? '9:16' : film.height === film.width ? '1:1' : '16:9');
  return { clips: (clips.length ? clips : film.scenes.map(whole)).map(keyed), subtitles: { show: edit?.subtitles?.show ?? true, cues: edit?.subtitles?.cues ?? null }, music: { gain: edit?.music?.gain ?? 1 }, grade: { mood: edit?.grade?.mood ?? 'none', amount: edit?.grade?.amount ?? 1 }, shape, note: edit?.note ?? '' };
}
/** What the server stores. */
export const plain = (e) => ({ ...e, clips: e.clips.map(({ k, ...c }) => c), subtitles: { ...e.subtitles, cues: e.subtitles.cues && [...e.subtitles.cues].sort((a, b) => a.start - b.start) } });

export function layout(film, edit) {
  const scenes = new Map(); let t = 0;
  for (const s of film.scenes) { scenes.set(s.sceneId, { ...s, start: t, first: s.first ?? Math.round(t * film.fps), count: s.count ?? Math.round(s.duration * film.fps) }); t += s.duration; }
  let at = 0;
  const clips = edit.clips.map((c) => { const len = c.to - c.from; const x = { ...c, scene: scenes.get(c.sceneId), at, len, end: at + len }; at += len; return x; });
  return { clips, scenes, total: at, film: t };
}
export const clipAt = (lay, t) => lay.clips.find((c) => t < c.end - 1e-6) ?? lay.clips.at(-1);
/** Cut time to film time. */
export const toFilm = (lay, t, c = clipAt(lay, t)) => c.scene.start + c.from + clamp(t - c.at, 0, c.len);
export function frameAt(film, lay, t) {
  const c = clipAt(lay, t);
  return c.scene.first + clamp(Math.floor((c.from + t - c.at) * film.fps + 1e-3), 0, Math.max(0, c.scene.count - 1));
}
/** Where a cue is heard in this cut: null if its part of the film was left out. */
export function cueSpan(lay, cue) {
  for (const c of lay.clips) {
    const a = c.scene.start + c.from; const start = Math.max(cue.start, a); const end = Math.min(cue.end, a + c.len);
    if (end - start > 0.02) return { start: c.at + start - a, end: c.at + end - a, clip: c };
  }
  return null;
}
/** How far a clip has faded in, from 0 to 1. The first clip comes out of black, later ones out of the last picture before them. */
export const fadeAt = (c, t) => (c.transition?.type === 'fade' && c.transition.duration > 0 ? clamp((t - c.at) / c.transition.duration, 0, 1) : 1);

// --- Undo -----------------------------------------------------------------------------------------------------------
export const start = (now) => ({ past: [], now, next: [], key: null });
/** Changes with the same `key` that follow each other (one drag, one field being typed) are one step. */
export function history(s, a) {
  if (a.type === 'undo') return s.past.length ? { past: s.past.slice(0, -1), now: s.past.at(-1), next: [s.now, ...s.next], key: null } : s;
  if (a.type === 'redo') return s.next.length ? { past: [...s.past, s.now], now: s.next[0], next: s.next.slice(1), key: null } : s;
  if (a.type === 'break') return s.key ? { ...s, key: null } : s;
  const now = a.change(s.now);
  if (now === s.now) return s;
  return a.key && a.key === s.key ? { ...s, now, next: [] } : { past: [...s.past.slice(-99), s.now], now, next: [], key: a.key ?? null };
}
