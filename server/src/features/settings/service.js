/** The user's settings, and the choice of AI. */
import { settings } from '../../core/models.js';
import { HttpError, TIME, pick } from '../../core/lib.js';
import { ENGINES, ask, engineState, forgetStates, viaAi } from '../../engines/ai.js';

export const getSettings = () => settings();

/** Save the settings that are given. Anything the user may not change is ignored. */
export async function changeSettings(input = {}) {
  const s = await settings();
  const b = input;
  for (const t of [b.ideaRun?.time, b.backup?.time]) if (t && !TIME.test(t)) throw new HttpError(400, 'Use a time such as 07:30');
  const ALLOW = { ideaRun: ['on', 'time'], brand: ['name', 'mark', 'colors'], ai: ['effort', 'fallback', 'research', 'compare'], protection: ['gpuLimit', 'minDiskGb', 'pauseOnBattery', 'requireReview'], backup: ['time'], appearance: ['theme', 'accent'], films: ['surfaces'] };
  for (const [group, keys] of Object.entries(ALLOW)) for (const [k, v] of Object.entries(pick(b[group], keys))) s.set(`${group}.${k}`, v);
  for (const task of ['writing', 'pictures']) for (const [k, v] of Object.entries(pick(b.ai?.[task], ['engine', 'model']))) s.set(`ai.${task}.${k}`, v);
  if (Array.isArray(b.pronunciation)) s.pronunciation = b.pronunciation.filter((p) => p?.word?.trim()).slice(0, 200).map((p) => pick(p, ['word', 'say']));
  return s.save();
}

/** Which AI is chosen, and what this computer has. `fresh` asks again, for after a sign-in. */
export async function aiChoice({ fresh = false } = {}) {
  if (fresh) forgetStates();
  const [s, ...states] = await Promise.all([settings(), ...Object.keys(ENGINES).map(engineState)]);
  return { ai: s.ai, engines: Object.values(ENGINES).map((e, i) => ({ id: e.id, name: e.name, tool: e.tool, login: e.login, env: e.env, usage: e.usage, state: states[i], model: e.model, models: e.models() })) };
}

/** One very small question, to see that an AI and model really answer. */
export async function testAi({ engine: id, model = '' } = {}, { signal } = {}) {
  const engine = Object.hasOwn(ENGINES, id) ? ENGINES[id] : null;
  if (!engine || typeof model !== 'string' || !/^$|^\w[\w.:/[\]-]{0,79}$/.test(model)) throw new HttpError(400, 'Choose an AI and a model');
  const t = Date.now();
  try {
    await viaAi(ask({ use: { engine, model: model || engine.model }, effort: 'low', timeoutMs: 90_000, signal, system: 'You check that a connection works.', prompt: 'Say hello in Hindi, in at most five words.',
      schema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' } } } }));
    return { ok: true, sec: Math.round((Date.now() - t) / 100) / 10 };
  } finally { forgetStates(); }
}
