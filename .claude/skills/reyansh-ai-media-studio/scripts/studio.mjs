/**
 * Small tools for the AI studio. No database and no server needed; nothing is started that costs money.
 *   studio.mjs doctor                                   what is ready, what it costs, what has really run
 *   studio.mjs team                                     specialists and the actions behind them
 *   studio.mjs route "<request>" [--rules]              which mode fits (asks Claude when it is signed in; --rules does not)
 *   studio.mjs check [script|anime|slide|film|edit|limits file.json]   without arguments: the templates of this skill
 *   studio.mjs stills <film or script.json> --out DIR [--project DIR] [--times 1,4,9] [--height 360]
 *   studio.mjs edit <projects/slug> <edit.json> --out new.mp4     export an edit from finished frames
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

let repo = process.env.MOVIE_REPO || import.meta.dirname;
while (!fs.existsSync(path.join(repo, 'movie', 'src', 'media.ts'))) { const up = path.dirname(repo); if (up === repo) { console.error('The studio was not found. Set MOVIE_REPO to its folder.'); process.exit(2); } repo = up; }
const env = path.join(repo, 'server', '.env'); if (fs.existsSync(env)) process.loadEnvFile(env);
const load = (f) => import(pathToFileURL(path.join(repo, 'movie', 'src', f)).href);
const { values: o, positionals: [command, ...rest] } = parseArgs({ allowPositionals: true, options: { rules: { type: 'boolean' }, out: { type: 'string' }, project: { type: 'string' }, times: { type: 'string' }, height: { type: 'string', default: '360' } } });
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const usage = () => { console.error(fs.readFileSync(import.meta.filename, 'utf8').split('*/')[0].replace(/^\/\*\*|^ \* ?/gm, '').trim()); process.exit(2); };
const newest = (dir, name, ext) => { const v = fs.readdirSync(dir).map((f) => [f, Number(f.match(new RegExp(`^${name}\\.v(\\d+)\\.${ext}$`))?.[1])]).filter(([, n]) => n).sort((a, b) => b[1] - a[1])[0]; if (!v) throw new Error(`${dir} has no ${name}.vN.${ext}`); return path.join(dir, v[0]); };

const commands = {
  async doctor() {
    const { providerList } = await load('providers/registry.ts');
    for (const p of (await providerList()).sort((a, b) => a.category.localeCompare(b.category))) console.log(`${p.ready ? 'ready  ' : 'missing'} ${p.category.padEnd(14)} ${p.name.padEnd(34)} ${p.verified.padEnd(12)} ${p.paid ? 'PAID  ' : ''}${p.note}`);
  },
  async team() {
    const { DEPARTMENTS } = await load('specialists.ts');
    for (const d of DEPARTMENTS) { console.log(`\n${d.name}`); for (const s of d.specialists) console.log(`  ${s.status.padEnd(12)} ${s.name.padEnd(32)} ${s.runs.map((r) => `${r.agentId}/${r.action}`).join(', ')}${s.note ? `  (${s.note})` : ''}`); }
  },
  async route() {
    const text = rest.join(' '); if (!text) usage(); const { chooseMode, routeByRules } = await load('router.ts');
    const r = o.rules ? routeByRules(text) : await chooseMode(text, AbortSignal.timeout(120_000)); console.log(`${r.mode}: ${r.reason} (decided by ${r.by})`);
  },
  async check() {
    const M = await load('media.ts'); const { checkSlide } = await load('layout.ts'); const { AnimeScript, checkAnime } = await load('anime.ts');
    const zod = (schema, more = () => []) => (x) => { const r = schema.safeParse(x); return r.success ? more(r.data) : r.error.issues.map((i) => `${i.path.join('.') || 'file'}: ${i.message}`); };
    const kinds = { script: zod(M.MotionScript, (s) => s.scenes.flatMap((x) => checkSlide(x.slide, x.id))), anime: zod(AnimeScript, checkAnime), slide: zod(M.Slide, (s) => checkSlide(s)), film: zod(M.MotionFilm), edit: zod(M.Edit), limits: zod(M.Limits) };
    const T = path.join(import.meta.dirname, '..', 'templates'); const [kind, file] = rest; if (kind && (!kinds[kind] || !file)) usage();
    const jobs = kind ? [[kind, file]] : [['script', path.join(T, 'motion-script.json')], ...['slide', 'edit', 'limits'].map((k) => [k, path.join(T, `${k}.json`)])];
    for (const [k, f] of jobs) { let bad; try { bad = kinds[k](read(f)); } catch (e) { bad = [e.message]; } if (bad.length) process.exitCode = 1; console.log(`${bad.length ? 'BAD' : 'ok '} ${k.padEnd(7)} ${path.basename(f)}`); for (const b of bad) console.log(`      ${b}`); }
  },
  async stills() {
    if (!rest[0] || !o.out) usage(); const M = await load('media.ts'); const { renderStills } = await load('render.ts'); const { layoutSlide } = await load('layout.ts'); const { movieDuration } = await load('contracts.ts');
    const x = read(rest[0]); const height = Number(o.height); const size = { width: Math.round((height * 16) / 9 / 2) * 2, height };
    // A script has no pictures yet: picture and clip scenes show their text only.
    const film = M.MotionFilm.parse(x.engine === 'motion' ? { ...x, ...size } : (() => { const s = M.MotionScript.parse(x); return { engine: 'motion', title: s.title, fps: 24, ...size, palette: s.palette, scenes: s.scenes.map((sc, i) => layoutSlide(sc, i, s.palette, null)), subtitles: [] }; })());
    let at = 0; const middle = film.scenes.map((s) => { const t = at + s.duration * 0.8; at += s.duration; return t; });
    const times = o.times ? o.times.split(',').map(Number) : middle; const end = movieDuration(film); if (times.some((t) => !(t >= 0 && t < end))) throw new Error(`Times must be between 0 and ${end}`);
    for (const f of await renderStills({ movie: film, projectDir: path.resolve(o.project ?? '.'), outDir: path.resolve(o.out), times })) console.log(typeof f === 'string' ? f : JSON.stringify(f));
  },
  async edit() {
    const [project, file] = rest; if (!project || !file || !o.out) usage(); if (fs.existsSync(o.out)) throw new Error(`${o.out} already exists; choose another name`);
    const M = await load('media.ts'); const { Movie } = await load('contracts.ts'); const { exportEdit } = await load('edit.ts'); const dir = path.resolve(project);
    const x = read(newest(path.join(dir, 'scenes'), 'movie', 'json')); const film = x.engine === 'motion' ? M.MotionFilm.parse(x) : Movie.parse(x);
    const sound = (n) => { try { return newest(path.join(dir, 'audio'), n, 'wav'); } catch { return null; } }; const quiet = sound('mix-without-music');
    const r = await exportEdit({ film, edit: M.Edit.parse(read(file)), framesDir: path.join(dir, 'renders', 'frames'), audio: sound('mix'), ...(quiet ? { stems: { rest: quiet, music: sound('mix-music') ?? undefined } } : {}), projectDir: dir, out: path.resolve(o.out) });
    console.log(`${o.out}: ${r.video.width}x${r.video.height}, ${r.duration.toFixed(1)} s`); for (const n of r.notes) console.log(`note: ${n}`);
  },
};
if (!Object.hasOwn(commands, command ?? '')) usage();
try { await commands[command](); process.exit(process.exitCode ?? 0); } catch (e) { console.error(e?.issues ? e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n') : e.message); process.exit(1); }
