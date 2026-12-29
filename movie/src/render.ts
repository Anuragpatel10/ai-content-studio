/**
 * The film renderer. Headless Chromium draws one exact moment at a time and each picture is saved as a PNG, so the result
 * never depends on how fast this computer is. An interrupted render continues where it stopped.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright-core';
import { frameCount, movieDuration, sceneFrames, type Cue, type Movie } from './contracts.ts';
import { buildEngine } from './build-engine.ts';
import { ffmpeg, probe } from './ffmpeg.ts';

export { probe };
export class RenderError extends Error {}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TRIES = 3;
export const frameName = (n: number) => `f${String(n).padStart(6, '0')}.png`;

// --- Frames on disk ---------------------------------------------------------------------------------------------
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** A complete PNG of the right size: a file cut short by a crash has no end marker. */
export function validFrame(file: string, width?: number, height?: number) {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, 'r');
    const { size } = fs.fstatSync(fd);
    if (size < 57) return false;
    const head = Buffer.alloc(24); const tail = Buffer.alloc(8);
    fs.readSync(fd, head, 0, 24, 0); fs.readSync(fd, tail, 0, 8, size - 8);
    return head.subarray(0, 8).equals(PNG) && tail.toString('latin1', 0, 4) === 'IEND' && (!width || head.readUInt32BE(16) === width) && (!height || head.readUInt32BE(20) === height);
  } catch { return false; } finally { if (fd !== undefined) fs.closeSync(fd); }
}
export function missingFrames(dir: string, first: number, count: number, size?: { width: number; height: number }) {
  return Array.from({ length: count }, (_, i) => first + i).filter((n) => !validFrame(path.join(dir, frameName(n)), size?.width, size?.height));
}

/** Everything that changes how a scene looks. Old frames are only reused when this is the same. */
async function fingerprint(movie: Movie, index: number, first: number, projectDir: string, engine: string) {
  const near = [movie.scenes[index - 1], movie.scenes[index], movie.scenes[index + 1]];
  const models = [...new Set(near.flatMap((s) => (s ? [s.environment.model, ...s.characters.map((c) => c.model), ...s.props.map((p) => p.model)] : [])))].sort();
  const hash = createHash('sha256').update(JSON.stringify([engine, first, movie.fps, movie.width, movie.height, near]));
  for (const m of models) hash.update(m).update(createHash('sha256').update(await fsp.readFile(inside(projectDir, m))).digest());
  return hash.digest('hex');
}

/** A path that is really inside `dir`, also after following links. */
function inside(dir: string, rel: string) {
  const root = fs.realpathSync(dir);
  let file: string;
  try { file = fs.realpathSync(path.join(root, rel)); } catch { throw new RenderError(`Missing file: ${rel}`); }
  if (!file.startsWith(root + path.sep)) throw new RenderError(`Not in the project folder: ${rel}`);
  return file;
}

// --- Page server ------------------------------------------------------------------------------------------------
const HTML = (w: number, h: number) => `<!doctype html><meta charset="utf-8"><title>render</title><link rel="icon" href="data:,"><style>body{margin:0;background:#000}canvas{display:block;width:${w}px;height:${h}px}</style><canvas></canvas><script type="module" src="/page.js"></script>`;

/** Serves the page, the engine and the project's files to the render browser only, and takes the frames back. */
async function serve(movie: Movie, projectDir: string, framesDir: string, code: string) {
  const server = http.createServer(async (req, res) => {
    const send = (status: number, type: string, body: string | Buffer) => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
    try {
      if (req.headers.host !== `127.0.0.1:${(server.address() as AddressInfo).port}`) return send(403, 'text/plain', 'forbidden');
      const { pathname } = new URL(req.url ?? '/', 'http://localhost');
      if (req.method === 'POST' && /^\/frame\/\d+$/.test(pathname)) {
        const parts: Buffer[] = [];
        for await (const c of req) parts.push(c as Buffer);
        const file = path.join(framesDir, frameName(Number(pathname.slice(7))));
        const part = `${file}.${process.pid}.part`;
        await fsp.writeFile(part, Buffer.concat(parts));
        if (!validFrame(part, movie.width, movie.height)) { await fsp.unlink(part); return send(422, 'text/plain', 'not a complete picture'); }
        await fsp.rename(part, file);
        return send(200, 'text/plain', 'ok');
      }
      if (req.method !== 'GET') return send(405, 'text/plain', 'not allowed');
      if (pathname === '/') return send(200, 'text/html', HTML(movie.width, movie.height));
      if (pathname === '/page.js') return send(200, 'text/javascript', code);
      if (pathname === '/movie.json') return send(200, 'application/json', JSON.stringify(movie));
      if (pathname.startsWith('/files/')) return send(200, 'application/octet-stream', await fsp.readFile(inside(projectDir, decodeURIComponent(pathname.slice(7)))));
      return send(404, 'text/plain', 'not found');
    } catch (e) { return send(e instanceof RenderError ? 404 : 500, 'text/plain', (e as Error).message); }
  });
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, close: () => { server.closeAllConnections(); server.close(); } };
}

// --- Browser ----------------------------------------------------------------------------------------------------
const GL: Record<string, string[]> = {
  swiftshader: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  egl: ['--use-angle=gl-egl', '--ignore-gpu-blocklist'], vulkan: ['--use-angle=vulkan', '--ignore-gpu-blocklist'], gpu: ['--ignore-gpu-blocklist'],
};
let gl: Promise<string> | null = null;
/** Which driver to draw with. Mesa (egl) is about three times faster than SwiftShader on the CPU, but not every computer has it. */
export function glMode(): Promise<string> {
  const asked = process.env.MOVIE_GL || 'auto';
  if (asked !== 'auto') return Promise.resolve(asked);
  gl ??= (async () => {
    const browser = await launch('egl');
    try {
      const page = await browser.newPage();
      const ok = await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); return !!g?.getExtension('EXT_color_buffer_float') && g.getParameter(g.MAX_TEXTURE_SIZE) >= 4096; });
      return ok ? 'egl' : 'swiftshader';
    } catch { return 'swiftshader'; } finally { await browser.close(); }
  })().catch((e) => { gl = null; throw e; });
  return gl;
}
export const launchBrowser = async () => launch(await glMode());
async function launch(mode: string): Promise<Browser> {
  const libs = path.join(ROOT, '.tools', 'syslibs', 'usr', 'lib', 'x86_64-linux-gnu'); // unpacked without root, see INSTALLATION.md
  const env = { ...process.env, ...(fs.existsSync(libs) ? { LD_LIBRARY_PATH: [libs, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') } : {}) } as Record<string, string>;
  if (!GL[mode]) throw new RenderError(`MOVIE_GL is "${mode}". Use auto or one of: ${Object.keys(GL).join(', ')}.`);
  try {
    return await chromium.launch({ executablePath: process.env.MOVIE_CHROME || undefined, env, args: [...GL[mode], '--disable-lcd-text'] });
  } catch (e) {
    throw new RenderError(`The render browser could not start. Run "npx playwright-core install --with-deps chromium-headless-shell" or set MOVIE_CHROME. ${(e as Error).message.split('\n').find((l) => /error while loading|Executable/.test(l)) ?? ''}`.trim());
  }
}

/** One page with the scene loaded. Any error in the page makes every later call fail with that error. */
async function openStage(url: string, sceneId: string, size: { width: number; height: number }, signal?: AbortSignal) {
  const browser = await launchBrowser();
  const stop = () => { void browser.close().catch(() => {}); };
  signal?.addEventListener('abort', stop, { once: true });
  const close = async () => { signal?.removeEventListener('abort', stop); await browser.close().catch(() => {}); };
  try {
    const page: Page = await browser.newPage({ viewport: size });
    let failure: Error | null = null;
    page.on('pageerror', (e) => { failure ??= new RenderError(`The scene has an error: ${e.message}`); });
    page.on('console', (m) => { if (m.type() === 'error') failure ??= new RenderError(`The scene has an error: ${m.text().slice(0, 600)}`); });
    page.setDefaultTimeout(180_000);
    await page.goto(`${url}?scene=${encodeURIComponent(sceneId)}`);
    await page.waitForFunction(() => 'then' in ((window as any).__ready ?? {}));
    await limit(page.evaluate(() => (window as any).__ready), 180_000, 'The scene took too long to load');
    return {
      close, alive: () => browser.isConnected(),
      async draw(frame: number, save = true) {
        await limit(page.evaluate(([n, s]) => (window as any).__frame(n, s), [frame, save] as const), 180_000, `Frame ${frame} took too long`);
        if (failure) throw failure;
      },
    };
  } catch (e) { await close(); throw e; }
}
type Stage = Awaited<ReturnType<typeof openStage>>;

async function limit<T>(job: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([job, new Promise<never>((_, no) => { timer = setTimeout(() => no(new RenderError(message)), ms); })]); } finally { clearTimeout(timer); }
}

/** Two browsers only when there is clearly room: each one needs about 1 GB. */
const defaultWorkers = () => { const n = Number(process.env.MOVIE_RENDER_WORKERS); return n >= 1 ? Math.min(8, Math.floor(n)) : os.availableParallelism() >= 8 && availableGb() > 4 ? 2 : 1; };
function availableGb() {
  try { return Number(fs.readFileSync('/proc/meminfo', 'utf8').match(/MemAvailable:\s+(\d+)/)![1]) / 1048576; } catch { return os.freemem() / 1024 ** 3; }
}

export interface RenderProgress { sceneId: string; done: number; total: number; reused: number; retries: number; secPerFrame: number }
export interface RenderOptions {
  movie: Movie; sceneId: string; projectDir: string; framesDir: string; signal?: AbortSignal; workers?: number;
  onProgress?: (p: RenderProgress) => void; log?: (line: string) => void;
}
export interface RenderResult { sceneId: string; first: number; count: number; rendered: number; reused: number; retries: number; ms: number }

/** Draw every frame of one scene into `framesDir`, reusing frames that are already right. */
export async function renderScene({ movie, sceneId, projectDir, framesDir, signal, workers = defaultWorkers(), onProgress, log }: RenderOptions): Promise<RenderResult> {
  const index = movie.scenes.findIndex((s) => s.sceneId === sceneId);
  if (index < 0) throw new RenderError(`There is no scene "${sceneId}" in this film`);
  const { first, count } = sceneFrames(movie)[index];
  const size = { width: movie.width, height: movie.height };
  const started = Date.now();
  signal?.throwIfAborted();
  const engine = await buildEngine();
  await fsp.mkdir(framesDir, { recursive: true });

  const mark = path.join(framesDir, `${sceneId}.fingerprint`);
  const print = await fingerprint(movie, index, first, projectDir, `${engine.hash} ${await glMode()}`);
  if ((await fsp.readFile(mark, 'utf8').catch(() => '')) !== print) {
    for (let n = first; n < first + count; n++) await fsp.rm(path.join(framesDir, frameName(n)), { force: true });
    await fsp.writeFile(mark, print);
  }
  const todo = missingFrames(framesDir, first, count, size);
  const reused = count - todo.length;
  let done = reused; let retries = 0;
  const report = () => onProgress?.({ sceneId, done, total: count, reused, retries, secPerFrame: done > reused ? (Date.now() - started) / 1000 / (done - reused) : 0 });
  report();
  if (todo.length) {
    const site = await serve(movie, projectDir, framesDir, engine.code);
    const halt = new AbortController();
    const stop = signal ? AbortSignal.any([signal, halt.signal]) : halt.signal;
    const work = async () => {
      let stage: Stage | null = null;
      try {
        for (let n = todo.shift(); n !== undefined; n = todo.shift()) {
          for (let attempt = 1; ; attempt++) {
            stop.throwIfAborted();
            try {
              stage ??= await openStage(site.url, sceneId, size, stop);
              await stage.draw(n);
              break;
            } catch (e) {
              stop.throwIfAborted();
              if (attempt >= TRIES) throw new RenderError(`Frame ${n} of ${sceneId} failed ${TRIES} times. ${(e as Error).message}`);
              retries++;
              log?.(`Frame ${n}: ${(e as Error).message}. Trying again with a new browser.`);
              await stage?.close();
              stage = null;
            }
          }
          done++;
          report();
        }
      } catch (e) { halt.abort(); throw e; } finally { await stage?.close(); }
    };
    try {
      const all = await Promise.allSettled(Array.from({ length: Math.min(workers, todo.length) }, work));
      signal?.throwIfAborted();
      const bad = all.filter((r) => r.status === 'rejected').map((r) => r.reason as Error);
      if (bad.length) throw bad.find((e) => e instanceof RenderError) ?? bad[0];
    } finally { site.close(); }
  }
  const missing = missingFrames(framesDir, first, count, size);
  if (missing.length) throw new RenderError(`${missing.length} frames of ${sceneId} are missing after rendering, starting with ${missing[0]}`);
  return { sceneId, first, count, rendered: count - reused, reused, retries, ms: Date.now() - started };
}

/** Load a scene and draw one frame without saving it: proves that the models, clips and cameras work. */
export async function checkScene({ movie, sceneId, projectDir, signal }: Pick<RenderOptions, 'movie' | 'sceneId' | 'projectDir' | 'signal'>) {
  const scene = sceneFrames(movie).find((s) => s.sceneId === sceneId);
  if (!scene) throw new RenderError(`There is no scene "${sceneId}" in this film`);
  const engine = await buildEngine();
  const site = await serve(movie, projectDir, os.tmpdir(), engine.code);
  try {
    const stage = await openStage(site.url, sceneId, movie, signal);
    try { await stage.draw(scene.first + Math.floor(scene.count / 2), false); } finally { await stage.close(); }
  } finally { site.close(); }
}

/** Save single frames, for contact sheets and poster pictures. */
export async function renderStills({ movie, projectDir, outDir, times, signal }: { movie: Movie; projectDir: string; outDir: string; times: number[]; signal?: AbortSignal }) {
  const engine = await buildEngine();
  await fsp.mkdir(outDir, { recursive: true });
  const site = await serve(movie, projectDir, outDir, engine.code);
  const ranges = sceneFrames(movie); const last = frameCount(movie) - 1; const files: string[] = [];
  let stage: Stage | null = null; let open = '';
  try {
    for (const n of times.map((t) => Math.min(last, Math.max(0, Math.round(t * movie.fps)))).sort((a, b) => a - b)) {
      const { sceneId } = ranges.findLast((r) => r.first <= n)!;
      if (sceneId !== open) { await stage?.close(); stage = await openStage(site.url, sceneId, movie, signal); open = sceneId; }
      await stage!.draw(n);
      files.push(path.join(outDir, frameName(n)));
    }
    return files;
  } finally { await stage?.close(); site.close(); }
}

// --- Video ------------------------------------------------------------------------------------------------------
const stamp = (s: number) => { const c = Math.max(0, Math.round(s * 100)); return `${Math.floor(c / 360000)}:${String(Math.floor(c / 6000) % 60).padStart(2, '0')}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`; };
const srtStamp = (s: number) => { const ms = Math.max(0, Math.round(s * 1000)); return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
const plain = (s: string) => s.replace(/[{}\\]/g, '').replace(/\s*\n\s*/g, ' ').trim();
export const srt = (cues: Cue[]) => cues.map((c, i) => `${i + 1}\n${srtStamp(c.start)} --> ${srtStamp(c.end)}\n${plain(c.text)}\n`).join('\n');
function ass(cues: Cue[], w: number, h: number) {
  const tall = h > w; const font = Math.round(tall ? w * 0.075 : h * 0.06);
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${w}
PlayResY: ${h}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: C,Noto Sans Devanagari,${font},&H00FFFFFF,&H00FFFFFF,&H00201408,&H90000000,-1,0,0,0,100,100,0,0,1,${(font * 0.08).toFixed(1)},${(font * 0.03).toFixed(1)},2,${Math.round(w * 0.08)},${Math.round(w * 0.08)},${Math.round(h * (tall ? 0.18 : 0.055))},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${cues.map((c) => `Dialogue: 0,${stamp(c.start)},${stamp(c.end)},C,,0,0,0,,${plain(c.text)}`).join('\n')}
`;
}

export interface EncodeOptions {
  framesDir: string; movie: Movie; out: string;
  /** One finished mix for the whole film. Without it the video is silent. */
  audio?: string | null;
  /** Drawn into the picture. Defaults to the film's own subtitles; pass [] for none. */
  subtitles?: Cue[];
  /** Also add them as a track the viewer can switch on. Use with `subtitles: []`. */
  softSubtitles?: Cue[]; crf?: number; signal?: AbortSignal; onProgress?: (p: number) => void;
}

/** Join the frames and the sound into an H.264 MP4. Refuses to make a video with holes in it. */
export async function encode({ framesDir, movie, out, audio, subtitles = movie.subtitles, softSubtitles = [], crf = 18, signal, onProgress }: EncodeOptions) {
  const count = frameCount(movie); const total = count / movie.fps;
  const missing = missingFrames(framesDir, 0, count, movie);
  if (missing.length) throw new RenderError(`${missing.length} of ${count} frames are missing or damaged, starting with ${missing.slice(0, 5).join(', ')}. Render them first.`);
  await fsp.mkdir(path.dirname(path.resolve(out)), { recursive: true });
  const dir = await fsp.mkdtemp(path.join(path.dirname(path.resolve(out)), '.encode-'));
  try {
    const args = ['-framerate', String(movie.fps), '-start_number', '0', '-i', path.join(path.resolve(framesDir), 'f%06d.png')];
    if (audio) args.push('-i', path.resolve(audio));
    const soft = softSubtitles.length > 0;
    if (soft) { await fsp.writeFile(path.join(dir, 's.srt'), srt(softSubtitles)); args.push('-i', 's.srt'); }
    const filters: string[] = [];
    if (subtitles.length) {
      await fsp.copyFile(createRequire(import.meta.url).resolve('@expo-google-fonts/noto-sans-devanagari/700Bold/NotoSansDevanagari_700Bold.ttf'), path.join(dir, 'font.ttf'));
      await fsp.writeFile(path.join(dir, 's.ass'), ass(subtitles, movie.width, movie.height));
      filters.push('ass=s.ass:fontsdir=.');
    }
    filters.push('scale=out_color_matrix=bt709:out_range=tv', 'format=yuv420p');
    args.push('-map', '0:v', '-vf', filters.join(','));
    if (audio) args.push('-map', '1:a', '-af', 'apad', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
    if (soft) args.push('-map', `${audio ? 2 : 1}:s`, '-c:s', 'mov_text');
    args.push('-c:v', 'libx264', '-profile:v', 'high', '-preset', 'medium', '-crf', String(crf), '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
      '-frames:v', String(count), '-t', String(total), '-movflags', '+faststart', 'out.mp4');
    await ffmpeg(args, { cwd: dir, signal, onSec: (s) => onProgress?.(Math.min(1, s / total)) });
    await fsp.rename(path.join(dir, 'out.mp4'), out);
  } finally { await fsp.rm(dir, { recursive: true, force: true }); }
  const info = await probe(out, { signal });
  if (info.frames !== count) throw new RenderError(`The video has ${info.frames} frames, but the film has ${count}`);
  if (Math.abs(info.duration - movieDuration(movie)) > 0.15) throw new RenderError(`The video is ${info.duration} s long, but the film is ${movieDuration(movie)} s`);
  return info;
}
