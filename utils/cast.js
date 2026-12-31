'use strict';

/** The characters that come back in the videos of one channel: a name, a description, a portrait and a voice. Kept in the data folder of the channel. */
const fs = require('node:fs/promises');
const path = require('node:path');

const folder = dataRoot => path.join(dataRoot, 'cast');

async function readCast(dataRoot) {
  let list;
  try { list = JSON.parse(await fs.readFile(path.join(folder(dataRoot), 'cast.json'), 'utf8')); } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw new Error(`The saved characters cannot be read: ${error.message}`);
  }
  return list.map(item => ({
    ...item, picture: path.join(folder(dataRoot), item.picture),
    ...(item.voice && { voice: { ...item.voice, file: path.join(folder(dataRoot), item.voice.file) } })
  }));
}

async function writeCast(dataRoot, list) {
  const file = path.join(folder(dataRoot), 'cast.json');
  await fs.mkdir(folder(dataRoot), { recursive: true });
  await fs.writeFile(`${file}.tmp`, `${JSON.stringify(list.map(item => ({
    ...item, picture: path.basename(item.picture), ...(item.voice && { voice: { ...item.voice, file: path.basename(item.voice.file) } })
  })), null, 2)}\n`);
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

/**
 * Gives a character its voice. `make(file)` writes the recording: a voice designed from `description`, or a copy of a real person.
 * A copy needs that person's permission, and the day it was given is kept. An older voice stays in the folder.
 */
async function saveVoice(dataRoot, name, { description = '', copied = false, permission = false }, make) {
  if (copied && permission !== true) throw new Error('Confirm that the person allows the use of their voice.');
  if (!copied && !description.trim()) throw new Error('Describe the voice, such as: a cheerful little boy, slightly raspy');
  const find = list => {
    const item = list.find(other => other.name.toLowerCase() === String(name).toLowerCase());
    if (!item) throw new Error(`There is no character called ${name}`);
    return item;
  };
  const found = find(await readCast(dataRoot));
  const file = path.join(folder(dataRoot), `${found.name.toLowerCase().replaceAll(' ', '-')}-voice-${Date.now()}.wav`);
  await make(file);
  const list = await readCast(dataRoot); // again: making a voice takes a while
  find(list).voice = { file, description: copied ? '' : description.trim(), ...(copied && { copied: true, permission: new Date().toISOString() }) };
  await writeCast(dataRoot, list);
}

/** The portrait stays in the folder, so a character removed by mistake is not lost. */
async function removeCharacter(dataRoot, name) {
  const list = await readCast(dataRoot);
  const rest = list.filter(item => item.name.toLowerCase() !== String(name).toLowerCase());
  if (rest.length === list.length) throw new Error(`There is no character called ${name}`);
  await writeCast(dataRoot, rest);
}

module.exports = { readCast, saveCharacter, saveVoice, removeCharacter };
