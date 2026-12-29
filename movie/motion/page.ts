/** Page driven by the renderer: draws one frame at a time and posts it back as a PNG. */
import type { MotionFilm } from '../src/media.ts';
import { createMotion } from './index.ts';

declare global { interface Window { __ready: Promise<number>; __frame(frame: number, save: boolean): Promise<void>; __check(): Promise<string[]> } }

const query = new URLSearchParams(location.search); const only = query.get('scene');
const canvas = document.querySelector('canvas')!;

window.__ready = (async () => {
  const film: MotionFilm = await (await fetch('/movie.json')).json();
  const engine = createMotion({ canvas, film, baseUrl: '/files', fontUrl: (w) => `/fonts/${w}.ttf`, scenes: only ? [only] : undefined, lenient: query.has('check') });
  await engine.ready;
  window.__check = () => engine.check(only!);
  window.__frame = async (frame, save) => {
    await engine.seek(frame / film.fps);
    if (!save) return;
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
    if (!blob) throw new Error(`Frame ${frame} could not be read from the canvas`);
    const res = await fetch(`/frame/${frame}`, { method: 'POST', body: blob });
    if (!res.ok) throw new Error(`Frame ${frame} was not saved: ${await res.text()}`);
  };
  return engine.duration;
})();
