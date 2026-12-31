/**
 * Prepare a finished film for YouTube. It never uploads, and it only adds the folder of the pack.
 *   pack.mjs facts <projects/slug> [--out DIR] [--video FILE]
 *   pack.mjs thumbnail <projects/slug> --time 12.5 --text "पहली पंक्ति|दूसरी पंक्ति" [--side left|right|top|bottom|top-left|top-right] [--zoom 1.4] [--focus 50,50] [--color "#ffe14d"] [--large] [--from-video] [--out DIR]
 *   pack.mjs check <projects/slug or folder of the pack> [--out DIR]
 * The pack is written to <projects/slug>/publish, or to --out.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { CHECKED, chaptersOf, checkPack, clock, evidence, kindOf, thumbSize } from './rules.mjs';

const stop = (text) => { console.error(text); process.exit(2); };
const help = () => stop(fs.readFileSync(import.meta.filename, 'utf8').split('*/')[0].replace(/^\/\*\*|^ \* ?/gm, '').trim());
let repo = process.env.MOVIE_REPO || import.meta.dirname;
while (!fs.existsSync(path.join(repo, 'movie', 'src', 'cinematography.ts'))) { const up = path.dirname(repo); if (up === repo) stop('The studio was not found. Set MOVIE_REPO to its folder.'); repo = up; }
const load = (f) => import(pathToFileURL(path.join(repo, 'movie', 'src', f)).href);
let o; let what; let dir;
try {
  ({ values: o, positionals: [what, dir] } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, video: { type: 'string' }, time: { type: 'string' }, text: { type: 'string', default: '' }, side: { type: 'string' }, zoom: { type: 'string', default: '1' }, focus: { type: 'string', default: '50,50' }, color: { type: 'string', default: '#ffe14d' }, large: { type: 'boolean' }, 'from-video': { type: 'boolean' } } }));
} catch (e) { stop(e.message); }
if (!['facts', 'thumbnail', 'check'].includes(what) || !dir) help();
dir = path.resolve(dir); if (!fs.existsSync(dir)) stop(`${dir} does not exist`);

if (what === 'check') {
  const pack = path.resolve(o.out ?? (fs.existsSync(path.join(dir, 'facts.json')) ? dir : path.join(dir, 'publish'))); const found = checkPack(pack);
  const NAME = { error: 'MUST FIX', warning: 'LOOK', open: 'DECIDE' };
  for (const x of found) console.log(`${NAME[x.level]}  ${x.file}: ${x.text}`);
  const n = (l) => found.filter((x) => x.level === l).length;
  console.log(`${pack}\n${n('error')} to fix, ${n('warning')} to look at, ${n('open')} to decide. Rules of ${CHECKED}.`);
  process.exit(n('error') ? 1 : 0);
}

const out = path.resolve(o.out ?? path.join(dir, 'publish')); const look = path.join(out, 'look');
function newest(folder, name, ext) {
  const list = fs.existsSync(path.join(dir, folder)) ? fs.readdirSync(path.join(dir, folder)) : [];
  const v = list.map((f) => { const m = f.match(/^(.*)\.v(\d+)\.(\w+)$/); return m && m[1] === name && m[3] === ext ? [Number(m[2]), f] : null; }).filter(Boolean).sort((a, b) => b[0] - a[0])[0];
  return v ? path.join(dir, folder, v[1]) : null;
}
const read = (f) => (f ? JSON.parse(fs.readFileSync(f, 'utf8')) : null);
const filmFile = newest('scenes', 'movie', 'json'); if (!filmFile) stop(`${dir} has no scenes/movie.vN.json. Give the folder of a finished film.`);
const { ffmpeg, probe } = await load('ffmpeg.ts');
const { Movie, sceneFrames } = await load('contracts.ts'); const { MotionFilm } = await load('media.ts');
const raw = read(filmFile); const motion = raw.engine === 'motion'; const film = (motion ? MotionFilm : Movie).parse(raw);
const signal = AbortSignal.timeout(10 * 60_000);

if (what === 'facts') {
  const video = o.video ? path.resolve(o.video) : newest('output', path.basename(dir), 'mp4');
  if (!video || !fs.existsSync(video)) stop('This film has no finished video yet.');
  const p = await probe(video, { count: false }); if (!p.video) stop(`${video} has no picture`);
  const script = read(newest('script', 'script', 'json')); const brief = read(newest('script', 'brief', 'json')); const manifest = read(newest('metadata', 'manifest', 'json')); const quality = read(newest('metadata', 'quality', 'json'));
  const starts = sceneFrames(film).map((x) => x.first / film.fps); const sec = p.duration;
  const own = !o.video || path.resolve(o.video) === newest('output', path.basename(dir), 'mp4'); // an edit has other times
  const scenes = film.scenes.map((s, i) => { const says = script?.scenes.find((x) => x.id === s.sceneId); return { id: s.sceneId, title: s.title, at: starts[i], sec: s.duration, words: says ? says.lines?.map((l) => ({ who: l.speaker, text: l.text })) ?? [{ who: 'narrator', text: says.narration }] : [], action: says?.action ?? '' }; });
  const groups = new Map(); // only what is seen or heard, not plans and reports
  for (const a of manifest?.assets ?? []) {
    if (!['image', 'model', 'animation', 'clip', 'audio', 'video'].includes(a.kind) || a.name === 'poster') continue;
    const key = [a.kind, a.provider, a.label].join('|'); const g = groups.get(key) ?? { kind: a.kind, provider: a.provider, label: a.label, procedural: !!a.procedural, count: 0 }; g.count++; groups.set(key, g);
  }
  const surfaces = fs.existsSync(path.join(dir, 'surfaces')) ? fs.readdirSync(path.join(dir, 'surfaces')).map((x) => path.join(dir, 'surfaces', x, 'about.json')).filter((x) => fs.existsSync(x)).map(read).map((s) => ({ name: s.name, authors: s.authors, url: s.url, licence: s.licence })) : [];
  const records = new Map((brief?.characters ?? []).map((c) => [c.id, c])); const cast = (script?.cast ?? brief?.characters ?? []).map((c) => ({ id: c.id, name: c.name, species: c.species, voice: records.get(c.id)?.voice ?? null, record: !!records.get(c.id)?.record }));
  const facts = {
    title: film.title, language: script?.language ?? null, logline: script?.logline ?? '', prompt: manifest?.prompt ?? '', audience: brief?.audience ?? '', mode: brief?.mode ?? (motion ? 'explainer' : 'animation-3d'),
    kind: kindOf({ ...p.video, sec }), sec, width: p.video.width, height: p.video.height, video: { file: video, bytes: p.bytes }, ownTimes: own, cast, scenes, chapters: own ? chaptersOf(scenes, sec) : [],
    origins: [...groups.values()], surfaces, claims: (script?.facts ?? []).map((x) => ({ claim: x.claim, state: x.check?.state ?? 'not looked up' })), failed: (quality?.checks ?? []).filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`),
  };

  // --- Moments for the thumbnail: a feeling, few people, near, sharp and colourful -----------------------------------
  const FEEL = { cheer: 3, laugh: 3, surprised: 3, wave: 2, clap: 2, dance: 2, jump: 2, sad: 1, point: 1 }; const NEAR = { 'close-up': 3, close: 3, medium: 2, 'two-shot': 2 };
  const moments = [];
  if (own && !motion) film.scenes.forEach((s, i) => { for (const x of s.shots) for (const u of [0.35, 0.7]) {
    const feel = Math.max(0, ...x.actors.map((a) => FEEL[a.animation] ?? 0)); if (!x.actors.length) continue;
    moments.push({ t: starts[i] + x.start + (x.end - x.start) * u, scene: s.sceneId, shot: x.shotId, note: `${x.type}; ${x.actors.map((a) => `${a.id}: ${a.animation}`).join(', ')}`, score: feel + (NEAR[x.type] ?? 0) });
  } });
  else { const n = Math.min(24, Math.max(8, Math.round(sec / 5))); for (let i = 0; i < n; i++) { const t = (i + 0.6) * sec / n; const k = own ? starts.findLastIndex((x) => x <= t) : -1; moments.push({ t, scene: film.scenes[k]?.sceneId ?? '', note: film.scenes[k]?.title ?? '', score: 0 }); } }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-pack-'));
  try {
    const W = 96; const H = Math.max(2, Math.round(W * p.video.height / p.video.width));
    for (const [i, m] of moments.entries()) {
      const file = path.join(tmp, `${i}.rgb`); await ffmpeg(['-ss', m.t.toFixed(3), '-i', video, '-frames:v', '1', '-vf', `scale=${W}:${H}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', file], { signal });
      const b = fs.readFileSync(file); let light = 0; let colour = 0; let edge = 0; const n = W * H;
      for (let k = 0; k < n; k++) { const [r, g, bl] = [b[k * 3], b[k * 3 + 1], b[k * 3 + 2]]; light += (r + g + bl) / 3; colour += Math.max(r, g, bl) - Math.min(r, g, bl); if ((k + 1) % W) edge += Math.abs(g - b[k * 3 + 4]); }
      m.score += Math.min(2, colour / n / 50) + Math.min(2, edge / n / 6) - (light / n < 45 || light / n > 225 ? 4 : 0);
    }
    const best = []; const perShot = new Set(moments.map((m) => m.shot)).size >= 6; for (const m of [...moments].sort((a, b) => b.score - a.score)) if (best.length < 9 && !(perShot && m.shot && best.some((x) => x.shot === m.shot)) && (!m.scene || best.filter((x) => x.scene === m.scene).length < 3)) best.push(m);
    best.sort((a, b) => a.t - b.t); while (best.length > 3 && best.length % 3) best.splice(best.indexOf(best.reduce((a, b) => (b.score < a.score ? b : a))), 1);
    facts.moments = best.map((m) => ({ t: Math.round(m.t * 100) / 100, scene: m.scene, note: m.note, score: Math.round(m.score * 10) / 10 }));
    fs.mkdirSync(look, { recursive: true });
    const w = facts.kind === 'short' ? 270 : 480; const h = Math.round(w * p.video.height / p.video.width / 2) * 2; const n = best.length;
    await ffmpeg([...best.flatMap((m) => ['-ss', m.t.toFixed(3), '-i', video]), '-filter_complex', `${best.map((_, k) => `[${k}:v]trim=end_frame=1,setpts=PTS-STARTPTS,scale=${w}:${h},setsar=1,pad=${w + 6}:${h + 6}:3:3:white[c${k}]`).join(';')};${best.map((_, k) => `[c${k}]`).join('')}${n > 1 ? `xstack=inputs=${n}:layout=${best.map((_, k) => `${(k % 3) * (w + 6)}_${Math.floor(k / 3) * (h + 6)}`).join('|')}` : 'null'}[v]`, '-map', '[v]', '-frames:v', '1', '-update', '1', '-q:v', '3', path.join(look, 'moments.jpg')], { signal });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }

  // --- To read ------------------------------------------------------------------------------------------------------
  const L = [`# Facts for the pack: ${facts.title}`, '', `- ${facts.kind === 'short' ? '**Short** (square or upright, up to 3 minutes)' : '**Normal video**'}: ${clock(sec)}, ${facts.width}×${facts.height}, ${(p.bytes / 1e6).toFixed(1)} MB`, `- Video: ${video}`, `- Language: ${facts.language ?? 'not known'}. Kind of film: ${facts.mode}`, `- Story: ${facts.logline || facts.prompt}`, `- Viewers in the plan: ${facts.audience || 'not named'}`, `- Cast: ${cast.map((c) => `${c.name}${c.species ? `, ${c.species}` : ''}`).join('; ') || 'none'}`, ''];
  if (facts.failed.length) L.push('**The film has failed checks. Settle them before publishing:**', ...facts.failed.map((x) => `- ${x}`), '');
  if (facts.claims.length) L.push('**Claims in the film:**', ...facts.claims.map((x) => `- ${x.state}: ${x.claim}`), '');
  L.push('## Scenes', '', ...(own ? [] : ['The video is an edit. These times are those of the film before it.', '']), ...scenes.flatMap((s) => [`- ${clock(s.at)} ${s.title}. ${s.action}`, ...s.words.map((x) => `  - ${x.who}: ${x.text}`)]), '');
  L.push('## Chapters', '', facts.chapters.length && facts.kind !== 'short' ? ['Times that fit the rules. Write the names in the language of the film:', '', ...facts.chapters.map((c) => `- ${clock(c.at)} ${c.titles.join(' + ')}`)].join('\n') : 'None. The film is too short for three parts of ten seconds, is a Short, or is an edit with other times. Leave chapters out.', '');
  L.push('## Moments for the thumbnail', '', `Picture: ${path.join(look, 'moments.jpg')}, left to right, top to bottom:`, '', ...facts.moments.map((m, i) => `${i + 1}. --time ${m.t}  ${m.scene}: ${m.note}`), '');
  L.push('## Where things come from', '', ...facts.origins.map((x) => `- ${x.count} ${x.kind}: ${x.label}`), ...surfaces.map((s) => `- Surface "${s.name}" by ${s.authors.join(', ')}, Poly Haven, ${s.licence}: ${s.url}`), '', surfaces.length && surfaces.every((s) => s.licence === 'CC0') ? 'CC0 asks for no credit. A line of thanks is a courtesy.' : '');
  fs.writeFileSync(path.join(out, 'facts.md'), `${L.join('\n').trim()}\n`); fs.writeFileSync(path.join(out, 'facts.json'), JSON.stringify(facts, null, 2));

  const e = evidence(facts); const row = (x) => { const [lead, text] = x.split(' | '); return `| ${{ YES: 'towards **yes**', no: 'towards **no**', '?': 'only you know' }[lead]} | ${text} |`; };
  const answers = path.join(out, 'answers.md'); const old = fs.existsSync(answers) ? fs.readFileSync(answers, 'utf8') : ''; const decided = /^Your decision \([^)]+\):[ \t]*\S/m.test(old);
  if (decided) console.log('answers.md has your decisions and was left as it is.');
  else fs.writeFileSync(answers, `# Two questions YouTube asks\n\nThe table shows what the files of the film say. It is not legal advice, and the answer is yours. Rules as of ${CHECKED}.\n\n## Is this video made for kids?\n\n| Points | Because |\n|---|---|\n${e.kids.map(row).join('\n') || '| only you know | The files say nothing about the viewers |'}\n\nFilms that children are one of the audiences for count as "made for kids" too. Being harmless for the whole family is not enough on its own. With "yes", comments, notifications, end screens and personalised ads are off. In the USA a law (COPPA) asks for a true answer, so do not choose "no" only to keep them.\n\nhttps://support.google.com/youtube/answer/9528076\n\nYour decision (made for kids):\n\n## AI use: does it have realistic content made or changed with AI?\n\n| Points | Because |\n|---|---|\n${e.ai.map(row).join('\n')}\n\nYouTube asks for a "yes" when AI content looks real, or when AI music is the main thing in the video. Animation that is clearly not real, and help with script, title or thumbnail, need none. You may still say in the description that AI helped.\n\nhttps://support.google.com/youtube/answer/14328491\n\nYour decision (AI use):\n`);
  console.log(`${path.join(out, 'facts.md')}\n${facts.kind}, ${clock(sec)}, ${facts.chapters.length} chapters, ${facts.moments.length} moments in ${path.join(look, 'moments.jpg')}`);
}

if (what === 'thumbnail') {
  const facts = read(fs.existsSync(path.join(out, 'facts.json')) ? path.join(out, 'facts.json') : null); if (!facts) stop('Run "facts" first, with the same --out.');
  const short = facts.kind === 'short'; const [W, H] = thumbSize(facts.kind); const scale = o.large ? (short ? 2 : 3) : 1;
  const t = Number(o.time); if (!o.time || !(t >= 0 && t < facts.sec)) stop(`--time must be from 0 to ${facts.sec.toFixed(1)}`);
  const zoom = Number(o.zoom); if (!(zoom >= 1 && zoom <= 4)) stop('--zoom must be from 1 to 4');
  const focus = o.focus.split(',').map(Number); if (focus.length !== 2 || focus.some((x) => !(x >= 0 && x <= 100))) stop('--focus is two numbers from 0 to 100: across, down');
  const side = o.side ?? (short ? 'top' : 'left'); if (!['left', 'right', 'top', 'bottom', 'top-left', 'top-right'].includes(side)) stop('--side is left, right, top, bottom, top-left or top-right'); if (short && !['top', 'bottom'].includes(side)) stop('In a Short the text goes to the top or bottom');
  if (!/^#[\da-f]{6}$/i.test(o.color)) stop('--color is written like #ffe14d');
  const lines = o.text.split('|').map((x) => x.trim()).filter(Boolean); if (lines.length > 3) stop('Three lines at most');
  const fromVideo = o['from-video'] || !facts.ownTimes; const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-pack-')); fs.mkdirSync(look, { recursive: true });
  const { launchBrowser, renderStills } = await load('render.ts'); let browser;
  try {
    let picture = path.join(tmp, 'frame.png');
    if (fromVideo) await ffmpeg(['-ss', t.toFixed(3), '-i', facts.video.file, '-frames:v', '1', '-update', '1', picture], { signal });
    else { // drawn again by the engine: larger than the video, and without captions
      const height = Math.min(2160, Math.max(film.height, Math.round(H * scale * zoom / 2) * 2)); const width = Math.round(height * film.width / film.height / 2) * 2;
      [picture] = await renderStills({ movie: { ...film, width, height }, projectDir: dir, outDir: tmp, times: [t], signal });
    }
    const font = createRequire(path.join(repo, 'movie', 'src', 'render.ts')).resolve('@expo-google-fonts/noto-sans-devanagari/800ExtraBold/NotoSansDevanagari_800ExtraBold.ttf');
    const data = (f, type) => `data:${type};base64,${fs.readFileSync(f).toString('base64')}`; const safe = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    // A picture of quite another shape is shown whole before a blurred copy of itself, so that no head is cut off.
    const whole = zoom === 1 && Math.abs(Math.log((film.width / film.height) / (W / H))) > 0.35; const img = data(picture, 'image/png');
    const box = { left: `left:3.5%;top:5%;width:46%;height:84%;align-items:flex-start;justify-content:center`, right: `right:3.5%;top:5%;width:46%;height:80%;align-items:flex-end;justify-content:center`, top: `left:6%;top:${short ? 9 : 4}%;width:88%;height:${short ? 30 : 42}%;align-items:center;justify-content:flex-start`, 'top-left': 'left:3.5%;top:4%;width:52%;height:46%;align-items:flex-start;justify-content:flex-start', 'top-right': 'right:3.5%;top:4%;width:52%;height:46%;align-items:flex-end;justify-content:flex-start', bottom: `left:6%;bottom:${short ? 24 : 12}%;width:88%;height:${short ? 30 : 40}%;align-items:center;justify-content:flex-end` }[side];
    const shade = { left: 'to right', right: 'to left', top: 'to bottom', bottom: 'to top', 'top-left': '135deg', 'top-right': '225deg' }[side];
    browser = await launchBrowser(); const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: scale });
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>@font-face{font-family:T;src:url(${data(font, 'font/ttf')})}*{margin:0}body{width:${W}px;height:${H}px;overflow:hidden;position:relative;background:#000}img{position:absolute;width:100%;height:100%}.pic{object-fit:${whole ? 'contain' : 'cover'};object-position:${focus[0]}% ${focus[1]}%;transform:scale(${zoom});transform-origin:${focus[0]}% ${focus[1]}%;filter:saturate(1.12) contrast(1.04)}.back{object-fit:cover;filter:blur(40px) brightness(.7);transform:scale(1.15)}.shade{position:absolute;inset:0;background:linear-gradient(${shade},rgba(0,0,0,.5),transparent 55%)}.text{position:absolute;display:flex;flex-direction:column;${box}}.text span{font:800 100px/1.2 T;white-space:nowrap;color:#fff;-webkit-text-stroke:.17em #14110f;paint-order:stroke fill;text-shadow:0 .06em .12em rgba(0,0,0,.6)}.text span:last-child{color:${o.color}}</style>${whole ? `<img class="back" src="${img}">` : ''}<img class="pic" src="${img}">${lines.length ? `<div class="shade"></div><div class="text">${lines.map((l) => `<span>${safe(l)}</span>`).join('')}</div>` : ''}`);
    const size = await page.evaluate(async () => {
      await document.fonts.load('800 100px T', 'क'); await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode()));
      const box = document.querySelector('.text'); if (!box) return 0; const all = [...box.children];
      const w = Math.max(...all.map((x) => x.getBoundingClientRect().width)); const px = Math.floor(Math.min(100 * box.clientWidth / (w + 17), box.clientHeight / all.length / 1.2, innerWidth * 0.2));
      for (const x of all) x.style.fontSize = `${px}px`; return px;
    });
    const file = path.join(out, 'thumbnail.jpg'); let quality = 92;
    for (;; quality -= 6) { fs.writeFileSync(file, await page.screenshot({ type: 'jpeg', quality })); if (fs.statSync(file).size < 2e6 || quality < 70) break; }
    const small = short ? 120 : 168; await ffmpeg(['-i', file, '-vf', `scale=${small}:-2:flags=area`, '-frames:v', '1', '-update', '1', '-q:v', '3', path.join(look, 'thumbnail-small.jpg')], { signal });
    fs.writeFileSync(path.join(look, 'thumbnail.json'), JSON.stringify({ time: t, text: o.text, side, zoom, focus, letters: size, share: size / (short ? W : H) }, null, 2));
    console.log(`${file}\n${W * scale}×${H * scale}, ${(fs.statSync(file).size / 1e6).toFixed(2)} MB, letters ${size} px of ${H}${fromVideo ? ', from the video: captions may be visible' : ''}\nAs small as in a list: ${path.join(look, 'thumbnail-small.jpg')}`);
  } finally { await browser?.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
}
