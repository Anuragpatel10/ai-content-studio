/** Trying again cannot help: bad input, a missing tool, a refused request. */
export class FatalError extends Error {}
/** A run was interrupted: that is no failure of the task. `resumes`: the studio is only closing, and the same task goes on after the next start. */
export class Lost extends Error { resumes: boolean; constructor(why: string, resumes = false) { super(why); this.resumes = resumes; } }
/** The graphics card went to another job, because this one gave no sign of life for too long. The work is stopped and can be done again. */
export class GpuLost extends Error { override name = 'GpuLost'; }
/** Carries an HTTP status, like HttpError in the server. */
export class MovieError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 2000);
export const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((ok, no) => {
  if (signal?.aborted) return no(signal.reason);
  const stop = () => { clearTimeout(t); no(signal!.reason); };
  const t = setTimeout(() => { signal?.removeEventListener('abort', stop); ok(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});
