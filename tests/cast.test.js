'use strict';

require('./isolate');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { readCast, saveCharacter, removeCharacter } = require('../utils/cast');
const { planScenePictures } = require('../utils/scene-pictures');

test('A saved character keeps its description and portrait in a new story', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yaa-cast-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  assert.deepEqual(await readCast(root), []);
  const picture = path.join(root, 'crow.png');
  await fs.writeFile(picture, 'portrait');
  await saveCharacter(root, { name: 'Crow', alsoCalled: 'कौआ', description: 'a tiny round crow', picture });
  await assert.rejects(saveCharacter(root, { name: 'crow', description: 'another', picture }), /saved already/);
  await assert.rejects(saveCharacter(root, { name: '../x', description: 'a', picture }), /English letters/);
  const cast = await readCast(root);
  assert.equal(await fs.readFile(cast[0].picture, 'utf8'), 'portrait');

  let asked;
  const writer = { generateText: async text => {
    asked = text;
    return JSON.stringify({ look: '3D film', characters: [{ name: 'Crow', description: 'a big grey crow' }, { name: 'Squirrel', description: 'a red squirrel' }], scenes: [{ who: ['Crow', 'Squirrel'], picture: 'They talk' }, { who: ['Squirrel'], picture: 'It eats' }] });
  } };
  const plan = await planScenePictures(writer, { title: 'x', hook: { text: 'कौआ आया' }, conclusion: { finalThought: 'अंत' } }, cast);
  assert.match(asked, /Crow \(कौआ\): a tiny round crow/);
  assert.match(plan[0].prompt, /Crow is a tiny round crow\. Squirrel is a red squirrel/);
  assert.deepEqual(plan[0].portraits, { Crow: cast[0].picture });

  const { AIVideoGenerator } = require('../utils/ai-video-generator');
  const generator = new AIVideoGenerator({ credentials: {} });
  const both = [{ cast: ['Crow'], portraits: { Crow: 'crow' } }, { cast: ['Crow', 'Squirrel'], portraits: { Crow: 'crow', Squirrel: 'squirrel' } }, { cast: ['Fox'] }, { cast: ['Fox', 'Crow'], portraits: { Crow: 'crow' } }];
  const files = ['one', 'two', 'three'];
  const guides = i => generator.pictureGuides(both, files, i).references;
  assert.deepEqual(guides(0), ['crow']);
  assert.deepEqual(guides(1), ['crow', 'squirrel', 'one'], 'each saved character has its own portrait');
  assert.deepEqual(guides(2), ['one'], 'a new character has nothing to be like yet');
  assert.deepEqual(guides(3), ['three', 'crow', 'one']);

  let turns = 0;
  const crowd = { generateText: async text => {
    turns += 1;
    if (turns === 2) assert.match(text, /more than two characters in scene 1\./);
    return JSON.stringify({ look: '3D film', characters: [], scenes: [{ who: turns === 1 ? ['Crow', 'Fox', 'Cow'] : ['Crow'], picture: 'They meet' }] });
  } };
  assert.deepEqual((await planScenePictures(crowd, { hook: { text: 'x' } }, cast))[0].cast, ['Crow']);
  assert.equal(turns, 2, 'a crowded scene is planned again');

  await removeCharacter(root, 'crow');
  assert.deepEqual(await readCast(root), []);
});
