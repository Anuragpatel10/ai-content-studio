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
/** No answer came, but the request may have arrived. */
export const unanswered = (e: unknown) => /did not answer/.test(String((e as Error)?.message)) && !/ECONNREFUSED|ENOTFOUND|EAI_AGAIN/.test(String((e as Error).message));
/** What a local server says about its work: its answer, null when it does not know (any more) or is not running, undefined when it cannot be told now. */
export async function ask(url: string, headers: Record<string, string> = {}): Promise<any> {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(5000) });
    if (res.status === 404) return null;
    return await res.json().catch(() => undefined);
  } catch (e) { return ['ECONNREFUSED', 'ENOTFOUND'].includes((e as any).cause?.code) ? null : undefined; }
}
export const reachable = async (url: string) => { try { return (await fetch(url, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; } };
