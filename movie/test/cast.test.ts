/** The studio's characters in films: one record decides name, looks, manner and voice, and a 3D model knows whose it is. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import express from 'express';
import type { Brief } from '../src/brief.ts';
import type { Autonomy, Mode } from '../src/media.ts';
import { fakeAgents, testDb, tinyGlb, until } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>; let D: typeof import('../src/db.ts'); let O: typeof import('../src/orchestrator.ts'); let B: typeof import('../src/brief.ts'); let C: typeof import('../src/cast.ts'); let Q: typeof import('../src/queue.ts'); let A: typeof import('../src/agents/index.ts'); let L: typeof import('../src/library.ts'); let S: typeof import('../src/storage.ts'); let Studio: any;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const asked = () => fs.readFileSync(path.join(db.tmp, 'asked.txt'), 'utf8').split('\n====\n').filter(Boolean); const says = (...x: unknown[]) => fs.writeFileSync(path.join(db.tmp, 'says.json'), JSON.stringify(x));
before(async () => {
  db = await testDb('cast'); const bin = path.join(db.tmp, 'claude'); process.env.CLAUDE_BIN = bin;
  fs.writeFileSync(bin, `#!${process.execPath}
const fs = require('fs'); if (process.argv[2] === 'auth') { console.log('{"loggedIn":true}'); process.exit(0); } let s = '';
process.stdin.on('data', (d) => { s += d; }).on('end', () => { fs.appendFileSync(${JSON.stringify(path.join(db.tmp, 'asked.txt'))}, s + '\\n====\\n'); const f = ${JSON.stringify(path.join(db.tmp, 'says.json'))}; const list = JSON.parse(fs.readFileSync(f)); const x = list.shift(); fs.writeFileSync(f, JSON.stringify(list)); process.stdout.write(JSON.stringify(x ? { is_error: false, structured_output: x } : { is_error: true, result: 'nothing prepared' })); });
`, { mode: 0o755 });
  [D, O, B, C, Q, A, L, S] = await Promise.all([import('../src/db.ts'), import('../src/orchestrator.ts'), import('../src/brief.ts'), import('../src/cast.ts'), import('../src/queue.ts'), import('../src/agents/index.ts'), import('../src/library.ts'), import('../src/storage.ts')]);
  Studio = (await import('../../server/src/core/models.js')).Character;
});
after(() => db.stop());

/** The real brief, plan, script and design. Everything that needs Blender or a model is replaced. */
async function film(title: string, o: { prompt?: string; mode?: Mode | null; autonomy?: Autonomy; characters?: string[]; library?: string[]; previous?: any } = {}) {
  const fake = fakeAgents(async () => ({ value: 1 })); const agents = { ...fake, 'media-router': A.AGENTS['media-router'], 'script-writer': A.AGENTS['script-writer'], director: { ...A.AGENTS.director, actions: { ...A.AGENTS.director.actions, 'assign-production': fake.director.actions.do } } };
  const orch = new O.Orchestrator({ queue: new Q.LocalQueue(), agents });
  const p = await orch.create({ title, prompt: o.prompt ?? 'They walk through a forest', language: 'English', durationSec: 12, mode: o.mode ?? null, autonomy: o.autonomy ?? 'manual', auto: false, library: o.library ?? [], characters: o.characters ?? [], limits: { usd: 0, credits: 0, calls: 60, minutes: 240, repairs: 2 }, previous: o.previous, versionOf: o.previous, version: o.previous ? 2 : 1 });
  await orch.start(); await orch.begin(p._id); const own = { project: p._id };
  const asks = async (gate: string, not?: unknown) => until(`${title}: ${gate}`, async () => { const t = await D.Task.findOne({ ...own, status: 'failed' }).lean(); if (t) throw new Error(`${t.title}: ${t.error}`); const a = await D.Approval.findOne({ ...own, gate: gate as any, status: 'pending' }).lean(); return a && String(a._id) !== String(not) && a; });
  const brief = async (a: { artifacts: string[] }): Promise<Brief> => (await D.ARTIFACTS.brief.findById(a.artifacts[0]).lean())!.data; const script = async () => (await O.latest(p._id, 'script', 'script'))!.data;
  return { orch, id: p._id, p, asks, brief, script };
}
const person = (x: object) => Studio.create({ voice: 'Mohan · Hindi', ...x }).then((c: any) => c.toObject());
const mia = () => person({ name: 'मिया', aka: 'Mia', look: 'Small and quick', dna: { species: 'fox', height: 1.4, clothes: 'Green coat', manner: 'Asks many questions', colors: { body: '#aa3300' } } });
const model = (key: string, c: any, more: object = {}) => D.LibraryItem.create({ kind: 'character', key, name: key, version: 1, dir: `x/${key}`, model: 'model.glb', design: { name: key, species: 'fox', description: 'Known' }, meta: {}, label: 'Kit', procedural: true, source: { title: 'Old' }, character: c?._id ?? null, print: c ? C.printOf(c) : '', ...more } as any).then((x) => x.toObject() as any);
const clean = async () => { await Studio.deleteMany({}); await D.LibraryItem.deleteMany({}); };
/** Run one step of a real agent by itself. */
const ctxOf = (project: any, deps: Record<string, any>, more: object = {}) => { const saved: any[] = []; const logs: string[] = []; return { saved, logs, ctx: { project, task: { history: [], taskId: 't' }, feedback: '', signal: new AbortController().signal, tmp: db.tmp, dep: (k: string) => deps[k], progress() {}, log: (m: string) => logs.push(m), cost: async () => {}, save: async (x: any) => { saved.push(x); return { _id: 'a1', file: `${x.name}.${x.ext}`, name: x.name, version: 1, kind: x.kind }; }, ...more } as any }; };

test('a chosen character brings its name, looks, manner and voice into the brief and the script', async () => {
  const c = await mia(); const other = await person({ name: 'Tom', look: 'Tall' });
  const f = await film('Chosen', { mode: 'animation-3d', characters: [String(c._id)] }); const a = await f.asks('creative-brief'); const b = await f.brief(a);
  assert.deepEqual(b.characters, [{ id: 'mia', name: 'मिया', species: 'fox', look: 'Small and quick. Clothes: Green coat. Colours: body #aa3300', voice: 'Mohan', manner: 'Asks many questions', record: String(c._id) }]); assert.ok(!JSON.stringify(b).includes(String(other._id)));
  // What is typed over a record does not count. After the link is removed it does.
  await f.orch.approveBrief(f.id, a._id, { ...b, characters: [{ ...b.characters[0], name: 'Changed', look: 'Purple', voice: 'Asha' }, { id: 'guest', name: 'Guest', species: 'bear', look: 'Purple', voice: 'Asha', record: null }] });
  await f.asks('script'); const s = await f.script(); assert.deepEqual(s.cast.map((x: any) => [x.id, x.name, x.look]), [['mia', 'मिया', b.characters[0].look], ['guest', 'Guest', 'Purple']]);
  const { castVoices } = await import('../src/agents/output.ts'); assert.equal(castVoices(s, await C.castBrief({ _id: f.id })).mia, 'Mohan');
  await Studio.updateOne({ _id: c._id }, { voice: 'Neel · Hindi' }); assert.equal((await C.castBrief({ _id: f.id }))!.characters[0].voice, 'Neel', 'a later change of the record counts');
  await Studio.deleteOne({ _id: c._id }); assert.equal((await C.castBrief({ _id: f.id }))!.characters[0].voice, 'Mohan', 'without the record the brief still knows'); assert.equal(await C.recordOf({ _id: f.id }, 'mia'), null);
  await f.orch.stop(); await clean();
});
test('without a choice a character is used only when the request names it, in either spelling', async () => {
  const c = await mia(); const says = async (title: string, prompt: string) => { const f = await film(title, { prompt, mode: 'animation-3d' }); const b = await f.brief(await f.asks('creative-brief')); await f.orch.stop(); return b.characters.map((x) => x.record ?? null); };
  assert.deepEqual(await says('Named', 'Mia looks for the river'), [String(c._id)]); assert.deepEqual(await says('Named 2', 'मिया नदी ढूँढती है'), [String(c._id)]); assert.deepEqual(await says('Not named', 'A bear in Miami'), [null]); await clean();
});
test('ids stay different, also for names without English letters and for library characters', async () => {
  const [a, b, c] = [await person({ name: 'Mia' }), await person({ name: 'MIA' }), await person({ name: 'राजू' })]; const kept = await model('mia', null);
  const x = B.ruleBrief({ title: 'T', prompt: 'x', language: 'English', durationSec: 20 } as any, null, [kept], [a, b, c]); assert.equal(new Set(x.characters.map((k) => k.id)).size, 4); assert.equal(x.characters[0].id, 'mia');
  const people = await C.recordsOf([a, b, c].map((k) => String(k._id))); assert.deepEqual(B.checkBrief(B.Brief.parse(x), { sec: 20, items: [kept], records: people }), []); const wrong = (list: object[], more = {}) => B.checkBrief({ ...x, reuse: [], characters: list as any }, { sec: 20, items: [], records: people, ...more }).join('; ');
  const one = x.characters.find((k) => k.record === String(a._id))!; assert.match(wrong([one, { ...one, id: 'two' }]), /once/); assert.match(wrong([{ ...one, record: 'f'.repeat(24) }]), /no character with the record/); assert.match(wrong([one], { keep: { mode: null, library: [], characters: [String(c._id)] } }), /chose the character राजू/); await clean();
});
test('the AI gets the characters, must use the chosen ones, and cannot change what the record says', async () => {
  const c = await mia(); const good: Brief = { mode: 'explainer', reason: 'It teaches', audience: 'Children', look: 'Paper', scenes: [{ title: 'One', what: 'Mia shows a cloud' }], characters: [{ id: 'mia', name: 'Mia!', species: null, look: 'Blue coat', voice: 'Asha', record: String(c._id) }], narrator: 'Asha', music: 'calm', reuse: [], checks: [] };
  process.env.MOVIE_LLM = 'claude'; try {
    says({ ...good, characters: [] }, good); const f = await film('AI', { characters: [String(c._id)] }); const b = await f.brief(await f.asks('creative-brief')); const [first, second] = asked().slice(-2);
    assert.match(first, new RegExp(`record ${c._id}: मिया; also Mia[\\s\\S]*Green coat`)); assert.match(second, /chose the character मिया/); assert.deepEqual([b.characters[0].name, b.characters[0].voice, b.characters[0].species], ['मिया', 'Mohan', 'fox']); assert.match(b.characters[0].look, /Green coat/); await f.orch.stop();
  } finally { process.env.MOVIE_LLM = 'off'; } await clean();
});
test('the design keeps to the record, the pictures get its reference pictures, and a note may differ', async () => {
  const uploads = process.env.UPLOADS_DIR!; fs.mkdirSync(uploads, { recursive: true }); fs.writeFileSync(path.join(uploads, 'front.png'), PNG);
  const c = await mia(); await Studio.updateOne({ _id: c._id }, { 'dna.refs': [{ url: '/uploads/front.png' }, { url: '/uploads/gone.png' }] }); const f = await film('Design', { mode: 'animation-3d', characters: [String(c._id)] }); await f.orch.decide(f.id, (await f.asks('creative-brief'))._id, true); await f.asks('script'); const script = await f.script();
  const run = async (more: object = {}) => { const x = ctxOf(f.p, { script: { script } }, more); const out: any = await (A.AGENTS['character-designer'].actions['design-character'] as any).run({ id: 'mia' }, x.ctx); return { ...x, d: out.design }; };
  const { d, saved } = await run(); assert.deepEqual([d.height, d.clothing, d.colors.body, d.species], [1.4, 'Green coat', '#aa3300', 'fox']); assert.match(d.colors.belly, /^#/, 'what the record leaves open is filled in'); assert.match(d.prompt, /Green coat/); assert.doesNotMatch(d.prompt, /small scarf/); assert.equal(saved[0].meta.record, String(c._id)); assert.equal(saved[0].meta.print, C.printOf(await Studio.findById(c._id).lean()));
  const note = await run({ feedback: 'A red coat' }); assert.equal(note.saved[0].meta, undefined, 'a design that left the record is not its model'); assert.match(note.logs.join(), /edit the record under Characters/);
  assert.deepEqual(await C.picturesOf(await C.recordOf({ _id: f.id }, 'mia')), [path.join(uploads, 'front.png')], 'a lost picture is left out');
  const { IMAGE_PROVIDERS } = await import('../src/providers/image.ts'); const card = { ...IMAGE_PROVIDERS.card }; const got: any[] = []; const want = process.env.MOVIE_IMAGE_PROVIDER;
  try { process.env.MOVIE_IMAGE_PROVIDER = 'card'; for (const references of [true, false]) { Object.assign(IMAGE_PROVIDERS.card, { capabilities: { ...card.capabilities, references }, generate: async (r: any) => { got.push(r); return [{ view: 'front', variation: 1, png: PNG, meta: {} }]; } }); const x = ctxOf(f.p, { 'design.mia': { design: d } }); await (A.AGENTS['image-generation'].actions['character-references'] as any).run({ id: 'mia' }, x.ctx); assert.equal(/cannot look at pictures/.test(x.logs.join()), !references); } } finally { Object.assign(IMAGE_PROVIDERS.card, card); if (want === undefined) delete process.env.MOVIE_IMAGE_PROVIDER; else process.env.MOVIE_IMAGE_PROVIDER = want; }
  assert.deepEqual(got[0].references, [path.join(uploads, 'front.png')]); assert.match(got[0].prompt, /Green coat/);
  assert.match(await C.looksIn({ _id: f.id }, 'Mia under a tree'), /Green coat/); assert.equal(await C.looksIn({ _id: f.id }, 'An empty street in Miami'), ''); await f.orch.stop(); await clean();
});
test('a character uses its 3D model while the looks are the same', async () => {
  const c = await mia(); const old = await model('mia-old', c, { print: 'other' }); const now = await model('mia-3d', c); const start = async (title: string, more: object = {}) => { const f = await film(title, { mode: 'animation-3d', characters: [String(c._id)], ...more }); const b = await f.brief(await f.asks('creative-brief')); await f.orch.stop(); return [b.characters.map((x) => x.id), b.reuse]; };
  assert.deepEqual(await start('Model'), [['mia-3d'], [String(now._id)]]); assert.deepEqual(await start('Model chosen', { library: [String(old._id)] }), [['mia-old'], [String(old._id)]], 'your choice wins'); assert.deepEqual(await start('Flat', { mode: 'explainer' }), [['mia'], []]);
  await Studio.updateOne({ _id: c._id }, { 'dna.clothes': 'Red coat' }); assert.deepEqual(await start('Changed looks'), [['mia'], []]);
  // A model that was chosen brings its character along.
  const f = await film('Only the model', { mode: 'animation-3d', library: [String(now._id)] }); const b = await f.brief(await f.asks('creative-brief')); assert.deepEqual([b.characters[0].id, b.characters[0].record], ['mia-3d', String(c._id)]); await f.orch.stop();
  // The character was removed. The model stays usable.
  await Studio.deleteOne({ _id: c._id }); const g = await film('No record', { mode: 'animation-3d', library: [String(now._id)] }); assert.equal((await g.brief(await g.asks('creative-brief'))).characters[0].record, null); await g.orch.stop(); await clean();
});
test('a new version keeps the characters, and a removed one does not stop it', async () => {
  const c = await mia(); const f = await film('First', { mode: 'animation-3d', characters: [String(c._id)] }); await f.orch.decide(f.id, (await f.asks('creative-brief'))._id, true); await f.asks('script'); await f.orch.stop();
  const v = await f.orch.newVersion(f.id); assert.deepEqual((await D.Project.findById(v._id).lean())!.characters, [String(c._id)]);
  await Studio.deleteOne({ _id: c._id }); const g = await film('Second', { mode: 'animation-3d', characters: [String(c._id)], previous: f.id }); const b = await g.brief(await g.asks('creative-brief')); assert.deepEqual([b.characters[0].name, b.characters[0].record], ['मिया', null], 'the words of the earlier brief stay'); await g.orch.stop(); await clean();
});
test('models are linked, unlinked and turned into a new character, without changing a record', async () => {
  const f = await film('Keep', { mode: 'animation-3d', prompt: 'A fox' }); await f.asks('creative-brief'); await f.orch.stop(); const by = { taskId: 't', authorized: false }; const more = { provider: 'comfyui', label: 'Made', procedural: false }; const design = { name: 'Rusty', species: 'fox', description: 'Red fox', clothing: 'Blue scarf', height: 1.1, colors: { body: '#aa3300', belly: 'x' } };
  await S.saveArtifact(f.p as any, by, { kind: 'character', name: 'rusty', folder: 'characters', ext: 'json', data: design, ...more }); await S.saveArtifact(f.p as any, by, { kind: 'animation', name: 'rusty', folder: 'animations', ext: 'glb', bytes: tinyGlb({ clip: true }), ...more });
  const plain = await L.keepInLibrary(f.id, 'rusty'); assert.equal(plain.character, null);
  const both = await Promise.allSettled([L.linkCharacter(String(plain._id), 'new'), L.linkCharacter(String(plain._id), 'new')]); assert.equal(both.filter((x) => x.status === 'fulfilled').length, 1); assert.equal(await Studio.countDocuments(), 1, 'two clicks make one character');
  const c = await Studio.findOne().lean(); assert.deepEqual([c.name, c.look, c.dna.species, c.dna.clothes, c.dna.height, c.dna.colors.body, c.dna.colors.belly, c.voice], ['Rusty', 'Red fox', 'fox', 'Blue scarf', 1.1, '#aa3300', undefined, 'Asha · Hindi']);
  const it = (await D.LibraryItem.findById(plain._id).lean())!; assert.deepEqual([String(it.character), it.print], [String(c._id), C.printOf(c)]);
  // A design that followed a record is linked by itself.
  await S.saveArtifact(f.p as any, by, { kind: 'character', name: 'rusty', folder: 'characters', ext: 'json', data: design, ...more, meta: { record: String(c._id), print: 'p' } }); const again = await L.keepInLibrary(f.id, 'rusty'); assert.deepEqual([String(again.character), again.print], [String(c._id), 'p']);
  await L.linkCharacter(String(again._id), null); assert.equal((await D.LibraryItem.findById(again._id).lean())!.character, null); await L.linkCharacter(String(again._id), String(c._id)); assert.deepEqual(await Studio.findById(c._id).lean(), c, 'the record is as it was');
  await assert.rejects(L.linkCharacter(String(again._id), 'f'.repeat(24)), /no longer exists/); const place = await model('wood', null, { kind: 'environment' }); await assert.rejects(L.linkCharacter(String(place._id), 'new'), /Only characters/); await clean();
});
test('the routes check the characters of a film and show whose a model is', async () => {
  const { movieRoutes } = await import('../src/routes.ts') as any; assert.equal(typeof movieRoutes, 'function'); const orch = new O.Orchestrator({ queue: new Q.LocalQueue(), agents: fakeAgents(async () => ({ value: 1 })) }); const app = express(); app.use(express.json()); app.use('/m', movieRoutes(orch)); app.use((e: any, _q: any, s: any, _n: any) => s.status(e.status ?? 500).json({ error: e.message })); const srv = app.listen(0, '127.0.0.1'); await new Promise((ok) => srv.once('listening', ok));
  const api = async (url: string, method = 'GET', body?: unknown) => { const r = await fetch(`http://127.0.0.1:${(srv.address() as any).port}/m${url}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json() as any }; };
  try {
    const c = await mia(); const x = await model('mia', c, { design: { species: 'bear' } }); for (const characters of ['x', ['x'], ['f'.repeat(24)], [{ $gt: '' }], Array(7).fill(0).map((_, i) => `${i}`.repeat(24))]) assert.equal((await api('/', 'POST', { prompt: 'x', characters })).status, 400, JSON.stringify(characters));
    const odd = await api('/', 'POST', { prompt: 'x', characters: [String(c._id)], library: [String(x._id)] }); assert.equal(odd.status, 400); assert.match(odd.body.error, /no longer made/);
    const made = await api('/', 'POST', { prompt: 'x', characters: [String(c._id), String(c._id)] }); assert.equal(made.status, 201); assert.deepEqual((await api('/')).body.projects.find((p: any) => p._id === made.body._id).characters, [String(c._id)]);
    const [it] = (await api('/library')).body.items; assert.deepEqual(it.character, { _id: String(c._id), name: 'मिया', same: true }); assert.equal((await api(`/library/${x._id}/character`, 'PUT', {})).status, 400); assert.equal((await api(`/library/${x._id}/character`, 'PUT', { character: null })).status, 200); assert.equal((await api('/library')).body.items[0].character, null);
  } finally { srv.closeAllConnections(); srv.close(); await clean(); }
});
