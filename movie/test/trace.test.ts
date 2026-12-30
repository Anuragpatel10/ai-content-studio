/** The record of each run of a task: wait, time, provider, memory, cost and end. */
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import type { Context, TaskSpec } from '../src/agents/base.ts';
import { fakeAgents, testDb, until } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>; let D: typeof import('../src/db.ts'); let O: typeof import('../src/orchestrator.ts'); let Q: typeof import('../src/queue.ts'); let G: typeof import('../src/gpu.ts'); let T: typeof import('../src/trace.ts');
before(async () => { db = await testDb('trace'); [D, O, Q, G, T] = await Promise.all([import('../src/db.ts'), import('../src/orchestrator.ts'), import('../src/queue.ts'), import('../src/gpu.ts'), import('../src/trace.ts')]); });
after(() => db.stop());
const wait = (ms: number) => new Promise((ok) => { setTimeout(ok, ms); });
const spec = (key: string, after: string[] = []): TaskSpec => ({ key, agentId: 'director', action: 'do', title: key, stage: 'script', after: ['plan', ...after], input: { key } });
async function film(title: string, graph: TaskSpec[], work: (key: string, ctx: Context) => Promise<unknown>, cpu = 5) {
  const orch = new O.Orchestrator({ queue: new Q.LocalQueue(() => ({ llm: 5, cpu, gpu: 1, blender: 1, render: 1 })), agents: fakeAgents(async (_i, ctx) => { if (ctx.task.key === 'plan') ctx.spawn(graph); else await work(ctx.task.key, ctx); return { value: 1 }; }) });
  const p = await orch.create({ title, prompt: 'x', auto: true }); await orch.start(); await orch.begin(p._id);
  const runs = (key: string) => D.TaskRun.find({ project: p._id, taskId: `${p.slug}.${key}` }).sort({ startedAt: 1 }).lean();
  const ended = (key: string, n: number) => until(`${n} runs of ${key}`, async () => { const r = await runs(key); return r.length >= n && r.every((x) => x.status !== 'running') ? r : null; });
  return { orch, id: p._id, slug: p.slug, runs, ended, state: (s: string) => until(s, async () => (await D.Project.findById(p._id).lean())!.status === s) };
}
test('every run is kept: a failure and the next attempt, with provider, cost and error', async () => {
  let n = 0; const f = await film('Runs', [spec('a')], async (_k, ctx) => { T.used('Cloud'); T.used('Cloud'); await ctx.cost({ usd: 0.5, calls: 1 }); await wait(30); if (++n === 1) throw new Error('no luck'); await ctx.cost({ credits: 3 }); });
  await f.state('completed'); const [one, two] = await until('costs', async () => { const r = await f.ended('a', 2); return r[1].cost.credits ? r : null; });
  assert.deepEqual([one.status, one.error, one.attempt, one.providers, one.cost], ['failed', 'no luck', 1, ['Cloud'], { usd: 0.5, credits: 0, calls: 1 }]);
  assert.deepEqual([two.status, two.error, two.attempt, two.cost], ['done', '', 2, { usd: 0.5, credits: 3, calls: 1 }]);
  assert.ok(one.ms >= 25 && one.ms < 5000 && one.finishedAt); assert.equal(one.vram, null, 'no graphics card was used'); assert.deepEqual((await f.ended('plan', 1))[0].providers, [], 'notes stay with their own task'); await f.orch.stop();
});
test('the wait counts from the moment a task could start', async () => {
  const f = await film('Line', [spec('a'), spec('b'), spec('c', ['a', 'b'])], () => wait(200), 1); await f.state('completed');
  const [[a], [b], [c]] = [await f.ended('a', 1), await f.ended('b', 1), await f.ended('c', 1)];
  assert.ok(Math.max(a.waitMs, b.waitMs) >= 180, `one waited for the other: ${a.waitMs}, ${b.waitMs}`); assert.ok(Math.min(a.waitMs, b.waitMs) < 150); assert.ok(c.waitMs < 150, `waiting for its inputs is not counted: ${c.waitMs}`); await f.orch.stop();
});
test('the graphics card: time in line and the peak of its memory, also when the job fails', async () => {
  await D.Lock.updateOne({ _id: 'gpu' }, { owner: 'x', note: 'other', until: new Date(Date.now() + 1000) }, { upsert: true });
  let free = 7; const probe = async () => ({ name: 'Test', totalGb: 8, freeGb: free });
  const f = await film('Card', [spec('ok'), spec('bad', ['ok'])], (key, ctx) => G.withGpu({ vramGb: 1, note: key, signal: ctx.signal }, async () => { free = 1.75; await wait(60); free = key === 'ok' ? 5 : 0.5; if (key === 'bad') throw new (await import('../src/errors.ts')).FatalError('out of memory'); }, { probe, pollMs: 20, sampleMs: 10 }));
  await f.state('failed'); const [ok] = await f.ended('ok', 1); assert.deepEqual(ok.vram, { peakGb: 6.3, totalGb: 8 }); assert.ok(ok.gpuWaitMs >= 100 && ok.gpuWaitMs <= ok.ms, `${ok.gpuWaitMs} of ${ok.ms}`);
  const [bad] = await f.ended('bad', 1); assert.deepEqual([bad.status, bad.error, bad.vram], ['failed', 'out of memory', { peakGb: 7.5, totalGb: 8 }]); await f.orch.stop();
});
test('cancelled, stopped and dead runs do not stay "running"', async () => {
  const hang = (_k: string, ctx: Context) => new Promise((_, no) => { ctx.signal.addEventListener('abort', () => no(ctx.signal.reason)); });
  const f = await film('Ends', [spec('a'), spec('b')], hang); await until('both', async () => (await f.runs('a')).length + (await f.runs('b')).length === 2);
  await f.orch.cancelTask(f.id, `${f.slug}.a`); assert.equal((await f.ended('a', 1))[0].status, 'cancelled'); await f.orch.stop(); assert.equal((await f.ended('b', 1))[0].status, 'interrupted');
  // As a killed process leaves it: the task and its run still say that they are running.
  const old = new Date(Date.now() - 120_000); await D.Task.updateOne({ taskId: `${f.slug}.b` }, { status: 'running', runId: 'dead', beatAt: old }); await D.TaskRun.create({ project: f.id, taskId: `${f.slug}.b`, runId: 'dead', startedAt: old, ms: 4000 });
  await D.TaskRun.create({ project: f.id, taskId: `${f.slug}.gone`, runId: 'lost', startedAt: old });
  const next = new O.Orchestrator({ queue: new Q.LocalQueue(() => ({ llm: 1, cpu: 1, gpu: 1, blender: 1, render: 1 })), agents: fakeAgents(async () => ({ value: 1 })) }); await next.start();
  const b = await f.ended('b', 3); const dead = b.find((x) => x.runId === 'dead')!; assert.deepEqual([dead.status, dead.ms], ['interrupted', 4000]); assert.equal(b.at(-1)!.status, 'done'); assert.equal((await f.runs('gone'))[0].status, 'interrupted');
  await next.stop(); await next.remove(f.id); assert.equal(await D.TaskRun.countDocuments({ project: f.id }), 0);
});
test('a record that cannot be written does not harm the film', async () => {
  const real = D.TaskRun.create; (D.TaskRun as any).create = async () => { throw new Error('disk full'); }; const say = console.error; console.error = () => {};
  try { const f = await film('Quiet', [spec('a')], async () => 1); await f.state('completed'); assert.equal((await f.runs('a')).length, 0); await f.orch.stop(); } finally { (D.TaskRun as any).create = real; console.error = say; }
});
