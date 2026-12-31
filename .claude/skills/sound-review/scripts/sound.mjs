/**
 * Listen to a film and say where a person should listen. Changes nothing in the film.
 *   sound.mjs <projects/slug> [--video FILE]           a film of the studio; --video for an edited version of it
 *   sound.mjs <video or sound file> [--script FILE] [--srt FILE] [--language Hindi]
 * --script: the words that should be heard, as text ("मिनी: ..." is a line of a character) or script.vN.json. --out DIR: where sound.md goes. --device auto|gpu|cpu. --no-words: only measure, needs no speech model.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { differences, match, readSrt, wordsOf } from './compare.mjs';
import { MODEL, PYTHON, REPO, stop } from './paths.mjs';

let o; let target;
try { ({ values: o, positionals: [target] } = parseArgs({ allowPositionals: true, options: { video: { type: 'string' }, script: { type: 'string' }, srt: { type: 'string' }, language: { type: 'string' }, out: { type: 'string' }, device: { type: 'string', default: 'auto' }, 'no-words': { type: 'boolean' } } })); } catch (e) { stop(e.message); }
if (!target) stop(fs.readFileSync(import.meta.filename, 'utf8').split('*/')[0].replace(/^\/\*\*|^ \* ?/gm, '').trim());
if (!['auto', 'gpu', 'cpu'].includes(o.device)) stop('--device must be auto, gpu or cpu');
target = path.resolve(target); for (const f of [target, o.video, o.script, o.srt]) if (f && !fs.existsSync(f)) stop(`${f} does not exist`);
if (!fs.existsSync(PYTHON)) stop('The Python of the studio\'s voices is missing (.tools/voice). Install it with: npm run voice:install');
if (!o['no-words'] && !fs.existsSync(path.join(MODEL, 'model.safetensors'))) stop('The speech model is not installed. Download it once (1.6 GB): node .claude/skills/sound-review/scripts/install.mjs\nOr measure without it: --no-words');
const { ffmpeg, probe } = await import(pathToFileURL(path.join(REPO, 'movie', 'src', 'ffmpeg.ts')).href);

// --- What should be heard ------------------------------------------------------------------------------------------------
const dir = fs.statSync(target).isDirectory() ? target : null;
/** The newest version of a file, such as audio/subtitles.v3.srt. */
function newest(folder, name, ext) {
  const list = fs.existsSync(path.join(dir, folder)) ? fs.readdirSync(path.join(dir, folder)) : [];
  const v = list.map((f) => { const m = f.match(/^(.*)\.v(\d+)\.(\w+)$/); return m && m[1] === name && m[3] === ext ? [Number(m[2]), f] : null; }).filter(Boolean).sort((a, b) => b[0] - a[0])[0];
  return v ? path.join(dir, folder, v[1]) : null;
}
const parts = (text, who = 'narrator') => text.split('\n').map((x) => x.trim()).filter(Boolean).map((x) => { const m = x.match(/^([\p{L}\p{M}][\p{L}\p{M} ]{0,30}):\s*(\S.*)$/u); return m ? { who: m[1].trim(), text: m[2] } : { who, text: x }; });
const scriptFile = o.script ?? (dir && newest('script', 'script', 'json')); let lines = []; let language = o.language;
if (scriptFile) {
  const raw = fs.readFileSync(scriptFile, 'utf8');
  if (scriptFile.endsWith('.json')) {
    const j = JSON.parse(raw); if (!Array.isArray(j.scenes)) stop(`${scriptFile} has no scenes`); language ??= j.language; const names = new Map((j.cast ?? []).map((c) => [c.id, c.name]));
    lines = j.scenes.flatMap((s, n) => (s.lines ?? parts(s.narration ?? '')).filter((l) => l.text?.trim()).map((l, i) => ({ scene: n + 1, who: names.get(l.speaker) ?? l.speaker ?? l.who, text: l.text, file: dir && !o.script ? newest('audio', `${s.id}-line-${i + 1}`, 'wav') : null })));
  } else lines = parts(raw).map((l) => ({ ...l, scene: null, file: null }));
}
const edited = !!(dir && o.video);
let film = o.video ?? target;
if (dir && !o.video) { film = newest('output', path.basename(dir), 'mp4') ?? newest('audio', 'mix', 'wav'); if (!film) stop(`${dir} has neither a finished video nor a mix. Give the folder of a film whose sound is ready.`); }
// The subtitles of the film do not fit an edited version, in which scenes can be shorter or gone.
const srtFile = o.srt ?? (dir && !edited ? newest('audio', 'subtitles', 'srt') : null); const cues = srtFile ? readSrt(fs.readFileSync(srtFile, 'utf8')) : [];
const written = lines.length > 0; if (!written) lines = cues.map((c) => ({ scene: null, who: null, text: c.text, file: null })); // the subtitles are then the only words we know

// --- Tools ---------------------------------------------------------------------------------------------------------------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sound-review-')); process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(130));
const python = (script, job) => new Promise((ok, no) => {
  const c = spawn(PYTHON, ['-I', path.join(import.meta.dirname, script)], { cwd: tmp, stdio: ['pipe', 'pipe', 'pipe'] }); let out = ''; let err = '';
  process.on('exit', () => c.kill()); c.stdout.setEncoding('utf8').on('data', (d) => { out += d; }); c.stderr.setEncoding('utf8').on('data', (d) => { err += d; });
  c.on('error', no); c.on('close', (code) => { if (code) no(new Error(`${script} stopped: ${err.trim().split('\n').slice(-3).join(' | ')}`)); else { const say = err.match(/^The graphics card.*$/m); if (say) console.log(say[0]); ok(out); } });
  c.stdin.end(JSON.stringify(job));
});
const clock = (t) => `${Math.floor(t / 60)}:${(Math.max(0, t) % 60).toFixed(1).padStart(4, '0')}`;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

if (!(await probe(film, { count: false })).audio) stop(`${path.basename(film)} has no sound track`);
const wav = path.join(tmp, 'film.wav'); await ffmpeg(['-i', path.resolve(film), '-map', '0:a:0', '-c:a', 'pcm_f32le', '-ar', '48000', wav]);
const recorded = lines.filter((l) => l.file);
const m = JSON.parse(await python('measure.py', { film: wav, lines: recorded.map((l) => l.file) })); recorded.forEach((l, i) => { l.m = m.lines[i]; });
const loudLog = path.join(tmp, 'loud.txt');
const summary = await ffmpeg(['-i', wav, '-af', `ebur128=peak=true:metadata=1,ametadata=print:key=lavfi.r128.M:file=${loudLog}`, '-f', 'null', '-']);
const last = (re) => Number([...summary.matchAll(re)].at(-1)?.[1]); const loud = { lufs: last(/I:\s+(-?[\d.]+) LUFS/g), range: last(/LRA:\s+([\d.]+) LU/g), peak: last(/Peak:\s+(-?[\d.]+) dBFS/g) };
const moment = []; { let t = 0; for (const l of fs.readFileSync(loudLog, 'utf8').split('\n')) { const a = l.match(/pts_time:([\d.]+)/); if (a) t = Number(a[1]); const b = l.match(/r128\.M=(-?[\d.]+)/); if (b) moment.push([t, Number(b[1])]); } }

// --- Listen --------------------------------------------------------------------------------------------------------------
const placed = recorded.filter((l) => l.m.at !== undefined); const whole = !o['no-words'] && (lines.length > placed.length || !lines.length); let heardAll = null; let device = null;
if (!o['no-words']) {
  const clips = []; const clip = async (name, args) => { const f = path.join(tmp, name); await ffmpeg([...args, '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', f]); clips.push(f); };
  // Each line twice: as it sounds in the film, and the recording alone. The second says whether the words or the music are the reason.
  for (const [i, l] of placed.entries()) { l.from = Math.max(0, l.m.at - 0.2); await clip(`f${i}.wav`, ['-ss', String(l.from), '-t', String(l.m.sec + 0.4), '-i', wav]); await clip(`r${i}.wav`, ['-i', l.file]); }
  if (whole) await clip('all.wav', ['-i', wav]);
  const [head, ...said] = (await python('transcribe.py', { model: MODEL, device: o.device, language: (language ?? 'Hindi').toLowerCase(), clips })).trim().split('\n').map((x) => JSON.parse(x)); device = head.device;
  placed.forEach((l, i) => { l.film = said[i * 2]; l.alone = said[i * 2 + 1]; }); if (whole) heardAll = said.at(-1);
}
/** Heard words as single words with their times. A word of more than 1.5 s has a silence in front of it, which the program counts in. */
const split = (h, from = 0) => h.words.map((w) => (w.to - w.from > 1.5 ? { ...w, from: w.to - 0.6 } : w)).flatMap((w) => wordsOf(w.text).map((text) => ({ text, from: from + (w.from ?? 0), to: from + (w.to ?? w.from ?? 0) })));

// --- Places to listen to -------------------------------------------------------------------------------------------------
const found = []; const say = (rank, t, kind, text) => found.push({ rank, t, kind, text });
const name = (l) => `${l.scene ? `scene ${l.scene}, ` : ''}${l.who ? `${l.who}, ` : ''}"${l.text.length > 60 ? `${l.text.slice(0, 57)}…` : l.text}"`;
for (const l of placed) {
  l.start = l.m.start; l.end = l.m.end; l.words = wordsOf(l.text);
  for (const [a, b] of l.m.gone) say(0, a, 'missing', `the recording is in the film, but without the part from ${clock(a)} to ${clock(b)} (${name(l)})`);
  if (!l.film) continue;
  const heard = split(l.film, l.from); const f = differences(l.words, heard.map((w) => w.text)); const r = differences(l.words, wordsOf(l.alone.text));
  l.times = match(l.words, heard.map((w) => w.text)).words.map((w) => (w.share >= 0.5 && w.beside.length ? heard[w.beside[0]].from : null));
  const when = (d) => { for (let i = Math.max(0, d.first); i >= 0; i--) if (l.times[i] != null) return l.times[i]; return l.start; };
  // A word that was understood once, in the film or in the recording, was said.
  const ok = (d) => d.first >= 0 && f.words.slice(d.first, d.first + d.count).every((w) => w.share >= 0.6);
  const both = r.list.filter((d) => (d.first < 0 ? f.list.some((x) => x.first < 0) : !ok(d)));
  for (const d of both) say(1, when(d), 'words', d.first < 0 ? `more is said than was written: "${d.heard}" (${name(l)})` : `written "${d.written}", heard ${d.heard ? `"${d.heard}"` : 'nothing'} (${name(l)})`);
  const lost = f.list.filter((d) => d.first >= 0 && r.words.slice(d.first, d.first + d.count).every((w) => w.share >= 0.6)); const n = lost.reduce((s, d) => s + d.count, 0);
  if (!l.m.gone.length && (n >= 2 || (n && l.words.length <= 3))) say(2, when(lost[0]), 'words', `clear in the recording, hard to understand in the film: "${lost.map((d) => d.written).join('", "')}" (${name(l)})`);
}
// Lines without a recording, or whose recording is not in the film: look for their words in the whole film.
const rest = lines.filter((l) => !placed.includes(l)); for (const l of rest) l.words = wordsOf(l.text);
if (heardAll && lines.length) {
  const heard = split(heardAll); const all = lines.flatMap((l) => l.words); if (all.length > 3000) stop('The script is too long to compare at once. Give a part of it.');
  const w = match(all, heard.map((x) => x.text)).words; let k = 0;
  for (const l of lines) {
    const mine = w.slice(k, k + l.words.length); k += l.words.length; if (placed.includes(l)) continue;
    const at = mine.filter((x) => x.share >= 0.6 && x.beside.length); const share = mine.reduce((s, x) => s + x.share, 0) / Math.max(1, mine.length);
    if (share < 0.45 || !at.length) { l.lost = true; continue; }
    l.times = mine.map((x) => (x.share >= 0.6 && x.beside.length ? heard[x.beside[0]].from : null)); l.start = l.times.find((x) => x != null); l.end = heard[at.at(-1).beside.at(-1)].to; if (at[0] !== mine[0]) l.loose = true; if (at.at(-1) !== mine.at(-1)) l.cut = true;
    const near = heard.filter((x) => x.from >= l.start - 1 && x.to <= l.end + 1).map((x) => x.text);
    for (const d of differences(l.words, near).list) if (d.first >= 0) say(1, l.times.slice(0, d.first + 1).findLast((x) => x != null) ?? l.start, 'words', `written "${d.written}", heard ${d.heard ? `"${d.heard}"` : 'nothing'} (${name(l)})`);
  }
  if (rest.length === lines.length && rest.every((l) => l.lost)) { say(0, 0, 'missing', 'none of the written lines was heard. Is this the right film, and were its voices turned on?'); for (const l of rest) l.told = true; }
}
for (const l of rest) if (!l.told && (l.lost || (l.m && !heardAll))) {
  const i = lines.indexOf(l); const t = lines.slice(0, i).findLast((x) => x.end !== undefined)?.end ?? 0; const to = lines.slice(i + 1).find((x) => x.start !== undefined)?.start ?? m.sec;
  l.told = true; say(0, t, 'missing', `this line was not found between ${clock(t)} and ${clock(to)}: ${name(l)}`);
}

// Levels
const said = lines.filter((l) => l.start !== undefined).sort((a, b) => a.start - b.start); const complete = placed.filter((l) => !l.m.gone.length); const usual = median(complete.map((l) => l.m.voice));
const covered = complete.filter((l) => l.m.voice - l.m.rest < 10); for (const l of covered) say(l.m.voice - l.m.rest < 5 ? 0 : 1, l.start, 'music', `music and noise are only ${Math.round(l.m.voice - l.m.rest)} dB below the voice (${name(l)})`);
for (const l of complete) {
  const d = l.m.voice - usual; if (Math.abs(d) >= 6) say(1, l.start, 'level', `the voice is ${Math.abs(d).toFixed(0)} dB ${d < 0 ? 'quieter' : 'louder'} than in the other lines (${name(l)})`);
  for (const [a, b] of l.m.pauses) if (b - a >= 1.5) say(2, a, 'silence', `the voice stops for ${(b - a).toFixed(1)} s in the middle of the line (${name(l)})`);
  if (l.m.limit.length) say(1, l.start, 'distortion', `the recording itself reaches the top of the scale and may crackle (${name(l)})`);
}
for (const [a, b] of m.dead) if (b - a >= 1 && b < m.sec - 0.2) say(1, a, 'silence', `no sound at all for ${(b - a).toFixed(1)} s, not even music or background`); else if (b - a >= 2) say(2, a, 'silence', `the film ends with ${(b - a).toFixed(1)} s without any sound`);
if (said.length) for (const [a, b] of [0, ...said.map((l) => l.end)].map((x, i) => [x, said[i]?.start ?? m.sec])) if (b - a > 7 && !found.some((x) => x.kind === 'missing' && x.t >= a - 0.1 && x.t <= b)) say(2, a, 'silence', `nobody speaks for ${(b - a).toFixed(0)} s. Is that meant?`);
const speech = moment.filter(([t]) => placed.some((l) => t >= l.start && t <= l.end)).map((x) => x[1]); const every = moment.map((x) => x[1]).sort((a, b) => a - b);
const normal = speech.length ? median(speech) : every[Math.floor(every.length * 0.9)] ?? 0; // without recordings the loud tenth of the film stands for the voices
{ let from = null; let top = -99; for (const [t, v] of [...moment, [m.sec, -99]]) { if (v > normal + 7) { from ??= t; top = Math.max(top, v); } else if (from !== null) { say(1, Math.max(0, from - 0.3), 'level', `suddenly loud: ${(top - normal).toFixed(0)} dB above the usual level${speech.length ? ' of the voices' : ''}`); from = null; top = -99; } } }
if (m.limit.length) say(1, m.limit[0], 'distortion', `the sound reaches the top of the scale in ${m.limit.length} ${m.limit.length === 1 ? 'place' : 'places'} (${m.limit.slice(0, 5).map(clock).join(', ')}${m.limit.length > 5 ? ', …' : ''}) and may crackle`);
if (loud.lufs < -26) say(1, 0, 'level', `the whole film is quiet (${loud.lufs} LUFS). On YouTube it will sound quieter than other videos`);
if (loud.lufs > -9) say(1, 0, 'level', `the whole film is very loud (${loud.lufs} LUFS)`);

// Subtitles
if (cues.length && said.length) {
  const all = lines.flatMap((l, n) => l.words.map((_, i) => ({ l, n, i }))); const c = cues.flatMap((q, n) => wordsOf(q.text).map((text) => ({ text, n }))); const w = match(c.map((x) => x.text), lines.flatMap((l) => l.words)).words; const early = [];
  for (const [n, q] of cues.entries()) {
    const at = w.filter((x, i) => c[i].n === n && x.share >= 0.6).flatMap((x) => x.beside).map((i) => all[i]); const l = at.length ? all[Math.min(...at.map((x) => all.indexOf(x)))] : null; if (!l || l.l.start === undefined) continue;
    const first = l.i === 0 && !l.l.loose; const t = first ? l.l.start : l.l.times?.[l.i]; if (t == null) continue;
    // A subtitle may stand there a moment before the voice: recordings begin with a short breath.
    const from = first ? Math.min(l.l.m?.at ?? t, t) : t; const off = q.start > t ? q.start - t : Math.min(0, q.start - from); early.push({ q, off, bad: Math.abs(off) > (first && l.l.m ? 0.5 : 0.8) });
    const end = at.filter((x) => x.l === l.l).at(-1); if (end.i === l.l.words.length - 1 && !l.l.cut && q.end < l.l.end - 0.5 && !early.at(-1).bad) say(2, q.end, 'subtitles', `the subtitle disappears ${(l.l.end - q.end).toFixed(1)} s before the voice has finished: "${q.text}"`);
  }
  const bad = early.filter((x) => x.bad); const word = (d) => `${Math.abs(d).toFixed(1)} s ${d > 0 ? 'after' : 'before'} the voice`;
  if (bad.length >= 3 && bad.length >= early.length * 0.6 && new Set(bad.map((x) => Math.sign(x.off))).size === 1) say(0, bad[0].q.start, 'subtitles', `most subtitles come at the wrong time: ${bad.length} of ${early.length}, about ${word(median(bad.map((x) => x.off)))}`);
  else for (const x of bad) say(1, x.q.start, 'subtitles', `the subtitle comes ${word(x.off)}: "${x.q.text}"`);
  if (written) for (const d of differences(lines.flatMap((l) => l.words), c.map((x) => x.text)).list) if (d.first >= 0) say(2, all[d.first].l.start ?? 0, 'subtitles', `the subtitles do not say "${d.written.length > 70 ? `${d.written.slice(0, 67)}…` : d.written}"${d.heard ? `, but "${d.heard}"` : ''}`);
}
// One cause, one entry: loud music covers many lines.
if (covered.length >= 3 && covered.length >= placed.length * 0.6) { const l = covered.reduce((a, b) => (a.m.voice - a.m.rest < b.m.voice - b.m.rest ? a : b)); for (let i = found.length - 1; i >= 0; i--) if (found[i].kind === 'music') found.splice(i, 1); say(0, l.start, 'music', `music and noise are loud behind ${covered.length} of ${placed.length} lines, at worst only ${Math.round(l.m.voice - l.m.rest)} dB below the voice (${name(l)})`); }

// --- Report --------------------------------------------------------------------------------------------------------------
found.sort((a, b) => a.rank - b.rank || a.t - b.t); const MOST = 12; const show = found.slice(0, MOST); const head = ['Listen here first', 'Listen here', 'If you have time']; const out = [`# Sound of ${path.basename(film)}`, ''];
if (!show.length) out.push('No place stands out. Listen to it once anyway: whether voices and music feel right, only a person can say.', '');
for (const r of [0, 1, 2]) { const list = show.filter((x) => x.rank === r); if (list.length) out.push(`## ${head[r]}`, '', ...list.map((x) => `- **${clock(x.t)}** ${x.kind}: ${x.text}`), ''); }
if (found.length > MOST) out.push(`And ${found.length - MOST} more of the same kinds.`, '');
const margin = placed.map((l) => l.m.voice - l.m.rest);
out.push('## Measured', '', `- Length ${clock(m.sec)}, loudness ${loud.lufs} LUFS (YouTube plays at -14 and does not make quiet films louder), highest peak ${loud.peak} dB, range ${loud.range} LU`);
if (placed.length) out.push(`- Voice above music and noise: ${Math.min(...margin).toFixed(0)} to ${Math.max(...margin).toFixed(0)} dB (under 10 is hard to follow)`);
out.push(`- ${lines.length ? `${said.length} of ${lines.length} ${written ? 'written lines' : 'subtitles'} found in the film` : 'No script was given, so the words were not compared'}${cues.length ? `, ${cues.length} subtitles compared` : ', no subtitles compared'}`);
if (edited && !o.srt) out.push('- This is an edited version: a missing line may have been cut on purpose, and its subtitles were not compared');
out.push(o['no-words'] ? '- The words were not checked (--no-words)' : `- Words by Whisper large-v3-turbo on the ${device === 'cuda' ? 'graphics card' : 'processor'}. It mishears Hindi sometimes, names most of all`, '');
if (placed.some((l) => l.film) || heardAll) out.push('## Heard', '', ...(placed.length ? ['| Time | Written | Heard in the film |', '|---|---|---|', ...placed.map((l) => `| ${clock(l.start)} | ${l.text} | ${l.film.text} |`), ''] : []), ...(heardAll ? [`The whole film: ${heardAll.text}`, ''] : []));
const to = path.resolve(o.out ?? (dir ? path.join(dir, 'renders', 'review') : path.dirname(target))); fs.mkdirSync(to, { recursive: true });
const file = path.join(to, dir ? 'sound.md' : `${path.parse(target).name}-sound.md`); fs.writeFileSync(file, out.join('\n')); console.log(`${out.join('\n')}\nSaved in ${file}`); process.exit(0);
