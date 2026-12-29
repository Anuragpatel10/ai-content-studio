/** Bridge from the Python scripts to movie/src/render.ts. Reads one JSON request on stdin, prints progress as JSON lines. */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
let text = ''; for await (const d of process.stdin) text += d;
const r = JSON.parse(text);
const say = (x) => console.log(JSON.stringify(x));
const stop = new AbortController(); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => stop.abort(new Error('stopped')));
try {
  const load = (f) => import(pathToFileURL(path.join(r.repo, 'movie', 'src', f)).href);
  const { Movie } = await load('contracts.ts'); const R = await load('render.ts');
  const movie = Movie.parse(r.movie);
  if (r.mode === 'render') {
    for (const s of movie.scenes) if (!r.scene || s.sceneId === r.scene) {
      let last = 0;
      say({ scene: await R.renderScene({ movie, sceneId: s.sceneId, projectDir: r.project, framesDir: r.frames, workers: r.workers, signal: stop.signal, log: (m) => say({ log: m }), onProgress: (p) => { if (Date.now() - last > 3000 || p.done === p.total) { last = Date.now(); say({ progress: p }); } } }) });
    }
  } else if (r.mode === 'stills') say({ stills: await R.renderStills({ movie, projectDir: r.project, outDir: r.frames, times: r.times, signal: stop.signal }) });
  else if (r.mode === 'encode') say({ video: await R.encode({ framesDir: r.frames, movie, out: r.out, audio: r.audio, ...(r.subtitles ? {} : { subtitles: [] }), signal: stop.signal }) });
  else throw new Error(`Unknown mode ${r.mode}`);
} catch (e) { say({ error: e?.issues ? e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : e?.message ?? String(e) }); process.exitCode = 1; }
