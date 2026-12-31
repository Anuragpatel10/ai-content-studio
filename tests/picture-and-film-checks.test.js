'use strict';

require('./isolate');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { runFFmpeg } = require('../utils/ffmpeg');
const { checkPictures, pictureChecks, likenessOf } = require('../utils/picture-check');
const { checkFilm } = require('../utils/film-check');

const folder = async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yaa-checks-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
};

test('A picture with faults is drawn again and the best one is kept', async t => {
  const root = await folder(t);
  const file = path.join(root, 'a.png');
  await sharp({ create: { width: 64, height: 64, channels: 3, background: 'red' } }).png().toFile(file);
  const copies = await Promise.all(['b', 'c', 'd', 'e'].map(async name => { const to = path.join(root, `${name}.png`); await fs.copyFile(file, to); return to; }));
  assert.equal(likenessOf({ figure: 'same', face: 'different', clothes: 'hidden', colours: 'slightly' }), 65);
  const same = { name: 'Crow', seen: true, figure: 'same', face: 'same', clothes: 'hidden', colours: 'same' };
  const scene = (problems = [], character = same) => ({ characters: [character], problems, better: problems.length ? 'a simpler picture' : '' });
  const answers = [[scene(), scene(['Two crows', 'A broken pot'])], [scene(['Two crows'])], [scene(['Two crows', 'No pot', 'A hand'])]];
  const asked = [];
  const see = async (prompt, images) => { asked.push(images.map(image => image.label)); return JSON.stringify({ scenes: answers.shift() }); };
  const plan = [0, 1].map(() => ({ cast: ['Crow'], portraits: { Crow: file }, prompt: 'x' }));
  const drawn = [];
  const result = await checkPictures(see, { plan, files: copies.slice(0, 2), texts: ['', ''], redraw: async (i, better, round) => { drawn.push([i, better, round]); return copies[1 + round]; } });
  assert.deepEqual(asked[0], ['Portrait: how Crow must look', 'Scene 1', 'Scene 2']);
  assert.deepEqual(drawn, [[1, 'a simpler picture', 1], [1, 'a simpler picture', 2]]);
  assert.deepEqual(result.files, [copies[0], copies[2]], 'the worse second try is not used');
  assert.deepEqual(pictureChecks(result).map(check => check.passed), [true, false, false]);
});

test('A finished film is checked, and a quiet one is made louder', async t => {
  const root = await folder(t);
  const make = async (name, picture, sound) => {
    const file = path.join(root, name);
    await runFFmpeg(['-y', '-f', 'lavfi', '-i', picture, '-f', 'lavfi', '-i', sound, '-t', '6', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', file]);
    return file;
  };
  const [quiet, bad, broken] = await Promise.all([
    make('quiet.mp4', 'testsrc=s=320x180:r=10', 'sine=f=400:r=48000,volume=0.05'),
    make('bad.mp4', 'color=black:s=320x180:r=10', 'anullsrc=r=48000:cl=mono'),
    fs.writeFile(path.join(root, 'broken.mp4'), 'x').then(() => path.join(root, 'broken.mp4'))
  ]);
  const good = await checkFilm(quiet, { seconds: 6 });
  assert.ok(good.every(check => check.passed), JSON.stringify(good));
  assert.match(good.at(-1).message, /after it was corrected/);
  assert.deepEqual((await checkFilm(bad, { seconds: 30 })).filter(check => !check.passed).map(check => check.id), ['film_length', 'film_black', 'film_sound']);
  assert.equal((await checkFilm(broken))[0].blocking, true);
});
