/** The versions of the production steps: a published one never changes, and a film keeps the one it began with. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { z } from 'zod';
import { action } from '../src/agents/base.ts';
import type { Agent } from '../src/agents/base.ts';
import { testDb, until } from './helpers.ts';
import * as F from './steps/films.ts';

let db: Awaited<ReturnType<typeof testDb>>; let S: typeof import('../src/steps.ts'); let D: typeof import('../src/db.ts'); let A: typeof import('../src/agents/index.ts'); let O: typeof import('../src/orchestrator.ts'); let Q: typeof import('../src/queue.ts');
before(async () => { db = await testDb('steps'); [S, D, A, O, Q] = await Promise.all([import('../src/steps.ts'), import('../src/db.ts'), import('../src/agents/index.ts'), import('../src/orchestrator.ts'), import('../src/queue.ts')]); });
after(() => db.stop());
const plan = (s: import('../src/steps.ts').Steps) => ({ opening: s.opening(F.film), 'writing a story': s.writing(false), 'writing slides': s.writing(true), story: s.story(F.story), library: s.story(F.story, F.kept), slides: s.slides(F.slides), ...(s.anime ? { 'writing an anime film': s.writing(true, 'anime-3d'), anime: s.anime(F.anime) } : {}) });

test('a published version never changes', () => {
  assert.deepEqual(S.STEPS.map((s) => s.version), S.STEPS.map((_, i) => i + 1), 'none is missing');
  for (const s of S.STEPS) {
    const file = path.join(import.meta.dirname, 'steps', `v${s.version}.json`); const now = F.text(plan(s));
    if (!fs.existsSync(file)) { assert.ok(process.env.RECORD_STEPS, `Version ${s.version} has no recorded plan. When it is final, run this test once with RECORD_STEPS=1.`); fs.writeFileSync(file, now); }
    assert.equal(now, fs.readFileSync(file, 'utf8'), `Version ${s.version} is in use by films and must stay as it is. Put the change in a new version (src/steps.ts).`);
  }
});
test('every version only asks for steps that the agents still can do, without loose ends', () => {
  for (const s of S.STEPS) { const p = plan(s); for (const [k, list] of Object.entries(p)) {
    const keys = new Set(['brief', 'plan', 'script', 'assign', ...list.map((t) => t.key)]);
    for (const t of list) { assert.ok(A.AGENTS[t.agentId]?.actions[t.action], `version ${s.version}, ${k}: ${t.agentId} cannot do ${t.action}`); for (const x of t.after ?? []) assert.ok(keys.has(x), `${t.key} waits for ${x}`); }
  } }
});
/** The real director plans; everything else only says that it is done. */
function agents() {
  const easy = (key: string) => action({ input: z.any(), output: z.any(), timeoutMs: 5000, run: async () => (key === 'write-motion-script' ? { script: F.slides } : key === 'write-anime-script' ? { script: F.anime } : {}) });
  return Object.fromEntries(Object.values(A.AGENTS).map((a): [string, Agent] => [a.id, { ...a, lane: () => 'cpu', retry: { attempts: 1, backoffMs: 5 }, actions: Object.fromEntries(Object.entries(a.actions).map(([k, x]) => [k, ['plan-production', 'assign-production'].includes(k) ? x : easy(k)])) }])) as typeof A.AGENTS;
}
const start = async () => { const o = new O.Orchestrator({ queue: new Q.LocalQueue(() => ({ llm: 5, cpu: 5, gpu: 1, blender: 1, render: 1 })), agents: agents() }); await o.start(); return o; };
const film = (id: unknown) => D.Project.findById(id as any).lean().then((x) => x!);
const done = (id: unknown) => until('the film', async () => { const p = await film(id); if (p.status === 'failed') throw new Error(p.error); return p.status === 'completed'; });
const has = async (id: unknown, key: string) => !!(await D.Task.exists({ project: id as any, key, superseded: false }));
const extra: import('../src/agents/base.ts').TaskSpec = { key: 'extra', agentId: 'audio', action: 'mix-sound', title: 'Something new', stage: 'scene', after: ['script'] };

test('a film keeps the version it began with, also when a step is redone; a new film takes the newest', async () => {
  const o = await start(); const make = (title: string) => o.create({ title, prompt: 'x', auto: true, mode: 'explainer' });
  const old = await make('Old'); assert.equal((await film(old._id)).steps, null, 'a draft has none yet'); const draft = await make('Draft'); await o.begin(old._id); await done(old._id); const newest = S.newestSteps(); const n = newest.version; assert.equal((await film(old._id)).steps, n);
  const legacy = await make('Legacy'); await o.begin(legacy._id); await done(legacy._id); await D.Project.updateOne({ _id: legacy._id }, { $unset: { steps: 1 } }); // from before the numbers
  S.STEPS.push({ ...newest, version: n + 1, change: 'One more step', slides: (s) => [...newest.slides(s), extra] });
  try {
    for (const p of [old, legacy]) { await o.retry(p._id, `${p.slug}.assign`, true); await done(p._id); assert.equal(await has(p._id, 'extra'), false, p.title); assert.ok(await has(p._id, 'deliver')); }
    await o.begin(draft._id); await done(draft._id); assert.equal((await film(draft._id)).steps, n + 1); assert.ok(await has(draft._id, 'extra'));
    const again = await o.newVersion(old._id); await o.begin(again._id); await done(again._id); assert.equal((await film(again._id)).steps, n + 1, 'made once more, with the newest'); assert.equal((await film(old._id)).steps, n);
  } finally { S.STEPS.pop(); }
  // An older studio, or a backup from a newer one: it says so and does not plan with other steps.
  await o.retry(draft._id, `${draft.slug}.assign`, true); await until('failed', async () => (await film(draft._id)).status === 'failed'); assert.match((await film(draft._id)).error, new RegExp(`version ${n + 1} of the production steps`)); await o.stop();
});
test('an anime film is planned with its own steps; a film from before them says why it cannot be one', async () => {
  const o = await start(); const p = await o.create({ title: 'Anime', prompt: 'x', auto: true, mode: 'anime-3d' }); await o.begin(p._id); await done(p._id);
  const draw = await D.Task.findOne({ project: p._id, key: 'draw.a', superseded: false }).lean(); assert.equal(draw?.action, 'draw-anime'); assert.deepEqual(draw?.dependencies, [`${p.slug}.timeline`], 'pictures wait for the voices');
  await D.Project.updateOne({ _id: p._id }, { steps: 1 }); await o.retry(p._id, `${p.slug}.plan`, true); await until('failed', async () => (await film(p._id)).status === 'failed'); assert.match((await film(p._id)).error, /before the studio could make anime films/); await o.stop();
});
test('a step this studio does not know fails with a reason, and the studio works on', async () => {
  const o = await start(); const p = await o.create({ title: 'Unknown', prompt: 'x', auto: true, mode: 'explainer' }); await o.begin(p._id); await done(p._id);
  await D.Task.updateOne({ taskId: `${p.slug}.sound` }, { action: 'from-the-future' }); await o.retry(p._id, `${p.slug}.sound`, true);
  await until('failed', async () => (await film(p._id)).status === 'failed'); assert.match((await film(p._id)).error, /does not know the step "from-the-future"/);
  const q = await o.create({ title: 'Next', prompt: 'x', auto: true, mode: 'explainer' }); await o.begin(q._id); await done(q._id); await o.stop();
});
