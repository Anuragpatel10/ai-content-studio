/**
 * Production steps, version 2: version 1, and the anime film. FROZEN once films were made with it; see v1.ts.
 */
import type { TaskSpec } from '../agents/base.ts';
import type { AnimeScript } from '../anime.ts';
import type { Steps } from '../steps.ts';
import { v1 } from './v1.ts';

/** An anime film. Its pictures are drawn after the voices and the timeline, so that mouths and falling pebbles follow the words. */
function anime(s: AnimeScript): TaskSpec[] {
  const ids = s.scenes.map((x) => x.id);
  return [
    { key: 'voices', agentId: 'audio', action: 'record-voices', title: 'Record the voices', stage: 'scene', after: ['script', 'assign'], priority: 7 },
    { key: 'timeline', agentId: 'motion-designer', action: 'direct-anime', title: 'Set the timeline', stage: 'scene', after: ['script', 'voices'] },
    { key: 'sound', agentId: 'audio', action: 'mix-sound', title: 'Mix the sound', stage: 'scene', after: ['script', 'voices', 'timeline'] },
    ...s.scenes.flatMap((x): TaskSpec[] => [
      { key: `draw.${x.id}`, agentId: 'scene-builder', action: 'draw-anime', title: `Draw "${x.title}"`, stage: 'animation', after: ['timeline'], input: { id: x.id }, priority: 7 },
      { key: `render.${x.id}`, agentId: 'rendering', action: 'render-scene', title: `Add the words to "${x.title}"`, stage: 'rendering', after: ['timeline', `draw.${x.id}`], input: { id: x.id } },
    ]),
    { key: 'assemble', agentId: 'rendering', action: 'assemble-video', title: 'Put the film together', stage: 'rendering', after: ['timeline', 'sound', ...ids.map((i) => `render.${i}`)] },
    { key: 'qa', agentId: 'quality-assurance', action: 'review-anime', title: 'Check the film', stage: 'qa', after: ['script', 'timeline', 'voices', 'sound', 'assemble', ...ids.map((i) => `draw.${i}`)] },
    { key: 'deliver', agentId: 'director', action: 'deliver', title: 'Deliver the film', stage: 'final', after: ['assemble', 'qa'], gate: 'final-video' },
  ];
}
export const v2: Steps = {
  ...v1, version: 2, change: 'Anime films, drawn by Blender',
  writing: (flat, mode) => v1.writing(flat).map((t) => (mode === 'anime-3d' && t.key === 'script' ? { ...t, action: 'write-anime-script' } : t)),
  anime,
};
