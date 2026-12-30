/**
 * One heavy GPU job at a time, and only when enough video memory is free. The lock is in MongoDB, so it also holds between worker processes.
 * Cloud providers do not take it.
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.ts';
import { Lock } from './db.ts';
import { FatalError, GpuLost, sleep } from './errors.ts';
import { sawVram, tracing, waitedForGpu } from './trace.ts';

const run = promisify(execFile);
export interface Gpu { name: string; totalGb: number; freeGb: number }
export type GpuProbe = () => Promise<Gpu | null>;
export const probeGpu: GpuProbe = async () => {
  for (const bin of ['nvidia-smi', '/usr/lib/wsl/lib/nvidia-smi']) {
    try {
      const { stdout } = await run(bin, ['--query-gpu=name,memory.total,memory.free', '--format=csv,noheader,nounits'], { timeout: 5000 });
      const [name, total, free] = stdout.trim().split('\n')[0].split(',').map((s) => s.trim());
      if (Number(total) > 0) return { name, totalGb: Number(total) / 1024, freeGb: Number(free) / 1024 };
    } catch { /* try the next path */ }
  }
  return null;
};

/** The model that works on the card for a job of this process, so that nobody here takes its memory away meanwhile. */
let here: { owner: string; uses?: string } | null = null;
export const usedHere = (model: string) => here?.uses === model;

export interface GpuRequest { /** A function is asked again on every look: a model that was loaded may be gone after waiting. */ vramGb: number | (() => number); note: string; signal: AbortSignal; /** Which model this process loads for it. */ uses?: string; onWait?: (why: string) => void; /** Give memory back, such as unloading ComfyUI's models. */ release?: () => Promise<void> }

/** `work` must stop when its signal does: that also happens when the lock is lost, and then another job already has the card. */
export async function withGpu<T>(r: GpuRequest, work: (signal: AbortSignal) => Promise<T>, { probe = probeGpu, pollMs = 2000, sampleMs = 2000, patienceMs = 20 * 60_000, leaseMs = config.gpuLeaseMs } = {}): Promise<T> {
  const need = () => (typeof r.vramGb === 'function' ? r.vramGb() : r.vramGb);
  const fits = (g: Gpu | null) => { if (g && need() > g.totalGb) throw new FatalError(`${r.note} needs about ${need()} GB of video memory and ${g.name} has ${g.totalGb.toFixed(1)} GB. Use a smaller model or a cloud provider.`); };
  fits(await probe());
  const owner = randomUUID();
  const started = Date.now();
  let said = '';
  const waitFor = async (why: string) => {
    if (why !== said) { said = why; r.onWait?.(why); }
    if (Date.now() - started > patienceMs) throw new Error(`The GPU did not become free: ${why}`);
    await sleep(pollMs, r.signal);
  };
  for (;;) {
    r.signal.throwIfAborted();
    const now = new Date();
    const mine = await Lock.findOneAndUpdate({ _id: 'gpu', until: { $lt: now } }, { owner, note: r.note, until: new Date(Date.now() + leaseMs) }, { upsert: true, returnDocument: 'after' })
      .lean().catch((e: any) => { if (e.code === 11000) return null; throw e; }); // the lock exists and is still held
    if (mine?.owner === owner) break;
    await waitFor(`waiting for ${(await Lock.findById('gpu').lean())?.note ?? 'another job'}`);
  }
  here = { owner, uses: r.uses };
  const lost = new AbortController(); const signal = AbortSignal.any([r.signal, lost.signal]);
  let renewed = Date.now(); let waiting = true; let watch: NodeJS.Timeout | undefined;
  const beat = setInterval(async () => {
    // Only the owner matters: after a sleep the lease has run out, but when nobody took the card it is simply renewed.
    const at = Date.now(); const mine = await Lock.updateOne({ _id: 'gpu', owner }, { until: new Date(at + leaseMs) }).then((x) => x.matchedCount > 0, () => null);
    if (mine) renewed = at;
    else if (mine === false || Date.now() - renewed > leaseMs) lost.abort(new GpuLost('The graphics card went to another job, because this one gave no sign of life. It has to start again.'));
  }, leaseMs / 3);
  try {
    for (;;) {
      signal.throwIfAborted();
      const g = await probe(); fits(g);
      if (!g || g.freeGb - config.vramReserveGb >= need() || g.freeGb >= g.totalGb * 0.9) break;
      // A local server may hold its models between jobs: ask it to let go before waiting for others.
      await r.release?.().catch(() => {});
      await waitFor(`needs ${need()} GB of video memory, ${g.freeGb.toFixed(1)} GB is free`);
    }
    signal.throwIfAborted();
    waiting = false; waitedForGpu(Date.now() - started);
    if (!tracing()) return await work(signal);
    let asking = false; const look = async () => { if (asking) return; asking = true; try { sawVram(await probe()); } catch { /* only a note */ } finally { asking = false; } };
    watch = setInterval(look, sampleMs);
    try { return await work(signal); } finally { if (!signal.aborted) await look(); } // once more while the model is still loaded: a short job ends before the first look
  } catch (e) {
    throw lost.signal.aborted && !r.signal.aborted ? lost.signal.reason : e;
  } finally {
    clearInterval(beat); clearInterval(watch);
    if (waiting) waitedForGpu(Date.now() - started);
    if (here?.owner === owner) here = null;
    await r.release?.().catch(() => {});
    await Lock.updateOne({ _id: 'gpu', owner }, { until: new Date(0) }).catch(() => {});
  }
}
export const gpuHolder = async () => { const l = await Lock.findById('gpu').lean(); return l && l.until > new Date() ? l.note : null; };
