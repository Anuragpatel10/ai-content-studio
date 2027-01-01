/** The creative brief: proposed from one request, approved or changed once, and followed by everything after it. */
import { AnimeScript, checkAnime, ruleAnime } from '../src/anime.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import type { Brief } from '../src/brief.ts';
import type { Autonomy, Mode } from '../src/media.ts';
import { fakeAgents, testDb, until } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>; let D: typeof import('../src/db.ts'); let O: typeof import('../src/orchestrator.ts'); let B: typeof import('../src/brief.ts'); let S: typeof import('../src/agents/story.ts'); let Q: typeof import('../src/queue.ts'); let A: typeof import('../src/agents/index.ts');
/** A stand-in for the claude command. The brief, then the script, are answered with what the test puts in the files; every question is kept. */
const ai = { on() { process.env.MOVIE_LLM = 'claude'; }, off() { process.env.MOVIE_LLM = 'off'; }, says(what: 'brief' | 'script', x: unknown[]) { fs.writeFileSync(path.join(db.tmp, `${what}.json`), JSON.stringify(x)); }, asked: () => fs.readFileSync(path.join(db.tmp, 'asked.txt'), 'utf8').split('\n====\n').filter(Boolean) };
before(async () => {
  db = await testDb('brief'); const bin = path.join(db.tmp, 'claude'); process.env.CLAUDE_BIN = bin;
  fs.writeFileSync(bin, `#!${process.execPath}
const fs = require('fs'); const args = process.argv.slice(2); if (args[0] === 'auth') { console.log('{"loggedIn":true}'); process.exit(0); }
const what = args[args.indexOf('--json-schema') + 1].includes('"narrator"') && args[args.indexOf('--json-schema') + 1].includes('"reuse"') ? 'brief' : 'script'; let s = '';
process.stdin.on('data', (d) => { s += d; }).on('end', () => { if (s.startsWith('Check this script')) return console.log('{"is_error":false,"structured_output":{"breaks":[]}}'); fs.appendFileSync(${JSON.stringify(path.join(db.tmp, 'asked.txt'))}, what + ': ' + s + '\\n====\\n'); const f = ${JSON.stringify(db.tmp)} + '/' + what + '.json'; const list = JSON.parse(fs.readFileSync(f)); const x = list.shift(); fs.writeFileSync(f, JSON.stringify(list)); process.stdout.write(JSON.stringify(x ? { is_error: false, structured_output: x } : { is_error: true, result: 'nothing prepared' })); });
`, { mode: 0o755 });
  [D, O, B, S, Q, A] = await Promise.all([import('../src/db.ts'), import('../src/orchestrator.ts'), import('../src/brief.ts'), import('../src/agents/story.ts'), import('../src/queue.ts'), import('../src/agents/index.ts')]);
});
after(() => db.stop());

const RAIN = 'Explain how rain is made for children';
/** The real brief, plan and script. What comes after the script is not made: a film in Autonomous mode ends there. */
async function film(title: string, o: { prompt?: string; mode?: Mode | null; autonomy?: Autonomy; sec?: number | null; library?: string[]; previous?: any; version?: number; lessons?: Brief['lessons'] } = {}) {
  const agents = { ...fakeAgents(async () => ({ value: 1 })), 'media-router': A.AGENTS['media-router'], 'script-writer': A.AGENTS['script-writer'], director: { ...A.AGENTS.director, actions: { ...A.AGENTS.director.actions, 'assign-production': fakeAgents(async () => ({ value: 1 })).director.actions.do } } };
  const orch = new O.Orchestrator({ queue: new Q.LocalQueue(), agents });
  const p = await orch.create({ title, prompt: o.prompt ?? RAIN, language: 'English', durationSec: o.sec === null ? null : o.sec ?? 20, mode: o.mode ?? null, autonomy: o.autonomy ?? 'manual', auto: o.autonomy === 'autonomous', library: o.library ?? [], lessons: o.lessons, limits: { usd: 0, credits: 0, calls: 60, minutes: 240, repairs: 2 }, previous: o.previous, versionOf: o.previous, version: o.version });
  await orch.start(); await orch.begin(p._id); const own = { project: p._id };
  const project = () => D.Project.findById(p._id).lean().then((x) => x!); const task = (key: string) => D.Task.findOne({ ...own, key, superseded: false }).lean().then((x) => x!);
  const asks = async (gate: string, not?: unknown) => until(`${title}: ${gate}`, async () => { const t = await D.Task.findOne({ ...own, status: 'failed' }).lean(); if (t) throw new Error(`${t.title}: ${t.error}`); const a = await D.Approval.findOne({ ...own, gate: gate as any, status: 'pending' }).lean(); return a && String(a._id) !== String(not) && a; });
  const brief = async (a: { artifacts: string[] }) => (await D.ARTIFACTS.brief.findById(a.artifacts[0]).lean())!; const script = async () => (await O.latest(p._id, 'script', 'script'))!.data;
  return { orch, id: p._id, project, task, asks, brief, script };
}
const item = (key: string, kind: 'character' | 'environment', design: object) => D.LibraryItem.create({ kind, key, name: key, version: 1, dir: `x/${key}`, model: 'model.glb', design: { name: key, description: `A known ${key}`, ...design }, meta: {}, label: 'Kit', procedural: true, source: { title: 'Old' } } as any).then((x) => x.toObject() as any);

test('the rules make a brief that fits, for every kind of film and length', () => {
  for (const mode of [null, 'animation-3d', 'explainer', 'advert', 'animation-2d', 'anime-3d', 'realistic'] as const) for (const sec of [4, 5, 20, 60, 600]) for (const prompt of ['x', RAIN, 'एक खरगोश तारा ढूँढता है। वह खुश होता है।', 'word '.repeat(1500)]) {
    const b = B.ruleBrief({ title: 'T', prompt, language: 'Hindi', durationSec: sec } as any, mode, []); assert.deepEqual(B.checkBrief(B.Brief.parse(b), { sec, items: [], keep: { mode, library: [] } }), [], `${mode} ${sec}`);
    const s = b.mode === 'animation-3d' ? S.ruleScript('T', prompt, 'Hindi', sec, b.scenes.length, b) : b.mode === 'anime-3d' ? ruleAnime('T', 'Hindi', sec, b, prompt) : S.ruleMotion('T', prompt, 'Hindi', sec, b.mode, b);
    assert.deepEqual('logline' in s && 'places' in s ? S.checkScript(s) : 'cast' in s ? checkAnime(AnimeScript.parse(s)) : S.checkMotion(s), [], `${mode} ${sec}`); assert.deepEqual(B.leftBrief(s, b), []); S.fitScenes(s as any, sec);
  }
});
test('without a chosen length the brief decides it from the words, and it can be changed before the script', async () => {
  const free = (prompt: string, mode: Mode) => B.ruleBrief({ title: 'T', prompt, language: 'Hindi', durationSec: 20, autoLength: true }, mode, []);
  assert.equal(free(RAIN, 'explainer').seconds, 20); assert.equal(free('word '.repeat(300), 'anime-3d').seconds, 200); assert.equal(free('word '.repeat(300), 'explainer').seconds, 60); assert.equal(free('word '.repeat(1500), 'anime-3d').seconds, 600);
  const long = free('word '.repeat(300), 'anime-3d'); assert.deepEqual(B.checkBrief(B.Brief.parse(long), { sec: null, items: [] }), []); assert.match(B.checkBrief({ ...long, seconds: null }, { sec: null, items: [] }).join(), /how long/); assert.match(B.checkBrief({ ...long, seconds: 4 }, { sec: null, items: [] }).join(), /do not fit in 4 seconds/);
  assert.ok(!('seconds' in B.withLength(long, { durationSec: 20 })), 'a chosen length is not in the brief');
  const ask = (autoLength: boolean) => B.briefPrompt({ title: 'T', prompt: 'x', language: 'Hindi', durationSec: 20, autoLength } as any, { mode: null, library: [], characters: [], records: new Map(), items: [], feedback: '', old: null, extra: '' }).prompt;
  assert.match(ask(true), /you decide it/); assert.doesNotMatch(ask(true), /20 seconds, chosen/); assert.match(ask(false), /20 seconds, chosen by the creator/);
  const f = await film('Free length', { sec: null }); const a = await f.asks('creative-brief'); const b = (await f.brief(a)).data as Brief; assert.equal(b.seconds, 20); assert.equal((await f.project()).autoLength, true);
  await f.orch.approveBrief(f.id, a._id, { ...b, seconds: 36 }); await f.asks('script'); assert.equal((await f.project()).durationSec, 36);
  const sum = ((await f.script()).scenes as { duration: number }[]).reduce((n, s) => n + s.duration, 0); assert.ok(Math.abs(sum - 36) < 0.5, `${sum} s`);
  const next = await f.orch.newVersion(f.id); assert.equal(next.autoLength, true); await f.orch.stop();
  const g = await film('Chosen length', { sec: 24 }); const c = await g.asks('creative-brief'); assert.ok(!('seconds' in (await g.brief(c)).data)); await g.orch.decide(g.id, c._id, true); await g.asks('script'); assert.equal((await g.project()).durationSec, 24); assert.equal((await g.orch.newVersion(g.id)).autoLength, false); await g.orch.stop();
});
test('a brief that cannot be made is refused with the reason', async () => {
  const b = B.ruleBrief({ title: 'T', prompt: 'A rabbit walks through a forest', language: 'English', durationSec: 20 } as any, 'animation-3d', []); const bear: any = { _id: 'a'.repeat(24), kind: 'character', key: 'bear', name: 'Bear', design: { species: 'bear' } };
  const wrong = (x: Partial<Brief>, more: object = {}) => B.checkBrief({ ...b, ...x }, { sec: 20, items: [bear], ...more }).join('; '); assert.equal(wrong({}), '');
  assert.match(wrong({ scenes: Array(11).fill(b.scenes[0]) }), /at most 10/); assert.match(wrong({ characters: [] }), /at least one character/); assert.match(wrong({ characters: [{ ...b.characters[0], species: null }] }), /needs a kind of figure/); assert.match(wrong({ characters: [b.characters[0], b.characters[0]] }), /id must be different/);
  assert.match(wrong({ reuse: ['b'.repeat(24)] }), /does not exist/); assert.match(wrong({ reuse: [bear._id] }), /id "bear" and the species bear/); assert.match(wrong({ mode: 'explainer', reuse: [bear._id] }), /only be used in a 3D film/); assert.match(wrong({}, { keep: { mode: 'advert', library: [] } }), /chose the mode advert/);
});
test('manual and supervised films wait with the brief, and nothing is decided before you approve; autonomous ones only record it', async () => {
  for (const autonomy of ['manual', 'supervised'] as const) {
    const f = await film(`Waits ${autonomy}`, { autonomy }); const a = await f.asks('creative-brief');
    assert.equal((await f.project()).mode, null); assert.equal((await f.task('plan')).status, 'pending'); const b = (await f.brief(a)).data; assert.equal(b.mode, 'explainer');
    await f.orch.decide(f.id, a._id, true); await f.asks('script'); const p = await f.project(); assert.deepEqual([p.mode, p.modeReason], ['explainer', b.reason]); assert.equal((await f.script()).scenes.length, b.scenes.length); await f.orch.stop();
  }
  const f = await film('Never waits', { autonomy: 'autonomous' }); await until('the end', async () => (await f.project()).status === 'completed');
  const [a] = await D.Approval.find({ project: f.id }).sort({ createdAt: 1 }).lean(); assert.deepEqual([a.gate, a.by, a.status], ['creative-brief', 'automatic', 'approved']); assert.equal((await B.briefOf({ _id: f.id }))!.mode, 'explainer'); await f.orch.stop();
});
test('a changed brief is saved as yours, approved once, and the plan and script follow it', async () => {
  const f = await film('Changed', { mode: 'animation-3d' }); const a = await f.asks('creative-brief'); const b: Brief = (await f.brief(a)).data; const mine: Brief = { ...b, mode: 'animation-3d', reason: 'ignored', narrator: 'Mohan', music: 'none', scenes: [{ title: 'Home', what: 'Mia looks at the river' }, { title: 'Out', what: 'Mia meets Tom in the forest' }], characters: [{ id: 'mia', name: 'Mia', species: 'child', look: 'Red coat', voice: 'Asha' }, { id: 'tom', name: 'Tom', species: 'bear', look: 'Big', voice: 'Neel' }] };
  for (const [bad, why] of [[{ ...mine, scenes: [] }, /not valid/], [{ ...mine, characters: [] }, /at least one character/], [{ ...mine, mode: 'opera' }, /not valid/], [{ ...mine, reuse: [{ $gt: '' }] }, /not valid/], [{ ...mine, reuse: ['zz'] }, /does not exist/], [null, /not valid/]] as const) await assert.rejects(f.orch.approveBrief(f.id, a._id, bad), why);
  assert.equal(await D.ARTIFACTS.brief.countDocuments({ project: f.id }), 1, 'a refused change saves nothing');
  const both = await Promise.allSettled([f.orch.approveBrief(f.id, a._id, mine), f.orch.approveBrief(f.id, a._id, mine)]); assert.equal(both.filter((x) => x.status === 'fulfilled').length, 1, 'two clicks approve once');
  await f.asks('script'); const p = await f.project(); assert.deepEqual([p.mode, p.modeReason], ['animation-3d', 'You chose this kind of film']);
  const kept = await B.briefOf({ _id: f.id }); assert.deepEqual(kept, { ...mine, reason: 'You chose this kind of film' }); const all = await D.ARTIFACTS.brief.find({ project: f.id }).sort({ version: 1 }).lean(); assert.deepEqual([all[0].approved, all[0].data], [false, b], 'the first one stays as it was'); assert.equal(all.filter((x) => x.approved).length, 1);
  const s = await f.script(); assert.deepEqual(s.scenes.map((x: any) => [x.title, x.cast, x.place]), [['Home', ['mia'], 'place-river'], ['Out', ['mia', 'tom'], 'place-forest']]);
  const { castVoices } = await import('../src/agents/output.ts'); assert.deepEqual(castVoices(s, kept), { narrator: 'Mohan', mia: 'Asha', tom: 'Neel' }); assert.deepEqual(castVoices({ cast: [{ id: 'x' }] } as any), { narrator: 'Asha', x: 'Neel' }, 'films without a brief keep their voices');
  await assert.rejects(f.orch.approveBrief(f.id, a._id, mine), /already been decided/); await assert.rejects(f.orch.approveBrief(f.id, (await f.asks('script'))._id, mine), /Only the creative brief/); await f.orch.stop();
});
test('writing the brief again after the film was planned plans it again, in another kind', async () => {
  const f = await film('Again', { mode: 'animation-3d', prompt: 'A rabbit walks through a forest' }); const a = await f.asks('creative-brief'); await f.orch.decide(f.id, a._id, true); await f.asks('script'); assert.equal((await f.task('script')).action, 'write-script');
  await f.orch.retry(f.id, (await f.task('brief')).taskId, true); const next = await f.asks('creative-brief', a._id); const b = (await f.brief(next)).data;
  await f.orch.approveBrief(f.id, next._id, { ...b, mode: 'explainer', characters: [] });
  await f.asks('script'); assert.equal((await f.project()).mode, 'explainer'); assert.equal((await f.task('script')).action, 'write-motion-script'); await f.orch.stop();
});
test('a kind that is no longer offered cannot be chosen in a brief, by you or by the AI, and a film that has it keeps it', async () => {
  const f = await film('No way back'); const a = await f.asks('creative-brief'); const b = (await f.brief(a)).data;
  for (const mode of ['animation-3d', 'realistic']) await assert.rejects(f.orch.approveBrief(f.id, a._id, { ...b, mode }), /no longer made/); await f.orch.stop();
  const ask = (mode: any) => B.briefPrompt({ title: 'T', prompt: 'x', language: 'Hindi', durationSec: 20 } as any, { mode, library: [], characters: [], records: new Map(), items: [], feedback: '', old: null, extra: '' }).system;
  assert.doesNotMatch(ask(null), /animation-3d|realistic/); assert.match(ask('animation-3d'), /- animation-3d: [^]*In animation-3d there is at least one/);
});
test('the library: what you chose is reused, and only in a 3D film', async () => {
  const [hero, wood] = [await item('hero', 'character', { species: 'fox' }), await item('wood', 'environment', { kind: 'forest' })];
  const f = await film('Reuse', { mode: 'animation-3d', library: [String(hero._id), String(wood._id)] }); const a = await f.asks('creative-brief'); const b: Brief = (await f.brief(a)).data; assert.deepEqual([b.reuse, b.characters.map((c) => [c.id, c.species])], [[String(hero._id), String(wood._id)], [['hero', 'fox']]]);
  await assert.rejects(f.orch.approveBrief(f.id, a._id, { ...b, characters: b.characters.map((c) => ({ ...c, id: 'other' })) }), /id "hero"/);
  await f.orch.decide(f.id, a._id, true); await f.asks('script'); const s = await f.script(); assert.equal(s.cast[0].id, 'hero'); assert.deepEqual(s.places.map((x: any) => x.id), ['wood']); assert.deepEqual((await f.project()).library, b.reuse); await f.orch.stop(); await D.LibraryItem.deleteMany({});
});
test('the AI is asked once, keeps your choice, and is told your note and the brief you sent back', async () => {
  const good: Brief = { mode: 'explainer', reason: 'It teaches', audience: 'Children of 6', look: 'Blue paper cuts', scenes: [{ title: 'Sun', what: 'The sun warms the sea' }, { title: 'Cloud', what: 'A cloud grows' }], characters: [], narrator: 'Neel', music: 'calm', reuse: [], checks: ['The cloud comes before the rain'] };
  const flat = (n: number) => ({ title: 'Rain', language: 'English', logline: 'Rain', palette: { background: '#0f1b3d', surface: '#1c2c5b', text: '#ffffff', accent: '#ffc247', second: '#5fd0e6' }, facts: [], scenes: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, title: `S${i}`, duration: 10, narration: 'Rain.', slide: { template: 'title', heading: 'Rain', text: '', items: [], form: 'none', unit: '', visual: '', effect: 'none' } })) });
  ai.on(); try {
    ai.says('brief', [{ ...good, mode: 'advert' }, good, { ...good, music: 'none' }]); ai.says('script', [flat(3), flat(2)]);
    const f = await film('Asked', { mode: 'explainer' }); const a = await f.asks('creative-brief'); assert.deepEqual((await f.brief(a)).data, good); assert.match(ai.asked()[1], /chose the mode explainer/, 'an answer that ignores the choice is corrected'); assert.equal((await f.project()).cost.calls, 1);
    await f.orch.decide(f.id, a._id, false, 'No music please'); const next = await f.asks('creative-brief', a._id); assert.equal((await f.brief(next)).data.music, 'none'); const q = ai.asked()[2]; assert.match(q, /No music please/); assert.match(q, /Blue paper cuts/);
    await f.orch.decide(f.id, next._id, true); await f.asks('script'); const [first, second] = ai.asked().slice(3); for (const x of [/Children of 6/, /Blue paper cuts/, /1\. Sun: The sun warms the sea/, /The cloud comes before the rain/]) assert.match(first, x); assert.match(second, /The brief has 2 scenes, the script 3/, 'a script that leaves the brief is written again'); assert.equal((await f.script()).scenes.length, 2);
    // A later note of yours wins over the brief.
    ai.says('script', [flat(4)]); const s = await f.asks('script'); await f.orch.decide(f.id, s._id, false, 'Use four scenes'); await f.asks('script', s._id); assert.equal((await f.script()).scenes.length, 4); await f.orch.stop();
    // A new version starts from the brief before it.
    ai.says('brief', [good]); const v = await film('Asked 2', { previous: f.id, version: 2 }); await v.asks('creative-brief'); assert.match(ai.asked().at(-1)!, /earlier version[\s\S]*Blue paper cuts/); await v.orch.stop();
  } finally { ai.off(); }
});
test('a butterfly that only flies by is a thing, not a walking bird, and the AI is told once', async () => {
  const who = (id: string, name: string, species: any) => ({ id, name, species, look: 'Small', voice: 'Asha' as const }); const flying = who('butterfly', 'तितली', 'bird'); const rabbit = who('rabbit', 'Chiku', 'rabbit');
  const good: Brief = { mode: 'animation-3d', reason: 'A story', audience: 'Children', look: 'Soft', scenes: [{ title: 'Sun', what: 'A rabbit sees a butterfly' }], characters: [rabbit], narrator: 'Neel', music: 'calm', reuse: [], checks: [] }; const both = { ...good, characters: [rabbit, flying] };
  assert.equal(B.betterAsThings(both).length, 1); for (const x of [good, { ...both, mode: 'explainer' as const }, { ...good, characters: [who('titli', 'Titli', 'child')] }, { ...good, characters: [who('a', 'तितली', 'child')] }]) assert.deepEqual(B.betterAsThings(x), []);
  ai.on(); const from = ai.asked().length; try {
    ai.says('brief', [both, good, both, both]); const f = await film('Butterfly', { mode: 'animation-3d' }); const a = await f.asks('creative-brief'); assert.deepEqual((await f.brief(a)).data, good); assert.match(ai.asked()[from + 1], /real butterfly that flies/); await f.orch.stop();
    const g = await film('Talking butterfly', { mode: 'animation-3d' }); const c = await g.asks('creative-brief'); assert.deepEqual((await g.brief(c)).data, both, 'one that must speak may stay'); await g.orch.stop();
  } finally { ai.off(); }
});
const LEARNED = [{ key: 'word:frog', text: 'Topic: “frog”: 3× the views of the others (9 videos against 20)', sure: 'clear' as const }, { key: 'light', text: 'Thumbnail: Brighter than most of yours: 2× the views of the others (14 videos against 15)', sure: 'hint' as const }];
test('lessons from the channel reach the brief and the script, and one you remove stays out', async () => {
  const good: Brief = { mode: 'explainer', reason: 'It teaches', audience: 'Children', look: 'Blue paper', scenes: [{ title: 'Sun', what: 'The sun warms the sea' }], characters: [], narrator: 'Neel', music: 'calm', reuse: [], checks: [] };
  ai.on(); const from = ai.asked().length; const since = () => ai.asked().slice(from); try {
    ai.says('brief', [{ ...good, lessons: [{ key: 'made-up', text: 'Invented', sure: 'clear' }] }, good, good, good]);
    const f = await film('Learned', { mode: 'explainer', lessons: LEARNED }); const a = await f.asks('creative-brief');
    assert.deepEqual((await f.brief(a)).data, { ...good, lessons: LEARNED }, 'the AI cannot add or change a lesson'); assert.match(since()[0], /“frog”: 3×/); assert.match(since()[0], /Brighter than most[^\n]*only a hint/);
    // Sent back with a note: the lessons stay. Approved with one removed: a new or changed one is not taken from the form.
    await f.orch.decide(f.id, a._id, false, 'Shorter'); const next = await f.asks('creative-brief', a._id); assert.deepEqual((await f.brief(next)).data.lessons, LEARNED);
    ai.says('script', [{}]); await f.orch.approveBrief(f.id, next._id, { ...good, lessons: [{ ...LEARNED[0], text: 'Rewritten' }, { key: 'x', text: 'New', sure: 'clear' }] });
    assert.deepEqual((await B.briefOf({ _id: f.id }))!.lessons, [LEARNED[0]]); await until('the script is asked for', async () => since().some((x) => x.startsWith('script: ')));
    const script = since().find((x) => x.startsWith('script: '))!; assert.match(script, /“frog”: 3×/); assert.doesNotMatch(script, /Brighter than most/);
    await f.orch.stop();
    const again = await f.orch.newVersion(f.id); assert.deepEqual(again.lessons, [LEARNED[0]], 'a new version starts without the removed one');
  } finally { ai.off(); }
});
test('removing every lesson, a brief written again, an older form, and films without lessons', async () => {
  const f = await film('All out', { lessons: LEARNED }); const a = await f.asks('creative-brief'); const b: Brief = (await f.brief(a)).data; assert.deepEqual(b.lessons, LEARNED); assert.ok(await D.Log.exists({ project: f.id, message: /cannot use the lessons/ }), 'the rules say that they do not use them');
  await f.orch.approveBrief(f.id, a._id, { ...b, lessons: [] }); await f.asks('script'); const kept = (await B.briefOf({ _id: f.id }))!; assert.equal('lessons' in kept, false); assert.doesNotMatch(B.briefText(kept), /channel/);
  await f.orch.retry(f.id, (await f.task('brief')).taskId, true); const next = await f.asks('creative-brief', a._id); assert.equal((await f.brief(next)).data.lessons, undefined, 'removed ones do not come back'); assert.deepEqual((await f.orch.newVersion(f.id)).lessons, []); await f.orch.stop();
  const g = await film('Older form', { lessons: LEARNED }); const c = await g.asks('creative-brief'); const { lessons: _, ...rest } = (await g.brief(c)).data; await g.orch.approveBrief(g.id, c._id, rest); assert.deepEqual((await B.briefOf({ _id: g.id }))!.lessons, LEARNED, 'a form that does not know lessons removes none'); await g.orch.stop();
  const h = await film('Without'); const d = await h.asks('creative-brief'); assert.equal('lessons' in (await h.brief(d)).data, false); await h.orch.stop();
});
test('without an AI a note changes nothing, and the log says what to do', async () => {
  const f = await film('No AI'); const a = await f.asks('creative-brief'); await f.orch.decide(f.id, a._id, false, 'Make it 3D'); const next = await f.asks('creative-brief', a._id); assert.deepEqual((await f.brief(next)).data, (await f.brief(a)).data);
  assert.ok(await D.Log.exists({ project: f.id, message: /cannot follow a note/ })); await f.orch.stop();
});
test('films that were started before the brief go on as before', async () => {
  const old = { ...fakeAgents(async () => ({ value: 1 })), 'media-router': A.AGENTS['media-router'] }; const orch = new O.Orchestrator({ queue: new Q.LocalQueue(), agents: { ...old, director: { ...A.AGENTS.director, actions: { ...A.AGENTS.director.actions, 'assign-production': old.director.actions.do } }, 'script-writer': A.AGENTS['script-writer'] } });
  const p = await orch.create({ title: 'Old', prompt: RAIN, mode: null, durationSec: 20, auto: false }); const t = (key: string, agentId: string, action: string, dependencies: string[]) => ({ project: p._id, key, taskId: `${p.slug}.${key}`, agentId, action, title: key, stage: 'script', dependencies });
  await D.Task.create([t('route', 'media-router', 'choose-mode', []), t('plan', 'director', 'plan-production', [`${p.slug}.route`])] as any); await D.Project.updateOne({ _id: p._id }, { status: 'running' });
  await orch.start(); await until('the script', () => D.Approval.findOne({ project: p._id, gate: 'script' }).lean()); assert.equal((await D.Project.findById(p._id).lean())!.mode, 'explainer'); assert.equal(await B.briefOf(p), null); await orch.stop();
});
