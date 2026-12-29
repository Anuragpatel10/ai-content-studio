/** Small fetch helper for the provider adapters: clear messages, and a sign of whether trying again can help. */
import { FatalError } from '../errors.ts';
export async function call(name: string, url: string, { signal, timeoutMs = 60_000, ...init }: RequestInit & { signal?: AbortSignal | null; timeoutMs?: number } = {}) {
  let res: Response;
  try { res = await fetch(url, { ...init, signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]) }); } catch (e) {
    if (signal?.aborted) throw signal.reason;
    throw new Error(`${name} did not answer at ${new URL(url).origin} (${(e as any).cause?.code ?? (e as Error).message})`);
  }
  if (res.ok) return res;
  const body = (await res.text().catch(() => '')).slice(0, 300);
  const message = `${name} answered ${res.status}: ${body || res.statusText}`;
  if (res.status >= 400 && res.status < 500 && ![408, 409, 425, 429].includes(res.status)) throw new FatalError(message);
  throw new Error(message);
}
export const reachable = async (url: string) => { try { return (await fetch(url, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; } };
