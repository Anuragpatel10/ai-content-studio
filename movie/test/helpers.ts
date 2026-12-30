import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { action } from '../src/agents/base.ts';
import type { Agent, Context, Problem } from '../src/agents/base.ts';
import { AGENT_IDS } from '../src/contracts.ts';
import type { AgentId, Lane } from '../src/contracts.ts';

export async function testDb(name: string) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `movie-test-${name}-`));
  process.env.MOVIE_PROJECTS_DIR = path.join(tmp, 'projects');
  process.env.MOVIE_LIBRARY_DIR = path.join(tmp, 'library');
  process.env.POLYHAVEN_URL = 'http://127.0.0.1:9'; process.env.MOVIE_LLM = 'off'; process.env.VOICE_ENGINE = 'silent'; process.env.AUDIO_DIR = path.join(tmp, 'audio'); process.env.VOICE_MODELS_DIR = path.join(tmp, 'speech'); process.env.UPLOADS_DIR = path.join(tmp, 'uploads');
  const { MongoMemoryServer } = await import('mongodb-memory-server-core');
  const { default: mongoose } = await import('mongoose');
  const mongo = await MongoMemoryServer.create({ binary: { downloadDir: path.resolve(import.meta.dirname, '../../server/.data/bin') } });
  await mongoose.connect(mongo.getUri('movie_test'));
  return { tmp, stop: async () => { await mongoose.disconnect(); await mongo.stop(); fs.rmSync(tmp, { recursive: true, force: true }); } };
}
export async function until<T>(what: string, f: () => Promise<T | null | undefined | false>, ms = 15_000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end;) { const x = await f(); if (x) return x; await new Promise((ok) => setTimeout(ok, 25)); }
  throw new Error(`Waited too long for: ${what}`);
}
type Work = (input: any, ctx: Context) => Promise<any>;
/** All agents with one action, "do", whose behaviour the test decides. */
export function fakeAgents(work: Work, o: { attempts?: number; backoffMs?: number; timeoutMs?: number; lane?: (id: AgentId) => Lane; problems?: (output: any) => Problem[]; /** The creative brief that every film begins with. Most tests are about what comes after it. */ brief?: Work } = {}) {
  return Object.fromEntries(AGENT_IDS.map((id): [AgentId, Agent] => [id, {
    id, name: id, responsibilities: ['test'], tools: [], retry: { attempts: o.attempts ?? 3, backoffMs: o.backoffMs ?? 5 }, lane: () => o.lane?.(id) ?? 'cpu',
    actions: { 'write-brief': action({ input: z.any(), output: z.any(), timeoutMs: 5000, run: o.brief ?? (async () => ({})) }), do: action({ problems: o.problems, input: z.object({}).passthrough(), output: z.object({ value: z.any() }), timeoutMs: o.timeoutMs ?? 10_000, run: work }), 'plan-production': action({ input: z.any(), output: z.any(), timeoutMs: 5000, run: work }) },
  }])) as Record<AgentId, Agent>;
}
/** Approve the brief of a film that asks for it, as a person would. */
export async function passBrief(orch: { decide(p: unknown, a: unknown, yes: boolean): Promise<void> }, id: unknown) {
  const { Approval } = await import('../src/db.ts');
  const a = await until('the brief', () => Approval.findOne({ project: id as any, gate: 'creative-brief', status: 'pending' }).lean()); await orch.decide(id, a._id, true);
}
export async function server(handler: (q: http.IncomingMessage, body: Buffer, s: http.ServerResponse) => void) {
  const seen: { method: string; url: string; body: Buffer; headers: http.IncomingHttpHeaders }[] = [];
  const srv = http.createServer((q, s) => { const c: Buffer[] = []; q.on('data', (d) => c.push(d)).on('end', () => { const body = Buffer.concat(c); seen.push({ method: q.method!, url: q.url!, body, headers: q.headers }); handler(q, body, s); }); });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(srv.address() as any).port}`, seen, close: () => { srv.closeAllConnections(); srv.close(); } };
}
/** The smallest useful GLB: one triangle. */
export function tinyGlb({ clip = false, image }: { clip?: boolean; image?: object } = {}) {
  const pos = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer); const times = Buffer.from(new Float32Array([0, 1]).buffer); const moves = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0]).buffer);
  const bin = Buffer.concat(clip ? [pos, times, moves] : [pos]);
  const j: any = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'tri', mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], buffers: [{ byteLength: bin.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }] };
  if (clip) { j.bufferViews.push({ buffer: 0, byteOffset: 36, byteLength: 8 }, { buffer: 0, byteOffset: 44, byteLength: 24 }); j.accessors.push({ bufferView: 1, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] }, { bufferView: 2, componentType: 5126, count: 2, type: 'VEC3' }); j.animations = [{ name: 'walk', samplers: [{ input: 1, output: 2 }], channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }] }]; }
  if (image) j.images = [image];
  let text = JSON.stringify(j); while (text.length % 4) text += ' ';
  const head = Buffer.alloc(20); head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + text.length + 8 + bin.length, 8); head.writeUInt32LE(text.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  const mid = Buffer.alloc(8); mid.writeUInt32LE(bin.length, 0); mid.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, Buffer.from(text), mid, bin]);
}
