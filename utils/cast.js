'use strict';

/** The characters that come back in the videos of one channel: a name, a description and a portrait. Kept in the data folder of the channel. */
const fs = require('node:fs/promises');
const path = require('node:path');

const folder = dataRoot => path.join(dataRoot, 'cast');

async function readCast(dataRoot) {
  let list;
  try { list = JSON.parse(await fs.readFile(path.join(folder(dataRoot), 'cast.json'), 'utf8')); } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw new Error(`The saved characters cannot be read: ${error.message}`);
  }
  return list.map(item => ({ ...item, picture: path.join(folder(dataRoot), item.picture) }));
}

async function writeCast(dataRoot, list) {
  const file = path.join(folder(dataRoot), 'cast.json');
  await fs.mkdir(folder(dataRoot), { recursive: true });
  await fs.writeFile(`${file}.tmp`, `${JSON.stringify(list.map(item => ({ ...item, picture: path.basename(item.picture) })), null, 2)}\n`);
  await fs.rename(`${file}.tmp`, file); // never half-written
}

async function saveCharacter(dataRoot, { name, alsoCalled = '', description, picture }) {
  if (!/^[A-Za-z][A-Za-z ]{0,39}$/.test(name || '')) throw new Error('The name needs English letters, such as Crow');
  if (!description?.trim()) throw new Error('A description is needed');
  const list = await readCast(dataRoot);
  if (list.some(item => item.name.toLowerCase() === name.toLowerCase())) throw new Error(`${name} is saved already. Remove it first.`);
  const copy = path.join(folder(dataRoot), `${name.toLowerCase().replaceAll(' ', '-')}-${Date.now()}.png`);
  await fs.mkdir(folder(dataRoot), { recursive: true });
  await fs.copyFile(picture, copy);
  await writeCast(dataRoot, [...list, { name, alsoCalled, description: description.trim(), picture: copy }]);
}

/** The portrait stays in the folder, so a character removed by mistake is not lost. */
async function removeCharacter(dataRoot, name) {
  const list = await readCast(dataRoot);
  const rest = list.filter(item => item.name.toLowerCase() !== String(name).toLowerCase());
  if (rest.length === list.length) throw new Error(`There is no character called ${name}`);
  await writeCast(dataRoot, rest);
}

module.exports = { readCast, saveCharacter, removeCharacter };
