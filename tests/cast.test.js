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
  assert.equal(plan[0].portrait, cast[0].picture);
  assert.equal(plan[1].portrait, null);

  await removeCharacter(root, 'crow');
  assert.deepEqual(await readCast(root), []);
});
