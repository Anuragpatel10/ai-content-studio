import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import type { Context, TaskSpec } from '../src/agents/base.ts';
import { fakeAgents, passBrief, testDb, until } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>;
let O: typeof import('../src/orchestrator.ts'); let D: typeof import('../src/db.ts'); let Q: typeof import('../src/queue.ts');
before(async () => { db = await testDb('orch'); O = await import('../src/orchestrator.ts'); D = await import('../src/db.ts'); Q = await import('../src/queue.ts'); });
after(() => db.stop());

const spec = (key: string, after: string[] = [], more: Partial<TaskSpec> = {}): TaskSpec => ({ key, agentId: 'director', action: 'do', title: key, stage: 'script', after: ['plan', ...after], input: { key }, ...more });
/** Run a graph; `work` gets the key of each task. */
async function film(name: string, graph: TaskSpec[], work: (key: string, ctx: Context, input: any) => Promise<any>, o: Parameters<typeof fakeAgents>[1] & { auto?: boolean; limits?: number } = {}) {
  const agents = fakeAgents(async (input, ctx) => { if (ctx.task.key === 'plan') { ctx.spawn(graph); return { value: 1 }; } return { value: await work(ctx.task.key, ctx, input) }; }, o);
  const queue = new Q.LocalQueue(() => ({ llm: 5, cpu: o.limits ?? 5, gpu: 1, blender: 1, render: 1 }));
  const orch = new O.Orchestrator({ queue, agents });
  const p = await orch.create({ title: name, prompt: 'x', auto: o.auto ?? false });
  await orch.start(); await orch.begin(p._id); if (!o.auto) await passBrief(orch, p._id);
  const project = () => D.Project.findById(p._id).lean().then((x) => x!);
  const task = (key: string) => D.Task.findOne({ project: p._id, key }).lean().then((x) => x!);
  const state = (s: string) => until(`${name} to be ${s}`, async () => (await project()).status === s);
  return { orch, id: p._id, slug: p.slug, project, task, state, agents };
}

test('dependent tasks wait and get their inputs; independent tasks run side by side', async () => {
  const log: string[] = []; let now = 0; let most = 0;
  const f = await film('Graph', [spec('a'), spec('b'), spec('c'), spec('end', ['a', 'b', 'c'])], async (key, ctx) => {
    log.push(`${key}>`); now++; most = Math.max(most, now); await new Promise((ok) => setTimeout(ok, 80)); now--; log.push(`${key}<`);
    return key === 'end' ? ['a', 'b', 'c'].map((k) => ctx.dep(k).value).join('') : key;
  });
  await f.state('completed');
  assert.equal(most, 3); assert.equal(log.at(-2), 'end>'); assert.equal((await f.task('end')).output.value, 'abc');
  await f.orch.stop();
});
test('a lane never runs more than its limit, and urgent tasks go first', async () => {
  let now = 0; let most = 0; const order: string[] = [];
  const f = await film('Lane', [spec('low', [], { priority: 1 }), spec('mid'), spec('high', [], { priority: 9 })], async (key) => { order.push(key); now++; most = Math.max(most, now); await new Promise((ok) => setTimeout(ok, 40)); now--; }, { lane: () => 'gpu' });
  await f.state('completed'); assert.equal(most, 1); assert.deepEqual(order, ['high', 'mid', 'low']); await f.orch.stop();
});
test('a failing task is tried again, then stops the film, and a person can retry it', async () => {
  let tries = 0; let broken = true;
  const f = await film('Retry', [spec('shaky'), spec('next', ['shaky'])], async (key) => { if (key === 'shaky') { tries++; if (broken) throw new Error('no luck'); } return 1; });
  await f.state('failed');
  assert.equal(tries, 3); const t = await f.task('shaky'); assert.equal(t.status, 'failed'); assert.equal(t.error, 'no luck'); assert.equal((await f.task('next')).status, 'pending'); assert.match((await f.project()).error, /no luck/);
  broken = false; await f.orch.retry(f.id, t.taskId); await f.state('completed'); await f.orch.stop();
});
test('errors that cannot heal are not tried again', async () => {
  const { FatalError } = await import('../src/errors.ts'); let tries = 0;
  const f = await film('Fatal', [spec('x')], async () => { tries++; throw new FatalError('bad key'); });
  await f.state('failed'); assert.equal(tries, 1); await f.orch.stop();
});
test('a wrong result and a slow task both count as failures', async () => {
  const f = await film('Slow', [spec('slow')], (_k, ctx) => new Promise((_, no) => ctx.signal.addEventListener('abort', () => no(ctx.signal.reason))), { attempts: 1, timeoutMs: 100 });
  await f.state('failed'); assert.match((await f.task('slow')).error, /longer than/); await f.orch.stop();
});
test('approval stops the film; rejecting repeats the task with the note; approved work is locked', async () => {
  const notes: string[] = [];
  const f = await film('Gate', [spec('design', [], { gate: 'character-design' }), spec('use', ['design'])], async (key, ctx) => {
    if (key === 'design') { notes.push(ctx.feedback); const a = await ctx.save({ kind: 'image', name: 'hero', folder: 'images', ext: 'txt', bytes: `v${notes.length}`, provider: 't', label: 't' }); return a.version; }
    return ctx.dep('design').value;
  });
  await f.state('waiting_for_approval'); assert.equal((await f.task('use')).status, 'pending');
  const wait = () => until('approval', () => D.Approval.findOne({ project: f.id, status: 'pending' }).lean());
  await f.orch.decide(f.id, (await wait())._id, false, 'Longer ears');
  const second = await wait(); await f.orch.decide(f.id, second._id, true); await f.state('completed');
  assert.deepEqual(notes, ['', 'Longer ears']); assert.equal((await f.task('use')).output.value, 2);
  const dir = path.join(process.env.MOVIE_PROJECTS_DIR!, f.slug, 'images');
  assert.deepEqual([1, 2].map((v) => fs.readFileSync(path.join(dir, `hero.v${v}.txt`), 'utf8')), ['v1', 'v2'], 'old versions stay');
  assert.deepEqual((await D.ARTIFACTS.image.find({ project: f.id }).sort({ version: 1 }).lean()).map((a) => a.approved), [false, true]);
  await assert.rejects(f.orch.decide(f.id, second._id, true), /already been decided/);
  const { saveArtifact } = await import('../src/storage.ts');
  await assert.rejects(saveArtifact(await f.project(), { taskId: 'x', authorized: false }, { kind: 'image', name: 'hero', folder: 'images', ext: 'txt', bytes: 'z', provider: 't', label: 't' }), /approved/);
  const id = (await f.task('design')).taskId;
  await assert.rejects(f.orch.retry(f.id, id), /Confirm to continue/);
  await f.orch.retry(f.id, id, true); await f.orch.decide(f.id, (await wait())._id, true); await f.state('completed');
  assert.equal((await f.task('use')).output.value, 3, 'later tasks used the new version'); await f.orch.stop();
});
test('automatic mode approves by itself and says so', async () => {
  const f = await film('Auto', [spec('s', [], { gate: 'script' })], async () => 1, { auto: true });
  await f.state('completed'); const a = await D.Approval.findOne({ project: f.id }).lean(); assert.equal(a!.by, 'automatic'); assert.equal(a!.status, 'approved'); await f.orch.stop();
});
test('pause holds new tasks, resume continues', async () => {
  let open = () => {}; const gate = new Promise<void>((ok) => { open = ok; }); const ran: string[] = [];
  const f = await film('Pause', [spec('one'), spec('two', ['one'])], async (key) => { ran.push(key); if (key === 'one') await gate; });
  await until('one', async () => ran.includes('one')); await f.orch.pause(f.id); open();
  await until('one done', async () => (await f.task('one')).status === 'completed'); await new Promise((ok) => setTimeout(ok, 150));
  assert.deepEqual(ran, ['one']); assert.equal((await f.project()).status, 'paused');
  await f.orch.resume(f.id); await f.state('completed'); await f.orch.stop();
});
test('cancel interrupts running work, and the film can be started again', async () => {
  let runs = 0; let stopped = false;
  const f = await film('Cancel', [spec('long')], (_k, ctx) => new Promise((ok, no) => { if (++runs > 1) return ok(1); ctx.signal.addEventListener('abort', () => { stopped = true; no(ctx.signal.reason); }); }));
  await until('start', async () => runs === 1); await f.orch.cancel(f.id); await until('stop', async () => stopped);
  assert.equal((await f.task('long')).status, 'cancelled'); assert.equal((await f.project()).status, 'cancelled');
  await f.orch.begin(f.id); await f.state('completed'); await f.orch.stop();
});
test('work goes on after a clean stop and after a crash', async () => {
  let runs = 0;
  const f = await film('Restart', [spec('job'), spec('after', ['job'])], (key, ctx) => new Promise((ok, no) => { if (key !== 'job' || ++runs > 1) return ok(1); ctx.signal.addEventListener('abort', () => no(ctx.signal.reason)); }));
  await until('start', async () => runs === 1); await f.orch.stop();
  const t = await f.task('job'); assert.equal(t.status, 'pending'); assert.equal(t.attempts, 0, 'a clean stop costs no attempt');
  // A crash leaves the task "running" with an old heartbeat.
  await D.Task.updateOne({ _id: t._id }, { status: 'running', runId: 'dead', beatAt: new Date(Date.now() - 10 * 60_000) });
  const again = new O.Orchestrator({ queue: new Q.LocalQueue(), agents: f.agents });
  await again.start(); await f.state('completed'); assert.ok((await f.task('job')).history.some((h) => h.status === 'recovered')); await again.stop();
});
test('two workers never run the same task twice', async () => {
  const runs = new Map<string, number>(); const keys = Array.from({ length: 12 }, (_, i) => `t${i}`);
  const f = await film('Two', keys.map((k) => spec(k)), async (key) => { runs.set(key, (runs.get(key) ?? 0) + 1); await new Promise((ok) => setTimeout(ok, 30)); }, { limits: 2 });
  const other = new O.Orchestrator({ queue: new Q.LocalQueue(), agents: f.agents }); await other.start();
  await f.state('completed'); assert.equal(runs.size, 12); assert.ok([...runs.values()].every((n) => n === 1)); await Promise.all([f.orch.stop(), other.stop()]);
});
test('the GPU takes one heavy job at a time and waits for free memory', async () => {
  const { withGpu } = await import('../src/gpu.ts'); let now = 0; let most = 0; let free = 2; const waits: string[] = [];
  const probe = async () => ({ name: 'Test GPU', totalGb: 8, freeGb: free }); const signal = new AbortController().signal;
  const job = (note: string) => withGpu({ vramGb: 6, note, signal, onWait: (w) => waits.push(w) }, async () => { now++; most = Math.max(most, now); await new Promise((ok) => setTimeout(ok, 60)); now--; return note; }, { probe, pollMs: 10 });
  const both = Promise.all([job('one'), job('two')]); await new Promise((ok) => setTimeout(ok, 60)); assert.equal(most, 0, 'not enough memory yet'); free = 7.5;
  assert.deepEqual(await both, ['one', 'two']); assert.equal(most, 1); assert.ok(waits.some((w) => /2\.0 GB is free/.test(w)) && waits.some((w) => /waiting for/.test(w)));
  await assert.rejects(withGpu({ vramGb: 16, note: 'Big model', signal }, async () => 1, { probe }), /Big model needs about 16 GB/);
});
test('rejecting changes the step that caused the result, passes the note on, and leaves the rest alone', async () => {
  const notes: string[] = []; const ran: string[] = [];
  const f = await film('Reject', [spec('design.hero', [], { input: { id: 'hero' } }), spec('images.hero', ['design.hero'], { input: { id: 'hero' }, gate: 'character-design' }), spec('other')], async (key, ctx) => { ran.push(key); if (key === 'design.hero') notes.push(ctx.feedback); return 1; });
  const wait = (not?: unknown) => until('approval', async () => { const a = await D.Approval.findOne({ project: f.id, status: 'pending' }).lean(); return a && String(a._id) !== String(not) ? a : null; });
  const first = await wait(); await f.orch.decide(f.id, first._id, false, 'Longer ears');
  const second = await wait(first._id); assert.deepEqual(notes, ['', 'Longer ears']); await f.orch.decide(f.id, second._id, true); await f.state('completed');
  assert.equal(ran.filter((k) => k === 'other').length, 1); assert.equal((await f.task('design.hero')).input.feedback, undefined, 'the note is used up'); await f.orch.stop();
});
test('an approval lost in a crash is opened again, and automatic mode never hangs', async () => {
  const f = await film('Heal', [spec('s', [], { gate: 'script' })], async () => 1);
  await until('approval', () => D.Approval.findOne({ project: f.id }).lean()); await D.Approval.deleteMany({ project: f.id }); await f.orch.pump();
  const a = await until('new approval', () => D.Approval.findOne({ project: f.id, status: 'pending' }).lean()); assert.equal(a.runId, (await f.task('s')).runId);
  await D.Project.updateOne({ _id: f.id }, { auto: true }); await f.orch.pump(); await f.state('completed'); await f.orch.stop();
});
test('work queued by a process that stopped is not lost', async () => {
  let open = () => {}; const gate = new Promise<void>((ok) => { open = ok; });
  const f = await film('Queued', [spec('a'), spec('b')], async () => gate, { limits: 1 });
  await until('one queued', async () => (await D.Task.countDocuments({ project: f.id, status: 'queued' })) === 1); const stop = f.orch.stop(); open(); await stop;
  assert.equal(await D.Task.countDocuments({ project: f.id, status: 'queued' }), 0);
  const next = new O.Orchestrator({ queue: new Q.LocalQueue(), agents: f.agents }); await next.start(); await f.state('completed'); await next.stop();
});
