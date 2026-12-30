import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';

const A = `UC${'a'.repeat(22)}`; const B = `UC${'b'.repeat(22)}`; const EMPTY = `UC${'c'.repeat(22)}`;
const vid = (n) => `video${String(n).padStart(6, '0')}`;
let feedDown = false; let list; const asked = [];
const entry = (v) => `<entry><yt:videoId>${v.id}</yt:videoId><title>${v.title}</title><published>${v.at}</published><media:group><media:title>${v.title}</media:title><media:thumbnail url="https://i.ytimg.com/vi/${v.id}/hqdefault.jpg" width="480"/><media:community><media:starRating count="${v.likes}" average="5.00"/><media:statistics views="${v.views}"/></media:community></media:group></entry>`;
const yt = http.createServer((req, res) => {
  asked.push(req.url);
  const u = new URL(req.url, 'http://x');
  const send = (code, body, h) => { res.writeHead(code, h); res.end(body); };
  if (u.pathname === '/@kahani') return send(200, `<html>${'x'.repeat(70_000)}<link rel="canonical" href="https://www.youtube.com/channel/${A}"></html>`);
  if (u.pathname === '/@away') return send(302, '', { Location: 'http://consent.example/' });
  if (u.pathname === '/feeds/videos.xml') {
    const id = u.searchParams.get('channel_id');
    if (feedDown || id === B) return send(500, 'no');
    return send(200, `<feed><title>Kahani &amp; Co</title>${id === EMPTY ? '' : list.map(entry).join('')}</feed>`);
  }
  if (u.pathname === '/oembed') {
    const id = new URL(u.searchParams.get('url')).searchParams.get('v');
    if (id === vid(1)) return send(200, JSON.stringify({ title: 'Real', author_url: 'https://www.youtube.com/@kahani' }));
    return send(id === vid(2) ? 401 : 400, 'x');
  }
  return send(404, 'x');
});

const { MongoMemoryServer } = await import('mongodb-memory-server-core');
const { default: mongoose } = await import('mongoose');
const { default: express } = await import('express');
const { ROOT, dayKey } = await import('../src/core/lib.js');
const Y = await import('../src/engines/youtube.js');
const M = await import('../src/core/models.js');
const { default: channels } = await import('../src/features/channels/routes.js');
const { default: grow } = await import('../src/features/analytics/routes.js');
const { gains } = await import('../src/features/analytics/service.js');

let db; let server; let base;
before(async () => {
  await new Promise((ok) => yt.listen(0, '127.0.0.1', ok));
  process.env.YOUTUBE_URL = `http://127.0.0.1:${yt.address().port}`;
  db = await MongoMemoryServer.create({ binary: { downloadDir: path.join(ROOT, '.data', 'bin') } });
  await mongoose.connect(db.getUri('test'));
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  const app = express().use(express.json()).use('/api', channels, grow);
  app.use((e, req, res, next) => res.status(e.status ?? (e.name === 'ValidationError' ? 400 : 500)).json({ error: e.message })); // eslint-disable-line no-unused-vars
  server = app.listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  base = `http://127.0.0.1:${server.address().port}/api`;
  list = Array.from({ length: 6 }, (_, i) => ({ id: vid(i), title: `कहानी ${i} &#39;x&#39;`, at: `2026-12-0${i + 1}T06:00:00+00:00`, views: (i + 1) * 100, likes: i }));
});
after(async () => { server?.close(); server?.closeAllConnections(); yt.close(); yt.closeAllConnections(); await mongoose.disconnect(); await db?.stop(); });
const call = async (method, url, body) => { const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }); return { status: res.status, body: await res.json() }; };

test('channels are found from handles, addresses and ids', async () => {
  assert.deepEqual(await Y.resolveChannel('@kahani'), { id: A, handle: '@kahani', url: `https://www.youtube.com/channel/${A}` });
  assert.equal((await Y.resolveChannel('youtube.com/@kahani/videos')).id, A);
  assert.equal((await Y.resolveChannel(`https://www.youtube.com/channel/${B}`)).id, B);
  const before = asked.length;
  for (const bad of ['', 'kahani', 'http://127.0.0.1/@kahani', 'https://youtube.com.evil.example/@kahani', 'https://www.youtube.com/watch?v=x', '@a/../b']) await assert.rejects(Y.resolveChannel(bad), /Enter a channel handle/, bad);
  assert.equal(asked.length, before, 'nothing is fetched for a wrong address');
  await assert.rejects(Y.resolveChannel('@nobody'), /no channel at @nobody/);
  await assert.rejects(Y.resolveChannel('@away'), /consent/);
});

test('video links are confirmed with YouTube', async () => {
  for (const l of [`https://youtu.be/${vid(1)}?si=x`, `https://www.youtube.com/watch?v=${vid(1)}&t=4`, `youtube.com/shorts/${vid(1)}`]) assert.equal((await Y.checkVideo(l)).id, vid(1));
  await assert.rejects(Y.checkVideo(`https://youtu.be/${vid(2)}`), /private/);
  await assert.rejects(Y.checkVideo(`https://youtu.be/${vid(3)}`), /no video/);
  await assert.rejects(Y.checkVideo('https://vimeo.com/12345678901'), /Paste the link/);
});

test('add, link, sync, read numbers, unlink and delete', async () => {
  assert.equal((await call('POST', '/channels', { name: ' ' })).status, 400);
  assert.equal((await call('POST', '/channels', { name: 'X', art: 'http://evil/x.png' })).status, 400);
  const c = (await call('POST', '/channels', { name: 'Kahani' })).body;
  const second = (await call('POST', '/channels', { name: 'Two' })).body;
  assert.equal(second.order, c.order + 1); assert.equal(c.defaultType, 'Short story');
  assert.equal((await call('GET', '/analytics')).body.connected, false);
  assert.equal((await call('POST', `/channels/${c._id}/sync`)).status, 409);

  assert.equal((await call('POST', `/channels/${second._id}/youtube`, { url: B })).status, 502);
  assert.equal((await M.Channel.findById(second._id)).connected, false, 'a failed link is not kept');

  const own = await M.Video.create({ title: 'V', channel: c._id, youtube: { id: vid(5) } });
  const linked = (await call('POST', `/channels/${c._id}/youtube`, { url: '@kahani' })).body;
  assert.equal(linked.connected, true); assert.equal(linked.youtube.title, 'Kahani & Co'); assert.equal(linked.handle, '@kahani');
  assert.equal((await M.Video.findById(own._id)).views, 600);
  assert.equal((await call('POST', `/channels/${second._id}/youtube`, { url: A })).status, 409);

  let a = (await call('GET', '/analytics')).body;
  assert.deepEqual(a.totals, { videos: 6, views: 2100, median: 350, likes: 15 });
  assert.equal(a.videos[0].title, "कहानी 5 'x'"); assert.deepEqual(a.gained, []); assert.equal(a.weekdays.reduce((x, y) => x + y), 6);
  const p = (await call('GET', `/patterns?channel=${c._id}`)).body.channels[0];
  assert.equal(p.basedOn, 6); assert.equal(p.top[0].times, 1.7); assert.equal(p.top.length, 3);

  // Yesterday's count makes today's gain; a video that left the list is no longer shown.
  const y = new Date(); y.setDate(y.getDate() - 1);
  await M.ViewCount.insertMany(list.map((v) => ({ channel: c._id, ytId: v.id, day: dayKey(y), views: v.views - 10 })));
  list = list.slice(1);
  assert.equal((await call('POST', `/channels/${c._id}/sync`)).status, 200);
  a = (await call('GET', '/analytics')).body;
  assert.equal(a.totals.videos, 5); assert.deepEqual(a.gained, [{ from: dayKey(y), to: dayKey(), views: 60 }]);
  assert.deepEqual(a.videos[0].gained, { from: dayKey(y), views: 10 }, 'each video has its own gain');
  assert.equal(a.videos[0].studio, String(own._id)); assert.equal(a.videos[1].studio, null);
  assert.equal(a.videos[0].times, 1.5, 'against the usual 400 of its channel');
  assert.equal(a.perChannel[0].gained.views, 60); assert.equal(a.perChannel[0].lastAt, a.videos[0].publishedAt);

  feedDown = true;
  assert.equal((await call('POST', `/channels/${c._id}/sync`)).status, 502);
  await Y.syncAll();
  feedDown = false;
  a = (await call('GET', '/analytics')).body;
  assert.equal(a.totals.videos, 5, 'old numbers stay'); assert.equal(a.errors.length, 1);

  assert.equal((await call('DELETE', `/channels/${c._id}`)).status, 409);
  await M.Video.deleteMany({});
  await M.Idea.create({ kind: 'idea', title: 'I', channel: c._id });
  await call('DELETE', `/channels/${c._id}/youtube`);
  assert.equal(await M.YtVideo.countDocuments(), 0); assert.equal((await M.Channel.findById(c._id)).youtube?.id, undefined);
  assert.equal((await call('DELETE', `/channels/${c._id}`)).status, 200);
  assert.equal((await M.Idea.findOne()).channel, undefined);
});

test('a channel without public videos can still be linked', async () => {
  const c = (await call('POST', '/channels', { name: 'New' })).body;
  assert.equal((await call('POST', `/channels/${c._id}/youtube`, { url: EMPTY })).status, 200);
  assert.equal((await call('GET', `/analytics?channel=${c._id}`)).body.totals.videos, 0);
  const row = (await call('GET', '/analytics')).body.perChannel.find((x) => x._id === c._id);
  assert.equal(row.lastAt, null); assert.equal(row.gained, null);
});

test('gains compare only what was counted', () => {
  const n = (ytId, day, views) => ({ ytId, day, views });
  const videos = [{ ytId: 'a', publishedAt: new Date(2026, 0, 1) }, { ytId: 'new', publishedAt: new Date(2026, 5, 3) }, { ytId: 'old', publishedAt: new Date(2026, 0, 2) }];
  assert.deepEqual(gains([n('a', '2026-06-01', 10), n('a', '2026-06-04', 15), n('new', '2026-06-04', 7), n('old', '2026-06-04', 900)], videos), [{ from: '2026-06-01', to: '2026-06-04', views: 12 }]);
});
