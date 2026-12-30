/** The lock of the graphics card, and what holds heavy work back. No real card is used. */
import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import type { TaskSpec } from '../src/agents/base.ts';
import type { AgentId, Lane } from '../src/contracts.ts';
import { fakeAgents, testDb, until } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>;
let G: typeof import('../src/gpu.ts'); let D: typeof import('../src/db.ts'); let O: typeof import('../src/orchestrator.ts'); let Q: typeof import('../src/queue.ts');
before(async () => { db = await testDb('gpu'); G = await import('../src/gpu.ts'); D = await import('../src/db.ts'); O = await import('../src/orchestrator.ts'); Q = await import('../src/queue.ts'); });
after(() => db.stop());
const never = () => new AbortController().signal;
const card = (free: () => number) => async () => ({ name: 'Test GPU', totalGb: 8, freeGb: free() });
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

test('a job that lost the card is stopped before it can work next to the new owner', async () => {
  let stopped = false; let started = false;
  const job = G.withGpu({ vramGb: 1, note: 'Old job', signal: never() }, (signal) => new Promise((_, no) => { started = true; signal.addEventListener('abort', () => { stopped = true; no(signal.reason); }); }), { probe: card(() => 8), leaseMs: 90 });
  const ended = assert.rejects(job, (e: Error) => e.name === 'GpuLost' && /graphics card/.test(e.message));
  await until('the start', async () => started);
  // The computer slept: the lease ran out and somebody else took the card.
  await D.Lock.updateOne({ _id: 'gpu' }, { owner: 'other', note: 'New job', until: new Date(Date.now() + 60_000) });
  await ended; assert.equal(stopped, true);
  const l = await D.Lock.findById('gpu').lean(); assert.equal(l!.owner, 'other', 'the new owner keeps the card'); assert.ok(l!.until > new Date());
  await D.Lock.updateOne({ _id: 'gpu' }, { until: new Date(0) });
});
test('a job that only slept, while nobody took the card, goes on', async () => {
  const job = G.withGpu({ vramGb: 1, note: 'Sleeper', signal: never() }, async () => { await D.Lock.updateOne({ _id: 'gpu' }, { until: new Date(Date.now() - 1000) }); await wait(150); return (await D.Lock.findById('gpu').lean())!.until > new Date(); }, { probe: card(() => 8), leaseMs: 90 });
  assert.equal(await job, true, 'the lease is renewed');
});
test('a cancelled job gives the card back', async () => {
  const stop = new AbortController();
  const job = G.withGpu({ vramGb: 1, note: 'Cancelled', signal: stop.signal }, (signal) => new Promise((_, no) => { signal.addEventListener('abort', () => no(signal.reason)); }), { probe: card(() => 8) });
  const ended = assert.rejects(job, /enough/); await until('the lock', () => G.gpuHolder()); stop.abort(new Error('enough')); await ended; assert.equal(await G.gpuHolder(), null);
});
test('the memory a job needs is asked again while it waits', async () => {
  let need = 0.3; let free = 3; let ran = false; const waits: string[] = [];
  const job = G.withGpu({ vramGb: () => need, note: 'Voices', signal: never(), uses: 'voxcpm2', onWait: (w) => { waits.push(w); } }, async () => { ran = true; assert.equal(G.usedHere('voxcpm2'), true); assert.equal(G.usedHere('other'), false); }, {
    // The first look is before the lock. The model leaves the card in between.
    probe: async () => { const g = { name: 'Test GPU', totalGb: 8, freeGb: free }; need = 6; return g; }, pollMs: 10 });
  await until('the wait', async () => waits.some((w) => /needs 6 GB/.test(w))); assert.equal(ran, false); free = 7; await job; assert.equal(ran, true); assert.equal(G.usedHere('voxcpm2'), false);
});

const LANE: Partial<Record<AgentId, Lane>> = { 'image-to-3d': 'gpu', rigging: 'blender', rendering: 'render', 'script-writer': 'llm', cinematographer: 'cpu' };
test('heat, a full disk or battery hold heavy work back, and light work goes on', async () => {
  let why: string | null = 'GPU is 90°C, over the 83°C limit'; const ran: string[] = [];
  const graph = Object.entries(LANE).map(([id, lane]): TaskSpec => ({ key: lane, agentId: id as AgentId, action: 'do', title: id, stage: 'script', after: ['plan'], input: {} }));
  const agents = fakeAgents(async (_i, ctx) => { if (ctx.task.key === 'plan') ctx.spawn(graph); else ran.push(ctx.task.key); return { value: 1 }; }, { lane: (id) => LANE[id] ?? 'cpu' });
  const orch = new O.Orchestrator({ queue: new Q.LocalQueue(), agents, hold: () => why });
  const p = await orch.create({ title: 'Hot', prompt: 'x', auto: true }); await orch.start(); await orch.begin(p._id);
  const task = (key: string) => D.Task.findOne({ project: p._id, key }).lean().then((x) => x!);
  await until('light work', async () => ran.length === 2 && (await task('gpu')).note !== '');
  assert.deepEqual([...ran].sort(), ['cpu', 'llm']);
  for (const k of ['gpu', 'blender', 'render']) { const t = await task(k); assert.equal(t.status, 'pending'); assert.equal(t.attempts, 0); assert.match(t.note, /90°C/); }
  assert.equal((await D.Project.findById(p._id).lean())!.status, 'running', 'waiting is not a failure');
  why = null; await until('the end', async () => (await D.Project.findById(p._id).lean())!.status === 'completed'); assert.equal(ran.length, 5); assert.equal((await task('gpu')).attempts, 1);
  await orch.stop();
});
test('work that was already in line when the card got hot goes back without losing an attempt', async () => {
  let why: string | null = null; const ran: string[] = []; let open = () => {}; const gate = new Promise<void>((ok) => { open = ok; });
  const graph: TaskSpec[] = ['one', 'two'].map((key, i) => ({ key, agentId: 'director', action: 'do', title: key, stage: 'script', after: ['plan'], input: {}, priority: 9 - i }));
  const agents = fakeAgents(async (_i, ctx) => { if (ctx.task.key === 'plan') { ctx.spawn(graph); return { value: 1 }; } ran.push(ctx.task.key); if (ctx.task.key === 'one') await gate; return { value: 1 }; }, { lane: () => 'gpu' });
  const orch = new O.Orchestrator({ queue: new Q.LocalQueue(() => ({ llm: 1, cpu: 1, gpu: 1, blender: 1, render: 1 })), agents, hold: () => why });
  const p = await orch.create({ title: 'Warm', prompt: 'x', auto: true }); await orch.start(); await orch.begin(p._id);
  const two = () => D.Task.findOne({ project: p._id, key: 'two' }).lean().then((x) => x);
  await until('one runs, two in line', async () => ran.includes('one') && (await two())?.status === 'queued');
  why = 'Running on battery power'; open(); await until('two is held', async () => { const t = await two(); return t!.status === 'pending' && /battery/.test(t!.note); });
  assert.equal((await two())!.attempts, 0); assert.deepEqual(ran, ['one'], 'what already ran was allowed to finish');
  why = null; await until('the end', async () => (await D.Project.findById(p._id).lean())!.status === 'completed'); await orch.stop();
});
test('film voices from the AI Voice Studio use the lane of the graphics card', async () => {
  const { AGENTS } = await import('../src/agents/index.ts'); const lane = (voice: any, a = 'record-voices') => AGENTS.audio.lane(a, { voice } as any);
  assert.equal(await lane('ai-voice'), 'gpu'); assert.equal(await lane('studio'), 'cpu'); assert.equal(await lane(null), 'cpu'); assert.equal(await lane('ai-voice', 'mix-sound'), 'cpu');
});
