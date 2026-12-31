/**
 * Does the skill still find what it should? Makes copies of a film in a temporary folder, puts one fault into each, and looks whether sound.mjs reports it. The film itself is not changed.
 *   faults.mjs <projects/slug> [--no-words] [--only NAME]
 * Needs a finished film with recorded voices and at least three lines. About 40 seconds a fault with the graphics card, 2 seconds with --no-words.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO, stop } from '../scripts/paths.mjs';

const args = process.argv.slice(2); const quick = args.includes('--no-words'); const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const src = path.resolve(args[0] ?? ''); if (!args[0] || !fs.existsSync(path.join(src, 'audio'))) stop('Give the folder of a finished film: faults.mjs projects/<slug>');
const { readWav, wavBytes, RATE } = await import(pathToFileURL(path.join(REPO, 'movie', 'src', 'sound.ts')).href); const { ffmpeg } = await import(pathToFileURL(path.join(REPO, 'movie', 'src', 'ffmpeg.ts')).href);
const newest = (folder, re) => fs.readdirSync(path.join(src, folder)).filter((f) => re.test(f)).sort((a, b) => Number(b.match(/\.v(\d+)\./)[1]) - Number(a.match(/\.v(\d+)\./)[1]))[0];
const film = JSON.parse(fs.readFileSync(path.join(src, 'scenes', newest('scenes', /^movie\.v\d+\.json$/)), 'utf8')); const script = JSON.parse(fs.readFileSync(path.join(src, 'script', newest('script', /^script\.v\d+\.json$/)), 'utf8'));
const load = async (n) => (await readWav(path.join(src, 'audio', newest('audio', new RegExp(`^${n}\\.v\\d+\\.wav$`))))).pcm; const rest = await load('mix-without-music'); const music = await load('mix-music');
const srt = fs.readFileSync(path.join(src, 'audio', newest('audio', /^subtitles\.v\d+\.srt$/)), 'utf8');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sound-faults-')); process.on('exit', () => fs.rmSync(root, { recursive: true, force: true })); const slug = path.basename(src);
/** Where each line lies, from the skill's own measurement of the untouched film: that is checked first. */
function review(dir) {
  const r = spawnSync(process.execPath, [path.join(import.meta.dirname, '..', 'scripts', 'sound.mjs'), dir, '--out', dir, ...(quick ? ['--no-words'] : [])], { encoding: 'utf8' });
  if (r.status) stop(`sound.mjs stopped: ${r.stderr.trim()}`); return r.stdout.split('## Measured')[0].split('\n').filter((l) => l.startsWith('- **'));
}
async function make(name, { mix, subs = srt, text = script }) {
  const dir = path.join(root, name, slug); for (const d of ['audio', 'script', 'output']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  for (const f of fs.readdirSync(path.join(src, 'audio'))) if (/-line-\d+\.v\d+\.wav$/.test(f)) fs.copyFileSync(path.join(src, 'audio', f), path.join(dir, 'audio', f));
  fs.writeFileSync(path.join(dir, 'audio', 'subtitles.v1.srt'), subs); fs.writeFileSync(path.join(dir, 'script', 'script.v1.json'), JSON.stringify(text));
  const w = path.join(dir, 'x.wav'); fs.writeFileSync(w, wavBytes(mix)); await ffmpeg(['-i', w, '-c:a', 'aac', '-b:a', '192k', path.join(dir, 'output', `${slug}.v1.mp4`)]); fs.rmSync(w); return dir;
}
const blend = (f) => Float32Array.from(rest, (v, i) => f(v, music[i] ?? 0, i / RATE));
const cues = film.subtitles; const mid = Math.floor(cues.length / 2); const inside = (t, a, b) => t >= a && t <= b;
// Whole lines, from the subtitles: neighbouring ones that touch belong to one recording.
const lines = []; for (const c of cues) { const l = lines.at(-1); if (l && c.start - l.end < 0.05) l.end = c.end; else lines.push({ start: c.start, end: c.end }); }
const L = lines[Math.floor(lines.length / 2)]; const gap = lines.slice(1).map((l, i) => [lines[i].end, l.start]).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
const later = (s, by) => s.replace(/(\d+):(\d+):(\d+),(\d+)/g, (_, h, m, sec, ms) => { const t = Math.max(0, h * 3600e3 + m * 60e3 + sec * 1e3 + +ms + by * 1e3); return new Date(t).toISOString().slice(11, 23).replace('.', ','); });
const wrong = structuredClone(script); { const l = wrong.scenes.flatMap((s) => s.lines)[0]; const w = l.text.split(' '); w[Math.floor(w.length / 2)] = 'हवाई'; w.splice(Math.floor(w.length / 2) + 1, 0, 'जहाज़'); l.text = w.join(' '); }
const FAULTS = {
  'a missing line': { want: /missing:/, mix: () => blend((r, m, t) => (inside(t, L.start, L.end) ? 0 : r) + m) },
  'half a line cut off': { want: /missing: the recording is in the film, but/, mix: () => blend((r, m, t) => (inside(t, (L.start + L.end) / 2, L.end) ? 0 : r) + m) },
  'music too loud': { want: /music:/, mix: () => blend((r, m) => r * 0.6 + m * 5) },
  'subtitles 1.2 s late': { want: /subtitles: most .*after/, subs: later(srt, 1.2) },
  'subtitles 1.5 s early': { want: /subtitles: most .*before/, subs: later(srt, -1.5) },
  'no sound for 1.5 s': { want: /silence: no sound at all/, mix: () => blend((r, m, t) => (inside(t, (gap[0] + gap[1]) / 2 - 0.75, (gap[0] + gap[1]) / 2 + 0.75) ? 0 : r + m)) },
  'a sudden bang': { want: /level: suddenly loud/, mix: () => blend((r, m, t) => r * 0.5 + m * 0.5 + (inside(t, gap[1] - 0.6, gap[1] - 0.1) ? 0.8 * Math.sin(t * 2800) : 0)) },
  'one quiet line': { want: /level: the voice is .* quieter/, mix: () => blend((r, m, t) => r * (inside(t, L.start, L.end) ? 0.3 : 1) + m * 0.3) },
  'sound that crackles': { want: /distortion:/, mix: () => blend((r, m) => (r + m) * 5) },
  'other words than written': { want: /words: written .*हवाई/, words: true, text: wrong },
};
let bad = 0; const clean = review(await make('clean', { mix: blend((r, m) => r + m) })); console.log(`${clean.length ? '?' : 'ok'}  the untouched film: ${clean.length} places\n${clean.map((l) => `      ${l}`).join('\n')}`);
for (const [name, f] of Object.entries(FAULTS)) {
  if ((only && !name.includes(only)) || (quick && f.words)) continue;
  const got = review(await make(name.replace(/\W+/g, '-'), { mix: f.mix?.() ?? blend((r, m) => r + m), subs: f.subs, text: f.text })); const hit = got.find((l) => f.want.test(l)); if (!hit) bad++;
  console.log(`${hit ? 'ok ' : 'NOT FOUND'}  ${name}: ${hit ?? ''}\n${got.filter((l) => l !== hit).map((l) => `      also ${l}`).join('\n')}`.trimEnd());
}
console.log(bad ? `${bad} faults were not found` : 'Every fault was found'); process.exit(bad ? 1 : 0);
