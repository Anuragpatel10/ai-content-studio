/**
 * One heavy GPU job at a time, and only when enough video memory is free. The lock is in MongoDB, so it also holds between worker processes.
 * Cloud providers do not take it.
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.ts';
import { Lock } from './db.ts';
import { FatalError, sleep } from './errors.ts';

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

const LEASE = 30_000;
export interface GpuRequest { vramGb: number; note: string; signal: AbortSignal; onWait?: (why: string) => void; /** Give memory back, such as unloading ComfyUI's models. */ release?: () => Promise<void> }

export async function withGpu<T>(r: GpuRequest, work: () => Promise<T>, { probe = probeGpu, pollMs = 2000, patienceMs = 20 * 60_000 } = {}): Promise<T> {
  const gpu = await probe();
  if (gpu && r.vramGb > gpu.totalGb) throw new FatalError(`${r.note} needs about ${r.vramGb} GB of video memory and ${gpu.name} has ${gpu.totalGb.toFixed(1)} GB. Use a smaller model or a cloud provider.`);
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
    const mine = await Lock.findOneAndUpdate({ _id: 'gpu', until: { $lt: now } }, { owner, note: r.note, until: new Date(Date.now() + LEASE) }, { upsert: true, returnDocument: 'after' })
      .lean().catch((e: any) => { if (e.code === 11000) return null; throw e; }); // the lock exists and is still held
    if (mine?.owner === owner) break;
    await waitFor(`waiting for ${(await Lock.findById('gpu').lean())?.note ?? 'another job'}`);
  }
  const beat = setInterval(() => { Lock.updateOne({ _id: 'gpu', owner }, { until: new Date(Date.now() + LEASE) }).catch(() => {}); }, LEASE / 3);
  try {
    for (;;) {
      const g = await probe();
      if (!g || g.freeGb - config.vramReserveGb >= r.vramGb || g.freeGb >= g.totalGb * 0.9) break;
      // A local server may hold its models between jobs: ask it to let go before waiting for others.
      await r.release?.().catch(() => {});
      await waitFor(`needs ${r.vramGb} GB of video memory, ${g.freeGb.toFixed(1)} GB is free`);
    }
    return await work();
  } finally {
    clearInterval(beat);
    await r.release?.().catch(() => {});
    await Lock.updateOne({ _id: 'gpu', owner }, { until: new Date(0) }).catch(() => {});
  }
}
export const gpuHolder = async () => { const l = await Lock.findById('gpu').lean(); return l && l.until > new Date() ? l.note : null; };
