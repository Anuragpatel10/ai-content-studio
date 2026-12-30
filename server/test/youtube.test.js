import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';

const A = `UC${'a'.repeat(22)}`; const B = `UC${'b'.repeat(22)}`; const EMPTY = `UC${'c'.repeat(22)}`;
const vid = (n) => `video${String(n).padStart(6, '0')}`;
const lengths = {}; let picture; let slowDown = false; let feedDown = false; let list; const feeds = {}; const asked = [];
const entry = (v) => `<entry><yt:videoId>${v.id}</yt:videoId><title>${v.title}</title>${v.short === undefined ? '' : `<link rel="alternate" href="https://www.youtube.com/${v.short ? 'shorts/' : 'watch?v='}${v.id}"/>`}<published>${v.at}</published><media:group><media:title>${v.title}</media:title><media:thumbnail url="https://i.ytimg.com/vi/${v.id}/hqdefault.jpg" width="480"/><media:community><media:starRating count="${v.likes}" average="5.00"/><media:statistics views="${v.views}"/></media:community></media:group></entry>`;
const yt = http.createServer((req, res) => {
  asked.push(req.url);
  const u = new URL(req.url, 'http://x');
  const send = (code, body, h) => { res.writeHead(code, h); res.end(body); };
  if (u.pathname === '/@kahani') return send(200, `<html>${'x'.repeat(70_000)}<link rel="canonical" href="https://www.youtube.com/channel/${A}"></html>`);
  if (u.pathname === '/@away') return send(302, '', { Location: 'http://consent.example/' });
  if (u.pathname === '/feeds/videos.xml') {
    const id = u.searchParams.get('channel_id');
    if (feedDown || id === B) return send(500, 'no');
    if (feeds[id]) return send(200, `<feed><title>${feeds[id].title}</title>${feeds[id].list.map(entry).join('')}</feed>`);
    return send(200, `<feed><title>Kahani &amp; Co</title>${id === EMPTY ? '' : list.map(entry).join('')}</feed>`);
  }
  if (u.pathname === '/watch' && slowDown) return send(429, 'x');
  if (u.pathname === '/watch') return send(200, `<html>${'x'.repeat(70_000)}<meta itemprop="duration" content="PT${lengths[u.searchParams.get('v')] ?? '0S'}"></html>`);
  if (u.pathname.startsWith('/vi/') && picture) return send(200, picture);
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
const { default: rivals } = await import('../src/features/rivals/routes.js');
const R = await import('../src/features/rivals/service.js');
const { default: grow } = await import('../src/features/analytics/routes.js');
const { gains } = await import('../src/features/analytics/service.js');
const W = await import('../src/features/analytics/works.js');
const { ffmpeg } = await import('../src/engines/speech/audio.js');

let db; let server; let base;
before(async () => {
  await new Promise((ok) => yt.listen(0, '127.0.0.1', ok));
  process.env.YOUTUBE_URL = `http://127.0.0.1:${yt.address().port}`;
  db = await MongoMemoryServer.create({ binary: { downloadDir: path.join(ROOT, '.data', 'bin') } });
  await mongoose.connect(db.getUri('test'));
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  const app = express().use(express.json()).use('/api', channels, rivals, grow);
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

const NOW = new Date('2026-12-30T12:00:00Z'); const DAYS = 864e5;
/** Views that grow with age, times what the video itself is worth. */
const made = (count, more) => Array.from({ length: count }, (_, i) => { const age = 3 + i * 4; const m = more(i); return { ytId: vid(i), title: `Story ${'abcdefghijklmnopqrstuvwxyz'[i]}`, seenAt: NOW, publishedAt: new Date(NOW - age * DAYS), ...m, views: Math.round(1000 * age ** 0.6 * (m.worth ?? 1) * (1 + ((i * 7) % 5) / 40)) }; });

test('a video is measured against the usual for its age', () => {
  const even = W.measure(made(20, () => ({}))); assert.ok(even.every((x) => x > 0.85 && x < 1.15), String(even));
  const hit = W.measure(made(20, (i) => ({ worth: i === 0 ? 5 : 1 }))); assert.ok(hit[0] > 4 && hit[19] < 1.2, 'the newest can be the best, although older ones have more views');
  assert.deepEqual(W.measure([]), []); assert.deepEqual(W.measure([{ views: 0, seenAt: NOW, publishedAt: NOW }]), [1]);
});
test('the chance of a difference is exact', () => {
  assert.equal(W.chance([5, 6, 7], [1, 2, 3, 4]), 2 / 35); assert.equal(W.chance([1, 1], [1, 1]), 1); assert.equal(W.chance([], [1]), 1);
  const pick = (l, k) => (k ? l.flatMap((x, i) => pick(l.slice(i + 1), k - 1).map((r) => [x, ...r])) : [[]]); const l = [1, 2, 3, 4, 5, 6, 7, 8, 9]; const u = (a) => a.reduce((s, x) => s + l.filter((y) => !a.includes(y) && y < x).length, 0);
  const a = [2, 7, 8, 9]; const all = pick(l, 4); const far = Math.max(u(a), 20 - u(a)); assert.ok(Math.abs(W.chance(a, l.filter((x) => !a.includes(x))) - Math.min(1, (2 * all.filter((x) => u(x) >= far).length) / all.length)) < 1e-12);
});
test('with many videos the chance is estimated, and close to the exact one', () => {
  const l = (n, f) => Array.from({ length: n }, (_, i) => f(i)); const even = l(120, (i) => i * 2); const odd = l(150, (i) => i * 1.6 + 1);
  assert.ok(W.chance(even, odd) > 0.8); assert.ok(W.chance(l(120, (i) => i + 1000), odd) < 1e-6); assert.equal(W.chance(even, odd), W.chance(odd, even));
  // 40 against 41 is estimated, 38 against 38 is counted: the same shift must give about the same answer.
  const p = (n, m) => W.chance(l(n, (i) => i / n + 0.12), l(m, (i) => i / m)); assert.ok(Math.abs(p(40, 41) - p(38, 38)) < 0.02, `${p(40, 41)} ${p(38, 38)}`);
});
test('topics are words that some titles share, in any script', () => {
  const t = W.topics(['The Moon Rabbit', 'Moon rabbit returns', 'My moon rabbit!', 'चाँद की कहानी', 'चाँद और तारे', 'नीला चाँद', 'The bus', 'The car']);
  assert.deepEqual(t.map((x) => [x.words, x.at.size]).sort(), [['moon rabbit', 3], ['चाँद', 3]].sort());
});
test('what goes with more views is found, and nothing is claimed without enough or without a difference', () => {
  const moon = W.compare(made(16, (i) => ({ title: i % 2 ? `Moon tale ${'abcdefgh'[i >> 1]}?` : `Bus ride ${'abcdefgh'[i >> 1]}`, worth: i % 2 ? 3 : 1, short: false, durationSec: 100 + ((i * 37) % 50) })));
  const top = moon.traits[0]; assert.equal(moon.measured, 16); assert.equal(top.sure, 'clear'); assert.ok(moon.traits.find((x) => x.key === 'question').times > 2.5); assert.equal(moon.traits.find((x) => x.key === 'word:bus ride').sure, 'clear'); assert.ok(moon.traits.find((x) => x.key === 'word:bus ride').times < 0.5);
  assert.equal(moon.traits.find((x) => x.key === 'long-sec').sure, 'none'); assert.equal(moon.best[0].times > 1.5, true); assert.ok(moon.traits.every((x) => x.examples.length));
  const same = W.compare(made(16, (i) => ({ title: i % 2 ? `Moon tale ${i}` : 'Bus ride' }))); assert.ok(same.traits.length && same.traits.every((x) => x.sure === 'none'));
  assert.deepEqual(W.compare(made(7, () => ({}))), { measured: 7, traits: [], best: [] }); assert.equal(W.compare(made(9, (i) => ({ publishedAt: i < 3 ? new Date(NOW - 1000) : new Date(NOW - 9 * DAYS) }))).measured, 6, 'very new videos do not count');
  const kinds = W.compare(made(16, (i) => ({ short: i % 2 === 0, worth: i % 2 ? 1 : 4, title: i % 2 ? 'Bus ride' : 'Moon tale' }))); assert.equal(kinds.traits.find((x) => x.key === 'short').sure, 'clear'); assert.equal(kinds.traits.find((x) => x.key === 'word:moon tale').sure, 'none', 'a Short is measured against Shorts');
});
test('lengths and looks are read once, a deleted video does not count, and a busy YouTube is left alone', async () => {
  picture = (await ffmpeg(['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=320x180', '-frames:v', '1', '-f', 'mjpeg', 'pipe:1'])).out;
  const at = (d) => new Date(Date.now() - d * DAYS).toISOString(); list = Array.from({ length: 10 }, (_, i) => ({ id: vid(100 + i), title: `Tale ${i}`, at: at(3 + i), views: 100, likes: 1, short: i < 4 })); list.forEach((v, i) => { lengths[v.id] = i ? `${i}M5S` : '1H2M3S'; });
  const id = `UC${'d'.repeat(22)}`; const c = await M.Channel.create({ name: 'Tales', connected: true, youtube: { id } });
  slowDown = true; await Y.syncAll(); assert.equal(await M.YtVideo.countDocuments({ channel: c._id, durationSec: { $gt: 0 } }), 0); assert.equal(await M.YtVideo.countDocuments({ channel: c._id, tries: { $gt: 0 } }), 0, 'that was not the fault of the video');
  slowDown = false; await Y.syncAll(); const first = await M.YtVideo.findOne({ channel: c._id, ytId: vid(100) }).lean(); assert.equal(first.durationSec, 3723); assert.equal(first.short, true); assert.ok(first.look.warm > 0.9 && first.look.colour > 0.9 && first.look.light < 0.35, JSON.stringify(first.look));
  const before = asked.filter((x) => /^\/(watch|vi)/.test(x)).length; await Y.syncAll(); assert.equal(asked.filter((x) => /^\/(watch|vi)/.test(x)).length, before, 'only once');
  list = list.filter((_, i) => i !== 5); await Y.syncAll(); const w = (await call('GET', `/what-works?channel=${c._id}`)).body; assert.equal(w.connected, true); assert.equal(w.channels[0].known, 9); assert.equal(w.channels[0].measured, 9); assert.equal(w.channels[0].waiting, 0); assert.ok(w.channels[0].traits.some((x) => x.key === 'short'));
  assert.equal((await call('GET', '/what-works?channel=nope')).body.connected, false);
});

const followed = (_id, title, more) => ({ _id, title, videos: made(20, (i) => ({ title: `${title} tale ${'abcdefghijklmnopqrstuvwxyz'[i]}`, short: false, ...more(i) })) });
test('other channels: a topic that does well on several, and what you have not made', () => {
  const dino = (big) => (i) => (i % 3 === 0 ? { title: `Dinosaur walk ${i}`, worth: 4 * big } : i % 3 === 1 ? { title: `River song ${i}`, worth: big } : { worth: big });
  const s = R.study([followed('1', 'Alpha', dino(1)), followed('2', 'Beta', dino(500))], ['A river song at night', 'दूसरी कहानी'], NOW);
  const top = s.topics[0]; assert.deepEqual([top.words, top.channels, top.sure, top.mine], ['dinosaur walk', 2, 'clear', 0]); assert.ok(top.times > 3); assert.equal(s.topics.find((t) => t.words === 'river song').mine, 1);
  assert.equal(s.topics.some((t) => /alpha|beta/.test(t.words)), false, 'the name of one channel is not a topic'); assert.ok(s.hits.every((v) => /Dinosaur/.test(v.title))); assert.deepEqual(new Set(s.hits.map((v) => v.by)), new Set(['Alpha', 'Beta']), 'a big channel does not win by its size');
  assert.deepEqual(R.study([followed('1', 'Alpha', dino(1))], [], NOW).topics, [], 'one channel shows no shared topic'); assert.deepEqual(R.study([], [], NOW), { measured: 0, hits: [], topics: [] });
  const old = R.study([followed('1', 'Alpha', dino(1)), followed('2', 'Beta', dino(1))], [], new Date(+NOW + 200 * DAYS)); assert.equal(old.measured, 0, 'old videos say nothing about now');
  const few = R.study([{ _id: '3', title: 'Tiny', videos: made(4, () => ({})) }], [], NOW); assert.equal(few.measured, 0);
});
test('follow, check, count nothing as yours, remove', async () => {
  const at = (d) => new Date(Date.now() - d * DAYS).toISOString(); const id = (x) => `UC${x.repeat(22)}`; const feed = (from, title) => ({ title, list: Array.from({ length: 10 }, (_, i) => ({ id: vid(from + i), title: `Tale ${i}`, at: at(3 + i), views: 100 + i, likes: 1, short: false })) });
  feeds[id('e')] = feed(300, 'Else'); feeds[id('f')] = feed(400, 'Friend');
  const c = (await call('POST', '/channels', { name: 'Mine' })).body; const add = (url, channel = c._id) => call('POST', '/rivals', { channel, url });
  for (const [url, code] of [['nonsense', 400], [undefined, 400], [{ $gt: '' }, 400], [B, 502], ['@nobody', 400]]) assert.equal((await add(url)).status, code, String(url));
  assert.equal((await add(id('e'), '64b000000000000000000000')).status, 404); assert.notEqual((await call('GET', '/rivals')).status, 200); assert.equal(await M.Rival.countDocuments(), 0, 'nothing is kept after a failure');
  const views = await M.YtVideo.countDocuments(); const e = (await add(id('e'))).body; assert.equal((await add(id('e'))).status, 409); assert.equal((await add(id('f'))).status, 201); assert.equal(await M.YtVideo.countDocuments(), views);
  await M.Channel.updateOne({ name: 'Tales' }, { $set: { 'youtube.id': id('g') } }); assert.match((await add(id('g'))).body.error, /your own channel Tales/);
  let d = (await call('GET', `/rivals?channel=${c._id}`)).body; assert.deepEqual(d.rivals.map((r) => [r.title, r.videos, r.measured]), [['Else', 10, 10], ['Friend', 10, 10]]); assert.equal(d.measured, 20);
  feeds[id('e')].list = feeds[id('e')].list.filter((_, i) => i !== 4); await new Promise((ok) => setTimeout(ok, 5)); assert.deepEqual((await call('POST', '/rivals/check', { channel: c._id })).body, { checked: 2, failed: 0 });
  d = (await call('GET', `/rivals?channel=${c._id}`)).body; assert.equal(d.rivals[0].videos, 9, 'a deleted video does not count');
  feedDown = true; assert.equal((await call('POST', '/rivals/check', { channel: c._id })).status, 502); feedDown = false; d = (await call('GET', `/rivals?channel=${c._id}`)).body; assert.ok(d.rivals[0].error); assert.equal(d.rivals[0].videos, 9, 'old numbers stay');
  await Y.syncAll(); assert.equal((await call('GET', `/rivals?channel=${c._id}`)).body.rivals[0].error, '', 'the regular check includes them');
  assert.equal((await call('DELETE', `/rivals/${e._id}`)).status, 200); assert.equal(await M.RivalVideo.countDocuments({ rival: e._id }), 0); assert.equal((await call('DELETE', `/rivals/${e._id}`)).status, 404);
  for (let i = 0; i < 7; i++) await M.Rival.create({ channel: c._id, youtube: { id: `x${i}` } }); assert.match((await add(id('e'))).body.error, /follow 8/);
  assert.equal((await call('DELETE', `/channels/${c._id}`)).status, 200); assert.equal(await M.Rival.countDocuments(), 0); assert.equal(await M.RivalVideo.countDocuments(), 0);
});
