/** Colour moods: the numbers, and the same numbers in a real export. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { exportEdit } from '../src/edit.ts';
import { ffmpeg } from '../src/ffmpeg.ts';
import { apply, gradeOf, MOODS, moods } from '../src/grade.ts';
import { Edit, MotionFilm } from '../src/media.ts';
import { frameName } from '../src/render.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'grade-')); after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const looks = MOODS.filter((m) => m !== 'none');

test('every mood keeps the order of light and dark, and stays in range', () => {
  assert.equal(moods.length, MOODS.length); for (const m of looks) {
    let last = -1; for (let i = 0; i <= 64; i++) { const c = apply(gradeOf(m)!, [i / 64, i / 64, i / 64]); assert.ok(c.every((x) => x >= 0 && x <= 1), m); const sum = c[0] + c[1] + c[2]; assert.ok(sum > last, `${m}: ${i} is not lighter than the step before`); last = sum; }
  }
  const [r, g, b] = apply(gradeOf('mono')!, [0.9, 0.3, 0.1]); assert.ok(Math.abs(r - g) < 1e-9 && Math.abs(g - b) < 1e-9);
  const grey = (m: string) => apply(gradeOf(m)!, [0.5, 0.5, 0.5]); assert.ok(grey('warm')[0] > grey('warm')[2]); assert.ok(grey('cool')[0] < grey('cool')[2]);
});
test('nothing to do, half strength, and names that do not exist', () => {
  assert.deepEqual([gradeOf('none'), gradeOf(undefined), gradeOf('warm', 0), gradeOf('constructor'), gradeOf('nice')], [null, null, null, null, null]);
  const c: [number, number, number] = [0.5, 0.5, 0.5]; const full = apply(gradeOf('warm')!, c); const half = apply(gradeOf('warm', 0.5)!, c); half.forEach((x, i) => assert.ok(Math.abs(x - (c[i] + full[i]) / 2) < 0.01, `${x}`));
});
test('an export has the colours of the mood; the frames, old edits and subtitles do not change', async () => {
  const framesDir = path.join(tmp, 'frames'); fs.mkdirSync(framesDir); const rgb: [number, number, number] = [200, 120, 60]; await ffmpeg(['-f', 'lavfi', '-i', 'color=0xc8783c:s=320x180:r=24', '-frames:v', '12', '-start_number', '0', path.join(framesDir, 'f%06d.png')]); const before = fs.readFileSync(path.join(framesDir, frameName(3)));
  const palette = { background: '#000000', surface: '#000000', text: '#ffffff', accent: '#ffffff', second: '#ffffff' };
  const film = MotionFilm.parse({ engine: 'motion', title: 'T', fps: 24, width: 320, height: 180, palette, subtitles: [{ start: 0, end: 0.5, text: 'MMMMMMMM' }], scenes: [{ sceneId: 'a', title: 'a', duration: 0.5, background: { from: '#000000', to: '#000000', pattern: 'none' }, transition: { type: 'cut', duration: 0 }, layers: [] }] });
  const old = { clips: [{ sceneId: 'a', from: 0, to: 0.5, transition: { type: 'cut', duration: 0 } }], subtitles: { show: false, cues: null }, music: { gain: 1 }, shape: '16:9' }; assert.deepEqual(Edit.parse(old).grade, { mood: 'none', amount: 1 }, 'edits from before'); assert.equal(Edit.safeParse({ ...old, grade: { mood: 'nice', amount: 1 } }).success, false); assert.equal(Edit.safeParse({ ...old, grade: { mood: 'warm', amount: 2 } }).success, false);
  const go = async (name: string, more: object, vf = 'crop=80:40:10:10,scale=1:1:flags=area') => { const out = path.join(tmp, `${name}.mp4`); await exportEdit({ film, edit: Edit.parse({ ...old, ...more }), framesDir, audio: null, projectDir: tmp, out }); const raw = path.join(tmp, `${name}.raw`); await ffmpeg(['-i', out, '-frames:v', '1', '-vf', `${vf},format=rgb24`, '-f', 'rawvideo', raw]); return fs.readFileSync(raw); };
  await Promise.all([['none', 1] as const, ['warm', 1] as const, ['cinema', 1] as const, ['mono', 0.5] as const].map(async ([mood, amount]) => {
    const got = [...await go(`${mood}`, { grade: { mood, amount } })]; const g = gradeOf(mood, amount); const want = (g ? apply(g, rgb.map((x) => x / 255) as typeof rgb) : rgb.map((x) => x / 255)).map((x) => Math.round(x * 255)); got.forEach((x, i) => assert.ok(Math.abs(x - want[i]) <= 4, `${mood}: ${got} is not ${want}`));
  }));
  const tall = [...await go('tall', { shape: '9:16', grade: { mood: 'cool', amount: 1 } })]; assert.ok(tall[2] > 55 && tall[0] < 190, `${tall}`);
  const text = await go('text', { subtitles: { show: true, cues: null }, grade: { mood: 'vintage', amount: 1 } }, 'null'); assert.ok(text.some((x) => x >= 250), 'white subtitles stay white, though this mood has no pure white');
  assert.ok(before.equals(fs.readFileSync(path.join(framesDir, frameName(3)))));
});
