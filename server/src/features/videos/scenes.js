/** Help with one scene. Everything here is a suggestion: the user still has to save it. */
import { Character } from '../../core/models.js';
import { HttpError, must } from '../../core/lib.js';
import { viaAi } from '../../engines/ai.js';
import { VOICES, next } from '../../core/catalog.js';
import { drawScene } from '../../engines/pictures.js';
import { rewriteLine } from '../../engines/writer.js';
import { load, str } from './shared.js';

/** Another version of a line, or the next voice for it. */
export async function suggest(id, { action, scene = {} } = {}, { signal } = {}) {
  if (action === 'voice') return { voice: next(VOICES, scene.voice) };
  if (action !== 'rewrite') throw new HttpError(400, 'Unknown action');
  const narration = (str(scene.narration) ?? '').trim().slice(0, 4000);
  if (!narration) throw new HttpError(400, 'Write a line first, then rewrite it');
  const video = await load(id);
  const i = video.scenes.findIndex((s) => s.id === scene._id);
  return { narration: await viaAi(rewriteLine({ video, narration, speaker: str(scene.speaker), before: video.scenes[i - 1]?.narration, after: i >= 0 ? video.scenes[i + 1]?.narration : undefined, signal })) };
}

/** Draw a new picture for one saved scene. */
export async function drawPicture(id, sceneId, { signal } = {}) {
  const video = await load(id);
  const scene = must(video.scenes.id(sceneId), 'Scene');
  return { art: await viaAi(drawScene({ video, scene, characters: await Character.find().lean(), look: video.channel?.look, signal })) };
}
