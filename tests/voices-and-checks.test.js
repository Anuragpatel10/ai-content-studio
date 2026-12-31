'use strict';

require('./isolate');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { runFFmpeg } = require('../utils/ffmpeg');
const { readCast, saveCharacter, saveVoice } = require('../utils/cast');
const { planLines, voiceChecks } = require('../utils/story-voices');
const { wordsHeard } = require('../utils/hearing');
const { recordingProblem } = require('../utils/feeling-voice');
const { checkPictures, pictureChecks, likenessOf } = require('../utils/picture-check');
const { checkFilm } = require('../utils/film-check');
const { timedScriptScenes } = require('../utils/scene-repair-service');
const { useGraphicsCard } = require('../utils/graphics-card');

const folder = async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yaa-voices-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
};

test('A copied voice needs permission, and the voice stays with its character', async t => {
  const root = await folder(t);
  const picture = path.join(root, 'a.png');
  await fs.writeFile(picture, 'x');
  await saveCharacter(root, { name: 'Crow', description: 'a crow', picture });
  const make = file => fs.writeFile(file, 'sound');
  await assert.rejects(saveVoice(root, 'Crow', { copied: true }, make), /allows the use/);
  await assert.rejects(saveVoice(root, 'Crow', {}, make), /Describe the voice/);
  await assert.rejects(saveVoice(root, 'Fox', { description: 'a' }, make), /no character/);
  await saveVoice(root, 'crow', { copied: true, permission: true }, make);
  const [{ voice }] = await readCast(root);
  assert.equal(await fs.readFile(voice.file, 'utf8'), 'sound');
  assert.ok(voice.copied && Date.parse(voice.permission));
  assert.match(recordingProblem({ loud: -20, spokenSeconds: 1.2, distorted: 0, noise: 40 }), /1\.2 seconds/);
  assert.match(recordingProblem({ loud: -20, spokenSeconds: 9, distorted: 0, noise: 5 }), /background noise/);
  assert.equal(recordingProblem({ loud: -20, spokenSeconds: 9, distorted: 0, noise: 40 }), null);
});

test('Dialogue is split without losing a word', async () => {
  const script = { hook: { text: 'काँव काँव, मुझे प्यास लगी है, कौआ बोला।' }, conclusion: { finalThought: 'कहानी खत्म हुई।' } };
  const cast = [{ name: 'Crow', voice: { file: 'x' } }, { name: 'Fox' }];
  const writer = scenes => ({ generateText: async () => JSON.stringify({ scenes }) });
  const good = [[{ who: 'Crow', feeling: 'tired', text: 'काँव काँव, मुझे प्यास लगी है,' }, { who: 'Narrator', feeling: 'sad', text: 'कौआ बोला।' }], [{ who: 'Fox', feeling: 'happy', text: 'कहानी खत्म हुई।' }]];
  assert.deepEqual(await planLines(writer(good), script, cast), [
    [{ who: 'Crow', feeling: 'tired', text: 'काँव काँव, मुझे प्यास लगी है,' }, { who: null, feeling: 'neutral', text: 'कौआ बोला।' }],
    [{ who: null, feeling: 'neutral', text: 'कहानी खत्म हुई।' }]
  ], 'a character without a voice is told by the narrator');
  assert.equal(await planLines(writer([[good[0][0]], good[1]]), script, cast), null, 'a scene with a lost word is told by the narrator');
  assert.equal(await planLines({ generateText: () => assert.fail('no AI is needed') }, script, [cast[1]]), null);
});

test('Wrong words are noticed and spellings that sound alike are not', () => {
  const text = 'अरे वाह, मेरा अखरोट मिल गया!';
  assert.equal(wordsHeard(text, 'अरे वाह मेरा अखरोट मिल गया'), 1);
  assert.equal(wordsHeard('मैं यहीं जंगल में रहता हूँ', 'मै यही जंगल मे रहता हु'), 1);
  assert.ok(wordsHeard(text, 'अरे वाँ मेरा खरोट फिल गया') < 0.9);
  assert.equal(wordsHeard(text, ''), 0);
  assert.equal(wordsHeard('टप, दो!', 'टब'), null);
  const checks = voiceChecks({ listened: true, lines: [{ scene: 0, who: 'Crow', text, heard: 0.4, heardText: 'कुछ और', faults: [] }] });
  assert.match(checks.at(-1).message, /Scene 1, Crow: .* was heard as “कुछ और”/);
});

test('Scenes follow the recorded lengths', () => {
  const script = { hook: { text: 'एक' }, conclusion: { finalThought: 'दो' }, sceneSeconds: [2, 6] };
  assert.deepEqual(timedScriptScenes(script, 8).map(scene => scene.duration), [2, 6]);
  assert.deepEqual(timedScriptScenes({ ...script, sceneSeconds: [2] }, 8).map(scene => scene.duration), [4, 4]);
});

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

test('Only one model at a time is on the graphics card', async () => {
  const log = [];
  const use = (name, ms) => useGraphicsCard(name, async () => { log.push(`${name} leaves`); }, async () => { log.push(name); await new Promise(resolve => setTimeout(resolve, ms)); });
  await Promise.all([use('pictures', 20), use('pictures', 1), use('voices', 1)]);
  await assert.rejects(useGraphicsCard('voices', async () => {}, async () => { throw new Error('no'); }), /no/);
  await use('pictures', 1);
  assert.deepEqual(log, ['pictures', 'pictures', 'pictures leaves', 'voices', 'pictures']);
});
