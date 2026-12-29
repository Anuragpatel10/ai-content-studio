import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// Types only: the page is bundled for the browser, but this makes the type check cover movie/motion.
import type {} from '../motion/page.ts';
import { frameCount } from '../src/contracts.ts';
import { exportEdit, moveCues, planEdit, reframe, type ExportOptions } from '../src/edit.ts';
import { ffmpeg, probe } from '../src/ffmpeg.ts';
import { EFFECTS, Edit, ICONS, MotionFilm } from '../src/media.ts';
import { checkMotionScene, encode, frameName, missingFrames, renderScene, renderStills } from '../src/render.ts';
import { RATE, wavBytes } from '../src/sound.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-')); after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const projectDir = path.join(tmp, 'project'); fs.mkdirSync(path.join(projectDir, 'clip'), { recursive: true });
const palette = { background: '#0b1533', surface: '#16264f', text: '#f4f7ff', accent: '#22c1f5', second: '#8b5cf6' };
const size = { width: 320, height: 180 };
const scene = (sceneId: string, duration: number, layers: object[], more = {}) => ({ sceneId, title: sceneId, duration, background: { from: '#0a1430', to: '#152c5e', pattern: 'none' }, transition: { type: 'cut', duration: 0 }, layers, ...more });
const film = (scenes: object[], more = {}) => MotionFilm.parse({ engine: 'motion', title: 'Test', fps: 24, ...size, palette, subtitles: [], scenes, ...more });
const full = { x: 50, y: 50, w: 90, h: 80 };
const items = [['वाष्पीकरण', 'sun', 40], ['Condensation', 'cloud', 35], ['वर्षा', 'rain', 25]].map(([label, icon, value]) => ({ label, icon, value }));
const read = (dir: string, n: number) => fs.readFileSync(path.join(dir, frameName(n)));
let made = 0;
async function stills(f: MotionFilm, times: number[]) { const outDir = path.join(tmp, `s${++made}`); await renderStills({ movie: f, projectDir, outDir, times }); return (t: number) => read(outDir, Math.round(t * f.fps)); }
/** The mean colour of a picture, or of a part of it. */
async function colour(file: string, crop = '') { const out = path.join(tmp, 'c.raw'); await ffmpeg(['-i', file, '-frames:v', '1', '-vf', `${crop ? `crop=${crop},` : ''}scale=1:1:flags=area,format=rgb24`, '-f', 'rawvideo', out]); return [...fs.readFileSync(out)]; }
const near = (a: number[], b: number[], by = 14) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= by), `${a} is not close to ${b}`);
const flat = (file: string, color: string, n = 1) => ffmpeg(['-f', 'lavfi', '-i', `color=${color}:s=320x180:r=24`, '-frames:v', String(n), '-start_number', '0', file]);
await flat(path.join(projectDir, 'red.png'), 'red'); await flat(path.join(projectDir, 'clip/f%06d.png'), 'blue', 2); await ffmpeg(['-f', 'lavfi', '-i', 'color=lime:s=320x180', '-frames:v', '1', path.join(projectDir, 'clip/f000002.png')]);

test('the same moment gives the same bytes, in any order', async () => {
  const f = film([scene('a', 1, [{ id: 'd', kind: 'diagram', form: 'cycle', items, ...full, stagger: 0.2 }, ...EFFECTS.map((effect) => ({ id: `e-${effect}`, kind: 'effect', effect, ...full }))], { background: { from: '#0a1430', to: '#152c5e', pattern: 'dots' } }),
    scene('b', 1, [{ id: 't', kind: 'text', role: 'title', text: 'पानी की यात्रा', ...full, enter: 'rise' }], { transition: { type: 'slide', duration: 0.5 } })]);
  const times = [0.25, 0.75, 1.125, 1.75]; const one = await stills(f, times);
  // Every moment again in a browser that has drawn nothing else, last one first.
  for (const t of [...times].reverse()) { const again = await stills(f, [t]); assert.ok(one(t).equals(again(t)), `${t} s differs`); }
  const dir = path.join(tmp, 'frames-a'); await renderScene({ movie: f, sceneId: 'a', projectDir, framesDir: dir, workers: 1 });
  assert.ok(read(dir, 18).equals(one(0.75))); assert.ok(!one(0.25).equals(one(0.75)), 'the picture moves');
});

test('every kind of layer draws something', async () => {
  const kinds: Record<string, object> = {
    text: { kind: 'text', role: 'heading', text: 'Water' }, type: { kind: 'text', role: 'heading', text: 'Water', enter: 'type' }, panel: { kind: 'panel', w: 50, h: 50, color: '#aa3355' }, points: { kind: 'points', items }, media: { kind: 'media', file: 'red.png', frames: null, zoom: 1.2 },
    ...Object.fromEntries(['flow', 'cycle', 'hub'].map((form) => [form, { kind: 'diagram', form, items }])), ...Object.fromEntries(['bar', 'line', 'donut'].map((form) => [form, { kind: 'chart', form, items, unit: '%' }])),
    ...Object.fromEntries(EFFECTS.map((effect) => [effect, { kind: 'effect', effect, amount: 1 }])), ...Object.fromEntries(ICONS.map((icon) => [`icon-${icon}`, { kind: 'icon', icon, enter: 'draw' }])),
  };
  // One second-long scene per layer. Lightning strikes within the first two seconds.
  const list = Object.entries(kinds); const f = film([scene('empty', 2, []), ...list.map(([id, l]) => scene(id, 2, [{ id, ...full, ...l }]))], { width: 160, height: 90 });
  const outDir = path.join(tmp, 'kinds'); const pick = (i: number, id: string) => (id === 'lightning' ? [0.4, 0.6, 0.8, 1, 1.2, 1.4] : [1.5]).map((t) => i * 2 + t);
  const all = [{ id: 'empty', i: 0 }, ...list.map(([id], i) => ({ id, i: i + 1 }))]; const seen = new Set<string>(); const blank = await stills(film([scene('empty', 2, [])], { width: 160, height: 90 }), pick(0, 'lightning').concat(1.5));
  for (const { id, i } of all.slice(1)) {
    const own = film([{ ...f.scenes[i], sceneId: 'empty' }], { width: 160, height: 90 }); const times = pick(0, id); await renderStills({ movie: own, projectDir, outDir, times });
    assert.ok(times.some((t) => !read(outDir, Math.round(t * 24)).equals(blank(t))), `${id} draws nothing`);
    seen.add(createHash('sha1').update(read(outDir, Math.round(times.at(-1)! * 24))).digest('hex'));
  }
  assert.ok(seen.size >= list.length - 1, 'every kind looks different'); // text and typed text end the same
});

test('enter, exit, until, keys and transitions', async () => {
  const red = { kind: 'media', file: 'red.png', frames: null, x: 50, y: 50, w: 100, h: 100, enter: 'none' }; const at = async (f: MotionFilm, t: number, crop?: string) => { const outDir = path.join(tmp, `k${++made}`); const [file] = await renderStills({ movie: f, projectDir, outDir, times: [t] }); return colour(file, crop); };
  const RED = [254, 0, 0]; const timed = film([scene('a', 2, [{ id: 'm', ...red, at: 0.5, until: 1.5, exit: 'fade' }])]);
  assert.ok((await at(timed, 0.25))[0] < 60); near(await at(timed, 0.75), RED); assert.ok((await at(timed, 1.75))[0] < 60); const leaving = (await at(timed, 1.375))[0]; assert.ok(leaving > 60 && leaving < 250, `half gone: ${leaving}`);
  const moved = film([scene('a', 2, [{ id: 'm', ...red, w: 50, x: 25, keys: [{ t: 0.5 }, { t: 1.5, x: 50 }] }])]);
  near(await at(moved, 0.25, '80:80:40:50'), RED, 20); near(await at(moved, 1.75, '80:80:200:50'), RED, 20); assert.ok((await at(moved, 1.75, '80:80:40:50'))[0] < 60);
  const clip = film([scene('a', 1, [{ id: 'm', ...red, file: null, frames: { dir: 'clip', count: 3, fps: 4 } }])]);
  near(await at(clip, 0.1), [0, 0, 254]); near(await at(clip, 0.96), [0, 254, 0]); // holds its last frame
  for (const type of ['fade', 'slide']) {
    const two = film([scene('a', 1, [{ id: 'm', ...red }]), scene('b', 1, [{ id: 'm', ...red, file: null, frames: { dir: 'clip', count: 1, fps: 4 } }], { transition: { type, duration: 0.5 } })]);
    const mid = await at(two, 1.25); assert.ok(mid[0] > 20 && mid[2] > 20, `${type} shows both: ${mid}`); near(await at(two, 1.6), [0, 0, 254]);
  }
});

test('Hindi: conjuncts, wrapping, shrinking', async () => {
  const text = (t: string, more = {}) => film([scene('a', 1, [{ id: 't', kind: 'text', role: 'title', text: t, ...full, enter: 'none', ...more }])]);
  const png = async (t: string, more = {}) => (await stills(text(t, more), [0.9]))(0.9);
  // Shaped as one conjunct, it is not the same picture as its letters kept apart by a zero-width non-joiner.
  assert.ok(!(await png('क्ष')).equals(await png('क्\u200cष'))); assert.ok(!(await png('क्ष')).equals(await png('ज्ञ')));
  assert.deepEqual((await checkMotionScene({ film: text('विज्ञान और the Water Cycle: श्रृंखला, क्षेत्र, अद्भुत'), sceneId: 'a', projectDir })).problems, []);
});

test('resume, and a new picture file draws the scene again', async () => {
  const framesDir = path.join(tmp, 'resume'); fs.copyFileSync(path.join(projectDir, 'red.png'), path.join(projectDir, 'art.png'));
  const f = film([scene('a', 0.25, [{ id: 'm', kind: 'media', file: 'art.png', frames: null, ...full }]), scene('b', 0.25, [{ id: 't', kind: 'text', role: 'body', text: 'b', ...full }])]);
  const run = async (sceneId: string, movie = f) => { const r = await renderScene({ movie, sceneId, projectDir, framesDir }); return [r.rendered, r.reused]; };
  assert.deepEqual(await run('a'), [6, 0]); await assert.rejects(encode({ framesDir, movie: f, out: path.join(tmp, 'x.mp4') }), /6 of 12 frames are missing/); assert.deepEqual(await run('b'), [6, 0]);
  fs.rmSync(path.join(framesDir, frameName(1))); fs.truncateSync(path.join(framesDir, frameName(3)), 100); assert.deepEqual(await run('a'), [2, 4]); assert.deepEqual(await run('a'), [0, 6]);
  const info = await encode({ framesDir, movie: f, out: path.join(tmp, 'film.mp4') }); assert.deepEqual([info.frames, info.video?.width], [12, 320]);
  fs.copyFileSync(path.join(projectDir, 'clip/f000000.png'), path.join(projectDir, 'art.png')); assert.deepEqual(await run('a'), [6, 0]); assert.deepEqual(await run('b'), [0, 6]);
  const other = structuredClone(f); other.palette.accent = '#ff0000'; assert.deepEqual(await run('b', other), [6, 0]);
  await assert.rejects(renderScene({ movie: film([scene('a', 0.25, [{ id: 'm', kind: 'media', file: '../x.png', frames: null, ...full }])]), sceneId: 'a', projectDir, framesDir }), /x\.png/);
});

test('checkMotionScene finds what a viewer would notice', async () => {
  const check = async (layers: object[], more = {}) => (await checkMotionScene({ film: film([scene('a', 4, layers, more)]), sceneId: 'a', projectDir })).problems;
  const t = { id: 't', kind: 'text', role: 'body', text: 'पानी बचाएँ', ...full };
  assert.deepEqual(await check([{ ...t, y: 15, h: 20 }, { id: 'c', kind: 'chart', form: 'bar', items, ...full, y: 63, h: 66 }]), []);
  const one = async (layers: object[], want: RegExp, more = {}) => { const p = await check(layers, more); assert.equal(p.length, 1, p.join(' | ')); assert.match(p[0], want); };
  await one([{ ...t, text: 'बहुत लंबा वाक्य '.repeat(12), w: 20, h: 8 }], /^t: .*does not fit/);
  await one([{ ...t, x: 98, w: 30 }], /^t: .*partly outside the frame/);
  await one([{ ...t, color: '#1b2a55' }], /^t: .*hard to read.*contrast/);
  await one([{ ...t, at: 1.5, until: 2.4, color: '#1b2a55' }], /hard to read/); // between the three moments
  await one([{ id: 'm', kind: 'media', file: 'none.png', frames: null, ...full }], /^m: none\.png is missing/);
  await one([{ id: 'm', kind: 'media', file: null, frames: { dir: 'clip', count: 5, fps: 24 }, ...full }], /^m: 2 pictures are missing.*clip\/f000003\.png/);
  await one([{ ...t, at: 9 }], /never seen/);
  fs.writeFileSync(path.join(projectDir, 'broken.png'), 'no picture'); await one([{ id: 'm', kind: 'media', file: 'broken.png', frames: null, ...full }], /broken\.png/);
});

test('exportEdit: order, trims, fades, sound, subtitles, shape', async (tt) => {
  // Three scenes of one colour each: red, lime, blue; the sound is 300, 600 and 1200 Hz.
  const paint = (id: string, file: string) => ({ id, kind: 'media', file, frames: null, x: 50, y: 50, w: 100, h: 100, enter: 'none' });
  const f = film([scene('one', 1, [paint('m', 'red.png')]), scene('two', 1, [paint('m', 'clip/f000002.png')]), scene('three', 1, [paint('m', 'clip/f000001.png')], { transition: { type: 'fade', duration: 0.25 } })], { subtitles: [{ start: 0.5, end: 1.25, text: 'नमस्ते' }, { start: 2.5, end: 2.9, text: 'three' }] });
  const framesDir = path.join(tmp, 'edit-frames'); for (const s of f.scenes) await renderScene({ movie: f, sceneId: s.sceneId, projectDir, framesDir });
  const tone = (hz: (t: number) => number, a: number) => { const p = new Float32Array(3 * RATE); for (let i = 0; i < p.length; i++) p[i] = a * Math.sin((2 * Math.PI * hz(i / RATE) * i) / RATE); return p; };
  const voice = tone((t) => [300, 600, 1200][Math.min(2, Math.floor(t))], 0.2); const music = tone(() => 90, 0.2); fs.writeFileSync(path.join(projectDir, 'mix.wav'), wavBytes(voice.map((v, i) => v + music[i]))); fs.writeFileSync(path.join(projectDir, 'rest.wav'), wavBytes(voice));
  const print = () => fs.readdirSync(framesDir).map((n) => `${n} ${fs.statSync(path.join(framesDir, n)).mtimeMs}`).join(); const before = print();
  const clip = (sceneId: string, from: number, to: number, more = {}) => ({ sceneId, from, to, transition: { type: 'cut', duration: 0 }, ...more });
  const edit = (clips: object[], more = {}) => Edit.parse({ clips, subtitles: { show: false, cues: null }, music: { gain: 1 }, shape: '16:9', ...more });
  const go = (name: string, e: Edit, more: Partial<ExportOptions> = {}) => exportEdit({ film: f, edit: e, framesDir, audio: 'mix.wav', projectDir, out: path.join(tmp, 'exports', name), ...more });
  const at = (name: string, t: number, crop?: string) => { const png = path.join(tmp, 'at.png'); return ffmpeg(['-ss', String(t), '-i', path.join(tmp, 'exports', name), '-frames:v', '1', png]).then(() => colour(png, crop)); };
  /** How loud one pitch is in a part of the sound. */
  const level = async (name: string, from: number, sec: number, hz: number) => { const raw = path.join(tmp, 'a.raw'); await ffmpeg(['-i', path.join(tmp, 'exports', name), '-ss', String(from), '-t', String(sec), '-ac', '1', '-ar', '48000', '-f', 's16le', raw]); const b = fs.readFileSync(raw); let re = 0; let im = 0; const n = b.length / 2; for (let i = 0; i < n; i++) { const v = b.readInt16LE(i * 2) / 32768; re += v * Math.cos((2 * Math.PI * hz * i) / RATE); im += v * Math.sin((2 * Math.PI * hz * i) / RATE); } return (2 * Math.hypot(re, im)) / n; };

  await tt.test('reordered and trimmed, with picture and sound together', async () => {
    const r = await go('a.mp4', edit([clip('two', 0.25, 0.75), clip('one', 0, 0.5, { gain: 0.5 }), clip('three', 0, 1)]));
    assert.deepEqual([r.frames, r.video?.codec, r.video?.fps, r.audio?.codec, r.audio?.rate], [48, 'h264', 24, 'aac', 48000]); assert.ok(Math.abs(r.duration - 2) < 0.03, `${r.duration}`);
    near(await at('a.mp4', 0.45), [0, 254, 0], 25); near(await at('a.mp4', 0.54), [254, 0, 0], 25); near(await at('a.mp4', 0.95), [254, 0, 0], 25);
    near(await at('a.mp4', 1.02), [0, 0, 254], 25); // the fade from "two" that is drawn into this scene is left out here
    assert.equal(r.notes.length, 1); assert.match(r.notes[0], /"three" no longer follows/);
    assert.ok(Math.abs((await level('a.mp4', 0.05, 0.4, 600)) - 0.2) < 0.03); assert.ok(Math.abs((await level('a.mp4', 0.55, 0.4, 300)) - 0.1) < 0.02); assert.ok(Math.abs((await level('a.mp4', 1.05, 0.9, 1200)) - 0.2) < 0.03); assert.ok((await level('a.mp4', 0.05, 0.4, 300)) < 0.02);
  });
  await tt.test('the unchanged film keeps every frame and its own fade', async () => {
    const r = await go('same.mp4', edit(f.scenes.map((s) => clip(s.sceneId, 0, 1)))); assert.deepEqual([r.frames, r.notes], [72, []]);
    const mid = await at('same.mp4', 2.1); assert.ok(mid[1] > 40 && mid[2] > 40, `${mid}`);
  });
  await tt.test('fades, subtitles and a tall picture', async () => {
    const r = await go('b.mp4', edit([clip('one', 0, 1, { transition: { type: 'fade', duration: 0.5 } }), clip('two', 0, 1, { transition: { type: 'fade', duration: 0.5 } })], { shape: '9:16', subtitles: { show: true, cues: null } }));
    assert.deepEqual([r.frames, r.video?.width, r.video?.height], [48, 180, 320]); const top = '180:120:0:0'; const early = await at('b.mp4', 0.05, top); assert.ok(early[0] < 60, `starts black: ${early}`); near(await at('b.mp4', 0.8, top), [254, 0, 0], 25);
    const mid = await at('b.mp4', 1.25, top); assert.ok(mid[0] > 60 && mid[1] > 60, `both: ${mid}`); assert.deepEqual(r.cues, [{ start: 0.5, end: 1.25, text: 'नमस्ते' }]);
    const band = '24:12:78:249'; assert.ok((await at('b.mp4', 0.8, band))[1] > 4, 'the subtitle is drawn'); const s = await go('c.mp4', edit([clip('one', 0, 1)], { shape: '1:1' })); assert.deepEqual([s.video?.width, s.video?.height, s.cues.length], [180, 180, 0]);
  });
  await tt.test('music alone, only with stems', async () => {
    const e = edit([clip('one', 0, 1)], { music: { gain: 0 } }); const no = await go('m1.mp4', e); assert.match(no.notes[0], /music volume was not changed/); assert.ok((await level('m1.mp4', 0.1, 0.8, 90)) > 0.15);
    const yes = await go('m2.mp4', e, { stems: { rest: 'rest.wav' } }); assert.deepEqual(yes.notes, []); assert.ok((await level('m2.mp4', 0.1, 0.8, 90)) < 0.01); assert.ok(Math.abs((await level('m2.mp4', 0.1, 0.8, 300)) - 0.2) < 0.03);
    await go('m3.mp4', { ...e, music: { gain: 2 } }, { stems: { rest: 'rest.wav' } }); assert.ok(Math.abs((await level('m3.mp4', 0.1, 0.8, 90)) - 0.4) < 0.05);
  });
  await tt.test('refuses what does not match, and leaves nothing behind', async () => {
    await assert.rejects(go('z.mp4', edit([clip('none', 0, 1)])), /not in the film/); await assert.rejects(go('z.mp4', edit([clip('one', 0, 3)])), /1 s long/); await assert.rejects(go('z.mp4', edit([clip('one', 0.5, 0.5)])), /empty/);
    const stop = new AbortController(); stop.abort(); await assert.rejects(go('z.mp4', edit([clip('one', 0, 1)]), { signal: stop.signal }), { name: 'AbortError' });
    const less = path.join(tmp, 'less'); fs.cpSync(framesDir, less, { recursive: true }); fs.rmSync(path.join(less, frameName(30))); await assert.rejects(go('z.mp4', edit([clip('two', 0, 1)]), { framesDir: less }), /1 frames .* missing/); assert.equal((await go('ok.mp4', edit([clip('one', 0, 1)]), { framesDir: less, audio: null })).audio, null);
    assert.deepEqual(fs.readdirSync(path.join(tmp, 'exports')).filter((n) => !/^(a|same|b|c|m\d|ok)\.mp4$/.test(n)), []); assert.equal(print(), before, 'the finished frames are untouched'); assert.equal((await probe(path.join(tmp, 'exports/a.mp4'))).subtitles, false);
  });
});

test('edit arithmetic', () => {
  const f = film([scene('one', 1.02, []), scene('two', 1.02, [])]); const clip = (sceneId: string, from: number, to: number) => ({ sceneId, from, to, gain: 1, transition: { type: 'cut' as const, duration: 0 } });
  const e = Edit.parse({ clips: [clip('one', 0, 1.02), clip('two', 0, 1.02)], subtitles: { show: true, cues: null }, music: { gain: 1 }, shape: '16:9' }); assert.equal(planEdit(f, e).count, frameCount(f)); assert.ok(planEdit(f, e).cuts.every((c) => c.joined));
  const split = planEdit(f, { ...e, clips: [clip('one', 0, 0.5), clip('one', 0.5, 1)] }); assert.deepEqual(moveCues([{ start: 0.25, end: 0.75, text: 'x' }], split.cuts, 24), [{ start: 0.25, end: 0.75, text: 'x' }]);
  assert.deepEqual(reframe(1920, 1080, '9:16'), { crop: { width: 608, height: 1080 }, width: 1080, height: 1920 }); assert.equal(reframe(1920, 1080, '16:9'), null); assert.deepEqual(reframe(1080, 1920, '16:9'), { crop: { width: 1080, height: 608 }, width: 1920, height: 1080 });
  assert.deepEqual(missingFrames(tmp, 0, 2), [0, 1]);
});
