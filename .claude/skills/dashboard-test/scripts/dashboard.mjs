/**
 * Try the dashboard in a real browser, on a studio of its own: an empty temporary database, temporary folders, no AI, no YouTube.
 *   dashboard.mjs pages [--only /system] [--out DIR]     open every page on a large and a small screen, and report what is broken
 *   dashboard.mjs run <test.mjs> [--out DIR]             run a test that clicks; see tests/delete.mjs
 * The studio you use yourself, its database and its files are never opened. Pictures go to --out, or to a new temporary folder.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const stop = (text) => { console.error(text); process.exit(2); };
const usage = () => stop(fs.readFileSync(import.meta.filename, 'utf8').split('*/')[0].replace(/^\/\*\*|^ \* ?/gm, '').trim());
let repo = import.meta.dirname; while (!fs.existsSync(path.join(repo, 'server', 'src', 'app.js'))) { const up = path.dirname(repo); if (up === repo) stop('The studio was not found.'); repo = up; }
let o; let command; let file;
try { ({ values: o, positionals: [command, file] } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' }, out: { type: 'string' } } })); } catch (e) { stop(e.message); }
if (!['pages', 'run'].includes(command) || (command === 'run' && !file)) usage();
if (file && !fs.existsSync(file)) stop(`${file} does not exist`);

// --- A studio of its own. Every address and folder is set before the studio is loaded, because it reads them on loading ---
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dashboard-test-')); const at = (...p) => path.join(tmp, ...p);
const out = path.resolve(o.out ?? fs.mkdtempSync(path.join(os.tmpdir(), 'dashboard-pictures-'))); fs.mkdirSync(out, { recursive: true });
for (const k of Object.keys(process.env)) if (/_(DIR|URL|URI|BIN|KEY|SECRET|TOKEN)$/.test(k) && !/^(MOVIE_CHROME|PLAYWRIGHT_)/.test(k)) delete process.env[k];
const DIRS = { UPLOADS_DIR: 'uploads', BACKUPS_DIR: 'backups', AUDIO_DIR: 'audio', RENDERS_DIR: 'renders', MOVIE_PROJECTS_DIR: 'projects', MOVIE_LIBRARY_DIR: 'library', VOICE_STUDIO_DIR: 'studio', VOICE_SAMPLES_DIR: 'samples', VOICE_MODELS_DIR: 'speech', VOICE_MODEL_DIR: 'model', VOICE_TOOLS_DIR: 'tools', TIMING_MODEL_DIR: 'timing-model', TIMING_DIR: 'timing' };
for (const [k, d] of Object.entries(DIRS)) { process.env[k] = at(d); fs.mkdirSync(at(d)); }
const nobody = at('no-ai'); fs.writeFileSync(nobody, '#!/bin/sh\necho "{\\"loggedIn\\":false}"\nexit 1\n', { mode: 0o755 });
const dead = 'http://127.0.0.1:9'; // nothing answers there
Object.assign(process.env, { CLAUDE_BIN: nobody, CODEX_BIN: nobody, CODEX_HOME: tmp, MOVIE_LLM: 'off', VOICE_ENGINE: 'silent', YOUTUBE_URL: dead, COMFYUI_URL: dead, HUNYUAN3D_URL: dead, TRELLIS_URL: dead, POLYHAVEN_URL: dead, MOVIE_VIDEO_PROVIDER: 'none' });

const load = (f) => import(pathToFileURL(path.join(repo, f)).href); const need = createRequire(path.join(repo, 'server', 'package.json'));
let mongo; let mongoose; let server; let browser;
const end = async () => { await browser?.close().catch(() => {}); server?.closeAllConnections(); server?.close(); await mongoose?.disconnect().catch(() => {}); await mongo?.stop().catch(() => {}); fs.rmSync(tmp, { recursive: true, force: true }); };
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await end(); process.exit(130); });

async function studio() {
  const dist = at('dist'); // built now, so what is tested is the code as it is, never an old build
  const build = () => spawnSync(process.execPath, [path.join(repo, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], { cwd: path.join(repo, 'client'), encoding: 'utf8' });
  let built = build(); // Vite allows one build of a project at a time: wait for another one, never pass its lock
  for (let i = 0; i < 30 && /another Vite build process/.test(built.stderr); i++) { await new Promise((ok) => setTimeout(ok, 1000)); built = build(); }
  if (built.status !== 0) throw new Error(`The dashboard could not be built:\n${built.stderr || built.stdout}`);
  const { MongoMemoryServer } = need('mongodb-memory-server-core'); mongo = await MongoMemoryServer.create({ binary: { downloadDir: path.join(repo, 'server', '.data', 'bin') } });
  process.env.MONGODB_URI = mongo.getUri('dashboard_test'); ({ mongoose } = { mongoose: need('mongoose') }); mongoose = mongoose.default ?? mongoose;
  await (await load('server/src/core/db.js')).connect();
  // The film studio answers its pages but is not started, so nothing is ever produced.
  const { Orchestrator, movieRoutes, config } = await load('movie/src/index.ts'); const { createApp } = await load('server/src/app.js');
  const app = createApp({ movies: { routes: movieRoutes(new Orchestrator()), files: config.projects } }); const express = need('express'); const front = express();
  front.use((q, s, next) => (/^\/(api|uploads|audio|movie-files)(\/|$)/.test(q.path) ? app(q, s) : next())); front.use(express.static(dist)); front.get('/*path', (_q, s) => s.sendFile(path.join(dist, 'index.html')));
  server = http.createServer(front).listen(0, '127.0.0.1'); await new Promise((ok) => { server.once('listening', ok); });
  return { base: `http://127.0.0.1:${server.address().port}`, M: await load('server/src/core/models.js'), D: await load('movie/src/db.ts') };
}

/** Made-up records, enough to fill the pages. */
async function fill({ M, D }) {
  const channel = await M.Channel.create({ name: 'Kahani Kids', handle: '@kahanikids', madeForKids: true, brief: 'Warm animal stories.' });
  const scenes = [1, 2, 3].map((i) => ({ title: `दृश्य ${i}`, narration: `यह पंक्ति ${i} है`, durationSec: 3 })); const video = (title, more) => M.Video.create({ title, channel: channel._id, stage: 2, durationSec: 9, scenes, ...more });
  fs.writeFileSync(at('renders', 'lion.mp4'), 'a finished file');
  const finished = await video('शेर और खरगोश', { status: 'review', stage: 6, output: { file: 'lion.mp4', at: new Date(), bytes: 15, sec: 9, width: 1920, height: 1080 } }); const draft = await video('मीरा और जादुई पेड़', {}); const failed = await video('समुद्र के रहस्य', { status: 'failed', format: 'short', error: { title: 'A step stopped', detail: 'The disk was full' } });
  await M.Series.create({ name: 'Panchatantra stories', channel: channel._id, episodes: [finished._id] });
  const character = await M.Character.create({ name: 'Mira', role: 'Hero', channel: channel._id });
  const film = await D.Project.create({ title: 'The bear and the ball', prompt: 'A bear finds a ball', slug: 'the-bear-and-the-ball', status: 'draft', mode: 'animation-3d' });
  // Folders of films: one in use, two whose film was removed, and one that is no film.
  for (const slug of [film.slug, 'removed-one', 'removed-two']) for (const d of ['script', 'storyboard', 'metadata', 'renders', 'output']) { fs.mkdirSync(at('projects', slug, d), { recursive: true }); fs.writeFileSync(at('projects', slug, d, 'file'), 'x'.repeat(2000)); }
  fs.mkdirSync(at('projects', 'my-notes')); fs.writeFileSync(at('projects', 'my-notes', 'notes.txt'), 'mine');
  return { channel, finished, draft, failed, character, film };
}

/** A page that reports what goes wrong in it. Only the studio itself can be reached. */
async function open(base, size, faults) {
  const context = await browser.newContext({ viewport: size, reducedMotion: 'reduce' }); const page = await context.newPage(); page.setDefaultTimeout(8000);
  await context.route((u) => u.origin !== base && !['data:', 'blob:'].includes(u.protocol), (r) => { faults.push(`asks for ${new URL(r.request().url()).host}`); return r.abort(); });
  page.on('pageerror', (e) => faults.push(`error: ${e.message.split('\n')[0]}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) faults.push(`console: ${m.text().split('\n')[0].slice(0, 200)}`); });
  page.on('response', (r) => { if (r.status() >= 400) faults.push(`${r.status()} from ${r.request().method()} ${new URL(r.url()).pathname}`); });
  return page;
}
const SIZES = { large: { width: 1360, height: 900 }, small: { width: 390, height: 844 } };
const settled = async (page) => { await page.waitForLoadState('load'); await page.waitForFunction(() => !document.querySelector('.loading') && document.querySelector('main, h1'), null, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(150); };
const nameOf = (url) => url.replace(/^\/|\/$/g, '').replace(/[0-9a-f]{24}/g, 'id').replace(/\W+/g, '-') || 'home';

async function pages(base, made) {
  const v = (tab) => `/videos/${made.finished._id}/${tab}`; const f = (tab) => `/movies/${made.film._id}/${tab}`;
  const all = ['/', '/videos', '/videos/new', ...['script', 'setup', 'edit', 'youtube', 'dub', 'activity', 'preview'].map(v), `/videos/${made.draft._id}/script`, `/videos/${made.failed._id}/script`,
    '/movies', '/movies/new', '/movies/library', '/movies/team', '/movies/providers', '/movies/memory', ...['overview', 'video', 'edit', 'assets', 'preview', 'tasks', 'log'].map(f),
    '/voice-studio', '/series', '/characters', `/characters/${made.character._id}`, '/files', '/ideas', '/launch-plan', '/overnight', '/channels', `/channels/${made.channel._id}`, '/network', '/analytics',
    '/system', '/system/engines', '/system/ai', '/system/protection', '/system/storage', '/guide', '/theme'];
  // A new page in main.jsx that this list does not know should not stay untested in silence.
  const known = all.map((u) => u.split('/')[1]); const missing = [...new Set([...fs.readFileSync(path.join(repo, 'client', 'src', 'main.jsx'), 'utf8').matchAll(/\bp\('\/([\w-]+)[^']*', <(\w+)/g)].filter((m) => m[2] !== 'Navigate').map((m) => m[1]))].filter((x) => !known.includes(x));
  const list = all.filter((u) => !o.only || u.startsWith(o.only)); if (!list.length) throw new Error(`No page begins with ${o.only}`);
  const jobs = list.flatMap((url) => Object.keys(SIZES).map((size) => ({ url, size }))); const bad = missing.map((x) => `/${x}: this page is not in the list of dashboard.mjs`); let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < jobs.length) {
      const { url, size } = jobs[next++]; const faults = []; const page = await open(base, SIZES[size], faults);
      try {
        await page.goto(base + url); await settled(page);
        faults.push(...await page.evaluate(() => {
          const found = []; const text = document.body.innerText;
          for (const t of ['This page could not load', 'This page stopped working', 'Page not found', 'Loading…']) if (text.includes(t)) found.push(`shows "${t}"`);
          const wide = document.documentElement.scrollWidth - innerWidth; if (wide > 2) found.push(`is ${wide} px wider than the screen`);
          for (const b of document.querySelectorAll('button, a[href]')) if (b.checkVisibility() && !b.ariaHidden && !(b.innerText.trim() || b.ariaLabel || b.title || b.querySelector('img[alt]:not([alt=""]), [aria-label]') || b.getAttribute('aria-labelledby'))) found.push(`has a ${b.tagName === 'A' ? 'link' : 'button'} without a name: ${b.outerHTML.slice(0, 90)}`);
          if (/\bundefined\b|\bNaN\b|\[object Object\]/.test(text)) found.push(`shows "${text.match(/.{0,25}(\bundefined\b|\bNaN\b|\[object Object\]).{0,15}/)[0]}"`);
          return found;
        }));
        await page.screenshot({ path: path.join(out, `${nameOf(url)}-${size}.png`), fullPage: true });
      } catch (e) { faults.push(`could not be opened: ${e.message.split('\n')[0]}`); }
      for (const x of new Set(faults)) bad.push(`${url} (${size}): ${x}`); await page.context().close();
    }
  }));
  console.log(bad.length ? bad.sort().join('\n') : 'Nothing is broken.'); console.log(`${list.length} pages on 2 screens, ${bad.length} problems. Pictures: ${out}`); return bad.length;
}

async function run(base, made) {
  const { default: tests } = await import(pathToFileURL(path.resolve(file)).href); let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    const faults = []; const page = await open(base, SIZES.large, faults); const go = async (url) => { await page.goto(base + url); await settled(page); };
    // `allow` names a fault that the test causes on purpose, such as a refused request.
    const allowed = []; const t = { page, base, go, made, dir: at, allow: (re) => allowed.push(re), db: mongoose.connection.db, shot: (n) => page.screenshot({ path: path.join(out, `${n}.png`) }) };
    try { await test(t); const left = faults.filter((x) => !allowed.some((re) => re.test(x))); if (left.length) throw new Error([...new Set(left)].join('; ')); console.log(`ok      ${name}`); } catch (e) { failed++; console.log(`FAILED  ${name}\n        ${e.message.split('\n').slice(0, 6).join('\n        ')}`); await page.screenshot({ path: path.join(out, `failed-${failed}.png`) }).catch(() => {}); }
    await page.context().close();
  }
  console.log(`${Object.keys(tests).length - failed} of ${Object.keys(tests).length} passed. Pictures: ${out}`); return failed;
}

let code = 0;
try {
  const s = await studio(); const made = await fill(s); const { chromium } = need('playwright-core'); const { toolEnv } = await load('movie/src/config.ts');
  browser = await chromium.launch({ executablePath: process.env.MOVIE_CHROME || undefined, env: toolEnv() });
  code = (command === 'pages' ? await pages(s.base, made) : await run(s.base, made)) ? 1 : 0;
} catch (e) { console.error(e.message); code = 2; }
await end(); process.exit(code);
