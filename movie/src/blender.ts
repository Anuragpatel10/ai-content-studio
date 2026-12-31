/** Runs a Blender worker script with a JSON request and returns its JSON result. */
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { blenderBin, MOVIE, toolEnv } from './config.ts';
import { FatalError } from './errors.ts';

export type Worker = 'procedural' | 'process_model' | 'rig' | 'animate' | 'preview' | 'cutout';
export async function blender<T = any>(worker: Worker, request: Record<string, unknown>, { tmp, signal, log }: { tmp: string; signal: AbortSignal; log?: (m: string, level?: 'info' | 'warn') => void }): Promise<T & { warnings: string[] }> {
  const bin = blenderBin();
  if (!bin) throw new FatalError('Blender was not found. Install Blender 4.2 or newer, or set BLENDER_BIN in server/.env.');
  const req = path.join(tmp, `${worker}.request.json`); const res = path.join(tmp, `${worker}.result.json`);
  await fsp.writeFile(req, JSON.stringify(request)); await fsp.rm(res, { force: true });
  let tail = '';
  const code = await new Promise<number | null>((ok, no) => {
    const child = spawn(bin, ['-b', '--factory-startup', '--python-exit-code', '1', '--python', path.join(MOVIE, 'workers', 'blender', `${worker}.py`), '--', req, res], { env: toolEnv(), signal, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'pipe'] });
    const keep = (d: Buffer) => { tail = (tail + d).slice(-3000); };
    child.stdout.on('data', keep); child.stderr.on('data', keep);
    child.on('error', (e) => no(signal.aborted ? signal.reason : new FatalError(`Blender could not start: ${e.message}`)));
    child.on('close', ok);
  });
  signal.throwIfAborted();
  const out = JSON.parse(await fsp.readFile(res, 'utf8').catch(() => 'null'));
  if (!out) throw new Error(`Blender stopped (exit code ${code}) without a result: ${tail.trim().split('\n').slice(-4).join(' | ')}`);
  if (!out.ok) throw new Error(`Blender: ${out.error}`);
  for (const w of out.warnings ?? []) log?.(w, 'warn');
  return { ...out, warnings: out.warnings ?? [] };
}
