/** The list of files: what is in it, where it is used, tags, copies and search. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-assets-')); const at = (...n) => path.join(tmp, ...n);
Object.assign(process.env, { UPLOADS_DIR: at('uploads'), AUDIO_DIR: at('audio'), RENDERS_DIR: at('renders'), VOICE_STUDIO_DIR: at('voice-studio'), MOVIE_PROJECTS_DIR: at('projects'), MOVIE_LIBRARY_DIR: at('library'), VOICE_ENGINE: 'silent' });
const { MongoMemoryServer } = await import('mongodb-memory-server-core'); const { default: mongoose } = await import('mongoose');
const M = await import('../src/core/models.js'); const D = await import('../../movie/src/db.ts'); const { DIRS } = await import('../src/engines/speech/paths.js'); const { createApp } = await import('../src/app.js');
let mongo; let server; let base; let mia; let video; let film;
const put = (file, bytes) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bytes); };
const call = async (method, url, body) => { const r = await fetch(`${base}/api${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
const find = async (q = {}) => (await call('GET', `/assets?${new URLSearchParams(q)}`)).body; const names = (d) => d.items.map((x) => x.title).sort();

before(async () => {
  mongo = await MongoMemoryServer.create({ binary: { downloadDir: path.resolve(import.meta.dirname, '../.data/bin') } }); await mongoose.connect(mongo.getUri('assets_test'));
  assert.ok(DIRS.assets.startsWith(tmp), 'the test must not see real sounds'); server = createApp().listen(0, '127.0.0.1'); await new Promise((ok) => server.on('listening', ok)); base = `http://127.0.0.1:${server.address().port}`;
  for (const [n, b] of [['mia.png', 'one'], ['wood.png', 'same!'], ['copy.png', 'same!'], ['loose.jpg', 'loose one'], ['size.png', 'other'], ['voice.wav', 'private voice']]) put(at('uploads', n), b);
  mia = await M.Character.create({ name: 'Mia', aka: 'मिया', look: 'Red coat', art: '/uploads/mia.png' }); const ch = await M.Channel.create({ name: 'Kids', handle: '@kids' });
  const scene = (title, art, more) => ({ title, art, narration: 'x', durationSec: 5, ...more }); video = await M.Video.create({ title: 'The walk', channel: ch._id, status: 'draft', durationSec: 10, art: '/uploads/wood.png', scenes: [scene('In the wood', '/uploads/wood.png', { shows: 'Tall pine trees', cast: 'मिया' }), scene('Gone', '/uploads/gone.png')], output: { file: 'x.mp4', bytes: 9, at: new Date() } });
  film = await D.Project.create({ title: 'Moon trip', prompt: 'x', slug: 'moon-trip', mode: 'animation-3d', characters: [String(mia._id)] }); const save = (kind, name, version, more = {}) => D.ARTIFACTS[kind].create({ project: film._id, kind, name, version, file: `x/${name}.v${version}.bin`, bytes: 5, sha256: `${name}${version}`, provider: 'p', label: 'AI vector drawing', ...more });
  await save('image', 'crater-wide', 1); await save('image', 'crater-wide', 2, { meta: { prompt: 'Silver dust and craters' } }); await save('image', 'fox-model', 1); await save('model', 'fox', 1, { meta: { stage: 'original' } }); await save('model', 'fox-optimized', 1, { meta: { stage: 'optimized' } }); await save('animation', 'fox', 1); await save('model', 'rock', 1); await save('model', 'rock-optimized', 1);
  await save('audio', 'line-1', 1, { meta: { text: 'चलो चाँद पर चलें', speaker: 'fox' } }); await save('report', 'quality', 1); const { createHash } = await import('node:crypto'); await save('image', 'pasted', 1, { sha256: createHash('sha256').update('same!').digest('hex') });
  put(at('library', 'characters/fox.v1/model.glb'), 'glb'); const lib = await D.LibraryItem.create({ kind: 'character', key: 'fox', name: 'Fox hero', version: 1, dir: 'characters/fox.v1', model: 'model.glb', design: { description: 'Orange fur' }, label: 'l', source: { title: 'Moon trip' }, character: mia._id }); await D.Project.updateOne({ _id: film._id }, { library: [String(lib._id)] });
  put(path.join(DIRS.assets, 'rain.wav'), 'rain'); const rain = await M.VoiceSound.create({ name: 'Rain', kind: 'effect', file: 'rain.wav' }); await M.VoiceJob.create({ title: 'Bedtime poem', kind: 'speech', state: 'completed', model: 'm', lines: [{ text: 'Sleep little star' }], mix: { effects: [{ sound: rain._id, at: 0 }] }, output: { file: 'p.wav', bytes: 3, at: new Date() } });
  put(path.join(DIRS.out, 'p.wav'), 'poe');
  await M.VoiceSample.create({ name: 'Private voice', url: '/uploads/voice.wav', consentAt: new Date() }); await M.VoiceProfile.create({ name: 'Private profile', kind: 'cloned' });
});
after(async () => { server.closeAllConnections(); server.close(); await mongoose.disconnect(); await mongo.stop(); fs.rmSync(tmp, { recursive: true, force: true }); });
const print = () => fs.readdirSync(tmp, { recursive: true }).sort().map((f) => `${f} ${fs.statSync(at(f)).mtimeMs}`).join();

test('everything is in the list once, in its newest and finished form, and private voices are not', async () => {
  const d = await find(); assert.deepEqual(d.counts, { picture: 9, video: 1, sound: 3, model: 3, character: 1 }); assert.equal(d.all, d.total); assert.doesNotMatch(JSON.stringify(d), /private/i); assert.doesNotMatch(JSON.stringify(d), new RegExp(tmp), 'no folder of this computer');
  const one = (t) => d.items.find((x) => x.title === t); assert.deepEqual([one('Crater wide').versions, one('Crater wide').url], [2, '/movie-files/moon-trip/x/crater-wide.v2.bin']); const fox = d.items.find((x) => x.key === `film:${film._id}/model/fox`); assert.deepEqual([fox.url, fox.preview], ['/movie-files/moon-trip/x/fox.v1.bin', '/movie-files/moon-trip/x/fox-model.v1.bin']); assert.match(one('Rock').url, /rock-optimized/);
});
test('where things are used', async () => {
  const d = await find(); const used = (t) => d.items.find((x) => x.title === t).used.map((u) => u.label).sort(); assert.deepEqual(used('In the wood'), ['The walk']); assert.deepEqual(d.items.find((x) => x.key === 'upload:mia.png').used.map((u) => u.label), ['Mia'], 'the portrait'); assert.deepEqual(d.items.find((x) => x.kind === 'character').used.map((u) => u.label).sort(), ['3D model Fox hero', 'Moon trip', 'The walk'], 'found by its Hindi name');
  assert.deepEqual([used('Rain'), used('Fox hero')], [['Bedtime poem'], ['Moon trip']]); assert.equal(d.items.find((x) => x.title === 'Gone').missing, true);
  const free = await find({ only: 'unused' }); assert.equal(free.total, 3); assert.ok(free.items.every((x) => x.key.startsWith('upload:') && x.unused), 'finished work is not "unused"');
});
test('an entry whose file is gone says so, and a 3D model without a file is left out', async () => {
  const d = await find(); assert.equal(d.items.find((x) => x.title === 'Fox hero').from, null, 'the Library page is gone'); assert.doesNotMatch(JSON.stringify(d), /movies\/library"/); const poem = async () => (await find({ q: 'bedtime poem', kind: 'sound' })).items[0]; assert.equal((await poem()).missing, false);
  const [glb, wav] = [at('library', 'characters/fox.v1/model.glb'), path.join(DIRS.out, 'p.wav')]; fs.renameSync(glb, `${glb}.x`); fs.renameSync(wav, `${wav}.x`); try { assert.equal((await poem()).missing, true); assert.equal((await find()).counts.model, d.counts.model - 1); } finally { fs.renameSync(`${glb}.x`, glb); fs.renameSync(`${wav}.x`, wav); }
});
test('search: every word, in any language, in names, descriptions and what is said; names first', async () => {
  assert.deepEqual(names(await find({ q: 'PINE walk' })), ['In the wood']); assert.deepEqual(names(await find({ q: 'silver craters' })), ['Crater wide']); assert.deepEqual(names(await find({ q: 'चाँद' })), ['चलो चाँद पर चलें']); assert.deepEqual(names(await find({ q: 'little star' })), ['Bedtime poem']); assert.equal((await find({ q: 'pine nothing' })).total, 0); assert.equal((await find({ q: '.*' })).total, 0, 'words, not patterns');
  assert.equal((await find({ q: 'fox' })).items[0].title.toLowerCase().includes('fox'), true); const s = await find({ q: 'moon', kind: 'sound' }); assert.equal(s.total, 1); assert.ok(s.counts.picture > 0, 'the counts are for all kinds'); assert.equal((await call('GET', '/assets?kind=x')).status, 400); assert.equal((await call('GET', '/assets?only=constructor')).status, 400); assert.equal((await call('GET', '/assets?q[a]=1&page=-4')).status, 200);
});
test('identical copies are found by content, not by size', async () => {
  const d = await find({ only: 'copies' }); assert.deepEqual(names(d), ['In the wood', 'Pasted', 'Picture that is not used']); assert.ok(d.items.every((x) => x.copies.length === 2)); fs.writeFileSync(at('uploads', 'copy.png'), 'diff!'); fs.utimesSync(at('uploads', 'copy.png'), 1, 1); assert.equal((await find({ only: 'copies' })).total, 2, 'a changed file is read again');
});
test('tags are kept, cleaned, searched and removed, and no file changes', async () => {
  const files = print(); const key = 'upload:wood.png'; const set = (tags, k = key) => call('PUT', '/assets/tags', { key: k, tags }); assert.deepEqual((await set([' Jungle ', 'jungle', 'season  2', '', 'रात'])).body.tags, ['jungle', 'season 2', 'रात']); await set(['Jungle'], `character:${mia._id}`);
  assert.deepEqual((await find({ tag: 'JUNGLE' })).items.map((x) => x.key).sort(), [`character:${mia._id}`, key].sort()); assert.equal((await find({ q: 'season 2' })).items[0].key, key); assert.equal((await find({ only: 'tagged' })).total, 2); assert.equal((await find()).tags[0].n, 2);
  for (const bad of [await set('x'), await set([1]), await set(['x'.repeat(31)]), await set(Array.from({ length: 21 }, (_, i) => `t${i}`))]) assert.equal(bad.status, 400); assert.equal((await set(['x'], 'upload:nope.png')).status, 404); assert.equal((await set(['x'], 'upload:voice.wav')).status, 404); assert.equal((await find({ only: 'tagged' })).total, 2);
  await set([]); assert.equal((await find({ only: 'tagged' })).total, 1); assert.equal(await M.AssetTag.countDocuments(), 1); assert.equal(print(), files);
});
