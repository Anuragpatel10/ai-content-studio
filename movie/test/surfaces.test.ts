import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { fakeAgents, server, testDb } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>; let S: typeof import('../src/surfaces.ts'); let D: typeof import('../src/db.ts'); let o: any; let base = ''; let close: () => Promise<void>;
let site: Awaited<ReturnType<typeof server>>; let mode = ''; const DOWN = 'http://127.0.0.1:9';
const bytes = (url: string) => Buffer.from(`picture ${url}`); const lib = () => path.join(process.env.MOVIE_LIBRARY_DIR!, 'surfaces');
before(async () => {
  db = await testDb('surfaces'); S = await import('../src/surfaces.ts'); D = await import('../src/db.ts');
  site = await server((q, _b, s) => {
    const [, what, id] = q.url!.split('/'); const json = (x: unknown) => { s.setHeader('Content-Type', 'application/json'); s.end(JSON.stringify(x)); };
    if (what === 'info') return json({ name: `The ${id}`, authors: { 'Some One': 'All' } });
    if (what === 'files') { const f = (map: string) => { const u = `/dl/${id}/${map}.jpg`; const b = bytes(u); return { '1k': { jpg: { url: (mode === 'elsewhere' ? 'https://evil.example' : site.url) + u, size: b.length, md5: createHash('md5').update(b).digest('hex') } } }; }; return json({ Diffuse: f('Diffuse'), nor_gl: f('nor_gl') }); }
    const b = bytes(q.url!); if (mode === 'damaged') b[0] ^= 1; if (mode === 'drops') { mode = ''; return void q.socket.destroy(); } s.end(b);
  });
  const { Orchestrator, movieRoutes, config } = await import('../src/index.ts'); const { LocalQueue } = await import('../src/queue.ts'); const { createApp } = await import('../../server/src/app.js');
  o = new Orchestrator({ queue: new LocalQueue(), agents: fakeAgents(async () => ({ value: 1 })) }); fs.mkdirSync(config.projects, { recursive: true });
  const srv = createApp({ movies: { routes: movieRoutes(o), files: config.projects } } as any).listen(0, '127.0.0.1'); await new Promise((ok) => srv.once('listening', ok));
  base = `http://127.0.0.1:${(srv.address() as any).port}/api`; close = async () => { srv.closeAllConnections(); srv.close(); };
});
after(async () => { await close(); site.close(); await db.stop(); });
const call = async (p: string, method = 'GET', body?: unknown) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) as any }; };
const film = async () => (await call('/movies', 'POST', { prompt: 'A bear' })).body._id as string;
const wants = async (id: string) => (await D.Project.findById(id).lean())!.surfaces;

test('a damaged picture or one from an unknown address is not kept', async () => {
  process.env.POLYHAVEN_URL = site.url;
  for (const [m, why] of [['damaged', /arrived damaged/], ['elsewhere', /unknown address.*evil\.example/]] as const) { mode = m; await assert.rejects(S.loadSurfaces(), why); await new Promise((ok) => setTimeout(ok, 300)); } // the others are still on their way
  mode = ''; assert.deepEqual(fs.existsSync(lib()) ? fs.readdirSync(lib()) : [], []);
});
test('without internet the whole film stays smooth, also when the internet comes back', async () => {
  process.env.POLYHAVEN_URL = DOWN; const id = await film(); assert.equal(await wants(id), true); const dir = path.join(db.tmp, 'a'); const said: string[] = [];
  const got = await Promise.all([1, 2, 3].map(() => S.filmSurfaces(id, dir, (m) => said.push(m)))); assert.deepEqual(got, [null, null, null]); assert.equal(said.length, 1); assert.match(said[0], /smooth surfaces.*Poly Haven did not answer/);
  process.env.POLYHAVEN_URL = site.url; assert.equal(await S.filmSurfaces(id, dir, () => {}), null);
  process.env.POLYHAVEN_URL = DOWN; const no = await call('/movies/surfaces', 'POST'); assert.equal(no.status, 502); assert.match(no.body.error, /Poly Haven did not answer/);
});
test('they are loaded once, and each film has its own copy', async () => {
  process.env.POLYHAVEN_URL = site.url; site.seen.length = 0; mode = 'drops'; // one dropped connection is no reason to give up
  const [a, b] = [await film(), await film()]; const at = (n: string) => path.join(db.tmp, n);
  const [x, y] = await Promise.all([S.filmSurfaces(a, at('b'), assert.fail), S.filmSurfaces(b, at('c'), assert.fail)]); assert.deepEqual(x, y); assert.deepEqual(Object.keys(x!), ['ground', 'bark', 'rock', 'wood', 'wall']);
  for (const n of ['b', 'c']) for (const s of Object.values(x!)) for (const f of [s.color, s.normal]) assert.ok(fs.existsSync(path.join(at(n), f)));
  assert.ok(site.seen.every((q) => q.headers['user-agent'] === 'content-studio/1.0')); assert.equal(fs.readdirSync(lib()).length, 5, 'no half folders');
  const about = JSON.parse(fs.readFileSync(path.join(at('b'), 'surfaces', 'leafy_grass', 'about.json'), 'utf8')); assert.deepEqual([about.licence, about.url, about.authors], ['CC0', 'https://polyhaven.com/a/leafy_grass', ['Some One']]);
  // From now on without internet. A half copy is made whole again.
  process.env.POLYHAVEN_URL = DOWN; fs.rmSync(path.join(at('b'), x!.bark.normal)); assert.deepEqual(await S.filmSurfaces(a, at('b'), assert.fail), x); assert.ok(fs.existsSync(path.join(at('b'), x!.bark.normal)));
});
test('the switch counts for new films and new versions, and films from before stay smooth', async () => {
  const { body } = await call('/movies/surfaces'); assert.equal(body.on, true); assert.equal(body.surfaces.length, 5); assert.equal(body.surfaces[0].about.name, 'The leafy_grass');
  assert.equal((await fetch(base.replace('/api', '') + body.surfaces[0].picture)).status, 200); for (const p of ['nothing.jpg', '..%2f..%2fx.jpg', 'constructor.jpg']) assert.equal((await fetch(`${base}/movies/surfaces/${p}`)).status, 404);
  const old = await film(); assert.equal((await call('/settings', 'PATCH', { films: { surfaces: false } })).status, 200); assert.equal((await call('/movies/surfaces')).body.on, false);
  const v2 = (await call(`/movies/${old}/version`, 'POST', { start: false })).body._id; assert.deepEqual([await wants(old), await wants(v2), await wants(await film())], [true, false, false]);
  await D.Project.updateOne({ _id: old }, { $unset: { surfaces: 1 } }); assert.equal(await S.filmSurfaces(old, path.join(db.tmp, 'd'), assert.fail), null);
});
