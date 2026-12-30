/** A film that is stopped at any step of saving ends the same as one that was never stopped, and a paid clip is not paid for twice. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { server, testDb, until } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>; let uri = '';
before(async () => { db = await testDb('crash'); const { default: mongoose } = await import('mongoose'); const c = mongoose.connection; uri = `mongodb://${c.host}:${c.port}`; });
after(() => db.stop());

function run(name: string, at = 0) {
  return new Promise<{ code: number | null; signal: string | null; out: string; err: string }>((ok) => {
    const p = spawn(process.execPath, [path.join(import.meta.dirname, 'crash-film.ts')], { env: { ...process.env, CRASH_AT: String(at), CRASH_DB: `${uri}/${name}`, MOVIE_PROJECTS_DIR: path.join(db.tmp, name) } });
    let out = ''; let err = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    const slow = setTimeout(() => p.kill('SIGKILL'), 60_000);
    p.on('close', (code, signal) => { clearTimeout(slow); ok({ code, signal, out, err }); });
  });
}
test('a film that is killed after any step of saving ends the same as one that was not', { timeout: 300_000 }, async (t) => {
  const whole = await run('whole'); assert.equal(whole.code, 0, whole.err); const { steps, result } = JSON.parse(whole.out);
  assert.equal(result.film, 'completed'); assert.ok(steps > 50, `${steps} steps`); assert.equal(result.waiting, 0);
  const todo = Array.from({ length: steps }, (_, i) => i + 1); const bad: string[] = []; let killed = 0;
  await Promise.all(Array.from({ length: Math.max(2, Math.min(6, os.availableParallelism() - 2)) }, async () => {
    for (let n = todo.shift(); n; n = todo.shift()) {
      const first = await run(`at${n}`, n); if (first.signal === 'SIGKILL') killed++; else if (first.code) { bad.push(`step ${n}, before the crash: ${first.err}`); continue; }
      const again = await run(`at${n}`); if (again.code) { bad.push(`step ${n}: ${again.err.slice(0, 600)}`); continue; }
      try { assert.deepEqual(JSON.parse(again.out).result, result); } catch (e) { bad.push(`step ${n}: ${(e as Error).message}`); }
    }
  }));
  t.diagnostic(`${steps} steps, ${killed} crashes`); assert.ok(killed >= steps - 5, `only ${killed} of ${steps} were killed`); // the number of steps differs a little from run to run
  assert.equal(bad.length, 0, `${bad.length} of ${steps} differ:\n${bad.slice(0, 5).join('\n\n')}`);
});

test('a file whose record was not written is taken over, a half-written one is left alone', async () => {
  const { saveArtifact } = await import('../src/storage.ts'); const { Project, ARTIFACTS } = await import('../src/db.ts');
  const p = (await Project.create({ slug: 'orphan', title: 'x', prompt: 'x' } as any)).toObject() as any; const dir = path.join(process.env.MOVIE_PROJECTS_DIR!, 'orphan', 'images'); fs.mkdirSync(dir, { recursive: true });
  const save = (bytes: string, runId: string, finishedRuns: string[] = []) => saveArtifact(p, { taskId: 't', authorized: false, runId, finishedRuns }, { kind: 'image', name: 'a', folder: 'images', ext: 'txt', bytes, provider: 't', label: 't' });
  fs.writeFileSync(path.join(dir, 'a.v1.txt'), 'whole'); assert.equal((await save('whole', 'r1')).version, 1);
  fs.writeFileSync(path.join(dir, 'a.v2.txt'), 'ha'); assert.equal((await save('half', 'r2')).version, 3); assert.equal(fs.readFileSync(path.join(dir, 'a.v2.txt'), 'utf8'), 'ha');
  assert.equal((await save('half', 'r3')).version, 3, 'r2 never ended, so its result is used again'); assert.equal((await save('half', 'r4', ['r3'])).version, 4, 'r3 ended: doing it again is a new version');
  assert.equal(await ARTIFACTS.image.countDocuments({ project: p._id }), 3); assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.part')), []);
});

// --- Paid clips ----------------------------------------------------------------------------------------------------
async function paid(kind: 'runway' | 'gemini') {
  const { ffmpeg } = await import('../src/ffmpeg.ts'); const V = await import('../src/providers/video.ts'); const { Lost } = await import('../src/errors.ts');
  const f = path.join(db.tmp, 'clip.mp4'); if (!fs.existsSync(f)) await ffmpeg(['-f', 'lavfi', '-i', 'testsrc=size=64x64:rate=24:duration=1', '-pix_fmt', 'yuv420p', f]);
  const state = { ready: false, silent: false, broken: false }; let url = '';
  const s = await server((q, _b, r) => {
    const json = (x: unknown) => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(x)); };
    if (q.url!.includes('.mp4') || q.url!.includes(':download')) { r.writeHead(200); return r.end(fs.readFileSync(f)); }
    if (q.method === 'POST') { if (state.silent) return; return json(kind === 'runway' ? { id: 'job-1' } : { id: 'v1', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'video', uri: 'https://x/files/abc' }] }] }); }
    if (q.method === 'DELETE') { r.writeHead(204); return r.end(); }
    if (state.broken) { r.writeHead(503); return r.end(); }
    return json(kind === 'runway' ? { status: state.ready ? 'SUCCEEDED' : 'RUNNING', output: [`${url}/o.mp4`], cost: { credits: 36 } } : { state: state.ready ? 'ACTIVE' : 'PROCESSING' });
  }); url = s.url;
  Object.assign(process.env, { MOVIE_VIDEO_PROVIDER: kind, MOVIE_VIDEO_POLL_MS: '5', RUNWAYML_API_SECRET: 'k', RUNWAY_URL: url, GEMINI_API_KEY: 'k', GEMINI_URL: `${url}/v1beta` });
  let kept: any = null; const costs: any[] = []; let n = 0;
  /** One run of the task; what `kept` holds is what the database holds. */
  const start = (stop = new AbortController()) => ({ stop, done: V.VIDEO_PROVIDERS[kind].generate({ prompt: 'x', seconds: 3, width: 1280, height: 720, fps: 24, seed: ++n, to: path.join(db.tmp, `${kind}${n}.mp4`) }, { signal: stop.signal, progress() {}, log() {}, cost: async (c) => { costs.push(c); }, paid: { now: kept, async save(j) { kept = structuredClone(j); this.now = j; } } }) });
  return { s, state, costs, start, Lost, kept: () => kept, put: (j: any) => { kept = j; }, sent: () => s.seen.filter((x) => x.method === 'POST').length, deleted: () => s.seen.filter((x) => x.method === 'DELETE').length };
}
for (const kind of ['runway', 'gemini'] as const) {
  test(`${kind}: after a restart the same clip is followed, and paid once`, async () => {
    const x = await paid(kind); const one = x.start(); await until('the job', async () => x.kept()?.state === 'started' && (kind === 'runway' || x.kept().counted));
    one.stop.abort(new x.Lost('shutting down', true)); await assert.rejects(one.done, /shutting down/);
    assert.equal(x.deleted(), 0, 'the job goes on'); assert.equal(x.kept().state, 'started');
    x.state.ready = true; process.env.MOVIE_VIDEO_PROVIDER = 'none'; // it is paid, whatever the settings say now
    const out = await x.start().done; assert.ok(fs.existsSync(out.file)); assert.equal(x.sent(), 1); assert.equal(x.costs.length, 1); x.s.close();
  });
  test(`${kind}: a crash while the clip is sent counts its price and does not send it again by itself`, async () => {
    const x = await paid(kind); x.state.silent = true; const lost = x.start(); lost.done.catch(() => {}); await until('sending', async () => x.sent() === 1); const note = structuredClone(x.kept()); assert.equal(note.state, 'sending');
    lost.stop.abort(new Error('end of this run')); await assert.rejects(lost.done); x.costs.length = 0; x.put(note); x.state.silent = false; x.state.ready = true; // as the crash left it
    await assert.rejects(x.start().done, /may have been charged.*Retry/); assert.equal(x.sent(), 1); assert.equal(x.costs.length, 1);
    await x.start().done; assert.equal(x.sent(), 2, 'a person asked for it again'); x.s.close();
  });
}
test('runway: a cancel by a person still cancels the job there, and an outage does not', async () => {
  const x = await paid('runway'); const one = x.start(); await until('the job', async () => x.kept()?.state === 'started'); one.stop.abort(new x.Lost('cancelled')); await assert.rejects(one.done, /cancelled/);
  assert.equal(x.deleted(), 1); assert.equal(x.costs.length, 1); assert.equal(x.kept(), null);
  x.state.broken = true; await assert.rejects(x.start().done, /503/); assert.equal(x.deleted(), 1); assert.equal(x.kept().state, 'started');
  x.state.broken = false; x.state.ready = true; await x.start().done; assert.equal(x.sent(), 2, 'one for each clip'); assert.equal(x.costs.length, 2); x.s.close();
});
