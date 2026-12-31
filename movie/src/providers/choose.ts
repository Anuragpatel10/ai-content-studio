/**
 * Which tool `auto` takes, and why. Only for tools that are ready and free of charge: one that a person named is never replaced, and a paid one is not in this list.
 * Quality comes first. Memory, heat and speed decide only between tools of the same quality, because a card cools down and memory comes free, but a film keeps its pictures.
 */
import mongoose from 'mongoose';
import { settings } from '../../../server/src/core/models.js';
import { config } from '../config.ts';
import { TaskRun } from '../db.ts';
import type { RunDoc } from '../db.ts';
import { messageOf } from '../errors.ts';
import { gpuHolder, probeGpu } from '../gpu.ts';
import type { Gpu } from '../gpu.ts';

export type Choosable = 'image' | 'image-to-3d' | 'video';
/** Best first. The number is the quality: equal ones may take each other's place, and 0 only stands in when no real tool is ready. */
export const QUALITY: Record<Choosable, Record<string, number>> = { image: { comfyui: 2, claude: 1, card: 0 }, 'image-to-3d': { trellis2: 2, hunyuan3d: 1, trellis: 1, procedural: 0 }, video: { comfyui: 1 } };
/** This many failures in a row, the last one within `REST_MS`, and another tool gets its turn. */
const FAILS = 2; const REST_MS = 6 * 3600_000;
/** Speed counts from this many finished jobs of both, and only for a clear difference. */
const ENOUGH = 3; const FASTER = 1.5;
/** Work on the card stops at the limit of the settings. This close to it, a tool that does not need the card is better. */
const WARM = 5;
const RECENT = 20;

export interface Candidate { id: string; name: string; ready: boolean; /** Video memory it needs on the card of this computer; 0 when it does not use it. */ gpuGb: number }
export interface Measured { done: number; failed: number; /** Failures since the last job that worked. */ row: number; lastFailed: Date | null; /** The middle one of the finished jobs, without the wait for the card. */ typicalMs: number | null; /** Of the whole card, all programs together. */ peakGb: number | null; totalGb: number | null }
export interface Known { measured: Record<string, Measured>; card: Gpu | null; /** The studio itself has the card now, so its memory comes free by itself. */ busy: boolean; limit: number | null; /** What this film was made with until now. */ film: string | null; now?: number }
export interface Choice { id: string; why: string; /** A tool that would normally be taken was passed over. */ passed: boolean }

export const NAMED = 'You chose it in the settings file.';
export const ONLY = 'It is the only tool of its kind that is ready.';
const gb = (n: number) => `${Math.round(n * 10) / 10} GB`;
const time = (ms: number) => (ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} seconds` : `${Math.round(ms / 60_000)} minutes`);
const both = (list: string[]) => list.map((x) => `${x}.`).join(' ');

/** The rules, without looking anything up. Null: there is no tool at all. */
export function decide(category: Choosable, all: Candidate[], k: Known): Choice | null {
  const quality = QUALITY[category]; const order = Object.keys(quality);
  const list = all.filter((c) => c.ready && c.id in quality).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const real = list.filter((c) => quality[c.id] > 0);
  if (!real.length) return list[0] ? { id: list[0].id, why: 'It stands in, because no better tool is ready.', passed: false } : null;
  const trouble = (c: Candidate) => {
    const m = k.measured[c.id];
    if (k.card && c.gpuGb > k.card.totalGb) return `${c.name} needs about ${gb(c.gpuGb)} of graphics memory and this card has ${gb(k.card.totalGb)}`;
    if (m && m.row >= FAILS && m.lastFailed && (k.now ?? Date.now()) - +m.lastFailed < REST_MS) return `${c.name} failed the last ${m.row} times`;
    return null;
  };
  const wait = (c: Candidate) => {
    if (!c.gpuGb || !k.card) return null;
    if (k.limit && k.card.temp && k.card.temp >= k.limit - WARM) return `The graphics card is ${k.card.temp}°C, close to its limit of ${k.limit}°C, and ${c.name} would heat it more`;
    // The same rule as in withGpu, which would let it wait.
    if (!k.busy && k.card.freeGb - config.vramReserveGb < c.gpuGb && k.card.freeGb < k.card.totalGb * 0.9) return `${c.name} needs about ${gb(c.gpuGb)} of graphics memory and ${gb(k.card.freeGb)} is free`;
    return null;
  };
  const good = real.filter((c) => !trouble(c));
  if (!good.length) return { id: real[0].id, why: `${trouble(real[0])}. No other tool of its kind works better now.`, passed: false };
  const bad = (until: Candidate) => real.filter((c) => c !== until && (c.id === k.film || real.indexOf(c) < real.indexOf(until))).map(trouble).filter((x) => x !== null);
  const kept = good.find((c) => c.id === k.film);
  if (kept) return { id: kept.id, why: 'This film already uses it, and its parts should match.', passed: false };
  const equal = good.filter((c) => quality[c.id] === quality[good[0].id]);
  const free = equal.filter((c) => !wait(c)); const from = free.length ? free : equal;
  const speed = (c: Candidate) => { const m = k.measured[c.id]; return m && m.done >= ENOUGH ? m.typicalMs : null; };
  const first = from[0]; const slow = speed(first);
  const quick = slow == null ? null : from.slice(1).filter((c) => speed(c) != null && speed(c)! * FASTER <= slow).sort((a, b) => speed(a)! - speed(b)!)[0];
  const pick = quick ?? first;
  const why = [...bad(pick), ...equal.slice(0, equal.indexOf(first)).map(wait).filter((x) => x !== null), ...(quick ? [`It usually takes ${time(speed(quick)!)}, and ${first.name} takes ${time(slow!)}`] : [])];
  if (why.length) return { id: pick.id, why: both(why), passed: true };
  return { id: pick.id, why: real.length === 1 ? ONLY : 'It is the first choice of the tools that are ready.', passed: false };
}

/** What the last jobs of a tool say. Jobs that a person stopped, or a restart, say nothing about it. */
export function measure(runs: Pick<RunDoc, 'status' | 'ms' | 'gpuWaitMs' | 'vram' | 'startedAt' | 'finishedAt'>[]): Measured {
  const list = runs.filter((r) => ['done', 'failed'].includes(r.status)).sort((a, b) => +b.startedAt - +a.startedAt);
  const done = list.filter((r) => r.status === 'done'); const times = done.map((r) => Math.max(0, r.ms - r.gpuWaitMs)).sort((a, b) => a - b);
  const ok = list.findIndex((r) => r.status === 'done'); const bad = list.find((r) => r.status === 'failed'); const cards = list.flatMap((r) => (r.vram ? [r.vram] : []));
  return { done: done.length, failed: list.length - done.length, row: ok < 0 ? list.length : ok, lastFailed: bad ? bad.finishedAt ?? bad.startedAt : null, typicalMs: times.length ? times[Math.floor((times.length - 1) / 2)] : null, peakGb: cards.length ? Math.max(...cards.map((v) => v.peakGb)) : null, totalGb: cards[0]?.totalGb ?? null };
}
const connected = () => mongoose.connection.readyState === 1;
export async function measured(category: Choosable, ids = Object.keys(QUALITY[category])): Promise<Record<string, Measured>> {
  if (!connected()) return {};
  const one = async (id: string) => [id, measure(await TaskRun.find({ 'tool.category': category, 'tool.id': id, status: { $in: ['done', 'failed'] } }).sort({ startedAt: -1 }).limit(RECENT).select('status ms gpuWaitMs vram startedAt finishedAt').lean<RunDoc[]>())] as const;
  return Object.fromEntries((await Promise.all(ids.map(one))).filter(([, m]) => m.done + m.failed));
}
/** Asked for every task that can start, so the driver is not asked each time. */
let seen: { at: number; card: Promise<Gpu | null> } | null = null;
const card = () => { if (!seen || Date.now() - seen.at > 5000) seen = { at: Date.now(), card: probeGpu() }; return seen.card; };

/** Look up what is known and decide. When that fails, the usual order holds: a film never stops because of a measurement. */
export async function choose(category: Choosable, list: Candidate[], film?: unknown): Promise<Choice | null> {
  const nothing: Known = { measured: {}, card: null, busy: false, limit: null, film: null };
  const real = list.filter((c) => c.ready && QUALITY[category][c.id] > 0);
  if (real.length < 2 || !connected()) return decide(category, list, nothing);
  try {
    const gpu = real.some((c) => c.gpuGb);
    const [m, g, holder, set, last] = await Promise.all([
      measured(category, real.map((c) => c.id)), gpu ? card() : null, gpu ? gpuHolder() : null, gpu ? settings() : null,
      film ? TaskRun.findOne({ project: film as any, 'tool.category': category, status: 'done' }).sort({ startedAt: -1 }).select('tool').lean<RunDoc>() : null,
    ]);
    return decide(category, list, { measured: m, card: g, busy: !!holder, limit: set?.protection?.gpuLimit ?? null, film: last?.tool?.id ?? null });
  } catch (e) { console.error('[movie] choice of a tool', messageOf(e)); return decide(category, list, nothing); }
}
