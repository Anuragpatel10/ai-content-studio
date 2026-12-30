/** Structured answers from the AI chosen in the studio's settings (server/src/engines/ai.js: the user's sign-in, no tools). */
import { z } from 'zod';
import { ask, madeBy, signAs, writerStatus } from '../../../server/src/engines/ai.js';
import { config } from '../config.ts';
import { used } from '../trace.ts';

/** The chosen AI cannot be used on this computer now. Agents then use their built-in rules, and say so. */
export class NoLlm extends Error {}
export type Task = 'writing' | 'pictures';
export async function llmReady(task: Task = 'writing') {
  if (config.llm === 'off') return { ready: false, note: 'Turned off (MOVIE_LLM=off)' };
  const s = await writerStatus(task);
  return s.state === 'ready' ? { ready: true, note: `${s.name}: ${s.model}` } : { ready: false, note: s.state === 'signin' ? `${s.name} is not signed in. ${s.login}` : s.state === 'missing' ? `${s.name} is not installed` : `${s.name} did not answer` };
}
/** The claude command refuses tuples (`prefixItems`), so [x, y, z] is described as a list of three numbers. zod still checks the answer. */
export function plainArrays(x: any): any {
  if (Array.isArray(x)) return x.map(plainArrays);
  if (!x || typeof x !== 'object') return x;
  const { prefixItems, ...rest } = x;
  const out = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, plainArrays(v)]));
  return Array.isArray(prefixItems) ? { ...out, items: plainArrays(prefixItems[0]), minItems: prefixItems.length, maxItems: prefixItems.length } : out;
}
export async function think<T extends z.ZodType>(r: { task?: Task; system: string; prompt: string; schema: T; effort?: string; timeoutMs?: number; signal: AbortSignal; check?: (x: z.output<T>) => string[] }): Promise<z.output<T>> {
  const state = await llmReady(r.task);
  if (!state.ready) throw new NoLlm(state.note);
  const { $schema, ...schema } = plainArrays(z.toJSONSchema(r.schema, { io: 'input' })) as Record<string, unknown>;
  let prompt = r.prompt;
  for (let turn = 1; ; turn++) {
    const raw = await ask({ task: r.task, system: r.system, prompt, schema, effort: r.effort ?? 'medium', timeoutMs: r.timeoutMs ?? 8 * 60_000, signal: r.signal }).catch((e) => { used(state.note); throw e; });
    used(madeBy(raw)?.name ?? state.note);
    const out = r.schema.safeParse(raw);
    const problems = out.success ? r.check?.(out.data) ?? [] : out.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    if (out.success && !problems.length) return signAs(out.data, madeBy(raw)) as z.output<T>;
    if (turn === 2) throw new Error(`The AI's answer was not usable: ${problems.slice(0, 5).join('; ')}`);
    prompt = `${r.prompt}\n\nYour last answer was:\n${JSON.stringify(raw)}\n\nIt has these problems. Return the whole answer again with them fixed:\n${problems.slice(0, 20).map((p) => `- ${p}`).join('\n')}`;
  }
}
