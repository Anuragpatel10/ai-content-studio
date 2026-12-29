/** What the studio remembers. Project memories stay in their film; library memories are only numbers about tools. */
import { Memory } from './db.ts';
import type { MemoryDoc, ProjectDoc } from './db.ts';

export async function remember(m: { scope: 'project' | 'library'; project?: unknown; kind: string; key: string; value: unknown }) {
  const where = { scope: m.scope, project: (m.scope === 'project' ? m.project : null) as any, kind: m.kind, key: m.key.slice(0, 120) };
  await Memory.updateOne(where, { $set: { value: m.value } }, { upsert: true });
}
/** Decisions of a person and repairs that worked, newest last, as text for a prompt. */
export async function recallText(p: Pick<ProjectDoc, '_id'>): Promise<string> {
  const list = (await Memory.find({ scope: 'project', project: p._id as any, kind: { $in: ['decision', 'lesson'] } }).sort({ updatedAt: -1 }).limit(12).lean<MemoryDoc[]>()).reverse();
  if (!list.length) return '';
  await Memory.updateMany({ _id: { $in: list.map((x) => x._id) } }, { $inc: { uses: 1 } });
  return `\n\nDecided earlier in this film; keep to it:\n${list.map((x) => `- ${String(x.value?.text ?? '').slice(0, 300)}`).join('\n')}`;
}
/** Running average of how a tool does, over all films: time and failures only. */
export async function learnTool(key: string, ok: boolean, ms: number) {
  await Memory.updateOne({ scope: 'library', project: null, kind: 'tool', key }, { $inc: { 'value.runs': 1, 'value.failed': ok ? 0 : 1, 'value.totalMs': ok ? ms : 0 } }, { upsert: true });
}
