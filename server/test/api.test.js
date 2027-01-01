import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
process.env.UPLOADS_DIR = path.join(tmp, 'uploads');
process.env.BACKUPS_DIR = path.join(tmp, 'backups');
process.env.AUDIO_DIR = path.join(tmp, 'audio');
// Backups copy these: never the real ones.
for (const [k, d] of Object.entries({ MOVIE_PROJECTS_DIR: 'projects', MOVIE_LIBRARY_DIR: 'library', VOICE_STUDIO_DIR: 'studio', VOICE_SAMPLES_DIR: 'samples' })) process.env[k] = path.join(tmp, d);
process.env.VOICE_MODELS_DIR = path.join(tmp, 'speech'); // no speech model, also where the real one is installed
process.env.TIMING_MODEL_DIR = path.join(tmp, 'timing-model'); // empty: captions share the time by their length
process.env.TIMING_DIR = path.join(tmp, 'timing');
process.env.VOICE_ENGINE = 'silent';
process.env.RENDERS_DIR = path.join(tmp, 'renders');
process.env.RENDER_SIZE = '144'; // tiny, but really encoded
process.env.VOICE_MODEL_DIR = path.join(tmp, 'model');

// A stand-in for the claude command, so tests are free, offline and repeatable.
process.env.CLAUDE_BIN = path.join(tmp, 'claude');
fs.writeFileSync(process.env.CLAUDE_BIN, `#!${process.execPath}
const args = process.argv.slice(2);
if (args[0] === 'auth') { console.log('{"loggedIn":true}'); process.exit(); }
let input = ''; process.stdin.on('data', (d) => { input += d; }).on('end', () => {
  const say = (o, code = 0) => { console.log(JSON.stringify(o)); process.exitCode = code; };
  if (args.includes('--input-format')) { // a question with pictures: answers in order from a file
    const fs = require('fs'); const dir = ${JSON.stringify(tmp)}; const { content } = JSON.parse(input).message; fs.writeFileSync(dir + '/looked.json', JSON.stringify({ args, text: content.filter((x) => x.type === 'text').map((x) => x.text), pictures: content.filter((x) => x.type === 'image').map((x) => x.source) }));
    const list = JSON.parse(fs.readFileSync(dir + '/looks.json', 'utf8')); const looks = list.shift(); fs.writeFileSync(dir + '/looks.json', JSON.stringify(list)); say({ type: 'system' }); return say({ type: 'result', ...(looks === 'fail' ? { is_error: true, result: 'Broken' } : { is_error: false, structured_output: { looks } }) });
  }
  if (input.startsWith('Check this script')) { // answers in order from a file, else: nothing wrong
    const fs = require('fs'); const dir = ${JSON.stringify(tmp)}; fs.appendFileSync(dir + '/story.txt', input + '\\n====\\n'); let list = []; try { list = JSON.parse(fs.readFileSync(dir + '/story.json', 'utf8')); } catch {}
    const breaks = list.shift() ?? []; fs.writeFileSync(dir + '/story.json', JSON.stringify(list)); return say(breaks === 'fail' ? { is_error: true, result: 'Broken' } : { is_error: false, structured_output: { breaks } });
  }
  require('fs').writeFileSync(${JSON.stringify(path.join(tmp, 'last.json'))}, JSON.stringify({ args, input }));
  if (input.includes('HANG')) return setTimeout(() => {}, 60000);
  if (input.includes('CRASH')) return console.log('oops');
  if (input.includes('LIMIT')) return say({ is_error: true, api_error_status: 429, result: 'Usage limit reached' }, 1);
  if (input.startsWith('Draw one picture')) return input.includes('NOPIC') ? say({ is_error: false, structured_output: { svg: '<svg><image href="file:///etc/passwd"/></svg>' } }) : say({ is_error: false, structured_output: { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080"><rect width="1920" height="1080" fill="#c63"/><circle cx="900" cy="500" r="300" fill="#123"/>' + (input.includes('OUTSIDE') ? '<g opacity=".5"><path d="M4000 9h20v20h-20zM4040 9h9v9h-9z"/></g>' : '') + '</svg>' } });
  if (input.startsWith('Draft the standing brief')) return say({ is_error: false, structured_output: { brief: input.includes('EMPTY') ? '' : 'Warm and gentle.' } });
  if (input.startsWith('Rewrite')) return say({ is_error: false, structured_output: { narration: 'नई पंक्ति' } });
  const free = /Length: you decide/.test(input); // too long for a Short at first
  const n = free ? 4 : Number(input.match(/Length: (\\d+) scenes/)[1]); const w = free ? (/too many for a Short/.test(input) ? 84 : 400) : Number(input.match(/about (\\d+) spoken/)[1]);
  const scenes = Array.from({ length: n }, (_, i) => ({ title: 'दृश्य ' + i, narration: Array(Math.round(w / n)).fill('शब्द').join(' '), speaker: 'Narrator', voice: i ? 'Asha' : 'Nobody', shows: 'x', cast: '', place: '', sound: '', camera: '' }));
  say({ is_error: false, structured_output: { design: 'A brown rabbit', scenes, altTitles: ['दूसरा शीर्षक'], description: 'विवरण', tags: ['कहानी'], reels: 'r', whatsapp: 'w' } });
});
`, { mode: 0o755 });

// The same for codex: it answers through files, and wants a schema in which every key is required.
process.env.CODEX_BIN = path.join(tmp, 'codex'); process.env.CODEX_HOME = tmp;
fs.writeFileSync(path.join(tmp, 'models_cache.json'), JSON.stringify({ models: [{ slug: 'gpt-x', display_name: 'GPT-X', visibility: 'list' }, { slug: 'secret', visibility: 'hide' }] }));
fs.writeFileSync(process.env.CODEX_BIN, `#!${process.execPath}
const fs = require('fs'); const args = process.argv.slice(2); const of = (k) => args[args.indexOf(k) + 1];
if (args[0] === 'login') { console.error('Logged in using ChatGPT'); process.exit(); }
let input = ''; process.stdin.on('data', (d) => { input += d; }).on('end', () => {
  fs.writeFileSync(${JSON.stringify(path.join(tmp, 'codex.json'))}, JSON.stringify({ args, input, schema: JSON.parse(fs.readFileSync(of('--output-schema'), 'utf8')) }));
  if (input.includes('LIMIT')) { console.log(JSON.stringify({ type: 'turn.failed', error: { message: 'You have hit your usage limit.' } })); process.exit(1); }
  fs.writeFileSync(of('--output-last-message'), JSON.stringify({ narration: 'कोडेक्स की पंक्ति', text: 'नमस्ते' }));
});
`, { mode: 0o755 });

const { execFile, spawnSync } = await import('node:child_process');
const { promisify } = await import('node:util');
const { MongoMemoryServer } = await import('mongodb-memory-server-core');
const { default: mongoose } = await import('mongoose');
const { createApp } = await import('../src/app.js');
const { tick, writersDone, stopWriters, makersDone, stopMakers } = await import('../src/worker.js');
const { clean } = await import('../src/engines/pictures.js');
const { captions } = await import('../src/engines/render.js');
const { timeScenes } = await import('../src/engines/writer.js');
const { inWindow, ROOT } = await import('../src/core/lib.js');
const { backupDue, holdReason, sample, tightest } = await import('../src/core/system.js');
const { splitScript } = await import('../src/core/catalog.js');
const M = await import('../src/core/models.js');

/** Made-up records for the tests only. The app itself never creates any. */
async function fixture() {
  const [kids, history] = await M.Channel.create([
    { name: 'Kahani Kids', handle: '@kahanikids', madeForKids: true, brief: 'Warm animal stories.', order: 0 }, { name: 'Itihas Tales', handle: '@itihastales', order: 1 },
  ]);
  const scene = (i, extra) => ({ title: `दृश्य ${i}`, narration: `यह पंक्ति ${i} है`, durationSec: 3, ...extra });
  const video = (title, channel, extra = {}) => M.Video.create({ title, channel: channel._id, stage: 2, durationSec: 9, scenes: [scene(1), scene(2), scene(3)], ...extra });
  const lion = await video('शेर और खरगोश', kids, { status: 'review', stage: 6 });
  await video('चाँद की नीली रात', kids, { status: 'ready', stage: 6 });
  await video('मीरा की पहली यात्रा', kids, { status: 'ready', stage: 6 });
  await video('मीरा और जादुई पेड़', kids, { output: { file: 'earlier.mp4' }, durationSec: 322, scenes: [scene(1), scene(2), scene(3, { durationSec: 316 })] });
  await video('लाल किले की कहानी', history);
  await video('समुद्र के रहस्य', history, { status: 'failed', format: 'short', error: { title: 'x', detail: 'y' } });
  await video('मछलियाँ', history, { format: 'short' });
  await M.Series.create({ name: 'Panchatantra stories', channel: kids._id, episodes: [lion._id] });
  await M.Plan.create({ channel: kids._id, items: [{ date: '2026-01-02', kind: 'long', video: lion._id }] });
}

let db; let server; let base;
before(async () => {
  db = await MongoMemoryServer.create({ binary: { downloadDir: path.join(ROOT, '.data', 'bin') } });
  process.env.MONGODB_URI = db.getUri('test'); await mongoose.connect(process.env.MONGODB_URI);
  await fixture();
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await stopWriters(); await stopMakers(); server?.close(); server?.closeAllConnections(); await mongoose.disconnect(); await db?.stop(); fs.rmSync(tmp, { recursive: true, force: true }); });

async function call(method, url, body, headers = {}) {
  const form = body instanceof FormData;
  const res = await fetch(base + url, { method, headers: { ...(body && !form && { 'Content-Type': 'application/json' }), ...headers }, body: form ? body : body && JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const byTitle = (title) => M.Video.findOne({ title });
const noon = new Date(2027, 0, 5, 12, 0);

test('summary and channels count what is there', async () => {
  const { body } = await call('GET', '/api/summary');
  assert.deepEqual([body.counts.all, body.counts.review, body.counts.ready, body.counts.failed], [7, 1, 2, 1]);
  assert.equal(typeof body.engines.ok, 'boolean');
  assert.deepEqual((await call('GET', '/api/channels')).body.map((c) => c.videos), [4, 3]);
});

test('search, filters and regex characters', async () => {
  assert.equal((await call('GET', '/api/videos?status=failed')).body.items.length, 1);
  assert.equal((await call('GET', `/api/videos?q=${encodeURIComponent('Kahani Kids')}`)).body.items.length, 4);
  assert.equal((await call('GET', `/api/videos?q=${encodeURIComponent('.*(')}`)).body.items.length, 0);
  assert.equal((await call('GET', '/api/videos?status[$ne]=x')).status, 200);
  const kids = (await M.Channel.findOne({ name: 'Kahani Kids' })).id;
  const one = (await call('GET', `/api/videos?status=ready&channel=${kids}`)).body;
  assert.equal(one.total, 7); assert.equal(one.counts.all, 4, 'the tabs count what the other filters leave'); assert.equal(one.counts.ready, one.items.length); assert.equal(one.items[0].job, null);
  const names = (await call('GET', '/api/videos?sort=title')).body.items.map((v) => v.title);
  assert.deepEqual(names, [...names].sort(new Intl.Collator('hi', { numeric: true }).compare));
  assert.equal((await call('GET', '/api/videos?sort=constructor')).status, 200);
  const job = await M.Job.create({ video: one.items[0]._id, kind: 'produce', overnight: true });
  assert.equal((await call('GET', `/api/videos?status=ready&channel=${kids}`)).body.items[0].job.overnight, true);
  await job.deleteOne();
});

const run = async (at = noon) => { await tick(1000, at); await makersDone(); };
const noHolds = () => M.Settings.updateOne({}, { 'protection.pauseOnBattery': false, 'protection.minDiskGb': 1, 'protection.gpuLimit': 100 });

test('without a chosen length the words decide it', async () => {
  const channel = (await M.Channel.findOne({ name: 'Kahani Kids' })).id;
  const made = (await call('POST', '/api/videos', { channel, title: 'जितनी ज़रूरत', format: 'short', durationSec: null })).body;
  assert.deepEqual([made.autoLength, made.durationSec, made.status], [true, 0, 'writing']);
  await tick(60_000, noon); await writersDone();
  const v = (await call('GET', `/api/videos/${made._id}`)).body; const { timeScenes } = await import('../src/engines/writer.js');
  assert.equal(v.status, 'draft'); assert.equal(v.durationSec, 40, 'the long first script was shortened'); assert.equal(v.durationSec, v.scenes.reduce((a, s) => a + s.durationSec, 0));
  assert.deepEqual(v.scenes.map((s) => s.durationSec), timeScenes(v.scenes, 0).map((s) => s.durationSec), 'not stretched to a length');
  const next = await call('POST', `/api/videos/${v._id}/version`, { script: true }); assert.equal(next.status, 201, JSON.stringify(next.body)); assert.deepEqual([next.body.autoLength, next.body.durationSec], [true, 0]);
  await tick(60_000, noon); await writersDone(); for (const id of [next.body._id, v._id]) await M.Video.deleteOne({ _id: id });
});

test('write, make a real MP4, edit, and publish by link', async () => {
  const channel = (await M.Channel.findOne({ name: 'Kahani Kids' })).id;
  assert.equal((await call('POST', '/api/videos', { channel, title: ' ' })).status, 400);
  const made = await call('POST', '/api/videos', { channel, title: 'नई कहानी', format: 'short', durationSec: 45 });
  assert.equal(made.status, 201); assert.equal(made.body.status, 'writing');
  const id = made.body._id;
  assert.equal((await call('PATCH', `/api/videos/${id}`, { scenes: [{ title: 'x' }] })).status, 409, 'locked while writing');
  await tick(60_000, noon); await writersDone(); await noHolds();
  let v = (await call('GET', `/api/videos/${id}`)).body;
  assert.equal(v.status, 'draft'); assert.equal(v.scenes.length, 4); assert.equal(v.design, 'A brown rabbit');
  assert.equal(v.scenes.reduce((a, s) => a + s.durationSec, 0), 45);
  assert.equal((await call('GET', `/api/videos/${id}/video.mp4`)).status, 404);
  assert.equal((await call('POST', `/api/videos/${id}/publish`, { reviewed: true })).status, 409, 'cannot publish a draft');

  // A second job waits, and can then jump the queue.
  const other = (await byTitle('मीरा और जादुई पेड़')).id;
  await call('POST', `/api/videos/${other}/produce`, {});
  await tick(1000, noon);
  v = (await call('POST', `/api/videos/${id}/produce`, {})).body;
  assert.equal(v.job.status, 'waiting'); assert.equal(v.job.behind, 'मीरा और जादुई पेड़');
  assert.equal((await call('POST', `/api/videos/${id}/produce`, {})).status, 409);
  v = (await call('POST', `/api/videos/${id}/first`)).body;
  assert.equal(v.job.status, 'running');
  await run(); await run(); // the old one stops, then this one is made
  v = (await call('GET', `/api/videos/${id}`)).body;
  assert.equal(v.status, 'review', v.error?.detail); assert.equal(v.stage, 6); assert.equal(v.job, null);
  assert.ok(v.scenes.every((s) => s.art.startsWith('/uploads/'))); assert.ok(v.art); assert.ok(v.thumbnails.length);
  assert.deepEqual([v.output.width, v.output.height], [144, 256]);
  assert.equal((await call('POST', `/api/videos/${other}/cancel`)).status, 200);
  const file = await fetch(`${base}/api/videos/${id}/video.mp4`);
  assert.equal(file.headers.get('content-type'), 'video/mp4');
  const bytes = Buffer.from(await file.arrayBuffer());
  assert.equal(bytes.length, v.output.bytes); assert.equal(bytes.toString('latin1', 4, 8), 'ftyp');
  const { default: ffmpeg } = await import('ffmpeg-static');
  const info = spawnSync(ffmpeg, ['-i', path.join(process.env.RENDERS_DIR, v.output.file)]).stderr.toString();
  assert.match(info, /h264/); assert.match(info, /aac/);
  const [, m, sec] = info.match(/Duration: 00:(\d+):([\d.]+)/); assert.ok(Math.abs(m * 60 + Number(sec) - v.durationSec) < 0.2, info);

  // What is not in the file can change without making the video again.
  v = (await call('PATCH', `/api/videos/${id}`, { scenes: v.scenes.map((s, i) => (i ? s : { ...s, title: 'नया नाम', shows: 'A red kite', cast: 'Kite seller' })), type: 'Devotional', setup: { style: 'Gouache' } })).body;
  assert.equal(v.changed, false); assert.equal(v.stage, 6); assert.deepEqual([v.scenes[0].shows, v.setup.style], ['A red kite', 'Gouache']);
  // Editing a finished video marks it stale and blocks publishing until it is made again.
  const scenes = v.scenes.map((s, i) => (i === 1 ? { ...s, narration: 'बदली हुई लाइन' } : s));
  v = (await call('PATCH', `/api/videos/${id}`, { scenes })).body;
  assert.equal(v.changed, true); assert.equal(v.changeNote, 'Narration in scene 2 changed');
  assert.equal((await call('POST', `/api/videos/${id}/publish`, { reviewed: true })).status, 409);
  assert.equal((await call('PATCH', `/api/videos/${id}`, { scenes: v.scenes.toReversed() })).body.changeNote, 'Scenes were moved');
  await call('PATCH', `/api/videos/${id}`, { scenes: v.scenes });
  const before = v.output.file; const kept = v.scenes.map((s) => s.art);
  await call('POST', `/api/videos/${id}/produce`, {}); await run();
  v = (await call('GET', `/api/videos/${id}`)).body;
  assert.equal(v.changed, false); assert.notEqual(v.output.file, before);
  assert.deepEqual(v.scenes.map((s) => s.art), kept, 'pictures are not drawn twice');
  assert.deepEqual(fs.readdirSync(process.env.RENDERS_DIR), [v.output.file], 'only the newest file is kept');

  const yt = http.createServer((req, res) => { const ok = req.url.includes('dQw4w9WgXcQ'); res.writeHead(ok ? 200 : 404); res.end(ok ? '{"title":"नई कहानी","author_url":"x"}' : 'no'); });
  await new Promise((ok) => yt.listen(0, '127.0.0.1', ok));
  process.env.YOUTUBE_URL = `http://127.0.0.1:${yt.address().port}`;
  try {
    const url = 'https://youtu.be/dQw4w9WgXcQ';
    assert.equal((await call('POST', `/api/videos/${id}/publish`, { url })).status, 409, 'needs review first');
    assert.equal((await call('POST', `/api/videos/${id}/publish`, { reviewed: true })).status, 400, 'needs a link');
    assert.equal((await call('POST', `/api/videos/${id}/publish`, { reviewed: true, url: 'https://youtu.be/aaaaaaaaaaa' })).status, 400, 'no such video');
    v = (await call('POST', `/api/videos/${id}/publish`, { reviewed: true, url })).body;
    assert.equal(v.status, 'published'); assert.equal(v.youtube.id, 'dQw4w9WgXcQ');
  } finally { yt.close(); delete process.env.YOUTUBE_URL; }
});

test('drawings are checked before use, and a failed one says why', async () => {
  assert.ok(clean('<svg viewBox="0 0 1 1"><!-- sky --><g fill="url(#a)"/><g fill="url( \'#a\' )"/><use href="#b"/><use xlink:href = "#b"/></svg>'));
  for (const bad of ['', '<div/>', '<svg><image href="x"/></svg>', '<svg><script>1</script></svg>', '<svg onload="x"></svg>', '<svg><use href="http://x/#a"/></svg>', '<svg><rect fill="url(http://x)"/></svg>', '<svg><!ENTITY a "b"></svg>', '<svg><use href="&#104;ttp://x"/></svg>']) assert.equal(clean(bad), null, bad);
  assert.equal(clean('<!DOCTYPE x [<!ENTITY a "b">]><svg></svg>'), '<svg></svg>', 'declarations are cut off');
  const { body } = await call('POST', '/api/videos', { channel: (await M.Channel.findOne()).id, title: 'NOPIC', script: 'एक\nदो', setup: { style: 'Gouache', voice: 'Mohan · Hindi' } });
  assert.deepEqual([body.setup.style, body.setup.voice, body.scenes[0].voice], ['Gouache', 'Mohan · Hindi', 'Mohan'], 'chosen for this video');
  await call('POST', `/api/videos/${body._id}/produce`, {}); await run();
  const v = (await call('GET', `/api/videos/${body._id}`)).body;
  assert.equal(v.status, 'failed'); assert.match(v.error.detail, /usable picture/); assert.equal(v.job, null);
  assert.equal((await call('POST', `/api/videos/${v._id}/scenes/${v.scenes[0]._id}/picture`)).status, 502);
});

test('captions fit the line and cover the speech', () => {
  const list = captions('एक समय की बात है, एक प्यासा कौआ उड़ रहा था। उसे घड़ा दिखा! 😀 {\\b1}', 8, 24);
  assert.ok(list.every((c) => [...c.text].length <= 24)); assert.ok(!/[{}\\😀]/u.test(list.map((c) => c.text).join('')));
  assert.equal(list[0].from, 0); assert.ok(Math.abs(list.at(-1).to - 8) < 1e-6);
});

test('saving unchanged scenes does not mark a video as changed', async () => {
  const v = await byTitle('चाँद की नीली रात');
  const { body } = await call('GET', `/api/videos/${v.id}`);
  const out = (await call('PATCH', `/api/videos/${v.id}`, { scenes: body.scenes, setup: body.setup })).body;
  assert.equal(out.changed, false); assert.equal(out.status, 'ready');
});

test('adding time to a scene adds it to the video', async () => {
  const v = await byTitle('मीरा की पहली यात्रा');
  const { body } = await call('GET', `/api/videos/${v.id}`);
  const out = (await call('PATCH', `/api/videos/${v.id}`, { scenes: body.scenes.map((s, i) => (i ? s : { ...s, durationSec: s.durationSec + 7 })) })).body;
  assert.equal(out.durationSec, body.durationSec + 7); assert.equal(out.status, 'review');
});

test('night jobs wait for the night window', async () => {
  await M.Job.updateMany({ status: { $in: ['running', 'waiting'] } }, { status: 'cancelled' });
  const v = await byTitle('लाल किले की कहानी');
  await call('POST', `/api/videos/${v.id}/produce`, { overnight: true });
  await tick(1000, noon);
  assert.equal((await M.Job.findOne({ video: v._id })).status, 'waiting');
  const night = new Date(2027, 0, 5, 23, 0);
  await noHolds(); await run(night);
  assert.equal((await M.Job.findOne({ video: v._id })).status, 'done');
  assert.equal((await M.Video.findById(v._id)).overnight.state, 'watch');
  assert.equal((await call('POST', `/api/videos/${v.id}/decide`, { approve: false, reason: 'Too fast' })).body.overnight.reason, 'Too fast');
  assert.equal((await call('POST', `/api/videos/${v.id}/decide`, { approve: true })).status, 409);
  assert.equal(inWindow('22:30', '06:00', new Date(2027, 0, 1, 5, 59)), true);
  assert.equal(inWindow('22:30', '06:00', new Date(2027, 0, 1, 6, 0)), false);
});

test('a waiting video says why it does not start', async () => {
  const ch = await M.Channel.findOne();
  const [day, night] = await M.Video.create(['Day', 'Night'].map((title) => ({ title, channel: ch._id, scenes: [{ narration: 'एक', durationSec: 5 }] })));
  await call('POST', `/api/videos/${day.id}/produce`); await call('POST', `/api/videos/${night.id}/produce`, { overnight: true });
  const old = (await M.settings()).protection.minDiskGb;
  const why = async (v) => (await call('GET', `/api/videos/${v.id}`)).body.job.hold;
  await sample();
  await M.Settings.updateOne({ key: 'studio' }, { 'protection.minDiskGb': 1e9 });
  await tick(1000, noon);
  assert.match(await why(day), /disk space/); assert.equal(await why(night), null, 'it waits for the night');
  await tick(1000, new Date(2027, 0, 5, 23, 0));
  assert.match(await why(night), /disk space/);
  assert.match((await call('GET', '/api/overnight')).body.queue[0].hold, /disk space/);
  await M.Settings.updateOne({ key: 'studio' }, { 'protection.minDiskGb': old });
  for (const v of [day, night]) { await call('POST', `/api/videos/${v.id}/cancel`); await call('DELETE', `/api/videos/${v.id}`); }
  await noHolds(); await tick(1000, noon);
});

test('the night queue can be ordered, emptied and shows what failed', async () => {
  await M.Job.updateMany({ status: { $in: ['running', 'waiting'] } }, { status: 'cancelled' });
  const ch = await M.Channel.findOne();
  const scenes = [{ title: 'a', narration: 'नमस्ते', durationSec: 5 }, { title: 'b', narration: 'फिर', durationSec: 5, art: '/uploads/x.png' }];
  const [a, b, c] = await M.Video.create(['Night A', 'Night B', 'Night C'].map((title, i) => ({ title, channel: ch._id, scenes, status: i === 2 ? 'review' : 'draft', changed: i === 2 })));
  for (const v of [a, b, c]) assert.equal((await call('POST', `/api/videos/${v.id}/produce`, { overnight: true })).status, 200);
  const queue = async () => (await call('GET', '/api/overnight')).body.queue;
  const before = await queue();
  assert.deepEqual(before.map((j) => j.video.title), ['Night A', 'Night B', 'Night C']);
  assert.equal(before[0].video.draw, 1); assert.equal(before[0].video.scenes, undefined);
  await call('PUT', '/api/overnight/queue', { ids: [before[2]._id, before[0]._id] });
  assert.deepEqual((await queue()).map((j) => j.video.title), ['Night C', 'Night A', 'Night B']);
  assert.equal((await call('DELETE', `/api/overnight/queue/${before[2]._id}`)).status, 200);
  assert.equal((await M.Video.findById(c._id)).status, 'review'); // it keeps the video it already had
  assert.equal((await call('DELETE', `/api/overnight/queue/${before[2]._id}`)).status, 409);
  assert.deepEqual((await queue()).map((j) => j.video.title), ['Night A', 'Night B']);
  await M.Job.updateOne({ _id: before[0]._id }, { status: 'failed' });
  await M.Video.updateOne({ _id: a._id }, { status: 'failed', error: { title: 'The pictures were not made', detail: 'No answer' } });
  const { failed } = (await call('GET', '/api/overnight')).body;
  assert.equal(failed.find((v) => v.title === 'Night A').error.detail, 'No answer');
  assert.equal((await call('PUT', '/api/overnight', { from: '06:00', to: '06:00' })).status, 400);
  await M.Job.deleteMany({ video: { $in: [a._id, b._id, c._id] } }); await M.Video.deleteMany({ _id: { $in: [a._id, b._id, c._id] } });
});

test('protection limits', () => {
  const p = { gpuLimit: 83, minDiskGb: 20, pauseOnBattery: true };
  assert.equal(holdReason(p, { gpu: { temp: 60 }, disk: { freeGb: 100 } }), null);
  assert.match(holdReason(p, { gpu: { temp: 90 }, disk: { freeGb: 100 } }), /90°C/);
  assert.match(holdReason(p, { gpu: null, disk: { freeGb: 5 } }), /20 GB/);
  assert.match(holdReason(p, { gpu: null, disk: { freeGb: 100 }, onBattery: true }), /battery/);
});

test('a missed backup is made later, and only once', () => {
  const at = (d, h, m = 0) => new Date(2026, 5, d, h, m);
  assert.equal(backupDue({ time: '03:00', last: at(9, 3) }, at(10, 2, 59)), false);
  assert.equal(backupDue({ time: '03:00', last: at(9, 3) }, at(10, 3)), true);
  assert.equal(backupDue({ time: '03:00', last: at(9, 3) }, at(10, 14)), true, 'the computer was off at three');
  assert.equal(backupDue({ time: '03:00', last: at(10, 14) }, at(10, 15)), false);
  assert.equal(backupDue({ time: '23:00', last: at(8, 23) }, at(10, 9)), true, 'yesterday evening was missed');
  assert.equal(backupDue({ time: '03:00' }, at(10, 9)), true);
  assert.equal(backupDue({ time: '', last: null }, at(10, 9)), false);
});

test('under WSL the Windows drive counts when it has less room', () => {
  const d = (total, free) => ({ blocks: total, bavail: free, bsize: 1 });
  assert.deepEqual(tightest(d(1000, 900), d(300, 100)), { total: 300, free: 100, drive: 'C:' });
  assert.deepEqual(tightest(d(1000, 50), d(300, 100)), { total: 1000, free: 50, drive: null });
  assert.equal(tightest(d(1000, 900), null).free, 900);
});

test('the chosen thumbnail is the picture of the video everywhere', async () => {
  const c = await M.Channel.create({ name: 'Covers' });
  const v = await M.Video.create({ title: 'Cover', channel: c._id, status: 'draft', scenes: [{ narration: 'एक' }, { narration: 'दो' }] });
  const save = (body) => call('PATCH', `/api/videos/${v.id}`, body);
  const scenes = (await save({ title: 'Cover 2' })).body.scenes;
  assert.equal((await get(v.id)).art, '');
  assert.equal((await save({ scenes: scenes.map((s, i) => (i ? { ...s, art: '/uploads/two.png' } : s)) })).body.art, '/uploads/two.png', 'a draft shows its first picture');
  assert.equal((await save({ thumbnails: [{ art: '/uploads/mine.png', label: 'Mine' }] })).body.art, '/uploads/mine.png');
  assert.equal((await call('GET', '/api/channels')).body.find((x) => x._id === c.id).cover, '/uploads/mine.png');
  await v.deleteOne(); await c.deleteOne();
});

test('cancel, derive, join, delete', async () => {
  const v = await byTitle('मीरा और जादुई पेड़');
  await call('POST', `/api/videos/${v.id}/produce`, {});
  assert.equal((await call('POST', `/api/videos/${v.id}/cancel`)).body.status, 'draft');
  const cut = await call('POST', `/api/videos/${v.id}/derive`, { kind: 'short', scenes: [0, 1] });
  assert.equal(cut.status, 201); assert.equal(cut.body.format, 'short'); assert.equal(cut.body.scenes.length, 2);
  assert.equal((await call('POST', `/api/videos/${v.id}/derive`, { kind: 'format' })).status, 400, 'too long for a Short');
  const shorts = (await call('GET', '/api/videos?format=short')).body.items.slice(0, 2).map((x) => x._id);
  assert.equal((await call('POST', '/api/videos/join', { ids: shorts })).status, 201);
  assert.equal((await call('POST', '/api/videos/join', { ids: [shorts[0]] })).status, 400);
  const lion = await byTitle('शेर और खरगोश');
  assert.equal((await call('DELETE', `/api/videos/${lion.id}`)).status, 200);
  assert.ok(!(await M.Series.findOne({ name: 'Panchatantra stories' })).episodes.some((e) => e.equals(lion._id)));
  assert.equal(await M.Plan.countDocuments({ 'items.video': lion._id }), 0);
});

test('a channel shows its work, and its defaults reach every new video', async () => {
  const last = () => JSON.parse(fs.readFileSync(path.join(tmp, 'last.json'), 'utf8')).input;
  const c = (await call('POST', '/api/channels', { name: 'Defaults', blurb: 'Animal tales' })).body;
  assert.equal((await call('PATCH', `/api/channels/${c._id}`, { defaultVoice: 'Nobody' })).status, 400);
  assert.equal((await call('PATCH', `/api/channels/${c._id}`, { defaultStyle: 'Gouache', defaultVoice: 'Neel · Hindi', look: 'Round shapes, teal and cream' })).status, 200);
  const v = (await call('POST', '/api/videos', { channel: c._id, title: 'Tale', script: 'एक\nदो' })).body;
  assert.deepEqual([v.setup.style, v.setup.voice, v.setup.captions, v.scenes[0].voice], ['Gouache', 'Neel · Hindi', 'On', 'Neel']);
  const { art } = (await call('POST', `/api/videos/${v._id}/scenes/${v.scenes[0]._id}/picture`)).body;
  fs.rmSync(path.join(tmp, art)); // the clean-up test counts unused pictures
  assert.match(last(), /Look of the channel: Round shapes, teal and cream/);

  await M.Plan.create({ channel: c._id, time: '19:00', items: [{ date: '2020-01-01', kind: 'long', video: v._id }, { date: '2999-01-02', kind: 'long', video: v._id }, { date: '2999-01-01', kind: 'short' }] });
  const seen = (await call('GET', `/api/channels/${c._id}`)).body;
  assert.deepEqual([seen.videos, seen.published, seen.series, seen.public], [1, 0, 0, null]);
  assert.deepEqual(seen.next, { date: '2999-01-02', time: '19:00', title: 'Tale', video: v._id });
  assert.equal(seen.recent[0].title, 'Tale'); assert.equal(seen.recent[0].scenes, undefined);

  assert.equal((await call('POST', `/api/channels/${c._id}/brief`, { blurb: 'Unsaved words' })).body.brief, 'Warm and gentle.');
  assert.match(last(), /What it is about: Unsaved words/); assert.match(last(), /Videos so far: Tale/);
  assert.equal((await call('POST', `/api/channels/${c._id}/brief`, { blurb: 'EMPTY' })).status, 502);
  assert.equal((await M.Channel.findById(c._id)).brief, undefined, 'a draft is not saved');
  await M.Plan.deleteMany({ channel: c._id }); await M.Video.deleteMany({ channel: c._id }); await M.Channel.deleteOne({ _id: c._id });
});

test('launch plan: four weeks of slots that can be filled, moved and emptied', async () => {
  const { addDays } = await import('../src/features/plans/service.js');
  const { dayKey, monday } = await import('../src/core/lib.js');
  const c = await M.Channel.create({ name: 'Plan channel' });
  const url = `/api/plans/${c.id}`;
  const video = (title, format, status = 'draft') => M.Video.create({ title, format, status, channel: c._id });
  const draft = await video('Draft', 'short'); const ready = await video('Ready', 'short', 'ready'); await video('Out', 'short', 'published');
  assert.equal((await call('GET', url)).body.isNew, true); assert.equal(await M.Plan.countDocuments({ channel: c._id }), 0, 'looking makes no plan');
  for (const bad of [{ time: '99:99' }, { shortsDays: [9] }, { shortsDays: [], longDays: [] }]) assert.equal((await call('PUT', url, bad)).status, 400);
  assert.equal(await M.Plan.countDocuments({ channel: c._id }), 0);

  const every = [0, 1, 2, 3, 4, 5, 6];
  let p = (await call('PUT', url, { shortsDays: every, longDays: [], time: '19:00' })).body;
  const start = dayKey(monday()); const today = dayKey();
  assert.equal(p.items.length, every.length * 4 - every.filter((d) => addDays(start, d) < today).length, 'no slots in the past, no long video needed');
  assert.deepEqual(p.items.slice(0, 3).map((i) => i.video?.title), ['Ready', 'Draft', undefined], 'the most finished comes first, published ones stay out');

  const later = addDays(start, 20); const slot = p.items[0]._id;
  p = (await call('PATCH', `${url}/slots/${slot}`, { date: later })).body;
  assert.equal(p.items.find((i) => i._id === slot).date, later);
  p = (await call('PUT', url, { shortsDays: [6], longDays: [6] })).body;
  assert.equal(p.items.find((i) => i.video?._id === ready.id).date, later, 'videos keep their day when the days change');
  for (const date of ['x', addDays(start, -1), addDays(start, 28)]) assert.equal((await call('PATCH', `${url}/slots/${slot}`, { date })).status, 400);

  const empty = p.items.find((i) => i.kind === 'long')._id;
  p = (await call('PATCH', `${url}/slots/${empty}`, { video: draft.id })).body;
  assert.deepEqual(p.items.filter((i) => i.video?._id === draft.id).map((i) => [i._id, i.kind]), [[empty, 'short']], 'planned once, and the slot follows the video');
  assert.equal((await get(draft.id)).planned.time, '19:00');
  assert.equal((await call('PATCH', `${url}/slots/${empty}`, { video: (await M.Video.findOne({ channel: { $ne: c._id } })).id })).status, 404, 'only videos of this channel');
  const body = { channel: c.id, title: 'From a slot', script: 'एक\n\nदो', format: 'short' };
  assert.equal((await call('POST', '/api/videos', { ...body, slot: empty })).status, 409);
  await call('PATCH', `${url}/slots/${empty}`, { video: null });
  assert.equal((await get(draft.id)).planned, null);
  const made = (await call('POST', '/api/videos', { ...body, slot: empty })).body;
  assert.ok((await get(made._id)).planned);
  await call('DELETE', `/api/videos/${made._id}`);
  assert.equal((await call('GET', url)).body.items.find((i) => i._id === empty).video, null, 'a deleted video leaves an empty slot');

  assert.equal((await call('POST', `${url}/slots`, { date: later, kind: 'long' })).status, 201);
  assert.equal((await call('DELETE', `${url}/slots/${empty}`)).body.items.some((i) => i._id === empty), false);
  await call('PATCH', `${url}/slots/${slot}`, { video: null });
  const [one, two] = await Promise.all([call('POST', `${url}/fill`), call('POST', `${url}/fill`)]);
  assert.equal(one.body.filled + two.body.filled, 2, 'two at once do not plan a video twice');
  const used = two.body.items.map((i) => i.video?._id).filter(Boolean); assert.equal(new Set(used).size, used.length);
});

test('launch plan: a one-week plan from before is carried over', async () => {
  const { addDays } = await import('../src/features/plans/service.js');
  const { dayKey, monday } = await import('../src/core/lib.js');
  const c = await M.Channel.create({ name: 'Old plan' }); const v = await M.Video.create({ title: 'Kept', channel: c._id });
  const id = new mongoose.Types.ObjectId(); const start = dayKey(monday());
  await M.Plan.collection.insertOne({ channel: c._id, hours: 6, shortsDays: [1, 3], longDay: 5, time: '18:30', weekStart: start, items: [{ day: 0, label: 'Write scripts', kind: 'task' }, { day: 5, label: 'Kept', kind: 'long', video: v._id, _id: id }] });
  const [p] = (await Promise.all([1, 2, 3].map(() => call('GET', `/api/plans/${c.id}`)))).map((x) => x.body);
  assert.deepEqual([p.shortsDays, p.longDays, p.time], [[1, 3], [5], '18:30']);
  assert.deepEqual(p.items.filter((i) => i.video).map((i) => [i._id, i.date, i.video.title]), [[id.toString(), addDays(start, 5), 'Kept']]);
  const again = (await call('GET', `/api/plans/${c.id}`)).body;
  assert.equal(again.items.filter((i) => i.date >= addDays(start, 7)).length, 9, 'three more weeks, made once');
  // Five weeks later: the unfinished video is still there to move, empty slots are not.
  await M.Plan.collection.updateOne({ channel: c._id }, { $set: { through: addDays(start, -7), items: [{ _id: id, date: addDays(start, -2), kind: 'long', video: v._id }, { _id: new mongoose.Types.ObjectId(), date: addDays(start, -5), kind: 'short' }] } });
  const past = (await call('GET', `/api/plans/${c.id}`)).body.items.filter((i) => i.date < start);
  assert.deepEqual(past.map((i) => i.video.title), ['Kept']);
});

test('uploads check type and consent; clean-up and backup work', async () => {
  const send = (url, type, extra = {}) => { const f = new FormData(); for (const [k, v] of Object.entries(extra)) f.append(k, v); f.append('file', new Blob(['data'], { type }), 'x'); return call('POST', url, f); };
  assert.equal((await send('/api/uploads', 'text/html')).status, 400);
  assert.equal((await send('/api/uploads', 'image/svg+xml')).status, 400);
  const pic = await send('/api/uploads', 'image/png'); assert.equal(pic.status, 201);
  assert.equal((await send('/api/voices', 'audio/webm')).status, 400, 'consent is required');
  const voice = await send('/api/voices', 'audio/webm', { consent: 'true', name: 'Me' }); assert.equal(voice.status, 201);
  const old = new Date(Date.now() - 48 * 3600_000);
  for (const f of fs.readdirSync(process.env.UPLOADS_DIR)) fs.utimesSync(path.join(process.env.UPLOADS_DIR, f), old, old);
  assert.equal((await call('POST', '/api/system/cleanup')).body.removed, 1);
  const left = fs.readdirSync(process.env.UPLOADS_DIR);
  assert.ok(left.includes(voice.body.url.split('/').pop())); assert.ok(!left.includes(pic.body.url.split('/').pop()));
  const b = (await call('POST', '/api/system/backup')).body;
  assert.match(b.file, /^studio-.*\.archive\.gz$/); const file = path.join(process.env.BACKUPS_DIR, b.file);
  // The command in the guide really brings everything back, in another database here.
  await promisify(execFile)('mongorestore', ['--quiet', `--uri=${db.getUri()}`, '--gzip', `--archive=${file}`, '--nsFrom=test.*', '--nsTo=back.*'], { timeout: 20_000 });
  const copy = mongoose.connection.useDb('back').collection('videos'); assert.equal(await copy.countDocuments(), await M.Video.countDocuments()); assert.ok(await copy.countDocuments() > 5);
  const st = (await call('GET', '/api/system/storage')).body;
  assert.equal(st.backups[0].file, b.file); assert.ok(st.folders.find((f) => f.name === 'Backups').bytes >= st.backups[0].bytes);
  assert.ok(st.folders.find((f) => f.name === 'Database').bytes > 0);
  assert.deepEqual(Buffer.from(await (await fetch(`${base}/api/system/backups/${b.file}`)).arrayBuffer()), fs.readFileSync(file));
  fs.writeFileSync(path.join(process.env.BACKUPS_DIR, 'other.json'), '{}');
  for (const bad of ['other.json', 'studio-none.json', 'studio-none.archive.gz', '..%2Fother.json', '..%2F..%2Fpackage.json']) assert.equal((await call('GET', `/api/system/backups/${bad}`)).status, 404, bad);
});

test('a backup that fails leaves no file behind and does not show the address', async () => {
  const right = process.env.MONGODB_URI; const before = fs.readdirSync(process.env.BACKUPS_DIR);
  process.env.MONGODB_URI = 'mongodb://me:secret@/test';
  try { const x = await call('POST', '/api/system/backup'); assert.equal(x.status, 500); assert.doesNotMatch(JSON.stringify(x.body), /secret/); } finally { process.env.MONGODB_URI = right; }
  assert.deepEqual(fs.readdirSync(process.env.BACKUPS_DIR), before);
});

test('bad input returns clear errors', async () => {
  assert.equal((await call('GET', '/api/videos/nope')).status, 400);
  assert.equal((await call('GET', `/api/videos/${new mongoose.Types.ObjectId()}`)).status, 404);
  assert.equal((await call('GET', '/api/nothing')).status, 404);
  assert.equal((await call('POST', '/api/system/backup', null, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await call('PATCH', '/api/settings', { protection: { gpuLimit: 500 } })).status, 400);
});

test('pasted scripts split into scenes', () => {
  assert.equal(splitScript('एक\nदो\nतीन').length, 3);
  assert.equal(splitScript('एक\nदो\n\nतीन').length, 2);
});

const newVideo = async (title) => (await call('POST', '/api/videos', { channel: (await M.Channel.findOne({ name: 'Kahani Kids' })).id, title, format: 'short', durationSec: 45 })).body._id;
const get = async (id) => (await call('GET', `/api/videos/${id}`)).body;

test('Claude writes the script, without tools and from the channel brief', async () => {
  const id = await newVideo('चालाक लोमड़ी');
  await call('PATCH', `/api/videos/${id}`, { description: 'मेरा विवरण' });
  await tick(1000, noon); await writersDone();
  const v = await get(id);
  assert.equal(v.status, 'draft'); assert.equal(v.writer, 'Claude');
  assert.equal(v.scenes[0].voice, 'Asha', 'unknown voices are replaced'); assert.equal(v.scenes[0].art, '');
  assert.equal(v.altTitles[0].title, 'दूसरा शीर्षक'); assert.ok(v.tags.includes('कहानी'));
  assert.equal(v.description, 'मेरा विवरण', 'the user’s own text stays');
  const { args, input } = JSON.parse(fs.readFileSync(path.join(tmp, 'last.json'), 'utf8'));
  assert.equal(args[args.indexOf('--tools') + 1], ''); assert.ok(args.includes('--safe-mode'));
  assert.ok(input.includes('चालाक लोमड़ी')); assert.ok(input.includes((await M.Channel.findOne({ name: 'Kahani Kids' })).brief));
  assert.equal((await call('POST', `/api/videos/${id}/write`)).status, 409, 'never replaces a script');
  const line = await call('POST', `/api/videos/${id}/scenes/suggest`, { action: 'rewrite', scene: v.scenes[1] });
  assert.equal(line.body.narration, 'नई पंक्ति');
  assert.equal((await call('POST', `/api/videos/${id}/scenes/suggest`, { action: 'rewrite', scene: { narration: 'LIMIT' } })).status, 502);
  assert.equal((await call('GET', '/api/system')).body.writer.state, 'ready');
});

test('a new episode joins its series, and the writer knows only the earlier ones', async () => {
  const kids = await M.Channel.findOne({ name: 'Kahani Kids' });
  const make = (title, narration, design) => M.Video.create({ title, channel: kids._id, design, scenes: [{ narration }] });
  const one = await make('पहली कड़ी', `मीकू बंदर नदी पर गया। ${'बीच '.repeat(760)}मीकू घर लौटा।`, 'Meeku: small brown monkey, red scarf');
  const later = await make('बाद की कड़ी', 'यह बाद में होता है।', 'Later look');
  const { body: s } = await call('POST', '/api/series', { name: 'मीकू की यात्रा', channel: kids.id, blurb: 'एक बंदर की कहानी' });
  await call('PATCH', `/api/series/${s._id}`, { episodes: [one.id] });
  const body = { channel: kids.id, title: 'दूसरी कड़ी', format: 'short', durationSec: 45, series: s._id };
  const other = await M.Channel.create({ name: 'Other channel' });
  const count = await M.Video.countDocuments();
  assert.equal((await call('POST', '/api/videos', { ...body, channel: other.id })).status, 400);
  assert.equal((await call('POST', '/api/videos', { ...body, series: other.id })).status, 404);
  assert.equal(await M.Video.countDocuments(), count, 'nothing is made when the series is wrong');
  await other.deleteOne();
  const made = await call('POST', '/api/videos', body);
  assert.equal(made.status, 201);
  const ids = [one.id, made.body._id, later.id];
  assert.equal((await call('PATCH', `/api/series/${s._id}`, { episodes: ids })).status, 200);
  await tick(1000, noon); await writersDone();
  const { input } = JSON.parse(fs.readFileSync(path.join(tmp, 'last.json'), 'utf8'));
  for (const t of ['episode 2 of the series "मीकू की यात्रा"', 'एक बंदर की कहानी', '1. पहली कड़ी', 'मीकू बंदर नदी पर गया।', 'मीकू घर लौटा।', 'red scarf']) assert.ok(input.includes(t), t);
  for (const t of ['बाद की कड़ी', 'यह बाद में होता है।', 'Later look']) assert.ok(!input.includes(t), t);
  assert.ok(input.length < 8000, 'long stories are shortened');
  const v = await get(made.body._id);
  assert.equal(v.status, 'draft'); assert.deepEqual([v.series.name, v.series.number, v.series.total], ['मीकू की यात्रा', 2, 3]);
  assert.equal((await get((await M.Video.findOne({ title: 'चालाक लोमड़ी' })).id)).series, null);
  const saved = await call('PATCH', `/api/series/${s._id}`, { name: 'नया नाम', blurb: '' });
  assert.deepEqual([saved.body.name, saved.body.blurb, saved.body.episodes.length], ['नया नाम', '', 3], 'renaming keeps the episodes');
});

test('characters: matched by either spelling, chosen for a video, drawn and listed', async () => {
  const { inScene } = await import('../src/core/names.js');
  const last = () => JSON.parse(fs.readFileSync(path.join(tmp, 'last.json'), 'utf8')).input;
  const { body: c } = await call('POST', '/api/characters', { name: 'मीकू', aka: 'Meeku, Miku', look: 'Small monkey, red scarf', voice: 'Mohan · Hindi' });
  const { body: d } = await call('POST', '/api/characters', { name: 'Mia', look: 'Tall girl' });
  assert.ok(inScene(c, { cast: 'an elephant, Meeku' })); assert.ok(inScene(c, { speaker: 'मीकू' }));
  assert.ok(!inScene(c, { cast: 'मीकूला, Meekus' })); assert.ok(!inScene(d, { cast: 'Miami' }), 'whole names only');

  const kids = await M.Channel.findOne({ name: 'Kahani Kids' });
  const body = { channel: kids.id, title: 'मेले की सैर', format: 'short', durationSec: 45 };
  assert.equal((await call('POST', '/api/videos', { ...body, characters: [kids.id] })).status, 400);
  const { body: v } = await call('POST', '/api/videos', { ...body, characters: [c._id, c._id] });
  assert.deepEqual(v.characters, [c._id]);
  const videosOf = async (id) => (await call('GET', '/api/characters')).body.find((x) => x._id === id).videos.map((x) => x.title);
  assert.deepEqual(await videosOf(c._id), ['मेले की सैर'], 'chosen, not written yet');
  await tick(1000, noon); await writersDone();
  assert.ok(last().includes('must all have a part') && last().includes('red scarf')); assert.ok(!last().includes('Tall girl'));
  assert.deepEqual(await videosOf(c._id), [], 'the script does not name it');
  const scenes = (await get(v._id)).scenes.map((s, i) => (i ? s : { ...s, cast: 'Meeku' }));
  await call('PATCH', `/api/videos/${v._id}`, { scenes });
  assert.deepEqual(await videosOf(c._id), ['मेले की सैर']);
  assert.equal((await call('POST', `/api/videos/${v._id}/scenes/${scenes[0]._id}/picture`)).status, 200);
  assert.ok(last().includes('red scarf'), 'the English spelling brings the look');

  assert.equal((await call('POST', '/api/characters/draw', { name: 'x' })).status, 400);
  const drawn = await call('POST', '/api/characters/draw', { name: 'मीकू', look: 'Small monkey' });
  assert.match(drawn.body.art, /^\/uploads\/.+\.png$/);
  assert.equal((await call('POST', '/api/characters/draw', { look: 'NOPIC' })).status, 502);
  assert.match((await call('POST', '/api/characters/draw', { look: 'OUTSIDE' })).body.art, /png$/, 'a drawing that crashes the library does not end the app');

  const { body: s } = await call('POST', '/api/series', { name: 'With a cast', channel: kids.id, cast: [c._id, d._id] });
  assert.equal((await call('PATCH', `/api/series/${s._id}`, { name: 'Same cast' })).body.cast.length, 2);
  await call('DELETE', `/api/characters/${c._id}`); await call('DELETE', `/api/characters/${d._id}`);
  assert.equal((await M.Series.findById(s._id)).cast.length, 0); assert.equal((await M.Video.findById(v._id)).characters.length, 0);
});

test('character details: checked, followed by scripts and pictures, and kept by the clean-up', async () => {
  const last = () => JSON.parse(fs.readFileSync(path.join(tmp, 'last.json'), 'utf8')).input; const add = (dna) => call('POST', '/api/characters', { name: 'Zoya', look: 'Small girl.', voice: 'Asha · Hindi', dna });
  for (const wrong of [{ species: 'dragon' }, { height: 9 }, { colors: { body: 'red' } }, { refs: [{ url: 'https://example.com/a.png' }] }, { refs: [{ url: '/uploads/../x.png' }] }, { refs: Array(9).fill({ url: '/uploads/a.png' }) }, { face: { $gt: '' } }, 'x', []]) assert.equal((await add(wrong)).status, 400, JSON.stringify(wrong));
  const { body: c } = await add({ species: 'child', height: '', face: ' Freckles ', clothes: 'Orange boots', manner: 'Whispers', colors: { clothes: '#ff8800', eyes: '' }, refs: [{ url: '/uploads/zoya.png' }] });
  assert.deepEqual(c.dna, { species: 'child', face: 'Freckles', clothes: 'Orange boots', manner: 'Whispers', colors: { clothes: '#ff8800' }, refs: [{ url: '/uploads/zoya.png' }] });
  const { lookText, looksPrint } = await import('../src/core/dna.js'); assert.equal(lookText(c), 'Small girl. Face: Freckles. Clothes: Orange boots. Colours: clothes #ff8800'); assert.equal(lookText({ look: 'Only this.' }), 'Only this'); assert.notEqual(looksPrint(c), looksPrint({ ...c, look: 'Tall' })); assert.equal(looksPrint(c), looksPrint({ ...c, voice: 'x', name: 'y' }));
  assert.deepEqual((await call('PATCH', `/api/characters/${c._id}`, { tagline: 'Shy' })).body.dna, c.dna, 'an older form that does not know the details keeps them');
  await call('POST', '/api/characters/draw', { name: 'Zoya', look: 'Small girl', dna: c.dna }); assert.ok(last().includes('Orange boots'));
  const { writeScript } = await import('../src/engines/writer.js'); await writeScript({ title: 't', format: 'short', durationSec: 45 }, { characters: [c] }); assert.ok(last().includes('Orange boots') && last().includes('Whispers'));
  fs.mkdirSync(process.env.UPLOADS_DIR, { recursive: true }); const old = new Date(Date.now() - 90 * 86400e3); for (const f of ['zoya.png', 'nobody.png']) { fs.writeFileSync(path.join(process.env.UPLOADS_DIR, f), 'x'); fs.utimesSync(path.join(process.env.UPLOADS_DIR, f), old, old); }
  const { orphans } = await import('../src/features/system/backup.js'); const names = JSON.stringify(await orphans()); assert.ok(names.includes('nobody.png')); assert.ok(!names.includes('zoya.png'), 'a reference picture is in use');
  assert.equal((await call('PATCH', `/api/characters/${c._id}`, { dna: {} })).body.dna, undefined, 'empty details are removed'); await call('DELETE', `/api/characters/${c._id}`);
});

test('the colour mood of a video: in the file, a reason to make it again, and only known ones', async () => {
  const kids = await M.Channel.findOne({ name: 'Kahani Kids' }); const { rasterize } = await import('../../movie/src/raster.ts'); const { render } = await import('../src/engines/render.js'); const { apply, gradeOf } = await import('../../movie/src/grade.ts');
  const [png] = await rasterize(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#c8783c"/></svg>'], 640); fs.mkdirSync(process.env.UPLOADS_DIR, { recursive: true }); const pic = path.join(process.env.UPLOADS_DIR, 'mood.png'); fs.writeFileSync(pic, png);
  const v = await M.Video.create({ title: 'Mood', channel: kids._id, status: 'review', stage: 6, durationSec: 1, scenes: [{ title: 'S', narration: '', art: '/uploads/mood.png', durationSec: 1 }] }); assert.equal(v.setup.grade, 'none'); const { default: bin } = await import('ffmpeg-static');
  const middle = async (grade) => { v.setup.grade = grade; const { file } = await render(v, [], { name: `mood-${grade}` }); const out = path.join(process.env.RENDERS_DIR, file); const c = [...spawnSync(bin, ['-loglevel', 'error', '-i', out, '-frames:v', '1', '-vf', 'scale=1:1:flags=area,format=rgb24', '-f', 'rawvideo', '-']).stdout]; fs.rmSync(out); return c; };
  const [none, mono] = [await middle('none'), await middle('mono')]; const want = apply(gradeOf('mono'), [200 / 255, 120 / 255, 60 / 255]).map((x) => x * 255); assert.ok(none[0] - none[2] > 100, `${none}`); assert.ok(mono.every((x, i) => Math.abs(x - want[i]) < 12), `${mono} is not ${want}`);
  const set = (grade) => call('PATCH', `/api/videos/${v._id}`, { setup: { grade } }); let r = await set('none'); assert.equal(r.body.changed, false); r = await set('warm'); assert.deepEqual([r.status, r.body.setup.grade, r.body.setup.captions, r.body.changed], [200, 'warm', 'On', true]); assert.equal((await set('nice')).status, 400); assert.equal((await get(v._id)).setup.grade, 'warm');
  await M.Video.deleteOne({ _id: v._id }); fs.rmSync(pic);
});

test('the same looks: only when asked, scored by code, and old after a change', async () => {
  const kids = await M.Channel.findOne({ name: 'Kahani Kids' }); const answers = (...x) => fs.writeFileSync(path.join(tmp, 'looks.json'), JSON.stringify(x)); const looked = () => JSON.parse(fs.readFileSync(path.join(tmp, 'looked.json'), 'utf8')); fs.rmSync(path.join(tmp, 'looked.json'), { force: true });
  const { rasterize } = await import('../../movie/src/raster.ts'); const [png] = await rasterize(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#c63"/></svg>'], 1600); fs.mkdirSync(process.env.UPLOADS_DIR, { recursive: true }); for (const f of ['a', 'b', 'c', 'ref']) fs.writeFileSync(path.join(process.env.UPLOADS_DIR, `${f}.png`), png);
  const { body: c } = await call('POST', '/api/characters', { name: 'Tara', aka: 'तारा', look: 'Red coat', dna: { refs: [{ url: '/uploads/ref.png' }] } });
  const scene = (art, cast, more = {}) => ({ title: 'S', narration: 'x', shows: 'A walk', art: art && `/uploads/${art}.png`, cast, durationSec: 5, ...more });
  const v = await M.Video.create({ title: 'Walk', channel: kids._id, status: 'draft', durationSec: 20, design: 'Soft colours', scenes: [scene('a', 'Tara, Bo'), scene('b', 'तारा'), scene('c', 'bo, Owl'), scene('', 'Tara')] }); const check = (id = v._id) => call('POST', `/api/videos/${id}/likeness`);
  assert.equal((await get(v._id)).likeness, undefined); const all = { figure: 'same', face: 'same', clothes: 'same', colours: 'same' }; const x = (character, sceneNo, more = {}) => ({ character, scene: sceneNo, seen: 'yes', ...all, note: '', ...more });
  answers([x(1, 1), x(1, 2, { clothes: 'different', face: 'hidden', note: 'The coat is blue.' }), x(2, 1), x(2, 3, { seen: 'no' }), x(1, 4), x(9, 1), x(1, 3), null]); let r = await check(); assert.equal(r.status, 200, r.body.error); let l = r.body.likeness;
  assert.deepEqual(l.people.map((p) => [p.name, p.score, p.scenes.map((s) => [s.seen, s.score ?? null, s.off])]), [['Tara', 88, [['yes', 100, false], ['yes', 75, true]]], ['Bo', 100, [['yes', 100, false], ['no', null, false]]]], 'hidden parts do not count, and answers that were not asked for are ignored'); assert.deepEqual([l.by, l.old, l.people[0].scenes[1].scene], ['Claude', false, String(v.scenes[1]._id)]); assert.equal(l.people[0].scenes[1].note, 'The coat is blue.');
  let q = looked(); assert.equal(q.args[q.args.indexOf('--tools') + 1], ''); assert.equal(q.pictures.length, 4); for (const p of q.pictures) { assert.equal(p.media_type, 'image/jpeg'); assert.equal(Buffer.from(p.data, 'base64').readUInt16BE(0), 0xffd8); assert.ok(p.data.length < 40_000, 'small copies'); }
  assert.deepEqual(q.text.slice(1), ['Picture 1: How character 1 should look', 'Picture 2: Scene 1', 'Picture 3: Scene 2', 'Picture 4: Scene 3']); assert.match(q.text[0], /Character 1: Tara\. Look: Red coat/); assert.match(q.text[0], /Soft colours/); assert.doesNotMatch(q.text[0], /Owl\./, 'one picture and no look: nothing to compare with');
  // Pictures, names and looks make the result old; other changes do not.
  const edit = async (f) => (await call('PATCH', `/api/videos/${v._id}`, { scenes: (await get(v._id)).scenes.map(f) })).body.likeness.old; assert.equal(await edit((s) => ({ ...s, narration: 'New words' })), false); assert.equal(await edit((s, i) => (i ? s : { ...s, art: '/uploads/c.png' })), true);
  answers([x(1, 1), x(1, 2), x(2, 1), x(2, 3)]); assert.equal((await check()).body.likeness.old, false); await call('PATCH', `/api/characters/${c._id}`, { look: 'Green coat' }); assert.equal((await get(v._id)).likeness.old, true); assert.equal((await call('GET', '/api/videos?q=Walk')).body.items.find((i) => i._id === String(v._id))?.likeness, undefined);
  // Trouble keeps the last result and says why.
  answers('fail'); r = await check(); assert.deepEqual([r.status, r.body.error], [502, 'Broken']); answers([]); assert.equal((await check()).status, 502); fs.writeFileSync(path.join(process.env.UPLOADS_DIR, 'b.png'), 'not a picture'); answers([]); r = await check(); assert.equal(r.status, 502); assert.match(r.body.error, /could not be read/); assert.equal((await get(v._id)).likeness.people[0].score, 100);
  await M.Video.updateOne({ _id: v._id }, { status: 'working' }); assert.equal((await check()).status, 409); assert.equal((await check('64b000000000000000000000')).status, 404); const bare = await M.Video.create({ title: 'Bare', channel: kids._id, status: 'draft', durationSec: 5, scenes: [scene('', 'Tara')] }); assert.equal((await check(bare._id)).status, 400); await M.Video.updateOne({ _id: bare._id }, { 'scenes.0.art': '/uploads/a.png', 'scenes.0.cast': '' }); assert.match((await check(bare._id)).body.error, /who is in it/);
  // Long videos are asked about in groups. A later group sees the first picture again when there is no reference picture.
  const { compareLooks } = await import('../src/engines/likeness.js'); const file = path.join(process.env.UPLOADS_DIR, 'a.png'); const many = (n) => Array.from({ length: n }, () => ({ shows: '', pictures: [file], who: [0] })); const full = (from, n) => Array.from({ length: n }, (_, i) => x(1, from + i));
  answers(full(1, 8), full(9, 2)); let out = await compareLooks({ title: 't', people: [{ name: 'Bo', look: '', patterns: [] }], scenes: many(10) }); assert.deepEqual([out.calls, out.people[0].scenes.length, out.skipped], [2, 10, 0]); assert.equal(looked().text[1], 'Picture 1: Character 1 in an earlier scene, for comparison');
  answers(...Array(5).fill(full(1, 90))); out = await compareLooks({ title: 't', people: [{ name: 'Bo', look: '', patterns: [] }], scenes: many(90) }); assert.deepEqual([out.calls, out.people[0].scenes.length, out.skipped, out.people[0].scenes.at(-1).scene > 80], [5, 40, 50, true]);
  // Codex gets the same pictures as files.
  const { ENGINES } = await import('../src/engines/ai.js'); await ENGINES.codex.ask({ system: 's', prompt: 'p', effort: 'low', timeoutMs: 20_000, schema: { type: 'object', properties: {} }, images: [{ file, label: 'Scene 1' }] }); const cx = JSON.parse(fs.readFileSync(path.join(tmp, 'codex.json'), 'utf8')); assert.equal(cx.args[cx.args.indexOf('--image') + 1], file); assert.match(cx.input, /Picture 1: Scene 1/);
  await call('DELETE', `/api/characters/${c._id}`); await M.Video.deleteMany({ _id: { $in: [v._id, bare._id] } });
});

test('the story check: corrected once, what is left is shown, and it never stops a script', async () => {
  const kids = await M.Channel.findOne({ name: 'Kahani Kids' }); const answers = (...x) => fs.writeFileSync(path.join(tmp, 'story.json'), JSON.stringify(x)); const asked = () => fs.readFileSync(path.join(tmp, 'story.txt'), 'utf8').split('\n====\n').filter(Boolean); const last = () => JSON.parse(fs.readFileSync(path.join(tmp, 'last.json'), 'utf8')).input;
  const make = async (title, more = {}) => { const { body } = await call('POST', '/api/videos', { channel: kids.id, title, format: 'short', durationSec: 45, ...more }); await tick(1000, noon); await writersDone(); return get(body._id); };
  const wrong = { scenes: [3, 1, 99], earlier: true, problem: 'The scarf is red, then blue.', fix: 'Keep it red.' };
  answers([wrong], []); let n = fs.existsSync(path.join(tmp, 'story.txt')) ? asked().length : 0; let v = await make('Story one'); assert.equal(v.status, 'draft'); assert.equal(asked().length, n + 2, 'checked, corrected, checked again'); assert.match(last(), /Scenes 1, 3: The scarf is red, then blue\. Possible fix: Keep it red\.[\s\S]*"narration"/); assert.deepEqual(v.continuity.found, []); assert.match(v.activity[0].detail, /1 contradiction corrected/);
  answers([wrong], [wrong]); v = await make('Story two'); assert.deepEqual(v.continuity.found, [{ scenes: [v.scenes[0]._id, v.scenes[2]._id].map(String), earlier: false, problem: wrong.problem }], 'without a series nothing is from an earlier episode'); assert.match(v.activity[0].detail, /1 contradiction left/);
  answers([wrong], [wrong, wrong]); v = await make('Story three'); assert.equal(v.continuity.found.length, 1, 'a correction that makes it worse is not used');
  answers('fail'); v = await make('Story four'); assert.equal(v.status, 'draft'); assert.equal(v.continuity, undefined); assert.match(v.activity[0].detail, /could not be checked/);
  // The user asks for it, for the saved script. In a series it reads the earlier episodes.
  const check = (id) => call('POST', `/api/videos/${id}/continuity`); answers([wrong]); let r = await check(v._id); assert.equal(r.status, 200); assert.equal(r.body.continuity.found.length, 1); assert.deepEqual(r.body.scenes.map((s) => s.narration), v.scenes.map((s) => s.narration));
  const edit = async (f) => (await call('PATCH', `/api/videos/${v._id}`, { scenes: (await get(v._id)).scenes.map(f) })).body.continuity.old; assert.equal(await edit((s) => ({ ...s, sound: 'wind' })), false, 'the sound is not part of the story'); assert.equal(await edit((s, i) => (i ? s : { ...s, narration: 'New words' })), true);
  answers('fail'); assert.equal((await check(v._id)).status, 502); assert.equal((await get(v._id)).continuity.old, true); answers([]); assert.equal((await check(v._id)).body.continuity.old, false);
  const { body: s } = await call('POST', '/api/series', { name: 'Checked', channel: kids.id }); await M.Series.updateOne({ _id: s._id }, { episodes: [v._id] }); answers([wrong], [wrong]); const e = await make('Second part', { series: s._id }); assert.match(asked().at(-1), /What is said in episode 1[\s\S]*New words/); assert.equal(e.continuity.found[0].earlier, true);
  assert.equal((await check('64b000000000000000000000')).status, 404); await M.Video.updateOne({ _id: v._id }, { status: 'working' }); assert.equal((await check(v._id)).status, 409); await M.Video.updateOne({ _id: v._id }, { status: 'draft' });
  const { body: empty } = await call('POST', '/api/videos', { channel: kids.id, title: 'Pasted', script: 'One.\n\nTwo.' }); assert.equal((await get(empty._id)).continuity, undefined); await call('DELETE', `/api/series/${s._id}`);
});

test('a regular character always speaks with its own voice', async () => {
  const { writeScript } = await import('../src/engines/writer.js');
  const answer = { design: '', altTitles: [], description: '', tags: [], reels: '', whatsapp: '', scenes: [{ narration: 'एक', speaker: 'Meeku', voice: 'Asha' }, { narration: 'दो', speaker: 'Narrator', voice: 'Asha' }] };
  const out = await (async () => {
    const file = path.join(tmp, 'claude'); const old = fs.readFileSync(file);
    fs.writeFileSync(file, `#!${process.execPath}\nif (process.argv[2] === 'auth') console.log('{"loggedIn":true}'); else process.stdin.on('data', () => {}).on('end', () => console.log(${JSON.stringify(JSON.stringify({ is_error: false, structured_output: answer }))}));`);
    try { return await writeScript({ title: 't', format: 'short', durationSec: 45 }, { characters: [{ name: 'मीकू', aka: 'Meeku', voice: 'Mohan · Hindi' }] }); } finally { fs.writeFileSync(file, old); }
  })();
  assert.deepEqual(out.scenes.map((x) => x.voice), ['Mohan', 'Asha']);
});

test('the user picks the AI, and it can hand over to the other one', async () => {
  const { choice, dropNulls, strictSchema, madeBy, ask } = await import('../src/engines/ai.js');
  const id = String((await M.Video.findOne({ title: 'लाल किले की कहानी' }))._id);
  const rewrite = (narration) => call('POST', `/api/videos/${id}/scenes/suggest`, { action: 'rewrite', scene: { narration } });
  const save = (ai) => call('PATCH', '/api/settings', { ai });
  const last = () => JSON.parse(fs.readFileSync(path.join(tmp, 'codex.json'), 'utf8'));
  let { body } = await call('GET', '/api/ai');
  assert.deepEqual(body.engines.map((e) => [e.id, e.state]), [['claude', 'ready'], ['codex', 'ready']]);
  assert.deepEqual(body.engines[1].models, [['gpt-x', 'GPT-X']], 'hidden models are not offered');
  try {
    assert.equal((await save({ writing: { engine: 'codex', model: 'gpt-x' }, effort: 'high' })).status, 200);
    assert.equal((await rewrite('एक पंक्ति')).body.narration, 'कोडेक्स की पंक्ति');
    const { args, input, schema } = last();
    assert.equal(args[args.indexOf('--model') + 1], 'gpt-x'); assert.equal(args[args.indexOf('--effort') + 1], 'high');
    for (const x of ['shell_tool', 'unified_exec', 'code_mode_host', 'view_image', 'apps']) assert.equal(args[args.indexOf(x) - 1], '--disable', x);
    assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only'); assert.ok(args.includes('--ignore-user-config'));
    assert.ok(input.includes('एक पंक्ति')); assert.deepEqual(schema.required, ['narration']);
    assert.ok(!fs.existsSync(args[args.indexOf('--cd') + 1]), 'the work folder is removed');
    assert.equal((await get(id)).writer, 'Codex'); assert.equal((await call('GET', '/api/system')).body.artist.name, 'Codex', 'pictures follow writing');

    assert.match((await rewrite('LIMIT')).body.error, /usage limit/);
    await save({ writing: { engine: 'claude', model: '' }, pictures: { engine: 'codex' }, fallback: true });
    assert.equal((await choice('writing')).name, 'Claude'); assert.equal((await choice('pictures')).name, 'Codex');
    await save({ writing: { engine: 'codex' } });
    const schemaOf = { type: 'object', required: ['narration'], properties: { narration: { type: 'string' } } };
    const out = await ask({ system: 's', prompt: 'Rewrite LIMITLESS', schema: schemaOf, timeoutMs: 20_000 }).catch((e) => e);
    assert.match(out.message, /Usage limit/, 'the last AI’s reason is shown when both fail');
    fs.renameSync(process.env.CODEX_BIN, `${process.env.CODEX_BIN}.off`);
    const other = await ask({ system: 's', prompt: 'Rewrite', schema: schemaOf, timeoutMs: 20_000 });
    fs.renameSync(`${process.env.CODEX_BIN}.off`, process.env.CODEX_BIN);
    assert.equal(other.narration, 'नई पंक्ति'); assert.equal(madeBy(other).name, 'Claude', 'the label names the AI that did it');

    assert.equal((await save({ writing: { engine: 'nobody' } })).status, 400);
    assert.equal((await save({ writing: { model: '--sandbox' } })).status, 400);
    assert.equal((await call('POST', '/api/ai/test', { engine: 'codex' })).body.ok, true);
    assert.equal((await call('POST', '/api/ai/test', { engine: 'constructor' })).status, 400);
  } finally { await save({ writing: { engine: 'claude', model: '' }, pictures: { engine: 'same', model: '' }, effort: 'auto', fallback: false }); }

  const loose = { type: 'object', required: ['a'], properties: { a: { type: ['string', 'null'] }, b: { type: 'number', default: 1 }, list: { type: 'array', items: { oneOf: [{ type: 'object', required: [], properties: { c: { type: 'string' } } }] } } } };
  const tight = strictSchema(loose);
  assert.deepEqual(tight.required, ['a', 'b', 'list']); assert.ok(!/oneOf|default/.test(JSON.stringify(tight)));
  assert.deepEqual(dropNulls({ a: null, b: null, list: [{ c: null }] }, loose), { a: null, list: [{}] });
});

test('a failed script says why and can be tried again', async () => {
  for (const [title, why] of [['LIMIT', /Usage limit/], ['CRASH', /without an answer/]]) {
    const id = await newVideo(title);
    await tick(1000, noon); await writersDone();
    let v = await get(id);
    assert.equal(v.status, 'failed'); assert.match(v.error.detail, why); assert.equal(v.job, null);
    await M.Video.updateOne({ _id: id }, { title: 'ठीक है' });
    const both = await Promise.all([1, 2].map(() => call('POST', `/api/videos/${id}/write`)));
    assert.deepEqual(both.map((x) => x.status).sort(), [200, 409], 'a double click starts one script');
    await tick(1000, noon); await writersDone();
    v = await get(id);
    assert.equal(v.status, 'draft'); assert.equal(v.error?.title, undefined); assert.ok(v.scenes.length);
  }
});

test('cancelling stops Claude, and a restart resumes unfinished scripts', async () => {
  const id = await newVideo('HANG');
  await tick(1000, noon);
  await stopWriters(); // server shutdown
  assert.equal((await get(id)).job.status, 'running', 'still wanted after a restart');
  await tick(1000, noon);
  await call('POST', `/api/videos/${id}/cancel`);
  await tick(1000, noon); await writersDone();
  const v = await get(id);
  assert.equal(v.status, 'draft'); assert.equal(v.job, null); assert.equal(v.scenes.length, 0);
});

test('scene times follow the words and add up', () => {
  const s = (n) => ({ narration: Array(n).fill('a').join(' ') });
  const fit = timeScenes([s(20), s(40), s(35)], 45).map((x) => x.durationSec);
  assert.equal(fit.reduce((a, b) => a + b), 45); assert.ok(fit[1] > fit[0]);
  assert.equal(timeScenes([s(210)], 45)[0].durationSec, 100, 'an overlong script is not squeezed');
});

test('numbers and brand words are spelled out for the voice', async () => {
  const { spoken, number } = await import('../src/engines/hindi.js');
  const say = (t, w) => spoken(t, w).say;
  assert.equal(new Set(Array.from({ length: 100 }, (_, i) => number(i))).size, 100);
  assert.equal(say('1632 में 20,000 मज़दूर'), 'सोलह सौ बत्तीस में बीस हज़ार मज़दूर'.normalize('NFC'));
  assert.equal(say('२०२६ में'), 'दो हज़ार छब्बीस में'.normalize('NFC'));
  assert.equal(say('5-9 साल, 3.5 किमी, 50%, ₹1,25,000'), 'पाँच से नौ साल, तीन दशमलव पाँच किमी, पचास प्रतिशत, एक लाख पच्चीस हज़ार रुपये'.normalize('NFC'));
  assert.equal(say('राम आराम से 😀 बैठा', [{ word: 'राम', say: 'रा म' }]), 'रा म आराम से बैठा');
  assert.equal(say('पंचतंत्र', [{ word: 'पंचतंत्र', say: 'pan-cha' }]), 'पंचतंत्र', 'a Latin spelling would be garbled');
  for (const [text, want] of [
    ['सुबह 6:30 बजे, 1:30 बजे, 10:00 बजे', 'सुबह साढ़े छह बजे, डेढ़ बजे, दस बजे'],
    ['7:15 बजे घंटी बजी, 7:20 बजे तक', 'सात बजकर पंद्रह मिनट पर घंटी बजी, सात बजकर बीस मिनट तक'],
    ['6वीं और 5वीं कक्षा, 2रा दिन, 6 वीर', 'छठी और पाँचवीं कक्षा, दूसरा दिन, छह वीर'],
    ['120 km/h, 15 करोड़ km, -20°C पर', 'एक सौ बीस किलोमीटर प्रति घंटा, पंद्रह करोड़ किलोमीटर, माइनस बीस डिग्री सेल्सियस पर'],
    ['CM से 5G और 3D में', 'CM से फ़ाइव G और थ्री D में'],
    ['₹500 करोड़, रु. 20, $3', 'पाँच सौ करोड़ रुपये, बीस रुपये, तीन डॉलर'],
    ['1,40,00,00,000 लोग', 'एक सौ चालीस करोड़ लोग'],
    ['डॉ. ए.पी.जे. कलाम, 261 ई.पू. में', 'डॉक्टर ए पी जे कलाम, दो सौ इकसठ ईसा पूर्व में'],
    ['क्\u200dया 🇮🇳 👍🏽 है', 'क्या है'],
  ]) assert.equal(say(text), want.normalize('NFC'));
  assert.equal(spoken('Hello 5').lang, 'en'); assert.equal(spoken('வணக்கம்').lang, null);
});

test('lines are recorded once, scenes make room, and the track matches the scenes', async () => {
  const { record } = await import('../src/engines/voice.js');
  const line = { text: 'एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह', voice: 'Asha · Hindi' };
  const [a, b] = await Promise.all([record(line), record(line)]);
  assert.equal(a.url, b.url); assert.ok(Math.abs(a.sec - 5) < 0.1);
  assert.notEqual((await record({ ...line, voice: 'Mohan' })).url, a.url);
  const spoke = await call('POST', '/api/speech', line);
  assert.equal(spoke.body.url, a.url);
  const file = await fetch(base + a.url); assert.equal(file.status, 200); assert.match(file.headers.get('content-type'), /audio\/(x-)?wav/);
  assert.equal((await call('POST', '/api/speech', { text: ' ' })).status, 400);
  assert.equal((await call('POST', '/api/speech', { text: 'வணக்கம்' })).status, 503);

  const v = await byTitle('मीरा और जादुई पेड़');
  const total = v.durationSec;
  await M.Video.updateOne({ _id: v._id }, { 'scenes.0.narration': line.text, 'scenes.0.durationSec': 2, 'scenes.1.narration': 'यह पंक्ति नई है' });
  assert.equal((await call('GET', `/api/videos/${v.id}/voice.wav`)).status, 409, 'not recorded yet');
  await M.Job.updateMany({ status: { $in: ['running', 'waiting'] } }, { status: 'cancelled' });
  await M.Video.updateOne({ _id: v._id }, { status: 'draft', stage: 2 });
  await call('POST', `/api/videos/${v.id}/produce`, {});
  await noHolds(); await run();
  const out = await get(v.id);
  assert.equal(out.scenes[0].durationSec, 6); assert.equal(out.durationSec, total + 3, 'other scene times stay in a new version');
  const wav = await (await fetch(`${base}/api/videos/${v.id}/voice.wav`)).arrayBuffer();
  assert.equal(wav.byteLength, 44 + 2 * 44100 * out.scenes.reduce((n, s) => n + s.durationSec, 0));
});

test('clean-up removes only recordings no scene uses', async () => {
  const dir = process.env.AUDIO_DIR; const old = new Date(Date.now() - 48 * 3600_000);
  const { plan } = await import('../src/engines/voice.js');
  const s = (await byTitle('मीरा और जादुई पेड़')).scenes[0];
  const used = plan({ text: s.narration, voice: s.voice }, (await M.settings()).pronunciation).file;
  fs.writeFileSync(path.join(dir, 'unused.wav'), 'x');
  for (const f of fs.readdirSync(dir)) fs.utimesSync(path.join(dir, f), old, old);
  await call('POST', '/api/system/cleanup');
  assert.ok(fs.existsSync(path.join(dir, used))); assert.ok(!fs.existsSync(path.join(dir, 'unused.wav')));
});

test('clean-up can run twice at once', async () => {
  const file = path.join(process.env.AUDIO_DIR, 'twice.wav');
  fs.writeFileSync(file, 'x'); fs.utimesSync(file, 1, 1);
  const both = await Promise.all([1, 2].map(() => call('POST', '/api/system/cleanup')));
  assert.deepEqual(both.map((x) => x.status), [200, 200]);
});

test('a scene with nothing to say stays silent, and a job without its video frees the lane', async () => {
  await M.Job.updateMany({ status: { $in: ['running', 'waiting'] } }, { status: 'cancelled' });
  const lost = await M.Job.create({ video: new mongoose.Types.ObjectId(), kind: 'produce', priority: 99 });
  await noHolds(); await run();
  assert.equal((await M.Job.findById(lost._id)).status, 'cancelled');
  const { body } = await call('POST', '/api/videos', { channel: (await M.Channel.findOne()).id, title: 'इमोजी', script: 'राम घर गया\n🎵🎵' });
  await call('POST', `/api/videos/${body._id}/produce`, {}); await run();
  const done = await get(body._id);
  assert.equal(done.status, 'review'); assert.equal(done.scenes[0].durationSec, 2, 'silence is taken out of a first version');
  assert.equal((await fetch(`${base}/api/videos/${body._id}/voice.wav`)).status, 200);
});

test('regenerate makes a new version and leaves the old one alone', async () => {
  const get = async (id) => (await call('GET', `/api/videos/${id}`)).body;
  const { body: first } = await call('POST', '/api/videos', { channel: (await M.Channel.findOne()).id, title: 'Versions', script: 'एक शेर\nदो खरगोश' });
  assert.equal((await call('POST', `/api/videos/${first._id}/version`, {})).status, 400, 'nothing chosen');
  await call('POST', `/api/videos/${first._id}/produce`, {}); await run(); const old = await get(first._id); assert.equal(old.status, 'review'); assert.deepEqual(old.versions, []);

  const two = await call('POST', `/api/videos/${first._id}/version`, { pictures: true }); assert.equal(two.status, 201); await run();
  const v2 = await get(two.body._id); assert.equal(v2.status, 'review', v2.error?.detail); assert.deepEqual([v2.version, v2.title, v2.scenes.map((s) => s.narration)], [2, 'Versions', old.scenes.map((s) => s.narration)]);
  assert.ok(v2.scenes.every((s, i) => s.art && s.art !== old.scenes[i].art)); assert.notEqual(v2.output.file, old.output.file);

  // From the second version, with a new script: the AI sees the wish and the earlier words.
  const three = (await call('POST', `/api/videos/${v2._id}/version`, { script: true, change: 'Make it funnier' })).body; assert.deepEqual([three.status, three.version], ['writing', 3]);
  await tick(1000, noon); await writersDone(); const { input } = JSON.parse(fs.readFileSync(path.join(tmp, 'last.json'), 'utf8')); assert.match(input, /version 3[\s\S]*Make it funnier[\s\S]*दो खरगोश/);
  const v3 = await get(three._id); assert.deepEqual([v3.status, v3.change], ['draft', 'Make it funnier']); assert.ok(v3.scenes.length && v3.scenes.every((s) => !s.art));
  assert.deepEqual((await get(first._id)).versions.map((v) => [v._id, v.version]), [[first._id, 1], [v2._id, 2], [v3._id, 3]]);
  const now = await get(first._id); assert.deepEqual([now.output, now.scenes, now.status], [old.output, old.scenes, old.status], 'the first is unchanged'); assert.ok(fs.existsSync(path.join(process.env.RENDERS_DIR, old.output.file)));
  for (const v of [v3, v2, first]) await call('DELETE', `/api/videos/${v._id}`);
});

test('a picture that is finished just as the job stops is kept', async (t) => {
  const { body } = await call('POST', '/api/videos', { channel: (await M.Channel.findOne()).id, title: 'Stopped while drawing', script: 'एक\nदो\nतीन' });
  await call('POST', `/api/videos/${body._id}/produce`, {});
  // Stop the job in the short moment after a picture is stored on the disk and before its scene knows about it.
  const write = fs.promises.writeFile; const drawn = [];
  t.mock.method(fs.promises, 'writeFile', async (file, ...rest) => {
    await write.call(fs.promises, file, ...rest);
    if (path.dirname(String(file)) === process.env.UPLOADS_DIR) { drawn.push(`/uploads/${path.basename(file)}`); stopMakers(); }
  });
  await tick(1000, noon); await makersDone();
  t.mock.restoreAll();
  const arts = (await M.Video.findById(body._id)).scenes.map((s) => s.art).filter(Boolean);
  assert.ok(drawn.length, 'the job was stopped while drawing'); assert.deepEqual(arts.toSorted(), drawn.toSorted());
  assert.equal((await M.Job.findOne({ video: body._id })).status, 'running', 'the job goes on later');
  await call('POST', `/api/videos/${body._id}/cancel`); await call('DELETE', `/api/videos/${body._id}`);
});

test('stopping keeps finished work, and a video without a job is released', async () => {
  const { body } = await call('POST', '/api/videos', { channel: (await M.Channel.findOne()).id, title: 'रुको', script: 'क\nख' });
  await call('POST', `/api/videos/${body._id}/produce`, {});
  await tick(1000, noon); await stopMakers();
  assert.equal((await get(body._id)).job.status, 'running', 'still wanted after a restart');
  await run();
  assert.equal((await get(body._id)).status, 'review');
  await M.Video.collection.updateOne({ _id: new mongoose.Types.ObjectId(body._id) }, { $set: { status: 'working', updatedAt: new Date(0) } });
  await tick(1000, noon);
  assert.equal((await get(body._id)).status, 'draft');
});

/** Run with the real queue and child process. */
async function withEngine(fn) {
  delete process.env.VOICE_ENGINE;
  const { console: { error }, fetch: get, setTimeout: later } = globalThis;
  const logged = []; console.error = (...a) => logged.push(a.join(' '));
  try { await fn(logged); } finally { console.error = error; globalThis.fetch = get; globalThis.setTimeout = later; process.env.VOICE_ENGINE = 'silent'; }
}

test('a slow voice download goes on, a stalled one stops and can be tried again', () => withEngine(async (logged) => {
  const { ensureVoices, voiceStatus } = await import('../src/engines/voice.js');
  const later = globalThis.setTimeout;
  globalThis.setTimeout = (f, ms, ...a) => later(f, ms >= 60_000 ? 300 : ms, ...a); // a minute, or more, passes quickly
  const send = (chunks, close) => { globalThis.fetch = async (_, { signal }) => new Response(new ReadableStream({
    async start(c) {
      signal.addEventListener('abort', () => c.error(signal.reason));
      for (let i = 0; i < chunks; i++) { c.enqueue(new Uint8Array(10)); await new Promise((ok) => later(ok, 100)); }
      if (close) c.close();
    },
  })); };
  send(6, true);
  await assert.rejects(ensureVoices(), /could not be downloaded/); assert.match(logged.at(-1), /checksum/, 'all of the slow file arrived');
  send(1, false);
  await assert.rejects(ensureVoices(), /could not be downloaded/); assert.match(logged.at(-1), /stalled/);
  assert.equal(voiceStatus().state, 'error');
}));

test('the voice engine survives a crash, ignores Node’s own messages and pauses on hold', () => withEngine(async (logged) => {
  const { record, stopVoices } = await import('../src/engines/voice.js');
  // Empty model files of the right size, and a stand-in for the speech library inside the child process.
  fs.mkdirSync(process.env.VOICE_MODEL_DIR, { recursive: true });
  for (const [f, n] of Object.entries({ 'duration_predictor.int8.onnx': 3700147, 'text_encoder.int8.onnx': 36416150, 'vector_estimator.int8.onnx': 78400833, 'vocoder.int8.onnx': 25991073, 'tts.json': 8253, 'unicode_indexer.bin': 262144, 'voice.bin': 517168 })) {
    fs.writeFileSync(path.join(process.env.VOICE_MODEL_DIR, f), ''); fs.truncateSync(path.join(process.env.VOICE_MODEL_DIR, f), n);
  }
  const fake = path.join(tmp, 'sherpa.cjs');
  fs.writeFileSync(fake, `const M = require('module'); const load = M._load;
class OfflineTts { generate({ text }) {
  if (text.includes('CRASH')) process.exit(7);
  if (text.includes('BAD')) throw new Error('');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  return { sampleRate: 44100, samples: new Float32Array(44100).fill(0.1) };
} }
M._load = function (id, ...a) { return id === 'sherpa-onnx-node' ? { OfflineTts, GenerationConfig: class {} } : load.call(this, id, ...a); };`);
  const env = { NODE_OPTIONS: process.env.NODE_OPTIONS, WATCH_REPORT_DEPENDENCIES: process.env.WATCH_REPORT_DEPENDENCIES };
  Object.assign(process.env, { NODE_OPTIONS: `--require ${fake}`, WATCH_REPORT_DEPENDENCIES: '1' }); // the second is what npm run dev sets
  try {
    const [one, crash, bad, two] = await Promise.allSettled(['one', 'CRASH', 'BAD', 'two'].map((text) => record({ text })));
    assert.equal(one.value.sec, 1); assert.equal(two.value.sec, 1, 'the next line gets a new engine');
    assert.ok(fs.existsSync(path.join(process.env.AUDIO_DIR, path.basename(one.value.url))));
    assert.match(crash.reason.message, /stopped unexpectedly/); assert.match(bad.reason.message, /could not be spoken/);
    assert.equal(logged.filter((l) => /exit code 7/.test(l)).length, 1);

    const { body } = await call('POST', '/api/videos', { channel: (await M.Channel.findOne()).id, title: 'रुकना', script: 'क\nख\nग\nघ\nच' });
    await call('POST', `/api/videos/${body._id}/produce`, {});
    await sample();
    await M.Settings.updateOne({}, { 'protection.minDiskGb': 10000 });
    await M.Job.updateOne({ video: body._id }, { status: 'running' }); // it was running when the disk filled up
    await tick(1000, noon);
    await new Promise((ok) => setTimeout(ok, 700));
    assert.equal((await M.Job.findOne({ video: body._id })).pct, 0, 'nothing is recorded on hold');
    await noHolds(); await run();
    assert.equal((await get(body._id)).status, 'review', 'and it goes on afterwards');
  } finally {
    stopVoices();
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}));
