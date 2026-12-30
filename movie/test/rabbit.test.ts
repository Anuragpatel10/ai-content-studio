/** Needs a real broker: RABBITMQ_TEST_URL=amqp://127.0.0.1:5672 node --test test/rabbit.test.ts */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after, before } from 'node:test';
import amqp from 'amqplib';
import type { Context, TaskSpec } from '../src/agents/base.ts';
import { LANES } from '../src/contracts.ts';
import type { AgentId, Lane, TaskMessage } from '../src/contracts.ts';
import { fakeAgents, passBrief, testDb, until } from './helpers.ts';

const url = process.env.RABBITMQ_TEST_URL ?? '';
const skip = url ? false : 'RABBITMQ_TEST_URL is not set: this suite needs a running RabbitMQ';
const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const prefixes: string[] = []; const prefix = () => { prefixes.push(`movietest-${randomUUID().slice(0, 8)}`); return prefixes.at(-1)!; };
const spec = (key: string, more: Partial<TaskSpec> = {}): TaskSpec => ({ key, agentId: 'director', action: 'do', title: key, stage: 'script', after: ['plan'], input: {}, ...more });
const message = (taskId: string): TaskMessage => ({ taskId, projectId: 'p', agentId: 'director', action: 'do', input: {}, dependencies: [], status: 'queued', output: null, error: null });

let db: Awaited<ReturnType<typeof testDb>>; let admin: Awaited<ReturnType<typeof amqp.connect>>;
let O: typeof import('../src/orchestrator.ts'); let D: typeof import('../src/db.ts'); let Q: typeof import('../src/queue.ts');
before(async () => {
  if (skip) return;
  Object.assign(process.env, { MOVIE_LANE_CPU: '3', MOVIE_LANE_GPU: '1' });
  db = await testDb('rabbit'); admin = await amqp.connect(url);
  O = await import('../src/orchestrator.ts'); D = await import('../src/db.ts'); Q = await import('../src/queue.ts');
});
after(async () => {
  if (skip) return;
  const c = await admin.createChannel(); for (const p of prefixes) for (const l of [...LANES, 'dead']) await c.deleteQueue(`${p}.${l}`);
  await admin.close(); await db.stop();
});
/** Messages waiting in a lane. Those delivered but not acknowledged come back, and are counted, once their consumer is gone. */
async function left(name: string) { const c = await admin.createChannel(); let n = 0; for (const l of LANES) n += (await c.checkQueue(`${name}.${l}`)).messageCount; await c.close(); return n; }
async function film(title: string, workers: number, graph: TaskSpec[], work: (key: string, ctx: Context) => Promise<unknown>, lane?: (id: AgentId) => Lane) {
  const name = prefix();
  const agents = fakeAgents(async (_i, ctx) => { if (ctx.task.key === 'plan') { ctx.spawn(graph); return { value: 1 }; } return { value: await work(ctx.task.key, ctx) }; }, { lane });
  const queues = Array.from({ length: workers }, () => new Q.RabbitQueue(url, name)); const all = queues.map((queue) => new O.Orchestrator({ queue, agents }));
  const p = await all[0].create({ title, prompt: 'x' }); for (const o of all) await o.start(); await all[0].begin(p._id); await passBrief(all[0], p._id);
  const done = () => until(`${title} to finish`, async () => (await D.Project.findById(p._id).lean())!.status === 'completed', 25_000);
  return { name, queues, all, id: p._id, done, stop: () => Promise.all(all.map((o) => o.stop())) };
}
let f0: InstanceType<typeof Q.RabbitQueue> | undefined;
const drop = (q: InstanceType<typeof Q.RabbitQueue>) => (q as any).connection.connection.stream.destroy(new Error('connection reset (test)'));

test('a film runs through RabbitMQ with its dependencies, and every message is acknowledged', { skip }, async () => {
  const f = await film('Rabbit film', 1, [spec('a'), spec('b'), spec('end', { after: ['plan', 'a', 'b'] })], async (key, ctx) => (key === 'end' ? ctx.dep('a').value + ctx.dep('b').value : key));
  await f.done(); assert.equal((await D.Task.findOne({ project: f.id, key: 'end' }).lean())!.output.value, 'ab');
  await f.stop(); assert.equal(await left(f.name), 0);
});
test('a lane keeps its limit and takes urgent tasks first', { skip }, async () => {
  let now = 0; let most = 0; const order: string[] = [];
  // The first task holds the lane until the others are waiting in RabbitMQ.
  const f = await film('Priorities', 1, [spec('first', { priority: 9 }), spec('low', { priority: 1 }), spec('mid', { priority: 5 }), spec('high', { priority: 8 })], async (key) => { now++; most = Math.max(most, now); order.push(key); await pause(key === 'first' ? 700 : 30); now--; }, () => 'gpu');
  await f.done(); await f.stop(); assert.equal(most, 1); assert.deepEqual(order, ['first', 'high', 'mid', 'low']);
});
test('two workers share the tasks and run each one once', { skip }, async () => {
  const runs: string[] = []; const by = new Set<string>();
  const f = await film('Shared', 2, Array.from({ length: 12 }, (_, i) => spec(`t${i}`)), async (key, ctx) => { runs.push(key); by.add(ctx.task.worker!); await pause(120); });
  await f.done(); await f.stop(); assert.equal(runs.length, 12); assert.equal(new Set(runs).size, 12); assert.equal(by.size, 2); assert.equal(await left(f.name), 0);
});
test('the film goes on after the connection drops, without repeating the running task or breaking the limit', { skip }, async () => {
  const runs: string[] = []; let now = 0; let most = 0;
  const f = await film('Dropped', 1, [spec('long', { priority: 9 }), spec('next'), spec('last', { after: ['plan', 'next'] })], async (key) => { runs.push(key); now++; most = Math.max(most, now); if (key === 'long') { drop(f0!); await pause(2500); } now--; }, () => 'gpu').then((x) => { f0 = x.queues[0]; return x; });
  await f.done(); await f.stop(); assert.deepEqual([...runs].sort(), ['last', 'long', 'next']); assert.equal(most, 1); assert.equal(await left(f.name), 0);
});

test('sending works again after a dropped connection, and a lane listens again after RabbitMQ closes its channel', { skip }, async () => {
  const q = new Q.RabbitQueue(url, prefix()); const got: string[] = [];
  await q.consume(['cpu'], async (m) => { got.push(m.taskId); });
  await q.publish('cpu', message('one'), 5); await until('one', async () => got.includes('one'));
  drop(q); await until('the drop', async () => !q.healthy()); await q.publish('cpu', message('two'), 5); await until('two', async () => got.includes('two'));
  const c = (q as any).consumers.get('cpu').channel; c.ack({ fields: { deliveryTag: 9999 } }); // a protocol error: the broker closes this channel
  await until('a new channel', async () => { const x = (q as any).consumers.get('cpu')?.channel; return x && x !== c; });
  await q.publish('cpu', message('three'), 5); await until('three', async () => got.includes('three')); await q.close();
});
test('a broker that is down does not stop the start, and sending says so', { skip }, async () => {
  const q = new Q.RabbitQueue('amqp://127.0.0.1:1', 'x'); await q.consume(['cpu'], async () => {}); assert.equal(q.healthy(), false); await assert.rejects(q.publish('cpu', message('a'), 1), /ECONNREFUSED/); await q.close();
});
test('a message nobody can handle is kept in the dead-letter queue, and the lane goes on', { skip }, async () => {
  const name = prefix(); const q = new Q.RabbitQueue(url, name); const got: string[] = [];
  await q.consume(['cpu'], async (m) => { if (m.taskId === 'bad') throw new Error('broken handler'); got.push(m.taskId); });
  const c = await admin.createChannel(); c.sendToQueue(`${name}.cpu`, Buffer.from('not json')); await c.close();
  await q.publish('cpu', message('bad'), 5); await q.publish('cpu', message('good'), 5);
  await until('good', async () => got.includes('good'));
  const look = await admin.createChannel(); await until('two dead letters', async () => (await look.checkQueue(`${name}.dead`)).messageCount === 2);
  const reasons: string[] = []; for (let m; (m = await look.get(`${name}.dead`, { noAck: true }));) reasons.push(String(m.properties.headers!.why)); await look.close(); await q.close();
  assert.deepEqual(reasons.sort(), ['broken handler', 'unreadable']); assert.equal(await left(name), 0);
});
