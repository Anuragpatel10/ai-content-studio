import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Movie, frameCount } from '../src/contracts.ts';
import { checkScene, encode, frameName, missingFrames, probe, renderScene, renderStills } from '../src/render.ts';
import { ffmpeg } from '../src/ffmpeg.ts';
import { boxGlb } from './helpers-glb.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'movie-render-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const projectDir = path.join(tmp, 'project');
fs.mkdirSync(path.join(projectDir, 'models'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'secret.glb'), 'private');
fs.writeFileSync(path.join(projectDir, 'models/hero.glb'), boxGlb([{ name: 'body', size: [0.5, 1, 0.4], at: [0, 0.5, 0], color: [0.9, 0.5, 0.2] }], ['idle', 'walk']));
fs.writeFileSync(path.join(projectDir, 'models/set.glb'), boxGlb([{ name: 'ground', size: [30, 0.2, 30], at: [0, -0.1, 0], color: [0.3, 0.6, 0.2] }, { name: 'water', size: [30, 0.02, 3], at: [0, 0.02, -5.5], color: [0.2, 0.5, 0.8] }]));
fs.writeFileSync(path.join(projectDir, 'models/fly.glb'), boxGlb([{ name: 'body', size: [0.05, 0.05, 0.3], color: [0.1, 0.1, 0.1] }, { name: 'wing_L', size: [0.3, 0.02, 0.2], at: [0.15, 0, 0], color: [1, 0.4, 0.7] }, { name: 'wing_R', size: [0.3, 0.02, 0.2], at: [-0.15, 0, 0], color: [1, 0.4, 0.7] }]));

const colors = { ground: '#558844', foliage: '#337733', accent: '#ffcc66', water: '#4488aa' };
const camera = { position: [0, 1.4, 5], target: [0, 0.6, 0], toPosition: [0, 1.2, 4], toTarget: [0, 0.6, 0], focalLength: 35 };
const base = { characters: [{ id: 'hero', model: 'models/hero.glb', scale: 1 }], props: [{ id: 'fly', model: 'models/fly.glb', scale: 1 }] };
const shot = (shotId: string, start: number, end: number, more = {}) => ({
  shotId, start, end, type: 'wide', movement: 'dolly-in', purpose: 'test', camera, transition: { type: 'cut', duration: 0 },
  actors: [{ id: 'hero', from: [-1, 0, 0], to: [1, 0, 0], animation: 'walk' }], props: [{ id: 'fly', from: [0, 1.4, 0], to: [0.5, 1.6, 0], motion: 'flutter' }], ...more,
});
const movie = Movie.parse({
  title: 'Test', fps: 24, width: 160, height: 90, subtitles: [{ start: 0, end: 0.4, text: 'नमस्ते {hi}' }],
  scenes: [
    { sceneId: 'one', title: '1', duration: 0.25, environment: { id: 'set', model: 'models/set.glb', kind: 'river', colors }, lighting: { type: 'golden-hour', shadows: true }, ...base, shots: [shot('a', 0, 0.125), shot('b', 0.125, 0.25, { transition: { type: 'dissolve', duration: 0.1 } })] },
    { sceneId: 'two', title: '2', duration: 0.25, environment: { id: 'set', model: 'models/set.glb', kind: 'river', colors }, lighting: { type: 'magic', shadows: true }, ...base, shots: [shot('c', 0, 0.25, { transition: { type: 'dissolve', duration: 0.1 } })] },
  ],
});
const framesDir = path.join(tmp, 'frames');
const read = (dir: string, n: number) => fs.readFileSync(path.join(dir, frameName(n)));

test('frames, resume, damage, missing frames and the MP4', async (t) => {
  await t.test('every frame of every scene is drawn once', async () => {
    const seen: number[] = [];
    const one = await renderScene({ movie, sceneId: 'one', projectDir, framesDir, onProgress: (p) => seen.push(p.done) });
    assert.deepEqual([one.first, one.count, one.rendered, one.reused, one.retries], [0, 6, 6, 0, 0]);
    assert.equal(seen.at(-1), 6);
    assert.deepEqual(missingFrames(framesDir, 0, frameCount(movie)), [6, 7, 8, 9, 10, 11]);
    await assert.rejects(encode({ framesDir, movie, out: path.join(tmp, 'early.mp4') }), /6 of 12 frames are missing/);
    const two = await renderScene({ movie, sceneId: 'two', projectDir, framesDir });
    assert.deepEqual([two.first, two.count], [6, 6]);
    assert.deepEqual(missingFrames(framesDir, 0, 12, movie), []);
    assert.ok(!read(framesDir, 1).equals(read(framesDir, 5)), 'the picture moves');
  });

  await t.test('the same moment gives the same pixels in any order', async () => {
    const dir = path.join(tmp, 'again');
    await renderStills({ movie, projectDir, outDir: dir, times: [10 / 24, 4 / 24, 7 / 24] });
    for (const n of [4, 7, 10]) assert.ok(read(dir, n).equals(read(framesDir, n)), `frame ${n} differs`);
  });

  await t.test('a second run draws only what is missing or damaged', async () => {
    fs.rmSync(path.join(framesDir, frameName(2)));
    fs.truncateSync(path.join(framesDir, frameName(4)), 200);
    const kept = fs.statSync(path.join(framesDir, frameName(1))).mtimeMs;
    const r = await renderScene({ movie, sceneId: 'one', projectDir, framesDir });
    assert.deepEqual([r.rendered, r.reused], [2, 4]);
    assert.equal(fs.statSync(path.join(framesDir, frameName(1))).mtimeMs, kept);
  });

  await t.test('a surface shows on the material of its name, and a new picture of it draws the scene again', async () => {
    const picture = (f: string, from: string) => ffmpeg(['-y', '-f', 'lavfi', '-i', from, '-frames:v', '1', '-update', '1', path.join(projectDir, f)], { signal: AbortSignal.timeout(20_000) });
    await picture('stone.png', 'testsrc=size=64x64'); await picture('flat.png', 'color=0x8080ff:size=64x64'); const dir = path.join(tmp, 'surface');
    const film = structuredClone(movie); film.scenes[0].environment.surfaces = { ground: { color: 'stone.png', normal: 'flat.png', size: 1, strength: 1 } };
    const go = () => renderScene({ movie: film, sceneId: 'one', projectDir, framesDir: dir });
    assert.equal((await go()).rendered, 6); assert.ok(!read(dir, 3).equals(read(framesDir, 3))); assert.equal((await go()).rendered, 0);
    await picture('stone.png', 'testsrc2=size=64x64'); assert.equal((await go()).rendered, 6);
    fs.rmSync(path.join(projectDir, 'stone.png')); await assert.rejects(go());
  });

  await t.test('cancelling stops the work and keeps finished frames', async () => {
    const dir = path.join(tmp, 'cancel'); const stop = new AbortController();
    await assert.rejects(renderScene({ movie, sceneId: 'one', projectDir, framesDir: dir, workers: 1, signal: stop.signal, onProgress: (p) => { if (p.done === 2) stop.abort(); } }), { name: 'AbortError' });
    const left = missingFrames(dir, 0, 6).length;
    assert.ok(left > 0 && left <= 4);
  });

  await t.test('the MP4 is real: length, frames, sound', async () => {
    const wav = path.join(tmp, 'tone.wav'); const n = 48000 * 0.4; const b = Buffer.alloc(44 + n * 2);
    b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 17) * 9000), 44 + i * 2);
    fs.writeFileSync(wav, b);
    const out = path.join(tmp, 'out', 'film.mp4');
    const info = await encode({ framesDir, movie, out, audio: wav, softSubtitles: movie.subtitles });
    assert.deepEqual([info.frames, info.video?.codec, info.video?.fps, info.video?.width, info.video?.height, info.audio?.codec, info.subtitles], [12, 'h264', 24, 160, 90, 'aac', true]);
    assert.ok(Math.abs(info.duration - 0.5) < 0.05);
    assert.equal((await probe(await silent(out))).audio, null);
  });

  await t.test('changing the scene draws it again', async () => {
    const next = structuredClone(movie); next.scenes[0].lighting.type = 'night';
    const r = await renderScene({ movie: next, sceneId: 'one', projectDir, framesDir });
    assert.deepEqual([r.rendered, r.reused], [6, 0]);
  });

  await t.test('a missing model fails with its name, and files outside the project are refused', async () => {
    const bad = structuredClone(movie); bad.scenes[0].props[0].model = 'models/none.glb';
    await assert.rejects(renderScene({ movie: bad, sceneId: 'one', projectDir, framesDir: path.join(tmp, 'bad') }), /models\/none\.glb/);
    bad.scenes[0].props[0].model = '../secret.glb';
    await assert.rejects(renderScene({ movie: bad, sceneId: 'one', projectDir, framesDir: path.join(tmp, 'bad') }), /Not in the project folder/);
    fs.writeFileSync(path.join(projectDir, 'models/broken.glb'), 'not a model');
    bad.scenes[0].props[0].model = 'models/broken.glb';
    await assert.rejects(checkScene({ movie: bad, sceneId: 'one', projectDir }), /broken\.glb could not be loaded/);
  });
});

async function silent(like: string) {
  const out = path.join(path.dirname(like), 'silent.mp4');
  await encode({ framesDir, movie, out, subtitles: [] });
  return out;
}
