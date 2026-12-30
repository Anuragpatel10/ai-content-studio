/**
 * Production steps, version 1. FROZEN: films that began with it plan with it again when a step is redone. Never edit this file.
 * To change the steps, copy it to the next version and add that to ../steps.ts.
 */
import type { TaskSpec } from '../agents/base.ts';
import type { Script } from '../contracts.ts';
import type { LibraryDoc } from '../db.ts';
import type { MotionScript } from '../media.ts';
import type { Steps } from '../steps.ts';

/** The whole production after the script, as a graph. Anything not linked here runs in parallel. */
function story(s: Script, kept: LibraryDoc[] = []): TaskSpec[] {
  const t: TaskSpec[] = [];
  const add = (key: string, agentId: TaskSpec['agentId'], act: string, title: string, stage: TaskSpec['stage'], after: string[], more: Partial<TaskSpec> = {}) => t.push({ key, agentId, action: act, title, stage, after, ...more });
  add('storyboard', 'storyboard', 'draw-storyboard', 'Plan the shots', 'storyboard', ['script', 'assign', ...s.cast.map((c) => `design.${c.id}`)], { priority: 8 });
  add('voices', 'audio', 'record-voices', 'Record the voices', 'scene', ['script', 'assign']);
  /** Someone or somewhere from the library: the design and the finished model are copied in, and nothing is made again. */
  const known = (id: string, name: string, kind: LibraryDoc['kind'], what: string) => {
    const it = kept.find((x) => x.kind === kind && x.key === id && (kind === 'character' ? x.design.species : x.design.kind) === what); if (!it) return false;
    const input = { id, item: String(it._id) };
    add(`design.${id}`, 'asset-library', 'reuse-design', `Take ${name} from the library`, 'characters', ['script', 'assign'], { input, priority: 8 });
    add(`${kind === 'character' ? 'animate' : 'check'}.${id}`, 'asset-library', 'reuse-model', `Copy the model of ${name}`, 'models', [`design.${id}`], { input, priority: 7 });
    return true;
  };
  for (const c of s.cast) {
    if (known(c.id, c.name, 'character', c.species)) continue;
    const input = { id: c.id };
    add(`design.${c.id}`, 'character-designer', 'design-character', `Design ${c.name}`, 'characters', ['script', 'assign'], { input, priority: 8 });
    add(`images.${c.id}`, 'image-generation', 'character-references', `Draw ${c.name}`, 'images', [`design.${c.id}`], { input, gate: 'character-design', priority: 7 });
    add(`model.${c.id}`, 'image-to-3d', 'generate-character', `Make ${c.name} in 3D`, 'models', [`design.${c.id}`, `images.${c.id}`], { input, priority: 7 });
    add(`process.${c.id}`, 'technical-artist', 'process-model', `Clean the model of ${c.name}`, 'models', [`design.${c.id}`, `model.${c.id}`], { input, gate: 'character-3d', priority: 7 });
    add(`rig.${c.id}`, 'rigging', 'rig-character', `Give ${c.name} a skeleton`, 'animation', [`design.${c.id}`, `model.${c.id}`, `process.${c.id}`], { input, priority: 7 });
    add(`animate.${c.id}`, 'animation', 'animate-character', `Animate ${c.name}`, 'animation', [`rig.${c.id}`], { input, gate: 'animation-preview', priority: 7 });
  }
  for (const p of s.places) {
    if (known(p.id, p.name, 'environment', p.kind)) continue;
    const input = { id: p.id };
    add(`design.${p.id}`, 'environment-designer', 'design-environment', `Design ${p.name}`, 'characters', ['script', 'assign'], { input, priority: 8 });
    add(`images.${p.id}`, 'image-generation', 'environment-reference', `Draw ${p.name}`, 'images', [`design.${p.id}`], { input, gate: 'environment-design', priority: 7 });
    add(`set.${p.id}`, 'environment-designer', 'build-set', `Build ${p.name} in 3D`, 'models', [`design.${p.id}`, `images.${p.id}`], { input });
    add(`check.${p.id}`, 'technical-artist', 'check-model', `Check the set ${p.name}`, 'models', [`set.${p.id}`], { input: { id: p.id, from: `set.${p.id}` } });
  }
  for (const p of s.props) {
    add(`set.${p.id}`, 'environment-designer', 'build-prop', `Build ${p.name}`, 'models', ['script', 'assign'], { input: { id: p.id } });
    add(`check.${p.id}`, 'technical-artist', 'check-model', `Check ${p.name}`, 'models', [`set.${p.id}`], { input: { id: p.id, from: `set.${p.id}` } });
  }
  add('cameras', 'cinematographer', 'plan-cameras', 'Plan the cameras', 'storyboard', ['script', 'storyboard', ...s.cast.map((c) => `design.${c.id}`)], { priority: 7 });
  for (const sc of s.scenes) {
    const cast = sc.cast.map((c) => `animate.${c}`);
    add(`scene.${sc.id}`, 'scene-builder', 'build-scene', `Build scene "${sc.title}"`, 'scene', ['script', 'cameras', `design.${sc.place}`, `check.${sc.place}`, ...cast, ...sc.props.map((p) => `check.${p}`)], { input: { id: sc.id } });
  }
  const scenes = s.scenes.map((x) => `scene.${x.id}`);
  add('timeline', 'animation-director', 'direct-timeline', 'Set the timeline', 'scene', ['script', 'voices', ...scenes]);
  add('sound', 'audio', 'mix-sound', 'Mix the sound', 'scene', ['script', 'voices', 'timeline']);
  for (const sc of s.scenes) add(`render.${sc.id}`, 'rendering', 'render-scene', `Render scene "${sc.title}"`, 'rendering', ['timeline'], { input: { id: sc.id } });
  add('assemble', 'rendering', 'assemble-video', 'Put the film together', 'rendering', ['timeline', 'sound', ...s.scenes.map((x) => `render.${x.id}`)]);
  add('qa', 'quality-assurance', 'review-film', 'Check the film', 'qa', ['script', 'timeline', 'voices', 'sound', 'assemble', ...s.cast.flatMap((c) => [`design.${c.id}`, `animate.${c.id}`])]);
  add('deliver', 'director', 'deliver', 'Deliver the film', 'final', ['assemble', 'qa'], { gate: 'final-video' });
  return t;
}

/** The production of a film made of slides, pictures and clips. */
function slides(s: MotionScript): TaskSpec[] {
  const t: TaskSpec[] = [{ key: 'voices', agentId: 'audio', action: 'record-voices', title: 'Record the voices', stage: 'scene', after: ['script', 'assign'], priority: 7 }];
  for (const x of s.scenes) {
    const input = { id: x.id }; const visual = ['picture', 'clip'].includes(x.slide.template);
    if (x.slide.template === 'picture') t.push({ key: `art.${x.id}`, agentId: 'image-generation', action: 'slide-picture', title: `Draw "${x.title}"`, stage: 'images', after: ['script', 'assign'], input, priority: 7 });
    if (x.slide.template === 'clip') t.push({ key: `art.${x.id}`, agentId: 'video-generation', action: 'generate-clip', title: `Make the clip "${x.title}"`, stage: 'images', after: ['script', 'assign'], input, priority: 7 });
    t.push({ key: `scene.${x.id}`, agentId: 'motion-designer', action: 'build-slide', title: `Lay out "${x.title}"`, stage: 'scene', after: ['script', ...(visual ? [`art.${x.id}`] : ['assign'])], input });
    t.push({ key: `render.${x.id}`, agentId: 'rendering', action: 'render-scene', title: `Render "${x.title}"`, stage: 'rendering', after: ['timeline'], input });
  }
  const ids = s.scenes.map((x) => x.id); const art = t.filter((x) => x.key.startsWith('art.')).map((x) => x.key);
  t.push(
    { key: 'timeline', agentId: 'motion-designer', action: 'direct-motion', title: 'Set the timeline', stage: 'scene', after: ['script', 'voices', ...ids.map((i) => `scene.${i}`)] },
    { key: 'sound', agentId: 'audio', action: 'mix-sound', title: 'Mix the sound', stage: 'scene', after: ['script', 'voices', 'timeline'] },
    { key: 'assemble', agentId: 'rendering', action: 'assemble-video', title: 'Put the film together', stage: 'rendering', after: ['timeline', 'sound', ...ids.map((i) => `render.${i}`)] },
    { key: 'qa', agentId: 'quality-assurance', action: 'review-motion', title: 'Check the film', stage: 'qa', after: ['script', 'timeline', 'voices', 'sound', 'assemble', ...art] },
    { key: 'deliver', agentId: 'director', action: 'deliver', title: 'Deliver the film', stage: 'final', after: ['assemble', 'qa'], gate: 'final-video' },
  );
  return t;
}

export const v1: Steps = {
  version: 1, change: 'The first version with a number',
  opening: (film) => [
    { key: 'brief', agentId: 'media-router', action: 'write-brief', title: 'Write the creative brief', stage: 'script', gate: 'creative-brief', priority: 9, input: { mode: film.mode, library: (film.library ?? []).map(String), characters: (film.characters ?? []).map(String) } }, // what was chosen in the form; the plan later puts what the brief says on the film
    { key: 'plan', agentId: 'director', action: 'plan-production', title: 'Plan the production', stage: 'script', priority: 9, after: ['brief'] },
  ],
  writing: (flat) => [
    { key: 'script', agentId: 'script-writer', action: flat ? 'write-motion-script' : 'write-script', title: 'Write the script', stage: 'script', gate: 'script', after: ['plan'], priority: 9 },
    { key: 'assign', agentId: 'director', action: 'assign-production', title: 'Assign the production', stage: 'script', after: ['script'], priority: 9 },
  ],
  story, slides,
};
