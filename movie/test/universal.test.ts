import assert from 'node:assert/strict';
import fs from 'node:fs';
import test, { after, before } from 'node:test';
import type { Context, Problem, TaskSpec } from '../src/agents/base.ts';
import { checkSlide, layoutSlide, trimSlide } from '../src/layout.ts';
import { DEFAULT_LIMITS, Limits, MODES, MotionScene } from '../src/media.ts';
import type { Autonomy, Slide } from '../src/media.ts';
import { MODE_INFO, routeByRules } from '../src/router.ts';
import { DEPARTMENTS } from '../src/specialists.ts';
import { fakeAgents, passBrief, testDb, tinyGlb, until } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>;
let O: typeof import('../src/orchestrator.ts'); let D: typeof import('../src/db.ts'); let Q: typeof import('../src/queue.ts');
before(async () => { db = await testDb('universal'); O = await import('../src/orchestrator.ts'); D = await import('../src/db.ts'); Q = await import('../src/queue.ts'); });
after(() => db.stop());

const spec = (key: string, after: string[] = [], more: Partial<TaskSpec> = {}): TaskSpec => ({ key, agentId: 'director', action: 'do', title: key, stage: 'script', after: ['plan', ...after], input: {}, ...more });
async function film(title: string, graph: TaskSpec[], work: (key: string, ctx: Context) => Promise<any>, o: { autonomy?: Autonomy; limits?: Partial<Limits>; problems?: (out: any) => Problem[] } = {}) {
  const agents = fakeAgents(async (_i, ctx) => { if (ctx.task.key === 'plan') { ctx.spawn(graph); return { value: 1 }; } return { value: await work(ctx.task.key, ctx) }; }, { problems: (out) => o.problems?.(out.value) as Problem[] });
  const orch = new O.Orchestrator({ queue: new Q.LocalQueue(), agents });
  const p = await orch.create({ title, prompt: 'x', mode: 'explainer', autonomy: o.autonomy ?? 'autonomous', auto: (o.autonomy ?? 'autonomous') === 'autonomous', limits: { ...DEFAULT_LIMITS, ...o.limits } });
  await orch.start(); await orch.begin(p._id); if (o.autonomy && o.autonomy !== 'autonomous') await passBrief(orch, p._id);
  const project = () => D.Project.findById(p._id).lean().then((x) => x!);
  const state = (s: string) => until(`${title} to be ${s}`, async () => { const x = await project(); return x.status === s && x; });
  return { orch, id: p._id, slug: p.slug, project, state, waiting: (not?: unknown) => until('approval', async () => { const a = await D.Approval.findOne({ project: p._id, status: 'pending' }).lean(); return a && String(a._id) !== String(not) && a; }) };
}
const events = async (id: unknown) => (await D.Log.find({ project: id as any, event: { $ne: '' } }).sort({ _id: 1 }).lean()).map((x) => x.event);

test('a film pauses at its limit and goes on after the limit is raised', async () => {
  const f = await film('Limit', [spec('a'), spec('b', ['a']), spec('c', ['b'])], async (_k, ctx) => { await ctx.cost({ calls: 1 }); return 1; }, { limits: { calls: 2 } });
  const p = await f.state('paused'); assert.match(p.error, /2 AI calls; the limit is 2/); assert.equal((await D.Task.findOne({ project: f.id, key: 'c' }).lean())!.status, 'pending');
  await assert.rejects(f.orch.resume(f.id), /Raise the limit first/); await assert.rejects(f.orch.setLimits(f.id, { calls: -1 }), /not valid/);
  await f.orch.setLimits(f.id, { calls: 10 }); await f.orch.resume(f.id); await f.state('completed');
  const e = await events(f.id); for (const x of ['project.created', 'production.started', 'task.started', 'task.completed', 'limit.reached', 'limits.changed', 'production.resumed', 'production.completed']) assert.ok(e.includes(x), x);
  await f.orch.stop();
});
test('a task sees what is left of the budget, and nothing may be spent by default', async () => {
  let left: any; const f = await film('Budget', [spec('a'), spec('b', ['a'])], async (k, ctx) => { if (k === 'a') await ctx.cost({ usd: 0.4, calls: 3 }); else left = await ctx.budget(); return 1; }, { limits: { usd: 1 } });
  await f.state('completed'); assert.ok(Math.abs(left.usd - 0.6) < 1e-9); assert.equal(left.credits, 0); assert.equal(left.calls, 57); await f.orch.stop();
  assert.equal(DEFAULT_LIMITS.usd, 0); assert.equal(DEFAULT_LIMITS.credits, 0);
});
test('supervised films stop for the script and the finished film only; manual ones at every checkpoint', async () => {
  const graph = [spec('s', [], { gate: 'script' }), spec('d', ['s'], { gate: 'character-design' }), spec('v', ['d'], { gate: 'final-video' })];
  const run = async (autonomy: Autonomy) => { const f = await film(`Level ${autonomy}`, graph, async () => 1, { autonomy }); const asked: string[] = []; for (let last: unknown; ;) { const x = await until('next', async () => { const a = await D.Approval.findOne({ project: f.id, status: 'pending' }).lean(); if (a && String(a._id) !== String(last) && await D.Log.exists({ project: f.id, taskId: a.taskId, event: 'approval.requested' })) return a; return (await f.project()).status === 'completed' ? 'done' as const : null; }); if (x === 'done') break; last = x._id; asked.push(x.gate); await f.orch.decide(f.id, x._id, true); } await f.orch.stop(); return asked; };
  assert.deepEqual(await run('autonomous'), []); assert.deepEqual(await run('supervised'), ['script', 'final-video']); assert.deepEqual(await run('manual'), ['script', 'character-design', 'final-video']);
});
const bad = (key: string | null, critical = true): Problem => ({ check: 'Text fits', problem: 'too long', critical, key, note: 'Use fewer words' });
test('a review repairs what caused the problem, and the lesson reaches later work', async () => {
  const notes: string[] = []; let reviews = 0; const other: string[] = []; let recalled = '';
  const f = await film('Repair', [spec('slide'), spec('other'), spec('render', ['slide']), spec('review', ['render']), spec('later', ['review'])], async (k, ctx) => { if (k === 'slide') notes.push(ctx.feedback); if (k === 'other') other.push(k); if (k === 'later') recalled = await ctx.recall(); return k === 'review' ? ++reviews : 0; }, { problems: (n) => (n === 1 ? [bad('slide')] : n ? [] : undefined) as Problem[] });
  const p = await f.state('completed'); assert.deepEqual(notes, ['', 'Use fewer words']); assert.equal(reviews, 2); assert.equal(other.length, 1, 'unrelated work is left alone'); assert.equal(p.repairsUsed, 1);
  const r = await D.Repair.find({ project: f.id }).lean(); assert.deepEqual(r.map((x) => x.result), ['fixed']); assert.match(recalled, /Use fewer words/); await f.orch.stop();
});
test('repairs end: the film fails with the reason, or goes on when the problem is minor', async () => {
  for (const critical of [true, false]) {
    let made = 0; const f = await film(`Bounded ${critical}`, [spec('slide'), spec('review', ['slide'])], async (k) => { if (k === 'slide') made++; return k; }, { problems: (k) => (k === 'review' ? [bad('slide', critical)] : undefined) as Problem[] });
    const p = await f.state(critical ? 'failed' : 'completed'); assert.equal(made, 3, 'once, and two repairs'); if (critical) assert.match(p.error, /Text fits: too long/);
    assert.deepEqual((await D.Repair.find({ project: f.id }).sort({ _id: 1 }).lean()).map((x) => x.result), ['not-fixed', 'not-fixed', 'gave-up']); await f.orch.stop();
  }
});
test('a repair never replaces work that a person approved', async () => {
  let made = 0; const f = await film('Approved', [spec('script', [], { gate: 'script' }), spec('review', ['script'])], async (k) => { if (k === 'script') made++; return k; }, { autonomy: 'supervised', problems: (k) => (k === 'review' ? [bad('script')] : undefined) as Problem[] });
  await f.orch.decide(f.id, (await f.waiting())._id, true); await f.state('failed'); assert.equal(made, 1); assert.match((await D.Repair.findOne({ project: f.id }).lean())!.note, /approved/); await f.orch.stop();
});
test('what is remembered about a film stays in that film', async () => {
  const { recallText, remember } = await import('../src/memory.ts'); const f = await film('Memory one', [], async () => 1); const g = await film('Memory two', [], async () => 1);
  await remember({ scope: 'project', project: f.id, kind: 'decision', key: 'k', value: { text: 'Secret palette' } });
  assert.match(await recallText({ _id: f.id }), /Secret palette/); assert.equal(await recallText({ _id: g.id }), '');
  const shared = await D.Memory.find({ scope: 'library' }).lean(); assert.ok(shared.length); for (const m of shared) assert.deepEqual(Object.keys(m.value).sort(), ['failed', 'runs', 'totalMs']);
  await f.orch.remove(f.id); assert.equal(await D.Memory.countDocuments({ project: f.id }), 0); await f.orch.stop(); await g.orch.stop();
});
test('a character kept in the library is copied, versioned, and used instead of made again', async () => {
  const { keepInLibrary, libraryFile } = await import('../src/library.ts'); const { saveArtifact } = await import('../src/storage.ts'); const { productionTasks } = await import('../src/agents/story.ts');
  const f = await film('Library', [], async () => 1); await f.state('completed'); const p = await f.project(); const by = { taskId: 't', authorized: false }; const more = { provider: 'procedural', label: 'Built-in kit', procedural: true };
  await assert.rejects(keepInLibrary(p._id, 'hero'), /no character or place/);
  await saveArtifact(p, by, { kind: 'character', name: 'hero', folder: 'characters', ext: 'json', data: { name: 'Hero', species: 'rabbit' }, ...more }); await assert.rejects(keepInLibrary(p._id, 'hero'), /not finished/);
  await saveArtifact(p, by, { kind: 'animation', name: 'hero', folder: 'animations', ext: 'glb', bytes: tinyGlb({ clip: true }), ...more });
  const a = await keepInLibrary(p._id, 'hero'); const b = await keepInLibrary(p._id, 'hero'); assert.deepEqual([a.version, b.version], [1, 2]); assert.equal(a.procedural, true); assert.ok(fs.existsSync(libraryFile(a, 'model.glb'))); assert.throws(() => libraryFile(a, '../../x'), /Not a library file/);
  const script: any = { cast: [{ id: 'hero', name: 'Hero', species: 'rabbit' }], places: [], props: [], scenes: [] }; const keys = (kept: any[], s = script) => productionTasks(s, kept).map((t) => t.key);
  assert.ok(keys([]).includes('model.hero')); assert.ok(!keys([a]).includes('model.hero')); assert.ok(keys([a]).includes('animate.hero'));
  assert.ok(keys([a], { ...script, cast: [{ id: 'hero', name: 'Hero', species: 'bear' }] }).includes('model.hero'), 'another species is not the same character'); await f.orch.stop();
});

const item = (label: string, value = 1) => ({ label, icon: 'sun' as const, value });
const slide = (s: Partial<Slide>): Slide => ({ template: 'points', heading: 'How rain is made', text: '', visual: '', form: 'none', unit: '', effect: 'none', items: [item('Sun'), item('Sea'), item('Cloud')], ...s } as Slide);
const palette = { background: '#101828', surface: '#1f2a44', text: '#ffffff', accent: '#ffb703', second: '#8ecae6' };
test('every template gives a valid scene inside the picture', () => {
  const all: Partial<Slide>[] = [{ template: 'title' }, { template: 'points' }, { template: 'diagram', form: 'cycle' }, { template: 'chart', form: 'bar' }, { template: 'compare', items: [item('a'), item('b')] }, { template: 'quote', text: 'Water never ends' }, { template: 'picture', visual: 'A wide blue sea at noon' }, { template: 'outro' }];
  for (const s of all) for (const text of ['', 'A short note']) {
    const x = slide({ text, ...s }); assert.deepEqual(checkSlide(x), [], s.template);
    const sc = MotionScene.parse(layoutSlide({ id: 's1', title: 'T', duration: 6, slide: x } as any, 0, palette as any, { file: 'images/a.png', frames: null }));
    assert.ok(sc.layers.length); for (const l of sc.layers) { assert.ok(l.x - l.w / 2 >= -0.01 && l.x + l.w / 2 <= 100.01 && l.y - l.h / 2 >= -0.01 && l.y + l.h / 2 <= 100.01, `${s.template} ${l.id}`); assert.ok(l.at < sc.duration); if (l.kind === 'text') assert.ok(l.y + l.h / 2 <= 84, `${s.template} ${l.id} leaves room for subtitles`); }
  }
});
test('a slide that cannot be drawn is refused with a reason, and long text is shortened at a word', () => {
  assert.match(checkSlide(slide({ template: 'diagram', form: 'bar' as any }))[0], /flow, cycle or hub/); assert.match(checkSlide(slide({ items: [] }))[0], /2 to 5/); assert.match(checkSlide(slide({ template: 'chart', form: 'bar', items: [item('a', 0), item('b', 0)] }))[0], /values/);
  assert.match(checkSlide(slide({ template: 'picture', visual: '' }))[0], /describe/); const t = trimSlide(slide({ heading: 'A very long heading that will never fit on one line of the slide' })); assert.ok(t.heading.length <= 32 && !t.heading.endsWith(' ')); assert.equal(trimSlide(slide({ heading: 'बारिश कैसे होती है' })).heading, 'बारिश कैसे होती है');
});
test('requests are routed by what they ask for', () => {
  const want = { 'A cute rabbit walks through a forest': 'animation-3d', 'Explain how rain is made': 'explainer', 'बारिश कैसे होती है': 'explainer', 'A cinematic advertisement for a watch': 'advert', 'A realistic shot of a city at night': 'realistic', 'An illustrated bedtime story': 'animation-2d', 'A mechanic repairs the roadside sign': 'animation-3d' };
  for (const [prompt, mode] of Object.entries(want)) assert.equal(routeByRules(prompt).mode, mode, prompt); assert.deepEqual(Object.keys(MODE_INFO).sort(), [...MODES].sort());
});
test('every specialist names real work, and says so when it does not exist', async () => {
  const { AGENTS } = await import('../src/agents/index.ts'); const all = DEPARTMENTS.flatMap((d) => d.specialists); assert.ok(all.length >= 48, String(all.length)); assert.equal(new Set(all.map((s) => s.id)).size, all.length);
  for (const s of all) { for (const r of s.runs) assert.ok(AGENTS[r.agentId]?.actions[r.action], `${s.name}: ${r.agentId}/${r.action}`); if (s.status !== 'implemented' || !s.runs.length) assert.ok(s.note || s.status === 'planned', s.name); if (s.status === 'planned') assert.equal(s.runs.length, 0); }
  const used = new Set(all.flatMap((s) => s.runs.map((r) => `${r.agentId}/${r.action}`))); for (const [id, a] of Object.entries(AGENTS)) for (const act of Object.keys(a.actions)) assert.ok(used.has(`${id}/${act}`), `${id}/${act} belongs to no specialist`);
});
test('subtitles are cut into even pieces, at a comma when there is one, and keep every word', async () => {
  const { splitLine } = await import('../src/agents/staging.ts');
  assert.deepEqual(splitLine('आसमान में तो नल नहीं, फिर बारिश कैसे होती है?'), ['आसमान में तो नल नहीं,', 'फिर बारिश कैसे होती है?']);
  assert.deepEqual(splitLine('बूंदें आपस में मिलकर भारी होती हैं, और टप-टप बरस जाती हैं!'), ['बूंदें आपस में मिलकर भारी होती हैं,', 'और टप-टप बरस जाती हैं!']);
  const long = 'Short one. And then a second, much longer sentence that has to be cut somewhere sensible, please. Averyveryverylongwordthatdoesnotfitanywhereatall ok.'; const parts = splitLine(long);
  assert.equal(parts.join(' '), long); assert.ok(parts.every((x) => x.length <= 44 || !x.includes(' '))); assert.deepEqual(splitLine(''), []);
});
