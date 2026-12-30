/**
 * Notes about one run of a task. The provider adapters and the GPU lock add to them without knowing the task: whatever happens inside `traced` belongs to it.
 * Outside a task, such as in Voice Studio, nothing is noted.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export interface Trace { providers: string[]; gpuWaitMs: number; vram: { peakGb: number; totalGb: number } | null }
export const newTrace = (): Trace => ({ providers: [], gpuWaitMs: 0, vram: null });
const store = new AsyncLocalStorage<Trace>();
export const traced = <T>(t: Trace, work: () => T): T => store.run(t, work);
export const tracing = () => !!store.getStore();

/** Which service or model is asked, noted before the answer, so that a failed run names it too. */
export function used(provider: string) { const t = store.getStore(); if (t && provider && !t.providers.includes(provider)) t.providers.push(provider); }
export function waitedForGpu(ms: number) { const t = store.getStore(); if (t) t.gpuWaitMs += ms; }
/** Memory in use on the whole card, also by other programs: the driver does not say it for each program in WSL. */
export function sawVram(g: { totalGb: number; freeGb: number } | null) {
  const t = store.getStore(); if (!t || !g) return;
  t.vram = { peakGb: Math.max(t.vram?.peakGb ?? 0, Math.round((g.totalGb - g.freeGb) * 10) / 10), totalGb: Math.round(g.totalGb * 10) / 10 };
}
