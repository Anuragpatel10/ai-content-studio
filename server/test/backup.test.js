/** Backups of files: saving, checking, putting back. Everything is in a temporary folder and a temporary MongoDB. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-test-')); const at = (...p) => path.join(tmp, ...p);
Object.assign(process.env, { UPLOADS_DIR: at('uploads'), BACKUPS_DIR: at('backups'), AUDIO_DIR: at('audio'), RENDERS_DIR: at('renders'), VOICE_STUDIO_DIR: at('studio'), VOICE_SAMPLES_DIR: at('samples'), MOVIE_PROJECTS_DIR: at('projects'), MOVIE_LIBRARY_DIR: at('library'), VOICE_ENGINE: 'silent' });
const { MongoMemoryServer } = await import('mongodb-memory-server-core'); const { default: mongoose } = await import('mongoose');
const { ROOT } = await import('../src/core/lib.js'); const { createApp } = await import('../src/app.js'); const M = await import('../src/core/models.js');
const B = await import('../src/features/system/backup.js'); const F = await import('../src/features/system/files.js');

const put = (p, text) => { fs.mkdirSync(path.dirname(at(p)), { recursive: true }); fs.writeFileSync(at(p), text); };
const blobs = () => fs.readdirSync(at('backups', 'files'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
let db; let server; let base;
before(async () => {
  db = await MongoMemoryServer.create({ binary: { downloadDir: path.join(ROOT, '.data', 'bin') } });
  process.env.MONGODB_URI = db.getUri('studio'); await mongoose.connect(process.env.MONGODB_URI);
  await M.Settings.create({ key: 'studio', protection: { minDiskGb: 1 } }); await M.Channel.create({ name: 'One' });
  server = createApp().listen(0, '127.0.0.1'); await new Promise((ok) => { server.once('listening', ok); }); base = `http://127.0.0.1:${server.address().port}/api/system`;
  put('uploads/a.webp', 'picture'); put('audio/line.wav', 'line'); put('studio/references/me.wav', 'my voice'); put('studio/tmp/half.wav', 'x');
  put('projects/film/output/film.mp4', 'the film'); put('projects/film/renders/frames/1.png', 'frame'); put('library/hero/model.glb', 'line'); // the same content as the line
  fs.symlinkSync('/etc/hostname', at('uploads', 'link'));
});
after(async () => { server.close(); server.closeAllConnections(); await mongoose.disconnect(); await db.stop(); fs.rmSync(tmp, { recursive: true, force: true }); });

let first;
test('a backup holds the files too, each content once, without frames, leftovers and links', async () => {
  const [a, b] = await Promise.all([B.backup(), B.backup()]); assert.equal(a.file, b.file, 'two requests at once make one backup');
  first = a; assert.equal(a.problem, ''); assert.equal(a.files.count, 5);
  assert.deepEqual((await F.readList(a.file)).files.map((f) => `${f.place}/${f.path}`).sort(), ['audio/line.wav', 'library/hero/model.glb', 'projects/film/output/film.mp4', 'uploads/a.webp', 'voice-studio/references/me.wav']);
  assert.equal(blobs().length, 4); const st = await (await fetch(`${base}/storage`)).json(); assert.deepEqual(st.backups[0].files, { count: 5, bytes: a.files.bytes });
});
test('the next one adds only what is new', async () => {
  put('uploads/b.webp', 'second'); const r = await B.backup(); assert.equal(r.files.count, 6); assert.equal(r.files.added, 6); assert.equal(blobs().length, 5);
});
test('a check really puts the database back on trial and leaves nothing behind', async () => {
  const r = await (await fetch(`${base}/backups/${first.file}/check`, { method: 'POST' })).json();
  assert.equal(r.ok, true, r.problem); assert.ok(r.records >= 2); assert.equal(r.files, 5);
  const names = (await mongoose.connection.getClient().db().admin().listDatabases()).databases.map((d) => d.name); assert.ok(!names.some((n) => n.startsWith('studio_check')), names.join());
  assert.equal(await M.Channel.countDocuments(), 1, 'the real database is as it was'); assert.equal((await M.settings()).backup.checked.ok, true);
  assert.equal((await fetch(`${base}/backups/studio-none.archive.gz/check`, { method: 'POST' })).status, 404);
});
test('lost files come back, changed ones are left alone', async () => {
  fs.rmSync(at('studio', 'references', 'me.wav')); fs.rmSync(at('projects'), { recursive: true }); put('uploads/a.webp', 'my newer picture');
  const dry = await F.restoreFiles(first.file, { dryRun: true }); assert.equal(dry.restored.length, 2); assert.equal(fs.existsSync(at('projects')), false);
  const cli = spawnSync(process.execPath, [path.join(ROOT, 'src', 'restore-files.js'), first.file, '--yes'], { encoding: 'utf8', env: process.env }); assert.equal(cli.status, 0, cli.stderr); assert.match(cli.stdout, /2 put back/);
  assert.equal(fs.readFileSync(at('studio', 'references', 'me.wav'), 'utf8'), 'my voice'); assert.equal(fs.readFileSync(at('projects', 'film', 'output', 'film.mp4'), 'utf8'), 'the film');
  assert.equal(fs.readFileSync(at('uploads', 'a.webp'), 'utf8'), 'my newer picture'); assert.deepEqual((await F.restoreFiles(first.file)).different, ['uploads/a.webp']);
});
test('a damaged copy is found, never put back, and saved again by the next backup', async () => {
  const f = (await F.readList(first.file)).files.find((x) => x.path === 'line.wav'); fs.writeFileSync(at('backups', 'files', f.sha.slice(0, 2), f.sha), 'LINE');
  fs.rmSync(at('library'), { recursive: true }); assert.deepEqual((await F.restoreFiles(first.file)).damaged, ['library/hero/model.glb']); assert.equal(fs.existsSync(at('library', 'hero', 'model.glb')), false);
  const bad = await B.checkBackup(first.file); assert.equal(bad.ok, false); assert.match(bad.problem, /2 of 5 files/);
  await B.backup(); assert.equal((await B.checkBackup(first.file)).ok, true, 'the same content heals the older backup too');
});
test('a damaged database file is found', async () => {
  const x = at('backups', 'studio-broken.archive.gz'); fs.writeFileSync(x, fs.readFileSync(at('backups', first.file)).subarray(0, 200));
  const r = await B.checkBackup('studio-broken.archive.gz'); assert.equal(r.ok, false); assert.ok(r.problem); assert.doesNotMatch(r.problem, /mongodb:/); fs.rmSync(x);
});
test('a full disk keeps the database backup and says that the files are missing', async () => {
  put('uploads/c.webp', 'third'); await M.Settings.updateOne({}, { 'protection.minDiskGb': 10_000_000 });
  const r = await B.backup(); assert.ok(fs.existsSync(at('backups', r.file))); assert.equal(r.files, null); assert.match(r.problem, /were not saved/); assert.match((await M.settings()).backup.problem, /were not saved/);
  await M.Settings.updateOne({}, { 'protection.minDiskGb': 1 }); assert.equal((await B.backup()).problem, ''); assert.equal((await M.settings()).backup.problem, '');
});
test('contents that no backup needs are removed, unless a list cannot be read', async () => {
  const n = blobs().length; const list = F.listOf(first.file); fs.writeFileSync(at('backups', 'files', 'stray'), 'x');
  fs.writeFileSync(at('backups', 'studio-bad.files.json'), '{'); assert.equal(await F.pruneFiles(), 0); assert.equal(blobs().length, n + 1);
  fs.rmSync(at('backups', 'studio-bad.files.json')); assert.equal(await F.pruneFiles(), 1); assert.ok(fs.existsSync(list)); assert.equal(blobs().length, n);
});
test('a list cannot put files outside the folders', async () => {
  const name = 'studio-evil.archive.gz'; fs.writeFileSync(F.listOf(name), JSON.stringify({ files: [{ place: 'uploads', path: '../../evil', sha: 'a'.repeat(64) }] }));
  await assert.rejects(F.restoreFiles(name), /outside/); fs.rmSync(F.listOf(name));
});
test('only folders of removed films can be deleted, and only the ones that are named', async () => {
  const films = mongoose.connection.db.collection('movie_projects'); await films.insertOne({ slug: 'kept' });
  for (const n of ['kept', 'gone', 'gone-2']) for (const d of ['script', 'storyboard', 'metadata', 'renders', 'output']) put(`projects/${n}/${d}/x`, 'data');
  put('projects/mine/notes.txt', 'not a film'); fs.symlinkSync(at('projects', 'kept'), at('projects', 'link'));
  const list = async () => (await (await fetch(`${base}/storage`)).json()).removedFilms;
  const del = (names) => fetch(`${base}/cleanup/films`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ names }) });
  assert.deepEqual((await list()).toSorted((a, b) => a.name.localeCompare(b.name)), [{ name: 'gone', bytes: 20 }, { name: 'gone-2', bytes: 20 }]);
  for (const bad of ['kept', 'mine', 'link', '..', '.', '', '../uploads', 'gone/script']) assert.equal((await del(['gone', bad])).status, 409, bad);
  assert.equal((await del([])).status, 400); assert.equal((await del('gone')).status, 400); assert.ok(fs.existsSync(at('projects', 'gone')), 'a refused request deletes nothing');
  assert.deepEqual(await (await del(['gone'])).json(), { removed: 1 }); assert.deepEqual((await list()).map((f) => f.name), ['gone-2']);
  for (const n of ['kept', 'mine', 'gone-2']) assert.ok(fs.existsSync(at('projects', n)), n);
});
