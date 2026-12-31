/**
 * Prepare a film for review: one picture sheet per scene, and what the script and the film file say beside it. Changes nothing in the film.
 *   review.mjs <projects/slug> [--out DIR] [--scene ID] [--width 480]
 * Pictures come from the finished MP4, else from the rendered frames, else they are drawn now (3D and motion films, a few seconds each).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const stop = (text) => { console.error(text); process.exit(2); };
let repo = process.env.MOVIE_REPO || import.meta.dirname;
while (!fs.existsSync(path.join(repo, 'movie', 'src', 'cinematography.ts'))) { const up = path.dirname(repo); if (up === repo) stop('The studio was not found. Set MOVIE_REPO to its folder.'); repo = up; }
const load = (f) => import(pathToFileURL(path.join(repo, 'movie', 'src', f)).href);
let o; let dir;
try { ({ values: o, positionals: [dir] } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, scene: { type: 'string' }, width: { type: 'string', default: '480' } } })); } catch (e) { stop(e.message); }
if (!dir) stop(fs.readFileSync(import.meta.filename, 'utf8').split('*/')[0].replace(/^\/\*\*|^ \* ?/gm, '').trim());
dir = path.resolve(dir); const width = Number(o.width); if (!(width >= 160 && width <= 1920)) stop('--width must be from 160 to 1920');

/** The newest version of a file, such as scenes/movie.v3.json. */
function newest(folder, name, ext) {
  const list = fs.existsSync(path.join(dir, folder)) ? fs.readdirSync(path.join(dir, folder)) : [];
  const v = list.map((f) => { const m = f.match(/^(.*)\.v(\d+)\.(\w+)$/); return m && m[1] === name && m[3] === ext ? [Number(m[2]), f] : null; }).filter(Boolean).sort((a, b) => b[0] - a[0])[0];
  return v ? path.join(dir, folder, v[1]) : null;
}
const read = (f) => (f ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);
const filmFile = newest('scenes', 'movie', 'json'); if (!filmFile) stop(`${dir} has no scenes/movie.vN.json. Give the folder of a film that got as far as its timeline.`);
const { Movie, sceneFrames } = await load('contracts.ts'); const { MotionFilm } = await load('media.ts');
const raw = read(filmFile); const motion = raw.engine === 'motion'; const film = (motion ? MotionFilm : Movie).parse(raw);
const script = read(newest('script', 'script', 'json')); const quality = read(newest('metadata', 'quality', 'json'));
const { ffmpeg } = await load('ffmpeg.ts'); const { frameName, renderStills } = await load('render.ts'); const { facing } = await load('cinematography.ts');
if (o.scene && !film.scenes.some((s) => s.sceneId === o.scene)) stop(`There is no scene "${o.scene}". There are: ${film.scenes.map((s) => s.sceneId).join(', ')}`);

// --- What to look at: beginning, middle and end of every shot --------------------------------------------------------
const starts = sceneFrames(film).map((x) => x.first / film.fps);
const scenes = film.scenes.map((s, i) => {
  const cuts = motion ? [0, 1, 2].map((k) => [k * s.duration / 3, (k + 1) * s.duration / 3]) : s.shots.map((x) => [x.start, x.end]);
  return { s, n: i + 1, at: starts[i], rows: cuts.map(([a, b]) => [0.12, 0.5, 0.88].map((u) => starts[i] + a + (b - a) * u)) };
});
const wanted = scenes.filter((x) => !o.scene || x.s.sceneId === o.scene);

// --- Hints: what the numbers of the film say. They are questions, not findings ---------------------------------------
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]); const mid = (a, b, u = 0.5) => a.map((x, i) => x + (b[i] - x) * u);
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const hints = []; const hint = (sc, t, text) => { if (wanted.includes(sc)) hints.push({ t, text: `${clock(t)} scene ${sc.n}: ${text}` }); };
/** Movements whose meaning is lost when the viewer sees a back. */
const SHOWN = ['talk', 'wave', 'point', 'clap', 'cheer', 'laugh', 'sad', 'surprised', 'nod'];
/** Wider than the studio's own check, which reads exact phrases. "Waves of the river" is no greeting. */
const WORDS = { wave: /\bwav(es?|ed|ing)\b(?! of\b)/i, point: /\bpoint(s|ed|ing)?\b(?! of\b)/i, clap: /\bclap/i, cheer: /\bcheer(s|ed|ing)?\b/i, laugh: /\b(laugh|giggl)/i, sad: /\b(sad|sadly|cr(y|ies|ying)|weep)/i, surprised: /\b(surpris|astonish|startl)/i, sleep: /\b(sleep|asleep)/i, dance: /\bdanc(e|es|ed|ing)\b/i, jump: /\b(jump|hop)(s|ped|ping|ing)?\b/i, nod: /\bnod(s|ded|ding)?\b/i };
if (!motion) {
  const last = new Map(); // where everybody and everything was, by place
  for (const sc of scenes) {
    const { s } = sc; const says = script?.scenes.find((x) => x.id === s.sceneId); const kinds = new Map((script?.props ?? []).map((p) => [p.id, p.kind]));
    const shown = new Set(s.shots.flatMap((x) => x.actors.map((a) => a.animation)));
    for (const [clip, re] of Object.entries(WORDS)) { const hit = says?.action.match(re); if (hit && !shown.has(clip)) hint(sc, sc.at, `the script says "${hit[0]}", and nobody has the movement "${clip}"`); }
    for (const [i, x] of s.shots.entries()) {
      const t = sc.at + x.start; const all = [...x.actors, ...x.props]; const at = (id) => { const c = all.find((y) => y.id === id); return c ? mid(c.from, c.to) : null; };
      const follow = x.camera.follow && at(x.camera.follow); const eye = mid(x.camera.position, x.camera.toPosition).map((v, k) => v + (follow ? follow[k] : 0));
      for (const c of all) {
        const actor = x.actors.includes(c); const key = `${s.environment.id}/${c.id}`; const old = last.get(key);
        const moves = !actor && c.motion !== 'none' || ['butterfly', 'bird'].includes(kinds.get(c.id));
        // Inside a scene time goes on, so nobody may jump. Between scenes a character may have walked; a thing that lies there may not.
        if (old && !moves && !c.heldBy && !old.held && flat(old.to, c.from) > 0.4 && (old.n === sc.n || !actor)) hint(sc, t, `${c.id} jumps ${flat(old.to, c.from).toFixed(1)} m, from ${old.shot} to ${x.shotId}`);
        last.set(key, { to: c.to, n: sc.n, shot: x.shotId, held: !!c.heldBy });
        if (!actor && c.motion === 'none' && !c.heldBy) { const by = x.actors.find((a) => flat(mid(a.from, a.to), mid(c.from, c.to)) < 0.45); if (by && Math.max(c.from[1], c.to[1]) > 0.25) hint(sc, t, `${c.id} is ${Math.max(c.from[1], c.to[1]).toFixed(1)} m high at ${by.id}. Is it held, or does it float or sit on the head?`); }
        if (actor && SHOWN.includes(c.animation) && x.type !== 'over-the-shoulder') {
          const me = mid(c.from, c.to); const to = Math.atan2(eye[0] - me[0], eye[2] - me[2]) * 180 / Math.PI; const off = Math.abs(((facing(c, at) - to + 540) % 360 + 360) % 360 - 180);
          if (off > 100) hint(sc, t, `${c.id} has the movement "${c.animation}" with the back to the viewer (${Math.round(off)}° away, ${x.shotId})`);
        }
      }
    }
  }
}
for (const c of film.subtitles) { const sc = scenes.findLast((x) => x.at <= c.start + 0.01) ?? scenes[0]; const speed = [...new Intl.Segmenter().segment(c.text)].length / Math.max(0.1, c.end - c.start); if (speed > 20) hint(sc, c.start, `the caption "${c.text.slice(0, 40)}" is too fast to read (${Math.round(speed)} letters a second)`); }
hints.sort((a, b) => a.t - b.t);

// --- Pictures ----------------------------------------------------------------------------------------------------
const out = path.resolve(o.out ?? path.join(dir, 'renders', 'review')); fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'film-review-')); const signal = AbortSignal.timeout(15 * 60_000);
const video = newest('output', path.basename(dir), 'mp4'); const frames = path.join(dir, 'renders', 'frames'); const times = wanted.flatMap((x) => x.rows.flat());
const numberOf = (t) => Math.floor(t * film.fps + 1e-6); const drawn = times.every((t) => fs.existsSync(path.join(frames, frameName(numberOf(t)))));
const source = video ? `the video ${path.basename(video)}` : drawn ? 'the rendered frames' : 'pictures drawn now by the engine, without captions';
let picture; // time → [ffmpeg input arguments]
if (video) picture = (t) => ['-ss', t.toFixed(3), '-i', video];
else if (drawn) picture = (t) => ['-i', path.join(frames, frameName(numberOf(t)))];
else {
  const height = Math.max(180, Math.round(width * film.height / film.width / 2) * 2); const small = { ...film, height, width: Math.round(height * film.width / film.height / 2) * 2 };
  const files = await renderStills({ movie: small, projectDir: dir, outDir: tmp, times, signal }); picture = (t) => ['-i', files[times.indexOf(t)]];
}
const ROWS = 4; const sheets = new Map();
try {
  for (const x of wanted) {
    const list = [];
    for (let i = 0; i < x.rows.length; i += ROWS) {
      const rows = x.rows.slice(i, i + ROWS); const file = path.join(out, `${x.s.sceneId}-${i / ROWS + 1}.jpg`); const n = rows.length * 3;
      const h = Math.round(width * film.height / film.width / 2) * 2;
      const cells = Array.from({ length: n }, (_, k) => `[${k}:v]trim=end_frame=1,setpts=PTS-STARTPTS,scale=${width}:${h},setsar=1,pad=${width + 6}:${h + 6}:3:3:white[c${k}]`);
      const layout = Array.from({ length: n }, (_, k) => `${(k % 3) * (width + 6)}_${Math.floor(k / 3) * (h + 6)}`).join('|');
      await ffmpeg(['-y', ...rows.flat().flatMap(picture), '-filter_complex', `${cells.join(';')};${Array.from({ length: n }, (_, k) => `[c${k}]`).join('')}xstack=inputs=${n}:layout=${layout}[v]`, '-map', '[v]', '-frames:v', '1', '-update', '1', '-q:v', '3', file], { signal });
      list.push({ file, from: i, to: i + rows.length });
    }
    sheets.set(x, list);
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

// --- The text to read beside the pictures --------------------------------------------------------------------------
const L = []; const num = (v) => v.map((x) => Math.round(x * 10) / 10).join(', ');
L.push(`# Review: ${film.title}`, '', `Film file: ${path.basename(filmFile)}. Pictures: ${source}. Each row is one ${motion ? 'third of the scene' : 'shot'}; left to right: beginning, middle, end.`, '');
if (video && fs.statSync(filmFile).mtimeMs > fs.statSync(video).mtimeMs + 1000) L.push('**The film file is newer than the video.** The pictures may show an earlier version.', '');
const failed = (quality?.checks ?? []).filter((c) => !c.ok); const ask = (quality?.checks ?? []).find((c) => c.name === 'What the brief asks for');
L.push('## Automatic checks', '', !quality ? 'There is no quality report.' : failed.length ? failed.map((c) => `- ${c.name}: ${c.detail}`).join('\n') : `All ${quality.checks.length} passed.`, ...(ask ? ['', `Wanted by the brief: ${ask.detail}`] : []), '');
L.push('## Look here first', '', hints.length ? hints.map((h) => `- ${h.text}`).join('\n') : 'The numbers show nothing unusual.', '', 'These are questions from the film file. Look at the picture before you call one a fault.', '');
for (const x of wanted) {
  const { s } = x; const says = script?.scenes.find((y) => y.id === s.sceneId);
  L.push(`## Scene ${x.n}: ${s.title} (${s.sceneId}, ${clock(x.at)} to ${clock(x.at + s.duration)})`, '');
  if (motion) { if (says) L.push(`Narration: ${says.narration}`, '', `Slide: ${JSON.stringify(says.slide)}`, ''); }
  else if (says) L.push(`Script: ${says.action}`, '', ...says.lines.map((l, i) => `- line ${i}, ${l.speaker}: ${l.text}`), '');
  for (const { file, from, to } of sheets.get(x)) {
    L.push(`Sheet: ${file}`, '');
    for (let i = from; i < to; i++) {
      const when = x.rows[i].map(clock).join(', '); if (motion) { L.push(`${i - from + 1}. ${when}`); continue; }
      const h = s.shots[i]; L.push(`${i - from + 1}. ${h.shotId} at ${when}: ${h.type}, ${h.movement}. ${h.purpose}`);
      for (const a of h.actors) L.push(`   - ${a.id}: ${a.animation}${a.lookAt ? `, looks at ${a.lookAt}` : ''}, from (${num(a.from)}) to (${num(a.to)})`);
      for (const p of h.props) L.push(`   - ${p.id}: ${p.motion}, from (${num(p.from)}) to (${num(p.to)})`);
      if (h.says?.length) L.push(`   - says line ${h.says.join(', ')}`);
    }
    L.push('');
  }
  const cues = film.subtitles.filter((c) => c.start >= x.at - 0.01 && c.start < x.at + s.duration - 0.01); if (cues.length) L.push('Captions:', ...cues.map((c) => `- ${clock(c.start)} to ${clock(c.end)}: ${c.text}`), '');
}
const report = path.join(out, 'review.md'); fs.writeFileSync(report, `${L.join('\n')}\n`);
console.log(`${report}\n${wanted.length} scenes, ${[...sheets.values()].flat().length} sheets, ${hints.length} hints`);
