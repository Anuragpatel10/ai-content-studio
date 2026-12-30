/** The consistency check of films made of pictures and clips: opt-in, scored, and wrong pictures are sent back to be made again. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { testDb } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>; let likeness: typeof import('../src/agents/output.ts').likeness; let M: any; let O: typeof import('../src/agents/output.ts');
const at = (n: string) => path.join(db.tmp, n); const says = (x: unknown) => fs.writeFileSync(at('says.json'), JSON.stringify(x)); const asked = () => (fs.existsSync(at('asked.txt')) ? fs.readFileSync(at('asked.txt'), 'utf8').split('\n====\n').filter(Boolean).map((x) => JSON.parse(x).message.content) : []);
const BRIEF = { look: 'Paper cut', characters: [{ id: 'mia', name: 'Mia', look: 'A fox with a red scarf', record: null }, { id: 'bo', name: 'Bo', look: 'A blue bird', record: null }] };
const turn = async (on: boolean) => { const s = await M.settings(); s.set('ai.compare', on); await s.save(); };
before(async () => {
  db = await testDb('looks'); process.env.CLAUDE_BIN = at('claude'); process.env.MOVIE_LLM = 'claude';
  fs.writeFileSync(at('claude'), `#!${process.execPath}
const fs = require('fs'); if (process.argv[2] === 'auth') { console.log('{"loggedIn":true}'); process.exit(0); } let s = '';
process.stdin.on('data', (d) => { s += d; }).on('end', () => { fs.appendFileSync(${JSON.stringify(at('asked.txt'))}, s + '\\n====\\n'); const x = JSON.parse(fs.readFileSync(${JSON.stringify(at('says.json'))})); console.log(JSON.stringify(x === 'fail' ? { type: 'result', is_error: true, result: 'Broken' } : { type: 'result', is_error: false, structured_output: { looks: x } })); });
`, { mode: 0o755 });
  [O, M] = await Promise.all([import('../src/agents/output.ts'), import('../../server/src/core/models.js')]); likeness = O.likeness;
});
after(() => db.stop());
const all = { seen: 'yes', figure: 'same', face: 'same', clothes: 'same', colours: 'same', note: '' };
const script: any = { title: 'Fox', scenes: ['Mia in a wood', 'Mia and Bo', 'Mia runs', 'An empty street in Miami'].map((visual, i) => ({ id: `s${i + 1}`, slide: { visual } })) };
async function check(art: any[], characters: any = BRIEF.characters) {
  const { ARTIFACTS, Project } = await import('../src/db.ts'); const { inside } = await import('../src/storage.ts'); const { rasterize } = await import('../src/raster.ts');
  const slug = `looks-${Math.random().toString(36).slice(2)}`; const project: any = await Project.create({ title: 'Fox', prompt: 'x', slug, mode: 'animation-2d' } as any);
  await ARTIFACTS.brief.create({ project: project._id, kind: 'brief', name: 'brief', version: 1, approved: true, provider: 'you', label: 'x', data: { ...BRIEF, characters } } as any);
  const [png] = await rasterize(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#c63"/></svg>'], 320);
  for (const a of art) for (const f of a.media.frames ? ['f000002.png', 'f000008.png'].map((x) => `${a.media.frames.dir}/${x}`) : [a.media.file]) { const to = inside(project, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, png); }
  const checks: any[] = []; let calls = 0; const n = asked().length; await likeness({ project, signal: new AbortController().signal, progress() {}, log() {}, cost: async (c: any) => { calls += c.calls ?? 0; } } as any, checks, script, art);
  return { c: checks[0], n: checks.length, calls, asked: asked().slice(n) };
}
const picture = (id: string, more: object = {}) => ({ provider: 'claude', media: { file: `images/${id}.png`, frames: null }, ref: { name: `${id}-wide`, procedural: false }, ...more });
const clip = (id: string, provider: string) => ({ provider, fallback: false, media: { file: null, frames: { dir: `clips/${id}-frames`, count: 10 } }, ref: { name: id, procedural: false } });

test('no picture leaves the computer until the user turns it on', async () => {
  await turn(false); says([]); const r = await check([picture('s1'), picture('s2')]); assert.equal(r.asked.length, 0); assert.equal(r.calls, 0); assert.equal(r.c.ok, true); assert.match(r.c.detail, /not compared.*System > AI/); await turn(true);
  assert.equal((await check([picture('s4')])).n, 0, 'nobody is named in that picture'); assert.equal((await check([picture('s1', { ref: { name: 's1-wide', procedural: true } })])).n, 0, 'placeholder cards are not compared'); assert.equal((await check([picture('s1')], [])).n, 0);
});
test('a picture in which a character looks wrong is sent back, a paid clip is not', async () => {
  says([{ character: 1, scene: 1, ...all }, { character: 1, scene: 2, ...all, clothes: 'different', note: 'The scarf is green' }, { character: 2, scene: 2, ...all }, { character: 1, scene: 3, ...all, figure: 'different', note: 'It is a dog.' }]);
  let r = await check([picture('s1'), picture('s2'), clip('s3', 'runway')]); assert.deepEqual([r.c.name, r.c.ok, r.c.severity, r.calls], ['Character consistency', false, 'warning', 1]); assert.match(r.c.detail, /Mia 80 of 100, Bo 100 of 100, compared by Claude\. Scene 3, Mia: It is a dog\. Scene 2, Mia: The scarf is green/);
  assert.deepEqual(r.c.fix, [{ key: 'art.s2', note: 'Mia looked wrong: The scarf is green. Mia must look exactly like this: A fox with a red scarf' }]);
  assert.deepEqual(r.asked[0].filter((x: any) => x.type === 'image').length, 4, 'two pictures of the clip'); assert.match(JSON.stringify(r.asked[0]), /Scene 3, picture 2 of 2/); assert.match(r.asked[0][0].text, /Paper cut/);
  r = await check([picture('s1'), picture('s2'), clip('s3', 'comfyui')]); assert.deepEqual(r.c.fix.map((x: any) => x.key), ['art.s3', 'art.s2'], 'the worst first'); r = await check([picture('s1'), clip('s3', 'gemini')]); assert.equal(r.c.ok, false); assert.equal(r.c.fix, undefined);
});
test('good, missing and unanswered', async () => {
  says([{ character: 1, scene: 1, ...all }, { character: 1, scene: 2, ...all }, { character: 2, scene: 2, ...all, seen: 'no' }]); let r = await check([picture('s1'), picture('s2')]); assert.equal(r.c.ok, true); assert.equal(r.c.fix, undefined); assert.match(r.c.detail, /Bo could not be judged.*Bo was not found in scene 2/);
  says('fail'); r = await check([picture('s1'), picture('s2')]); assert.equal(r.c.ok, true, 'a comparison that does not work never stops a film'); assert.match(r.c.detail, /could not be compared: Broken/);
  process.env.MOVIE_LLM = 'off';
});
