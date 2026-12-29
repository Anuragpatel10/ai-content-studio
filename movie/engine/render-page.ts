/** Page driven by the renderer: draws one frame at a time and posts it back as a PNG. */
import { createEngine } from './index.ts';

declare global { interface Window { __ready: Promise<number>; __frame(frame: number, save: boolean): Promise<void> } }

const only = new URLSearchParams(location.search).get('scene');
const canvas = document.querySelector('canvas')!;
canvas.addEventListener('webglcontextlost', () => { throw new Error('The browser lost its WebGL context'); });

window.__ready = (async () => {
  const movie = await (await fetch('/movie.json')).json();
  const engine = createEngine({ canvas, movie, baseUrl: '/files', scenes: only ? [only] : undefined });
  await engine.ready;
  window.__frame = async (frame, save) => {
    engine.seek(frame / movie.fps);
    if (!save) return;
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
    if (!blob) throw new Error(`Frame ${frame} could not be read from the canvas`);
    const res = await fetch(`/frame/${frame}`, { method: 'POST', body: blob });
    if (!res.ok) throw new Error(`Frame ${frame} was not saved: ${await res.text()}`);
  };
  return engine.duration;
})();
