import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-ideas-'));
process.env.UPLOADS_DIR = path.join(tmp, 'uploads');
process.env.AUDIO_DIR = path.join(tmp, 'audio');
process.env.VOICE_MODELS_DIR = path.join(tmp, 'speech'); // no speech model, also where the real one is installed
process.env.VOICE_ENGINE = 'demo';
// A stand-in for the claude command. It keeps what it was asked and answers with whatever reply.json holds.
process.env.CLAUDE_BIN = path.join(tmp, 'claude');
fs.writeFileSync(process.env.CLAUDE_BIN, `#!${process.execPath}
const fs = require('fs'); let input = '';
process.stdin.on('data', (d) => { input += d; }).on('end', () => { fs.writeFileSync(${JSON.stringify(path.join(tmp, 'asked.txt'))}, input); setTimeout(() => process.stdout.write(fs.readFileSync(${JSON.stringify(path.join(tmp, 'reply.json'))})), 150); });
`, { mode: 0o755 });
const reply = (o) => fs.writeFileSync(path.join(tmp, 'reply.json'), JSON.stringify(o));
const ideas = (...list) => reply({ is_error: false, structured_output: { ideas: list } });
const asked = () => fs.readFileSync(path.join(tmp, 'asked.txt'), 'utf8');

const { MongoMemoryServer } = await import('mongodb-memory-server-core');
const { default: mongoose } = await import('mongoose');
const { createApp } = await import('../src/app.js');
const { upcoming } = await import('../src/core/festivals.js');
const { ROOT } = await import('../src/core/lib.js');
const M = await import('../src/core/models.js');

let db; let server; let base;
const realFetch = globalThis.fetch;
before(async () => {
  db = await MongoMemoryServer.create({ binary: { downloadDir: path.join(ROOT, '.data', 'bin') } });
  await mongoose.connect(db.getUri('test'));
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { globalThis.fetch = realFetch; server?.close(); server?.closeAllConnections(); await mongoose.disconnect(); await db?.stop(); fs.rmSync(tmp, { recursive: true, force: true }); });
async function call(method, url, body) {
  const res = await realFetch(base + url, { method, headers: body && { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

test('ideas come from Claude, fit the channels and never repeat', async () => {
  let r = await call('POST', '/api/ideas/run');
  assert.equal(r.status, 409); assert.match(r.body.error, /Add a channel first/);
  const a = await M.Channel.create({ name: 'Kahani', brief: 'जानवरों की कहानियाँ', madeForKids: true });
  const b = await M.Channel.create({ name: 'Itihas', order: 1 });
  await M.Video.create({ title: 'प्यासा कौआ', channel: a._id });
  await M.YtVideo.create({ channel: b._id, ytId: 'x', title: 'Agra Fort', views: 4321 });
  const x = (channel, title) => ({ channel, title, why: 'fits', format: 'short' });
  ideas(x(1, 'नया विचार'), x(1, 'प्यासा कौआ!'), x(1, 'नया  विचार'), x(9, 'no channel'), x(2, 'आगरा का किला'), x(2, ''));
  const [one, two] = await Promise.all([call('POST', '/api/ideas/run'), call('POST', '/api/ideas/run')]);
  assert.deepEqual([one.status, two.status].sort(), [200, 409], 'one run at a time');
  assert.equal((one.status === 200 ? one : two).body.added, 2);
  for (const t of ['जानवरों की कहानियाँ', 'प्यासा कौआ', 'Agra Fort (4321)', 'children']) assert.ok(asked().includes(t), t);
  const { body } = await call('GET', '/api/ideas?kind=idea');
  assert.equal(body.running, false);
  assert.deepEqual(body.items.map((i) => [i.channel.name, i.source]).sort(), [['Itihas', 'Claude'], ['Kahani', 'Claude']]);
  await call('PATCH', `/api/ideas/${body.items[0]._id}`, { status: 'dismissed' });
  assert.equal((await call('POST', '/api/ideas/run', { channel: a.id })).status, 502, 'nothing new is an error, not an empty success');
  assert.ok(asked().includes(body.items[0].title), 'dismissed ideas are not suggested again');
  reply({ is_error: true, api_error_status: 401, result: 'x' });
  r = await call('POST', '/api/ideas/run');
  assert.equal(r.status, 502); assert.match(r.body.error, /not signed in/);
});

test('the user can say what the ideas are about, edit them and bring them back', async () => {
  const a = await M.Channel.findOne({ name: 'Kahani' });
  const x = (title) => ({ channel: 1, title, why: 'fits', format: 'long' });
  ideas(x('समुद्र की कहानी'), x('मछली रानी'), x('तीसरी'));
  const r = await call('POST', '/api/ideas/run', { channel: a.id, about: 'समुद्र के जानवर', format: 'short', count: 2 });
  assert.equal(r.body.added, 2);
  for (const t of ['Suggest 2 new', 'belong to it: समुद्र के जानवर', 'vertical Short']) assert.ok(asked().includes(t), t);
  const i = await M.Idea.findOne({ title: 'मछली रानी' });
  assert.equal(i.format, 'short', 'the format asked for wins');
  const edit = (body) => call('PATCH', `/api/ideas/${i.id}`, body);
  assert.equal((await edit({ title: ' नई मछली ', why: 'note', format: 'long', channel: '' })).status, 200);
  const now = await M.Idea.findById(i.id);
  assert.deepEqual([now.title, now.why, now.format, now.channel], ['नई मछली', 'note', 'long', undefined]);
  for (const bad of [{ title: ' ' }, { format: 'square' }]) assert.equal((await edit(bad)).status, 400);
  assert.equal((await edit({ channel: i.id })).status, 404);
  const titles = async (q) => (await call('GET', `/api/ideas?${q}`)).body.items.map((t) => t.title);
  await edit({ status: 'dismissed' });
  assert.ok((await titles('status=dismissed')).includes('नई मछली')); assert.ok(!(await titles('')).includes('नई मछली'));
  await edit({ status: 'open' });
  assert.ok((await titles('')).includes('नई मछली'));
  await M.Idea.deleteMany({ title: { $in: ['नई मछली', 'समुद्र की कहानी'] } });
});

test('users keep their own ideas and questions', async () => {
  assert.equal((await call('POST', '/api/ideas', { title: ' ' })).status, 400);
  const mine = await call('POST', '/api/ideas', { title: 'मेरा विचार', source: 'Claude' });
  assert.equal(mine.status, 201); assert.equal(mine.body.source, 'You'); assert.equal(mine.body.saved, true);
  assert.equal((await call('POST', '/api/ideas', { title: 'मेरा विचार' })).body._id, mine.body._id, 'saved once');
  await call('POST', '/api/ideas', { kind: 'research', title: 'बच्चे क्या पूछते हैं?' });
  assert.equal((await call('GET', '/api/ideas?kind=research')).body.items.length, 1);
  assert.deepEqual((await call('GET', '/api/ideas?kind=idea&saved=1')).body.items.map((i) => i.title), ['मेरा विचार']);
  assert.equal((await call('DELETE', `/api/ideas/${mine.body._id}`)).status, 200);
  assert.equal((await call('DELETE', `/api/ideas/${mine.body._id}`)).status, 404);
});

test('the next episode follows the series', async () => {
  await M.Video.updateOne({ title: 'प्यासा कौआ' }, { scenes: [{ narration: 'कौए ने कंकड़ डाले।' }] });
  const s = await M.Series.create({ name: 'पंचतंत्र', channel: (await M.Channel.findOne())._id, episodes: [(await M.Video.findOne())._id] });
  reply({ is_error: false, structured_output: { title: 'बंदर और मगरमच्छ', why: 'Next tale' } });
  assert.equal((await call('GET', `/api/series/${s.id}/suggest`)).body.title, 'बंदर और मगरमच्छ');
  assert.ok(asked().includes('पंचतंत्र') && asked().includes('1. प्यासा कौआ') && asked().includes('कौए ने कंकड़ डाले।'));
});

test('searches are what YouTube returns, and failures are said', async () => {
  let n = 0;
  globalThis.fetch = async () => { n++; return Response.json(['कहानी', ['कहानी हिंदी', 'कहानी कार्टून'], []]); };
  const url = `/api/searches?q=${encodeURIComponent('कहानी')}`;
  assert.deepEqual((await call('GET', url)).body.items, ['कहानी हिंदी', 'कहानी कार्टून']);
  await call('GET', url); assert.equal(n, 1, 'remembered');
  globalThis.fetch = async () => { throw new Error('offline'); };
  assert.equal((await call('GET', '/api/searches?q=other')).status, 502);
  assert.deepEqual((await call('GET', '/api/searches')).body.items, []);
});

test('the calendar lists real dates in order', () => {
  const list = upcoming(new Date(2027, 0, 14, 20), 366);
  assert.equal(list[0].title, 'Makar Sankranti', 'today is still listed in the evening');
  assert.deepEqual(list.map((d) => +d.date), list.map((d) => +d.date).sort((a, b) => a - b));
  assert.equal(list.find((d) => d.title === 'Diwali').date.getMonth(), 9);
  assert.ok(list.some((d) => d._id === 'republic-day-2027'));
  const later = upcoming(new Date(2028, 0, 1));
  assert.ok(later.length && later.every((d) => !d.moves), 'unknown moving dates are left out, not guessed');
});
