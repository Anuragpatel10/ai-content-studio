import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { fakeAgents, testDb, until } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>; let base: string; let close: () => Promise<void>;
before(async () => {
  db = await testDb('routes');
  const { Orchestrator, movieRoutes, config } = await import('../src/index.ts'); const { LocalQueue } = await import('../src/queue.ts'); const { createApp } = await import('../../server/src/app.js');
  const agents = fakeAgents(async (_input, ctx) => {
    if (ctx.task.key === 'plan') ctx.spawn([{ key: 'script', agentId: 'script-writer', action: 'do', title: 'Write', stage: 'script', gate: 'script', after: ['plan'] }, { key: 'end', agentId: 'rendering', action: 'do', title: 'Render', stage: 'rendering', after: ['script'] }]);
    if (ctx.task.key === 'script') await ctx.save({ kind: 'script', name: 'script', folder: 'script', ext: 'json', data: { title: 'T' }, provider: 'test', label: 'Test' });
    return { value: 1 };
  });
  const o = new Orchestrator({ queue: new LocalQueue(), agents }); await o.start();
  fs.mkdirSync(config.projects, { recursive: true });
  const srv = createApp({ movies: { routes: movieRoutes(o), files: config.projects } } as any).listen(0, '127.0.0.1'); await new Promise((ok) => srv.once('listening', ok));
  base = `http://127.0.0.1:${(srv.address() as any).port}`; close = async () => { await o.stop(); srv.closeAllConnections(); srv.close(); };
});
after(async () => { await close(); await db.stop(); });
const api = async (p: string, method = 'GET', body?: unknown, headers = {}) => { const r = await fetch(`${base}/api/movies${p}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) as any }; };

test('a film goes from brief to finished through the API', async () => {
  const made = await api('/', 'POST', { title: 'My film', prompt: 'A bear', height: 144 }); assert.equal(made.status, 201); const id = made.body._id;
  assert.equal((await api(`/${id}`)).body.project.status, 'draft'); assert.equal((await api(`/${id}/start`, 'POST', {})).status, 200); assert.equal((await api(`/${id}/start`, 'POST', {})).status, 409);
  const waiting = await until('approval', async () => { const d = (await api(`/${id}`)).body; return d.approvals.length ? d : null; });
  assert.equal(waiting.project.stages.script, 'waiting'); assert.equal(waiting.artifacts[0].label, 'Test'); assert.equal((await fetch(base + waiting.artifacts[0].url)).status, 200);
  const a = `/${id}/approvals/${waiting.approvals[0]._id}`; assert.equal((await api(a, 'POST', {})).status, 400); assert.equal((await api(a, 'POST', { approve: true })).status, 200); assert.equal((await api(a, 'POST', { approve: true })).status, 409);
  const done = await until('end', async () => { const d = (await api(`/${id}`)).body; return d.project.status === 'completed' ? d : null; }); assert.equal(done.project.progress, 100);
  const task = done.tasks.find((t: any) => t.title === 'Write').taskId; assert.equal((await api(`/${id}/tasks/${task}/retry`, 'POST', {})).status, 409);
  const { logs } = (await api(`/${id}/logs`)).body; assert.ok(logs.length > 3); assert.equal((await api(`/${id}/logs?after=${logs.at(-1)._id}`)).body.logs.length, 0);
  const agents = (await api('/agents')).body; assert.equal(agents.agents.length, 16); assert.ok(agents.providers.length > 8);
  // Another film cannot be reached through this one.
  const other = (await api('/', 'POST', { prompt: 'Another' })).body._id; assert.equal((await api(`/${other}/tasks/${task}/retry`, 'POST', { force: true })).status, 404);
  assert.equal((await api(`/${id}`, 'DELETE')).status, 200); assert.equal((await api(`/${id}`)).status, 404); assert.ok(fs.existsSync(path.join(process.env.MOVIE_PROJECTS_DIR!, 'my-film')), 'files stay');
});
test('bad requests are refused with a reason', async () => {
  assert.equal((await api('/', 'POST', {})).status, 400); assert.equal((await api('/', 'POST', { prompt: 'x', durationSec: 9999 })).status, 400); assert.equal((await api('/', 'POST', { prompt: 'x', height: 5 })).status, 400);
  assert.equal((await api('/not-an-id')).status, 400); assert.equal((await api('/64b000000000000000000000')).status, 404);
  assert.equal((await api('/', 'POST', { prompt: 'x' }, { Origin: 'https://evil.example' })).status, 403);
  assert.ok((await fetch(`${base}/movie-files/..%2f..%2fetc%2fpasswd`)).status >= 400);
});
