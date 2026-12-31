/**
 * Make the same short films after every engine change, look for faults, and compare with the last accepted pictures.
 *   film-test.mjs run [film …] [--numbers]     --numbers: without pictures, about a second
 *   film-test.mjs accept [film …]              what the last run made is from now on the good version
 *   film-test.mjs list
 * No AI, no database, no voices, no server. Exit code 0: no new fault; 1: a new fault; 2: it could not run.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { LOOKS, THINGS } from './parts.mjs';

const stop = (text) => { console.error(text); process.exit(2); };
process.on('uncaughtException', (e) => stop(e.stack ?? String(e))); process.on('unhandledRejection', (e) => stop(e?.stack ?? String(e)));
let repo = process.env.MOVIE_REPO || import.meta.dirname;
while (!fs.existsSync(path.join(repo, 'movie', 'src', 'cinematography.ts'))) { const up = path.dirname(repo); if (up === repo) stop('The studio was not found. Set MOVIE_REPO to its folder.'); repo = up; }
const load = (f) => import(pathToFileURL(path.join(repo, 'movie', 'src', f)).href);
let o; let args;
try { ({ values: o, positionals: args } = parseArgs({ allowPositionals: true, options: { numbers: { type: 'boolean', default: false }, home: { type: 'string' } } })); } catch (e) { stop(e.message); }
const [command, ...only] = args; const HERE = path.join(import.meta.dirname, '..', 'films'); const HOME = path.resolve(o.home ?? path.join(repo, 'server', '.data', 'film-test'));
if (!['run', 'accept', 'list'].includes(command)) stop(fs.readFileSync(import.meta.filename, 'utf8').split('*/')[0].replace(/^\/\*\*|^ \* ?/gm, '').trim());
const names = fs.readdirSync(HERE).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4)).sort();
for (const n of only) if (!names.includes(n)) stop(`There is no film "${n}". There are: ${names.join(', ')}`);
const wanted = only.length ? names.filter((n) => only.includes(n)) : names;
const place = (kind, id = '') => path.join(HOME, kind, id); const read = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);
const films = await Promise.all(wanted.map(async (n) => { const f = (await import(pathToFileURL(path.join(HERE, `${n}.mjs`)).href)).default; if (f.id !== n) stop(`${n}.mjs calls itself "${f.id}"`); return f; }));

if (command === 'list') { for (const f of films) console.log(`${f.id.padEnd(16)} ${f.about}${fs.existsSync(place('good', f.id)) ? '' : ' (no accepted version yet)'}`); process.exit(0); }
if (command === 'accept') {
  for (const f of films) {
    const r = read(path.join(place('last', f.id), 'result.json')); if (!r) stop(`${f.id} has not been made yet. Run it first.`);
    if (!r.pictures) stop(`${f.id} was last made without pictures. Run it without --numbers first.`);
    if (r.fresh.length) stop(`${f.id} has a new fault: ${r.fresh[0]}\nFix it, or give it a task in TODO.md and add it to films/known.json. Nothing more was accepted.`);
    fs.rmSync(place('good', f.id), { recursive: true, force: true }); fs.cpSync(place('last', f.id), place('good', f.id), { recursive: true }); console.log(`accepted ${f.id}`);
  }
  process.exit(0);
}

const C = await load('contracts.ts'); const G = await load('cinematography.ts'); const story = await load('agents/story.ts'); const staging = await load('agents/staging.ts');
const signal = AbortSignal.timeout(10 * 60_000); const began = Date.now(); const since = () => `${((Date.now() - began) / 1000).toFixed(0)} s`;

// --- The film, by the studio's own steps: staging, cameras, timeline -------------------------------------------------
const COLORS = { ground: '#6f9a4a', foliage: '#4e8f3f', accent: '#f2b84b', water: '#4fb3c9' };
/** Patterns in place of the photographs, so that no internet is needed: spots of brightness, and slopes that belong to them. */
const SURFACES = Object.fromEntries(Object.entries((await load('surfaces.ts')).SURFACES).map(([k, s]) => [k, { color: 'surfaces/color.png', normal: 'surfaces/normal.png', size: s.size, strength: s.strength }]));
async function patterns(dir) {
  const to = path.join(dir, 'surfaces'); if (fs.existsSync(path.join(to, 'normal.png'))) return; fs.mkdirSync(to, { recursive: true }); const N = 256; const w = 2 * Math.PI / N;
  const high = (x, y) => Math.sin(5 * x * w + 2 * Math.sin(3 * y * w)) * Math.sin(7 * y * w + 2 * Math.sin(4 * x * w)); const byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  for (const [name, at] of [['color', (x, y) => [150, 135, 110].map((c) => byte(c * (1 + 0.5 * high(x, y))))], ['normal', (x, y) => [byte(128 - 900 * (high(x + 1, y) - high(x - 1, y)) / 4), byte(128 - 900 * (high(x, y + 1) - high(x, y - 1)) / 4), 230]]]) {
    const raw = Buffer.alloc(N * N * 3); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) raw.set(at(x, y), (y * N + x) * 3);
    const f = path.join(to, `${name}.raw`); fs.writeFileSync(f, raw); await ffmpeg(['-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${N}x${N}`, '-i', f, '-frames:v', '1', '-update', '1', path.join(to, `${name}.png`)], { signal }); fs.rmSync(f);
  }
}
async function make(f) {
  const script = story.keepStanding(C.Script.parse(f.script)); const notes = [];
  const out = { script: { script }, ...Object.fromEntries(script.cast.map((c) => [`design.${c.id}`, { design: { height: LOOKS[c.species].height } }])) };
  const ctx = { project: { title: f.id, fps: 24, height: 270 }, dir: HOME, signal, dep: (k) => { if (!(k in out)) throw new Error(`The step asks for "${k}", which film-test does not give it`); return out[k]; }, log: (m, level) => { if (level === 'warn') notes.push(m); }, progress() {}, save: async (r) => ({ ...r, version: 1, file: `${r.folder}/${r.name}.${r.ext}`, procedural: false, label: '' }) };
  const heights = story.heightsOf(ctx, script); out.storyboard = { boards: story.staged(script, structuredClone(f.boards), heights) };
  out.cameras = await staging.cinematographer.actions['plan-cameras'].run({}, ctx);
  for (const s of script.scenes) {
    const { shots } = out.cameras.scenes.find((x) => x.sceneId === s.id); const model = (kind, id) => `${kind}/${id}.glb`;
    out[`scene.${s.id}`] = { scene: { sceneId: s.id, title: s.title, duration: shots.at(-1).end, environment: { id: s.place, kind: s.place, model: model('sets', s.place), colors: COLORS, ...(f.surfaces ? { surfaces: SURFACES } : {}) }, characters: s.cast.map((id) => ({ id, model: model('people', id), scale: 1 })), props: s.props.map((id) => ({ id, model: model('things', id), scale: 1 })), lighting: { type: 'day', shadows: true }, shots } };
  }
  // The voices are lengths only, at the pace of the studio's voices.
  out.voices = { lines: script.scenes.flatMap((s) => s.lines.map((l, index) => ({ sceneId: s.id, index, speaker: l.speaker, text: l.text, file: null, sec: Math.max(1, l.text.split(/\s+/).length / 2.1) }))) };
  const { movie } = await staging.animationDirector.actions['direct-timeline'].run({}, ctx);
  return { movie: C.Movie.parse(movie), script, heights, notes };
}

// --- Faults ------------------------------------------------------------------------------------------------------
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]); const mid = (a, b) => a.map((x, i) => (x + b[i]) / 2);
const SHOWN = ['talk', 'wave', 'point', 'clap', 'cheer', 'laugh', 'sad', 'surprised', 'nod'];
const turnOf = (x, a) => {
  const all = [...x.actors, ...x.props]; const at = (id) => { const c = all.find((y) => y.id === id); return c ? mid(c.from, c.to) : null; };
  const follow = x.camera.follow && at(x.camera.follow); const eye = mid(x.camera.position, x.camera.toPosition).map((v, k) => v + (follow ? follow[k] : 0)); const me = mid(a.from, a.to);
  return Math.round(Math.abs(((G.facing(a, at) - Math.atan2(eye[0] - me[0], eye[2] - me[2]) * 180 / Math.PI + 540) % 360 + 360) % 360 - 180));
};
/** Each fault has a name that stays the same while its numbers change, so that it can be known. */
function faultsOf(f, { movie, script, heights, notes }) {
  const list = []; const add = (name, detail = '') => list.push({ name, detail }); const last = new Map();
  for (const n of notes) add(n);
  for (const m of [...script.scenes.flatMap((sc) => story.missingMoves(sc, movie.scenes.find((x) => x.sceneId === sc.id).shots, script.cast)), ...story.missingThings(script), ...script.scenes.flatMap((sc) => story.missingHolds(sc, movie.scenes.find((x) => x.sceneId === sc.id).shots, script.props)), ...movie.scenes.flatMap((s) => G.strayThings(s.shots, story.smallOf(script)))]) add(m);
  for (const s of movie.scenes) for (const x of s.shots) {
    for (const m of [...G.turnedAway(x), ...G.sleepsAway(x), ...G.feelsAway(x), ...G.walksThrough(x, heights), ...G.outOfSight(x, heights), ...G.crowds(x, heights)]) add(m);
    for (const a of x.actors) { const off = turnOf(x, a); if (x.type !== 'over-the-shoulder' && SHOWN.includes(a.animation) && off > 100) add(`${x.shotId}: ${a.id} is ${a.animation} with the back to the viewer`, `${off}° away`); }
    for (const c of [...x.actors, ...x.props]) {
      const actor = x.actors.includes(c); const key = `${s.environment.id}/${c.id}`; const old = last.get(key);
      if (old && (actor ? old.scene === s.sceneId : c.motion === 'none' && old.y < 0.1 && c.from[1] < 0.1) && flat(old.to, c.from) > 0.3) add(`${x.shotId}: ${c.id} jumps to another place`, `${flat(old.to, c.from).toFixed(1)} m`);
      last.set(key, { to: c.to, y: c.to[1], scene: s.sceneId });
      if (actor || c.motion !== 'none' || c.from[1] < 0.1) continue;
      const by = x.actors.filter((a) => flat(mid(a.from, a.to), c.from) < 0.8 * heights[a.id]).sort((a, b) => flat(a.from, c.from) - flat(b.from, c.from))[0];
      // Before the body, not in or on it, and at the height of the hands.
      const share = by && c.from[1] / heights[by.id]; const away = by && flat(mid(by.from, by.to), c.from) / heights[by.id];
      if (!by) add(`${x.shotId}: ${c.id} floats in the air`, `${c.from[1].toFixed(1)} m high`); else if (share > 0.65 || away < 0.15) add(`${x.shotId}: ${c.id} is not in the hands of ${by.id}`, `at ${Math.round(share * 100)}% of the height, ${away.toFixed(2)} heights from the middle`);
    }
  }
  const shots = movie.scenes.flatMap((s) => s.shots); const ways = (id, x) => { const a = x.actors.find((y) => y.id === id); return { side: flat(a.from, a.to) > 0.3 && Math.abs(a.from[0] - a.to[0]) > Math.abs(a.from[2] - a.to[2]) }; };
  for (const [what, ok] of f.expect({ movie, shots, ways, turnOf })) if (!ok) add(`not true: ${what}`);
  return list;
}

// --- Models: built once by the studio's kit, and again when the Blender code changes -----------------------------------
async function models() {
  const { blender } = await load('blender.ts'); const { config } = await load('config.ts'); const { RIGHT_ARM } = await load('clips.ts'); const dir = path.join(repo, 'movie', 'workers', 'blender'); const clips = [...C.CLIPS, ...Object.values(RIGHT_ARM)];
  const use = (k) => [...new Set(fs.readdirSync(HERE).filter((f) => f.endsWith('.mjs')).flatMap((f) => all.get(f.slice(0, -4)).script[k].map((x) => x.id)))].sort();
  const all = new Map(await Promise.all(names.map(async (n) => [n, (await import(pathToFileURL(path.join(HERE, `${n}.mjs`)).href)).default]))); const [people, sets, things] = ['cast', 'places', 'props'].map(use);
  const hash = createHash('sha256').update(JSON.stringify([LOOKS, THINGS, COLORS, clips, people, sets, things])); for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.py')).sort()) hash.update(f).update(fs.readFileSync(path.join(dir, f)));
  const to = place('models', hash.digest('hex').slice(0, 16)); if (fs.existsSync(to)) return to;
  console.log('Building the models in Blender. Later runs use them again.');
  fs.mkdirSync(place('models'), { recursive: true }); const work = fs.mkdtempSync(place('models', 'building-')); for (const k of ['people', 'sets', 'things']) fs.mkdirSync(path.join(work, k));
  const run = (id) => { const tmp = path.join(work, 'tmp', id); fs.mkdirSync(tmp, { recursive: true }); return { tmp, signal }; };
  const jobs = [
    ...people.map((id) => async () => {
      const r = run(id); const t = (x) => path.join(r.tmp, `${x}.glb`); const l = LOOKS[id]; const design = { id, name: id, species: id, description: '', clothing: 'scarf', materials: '', height: l.height, headScale: 1, colors: { body: l.body, belly: '#f3e3c8', accent: l.accent ?? l.clothes, clothes: l.clothes, eyes: '#20160f' }, prompt: '', negativePrompt: '' };
      const { landmarks } = await blender('procedural', { kind: 'character', design, out: t('kit') }, r); await blender('process_model', { input: t('kit'), processed: t('processed'), optimized: t('optimized'), targetTriangles: 30_000, textureSize: 1024 }, r);
      await blender('rig', { input: t('optimized'), out: t('rigged'), kind: 'biped', ...(landmarks ? { landmarks } : {}) }, r); await blender('animate', { input: t('rigged'), out: path.join(work, 'people', `${id}.glb`), clips }, r);
    }),
    ...sets.map((id) => () => blender('procedural', { kind: 'environment', seed: 7, design: { id, name: id, kind: id, description: '', atmosphere: '', lighting: 'day', colors: COLORS, density: 0.6, prompt: '', negativePrompt: '' }, out: path.join(work, 'sets', `${id}.glb`) }, run(id))),
    ...things.map((id) => () => blender('procedural', { kind: 'prop', prop: { id, name: id, kind: id, look: '' }, color: THINGS[id], out: path.join(work, 'things', `${id}.glb`) }, run(id))),
  ];
  try { await Promise.all(Array.from({ length: config.lanes.blender }, async () => { for (let j; (j = jobs.shift());) await j(); })); fs.rmSync(path.join(work, 'tmp'), { recursive: true, force: true }); if (!fs.existsSync(to)) fs.renameSync(work, to); } finally { fs.rmSync(work, { recursive: true, force: true }); }
  for (const f of fs.readdirSync(place('models'))) if (/^[0-9a-f]{16}$/.test(f) && place('models', f) !== to) fs.rmSync(place('models', f), { recursive: true, force: true });
  console.log(`Models ready after ${since()}`); return to;
}

// --- Pictures ----------------------------------------------------------------------------------------------------
const W = 480; const H = 270; const MOMENTS = [0.12, 0.5, 0.88];
async function draw(movie, dir, projectDir) {
  const { renderStills } = await load('render.ts'); const plan = []; let t = 0;
  for (const s of movie.scenes) { for (const x of s.shots) MOMENTS.forEach((u, k) => plan.push({ name: `${x.shotId}-${k + 1}.png`, t: t + x.start + (x.end - x.start) * u })); t += s.duration; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'film-test-'));
  try { const files = await renderStills({ movie, projectDir, outDir: tmp, times: plan.map((p) => p.t), signal }); plan.forEach((p, i) => fs.copyFileSync(files[i], path.join(dir, p.name))); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
const { ffmpeg } = await load('ffmpeg.ts');
/** How many pixels look different, and the part of the picture where they are. The engine draws the same film exactly the same, so a few pixels already mean a change. */
async function difference(a, b, tmp) {
  const raw = async (f, k) => { const to = path.join(tmp, `${k}.raw`); await ffmpeg(['-y', '-i', f, '-vf', `scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', to], { signal }); return fs.readFileSync(to); };
  const x = await raw(a, 'a'); const y = await raw(b, 'b'); if (x.length !== y.length) return { n: W * H, box: [0, 0, W, H] }; let n = 0; const box = [W, H, 0, 0];
  for (let i = 0; i < x.length; i += 3) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 45) { n++; const c = (i / 3) % W; const l = Math.floor(i / 3 / W); box[0] = Math.min(box[0], c); box[1] = Math.min(box[1], l); box[2] = Math.max(box[2], c); box[3] = Math.max(box[3], l); }
  return { n, box };
}
/** Rows of three pictures. The frame says which is which: white, or red for before and green for after. */
async function sheet(rows, file) {
  const n = rows.length * 3; const cell = rows.flatMap((r) => r.files.map((_, k) => ({ f: r.files[k], color: r.color })));
  const parts = cell.map((c, k) => `[${k}:v]scale=${W}:${H},setsar=1,pad=${W + 8}:${H + 8}:4:4:${c.color}[c${k}]`); const at = cell.map((_, k) => `${(k % 3) * (W + 8)}_${Math.floor(k / 3) * (H + 8)}`).join('|');
  await ffmpeg(['-y', ...cell.flatMap((c) => ['-i', c.f]), '-filter_complex', `${parts.join(';')};${cell.map((_, k) => `[c${k}]`).join('')}xstack=inputs=${n}:layout=${at}[v]`, '-map', '[v]', '-frames:v', '1', '-update', '1', '-q:v', '3', file], { signal });
}
const three = (dir, shotId) => MOMENTS.map((_, k) => path.join(dir, `${shotId}-${k + 1}.png`));

// --- Run ---------------------------------------------------------------------------------------------------------
const known = read(path.join(HERE, 'known.json')) ?? {}; for (const k of Object.keys(known)) if (!names.includes(k)) stop(`known.json speaks of "${k}", and there is no such film`); const projectDir = o.numbers ? null : await models(); if (projectDir) await patterns(projectDir); const L = ['# Film test', '']; let fresh = 0; let changed = 0; let missing = 0;
async function one(f) {
  const made = await make(f); const faults = faultsOf(f, made); const mine = known[f.id] ?? {};
  const news = faults.filter((x) => !(x.name in mine)); const old = faults.filter((x) => x.name in mine); const gone = Object.keys(mine).filter((k) => !faults.some((x) => x.name === k));
  const say = (x) => `${x.name}${x.detail ? ` (${x.detail})` : ''}`; const dir = place('last', f.id); const good = place('good', f.id); const before = read(path.join(good, 'film.json'));
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'film.json'), JSON.stringify(made.movie, null, 1));
  const shots = made.movie.scenes.flatMap((s) => s.shots); const different = []; const sheets = [];
  if (!o.numbers) {
    await draw(made.movie, dir, projectDir);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'film-test-'));
    try {
      if (before) for (const x of shots) {
        const now = three(dir, x.shotId); const was = three(good, x.shotId); if (!was.every((p) => fs.existsSync(p))) { different.push({ x, what: 'a new shot', now, was: null }); continue; }
        let most = { n: 0 }; for (const [k, p] of now.entries()) { const d = await difference(was[k], p, tmp); if (d.n > most.n) most = { ...d, k }; } if (most.n < 8) continue;
        const share = most.n / (W * H); const pc = (v, of) => Math.round(v / of * 100); different.push({ x, now, was, what: share > 0.02 ? `${pc(share, 1)}% of the picture` : `only ${most.n} pixels, in ${['the first', 'the second', 'the third'][most.k]} picture at ${pc(most.box[0], W)} to ${pc(most.box[2], W)}% from the left and ${pc(most.box[1], H)} to ${pc(most.box[3], H)}% from the top` });
      }
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    const rows = before ? different.flatMap((d) => [...(d.was ? [{ files: d.was, color: 'red', what: `${d.x.shotId} before` }] : []), { files: d.now, color: 'green', what: `${d.x.shotId} after` }]) : shots.map((x) => ({ files: three(dir, x.shotId), color: 'white', what: x.shotId }));
    for (let i = 0; i < rows.length; i += 4) { const part = rows.slice(i, i + 4); const file = path.join(dir, `sheet-${i / 4 + 1}.jpg`); await sheet(part, file); sheets.push({ file, rows: part.map((r) => r.what) }); }
  }
  const lost = before ? before.scenes.flatMap((s) => s.shots).filter((x) => !shots.some((y) => y.shotId === x.shotId)).map((x) => x.shotId) : [];
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ pictures: !o.numbers, fresh: news.map(say) }));
  return { f, news, old, gone, mine, say, before, different, sheets, lost, same: !!before && JSON.stringify(before) === JSON.stringify(made.movie) };
}
// A browser for each film, as long as there is memory for it.
const results = []; const queue = [...films]; await Promise.all(Array.from({ length: o.numbers ? 1 : Math.max(1, Math.min(4, os.availableParallelism() >> 2, Math.floor(os.freemem() / 2 ** 30 / 2))) }, async () => { for (let f; (f = queue.shift());) results.push(await one(f)); }));
for (const r of results.sort((a, b) => a.f.id.localeCompare(b.f.id))) {
  fresh += r.news.length; changed += r.different.length; if (!r.before) missing++;
  const M = [`## ${r.f.id}: ${r.f.about}`, '', ...r.news.map((x) => `- **NEW FAULT** ${r.say(x)}`), ...r.old.map((x) => `- known, ${r.mine[x.name]}: ${r.say(x)}`), ...r.gone.map((k) => `- **GONE** ${k} (${r.mine[k]}). Look at the picture, then remove it from films/known.json.`)];
  if (!r.before) M.push('- there is no accepted version to compare with'); else if (o.numbers) M.push(r.same ? '- the numbers are the same as in the accepted version' : '- the numbers differ from the accepted version: run it with pictures');
  else M.push(...(r.different.length ? r.different.map((d) => `- looks different: ${d.x.shotId}, ${d.what}`) : ['- every picture looks as in the accepted version']), ...(r.different.length || r.same ? [] : ['- the numbers of the film differ, but no picture does']));
  if (r.lost.length) M.push(`- shots that are gone: ${r.lost.join(', ')}`);
  console.log(`\n${M.join('\n').replace(/^## /, '').replaceAll('**', '').replace('\n\n', '\n')}`);
  for (const s of r.sheets) { M.push('', `Sheet: ${s.file}`, ...s.rows.map((w, i) => `${i + 1}. ${w}`)); console.log(`  ${s.file}`); }
  L.push(...M, '');
}
const report = place('last', 'report.md'); fs.writeFileSync(report, `${L.join('\n')}\n`);
console.log(`\n${results.length} films, ${fresh} new faults, ${o.numbers ? 'no pictures' : `${changed} shots look different`}${missing ? `, ${missing} without an accepted version` : ''}, ${since()}\n${report}`);
process.exit(fresh ? 1 : 0);
