/** Help with one scene. Everything here is a suggestion: the user still has to save it. */
import path from 'node:path';
import { Character, Video } from '../../core/models.js';
import { HttpError, UPLOADS, must } from '../../core/lib.js';
import { lookText } from '../../core/dna.js';
import { viaAi } from '../../engines/ai.js';
import { VOICES, next } from '../../core/catalog.js';
import { drawScene } from '../../engines/pictures.js';
import { findBreaks } from '../../engines/continuity.js';
import { compareLooks, patternsOf } from '../../engines/likeness.js';
import { rewriteLine, storyOf } from '../../engines/writer.js';
import { castFor } from '../characters/cast.js';
import { seriesBrief } from '../series/story.js';
import { drawn, peopleIn, printOf } from './looks.js';
import { busy, load, str, view } from './shared.js';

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

/** Look for contradictions in the saved script and with the earlier episodes. Nothing in the script is changed. */
export async function checkStory(id, { signal } = {}) {
  const video = await load(id);
  if (busy(video)) throw new HttpError(409, 'The studio is working on this video. Wait for it to finish.');
  if (!video.scenes.length) throw new HttpError(400, 'Write a script first');
  const { characters } = await castFor(video);
  const { breaks } = await viaAi(findBreaks({ ...storyOf(video, { characters, series: await seriesBrief(video._id) }), signal }));
  const found = breaks.map((b) => ({ scenes: b.scenes.map((i) => video.scenes[i]._id), earlier: b.earlier, problem: b.problem }));
  // Only when the script is still the one that was read.
  const saved = await Video.updateOne({ _id: video._id, touchedAt: video.touchedAt }, { $set: { continuity: { at: new Date(), old: false, found } } });
  if (!saved.matchedCount) throw new HttpError(409, 'The video was changed while it was checked. Check it again.');
  return view(await load(id));
}

/** Compare the saved pictures. Only the user starts this, because it sends pictures to the AI. Nothing in the video is changed. */
export async function checkLooks(id, { signal } = {}) {
  const video = await load(id);
  if (busy(video)) throw new HttpError(409, 'The studio is working on this video. Wait for it to finish.');
  if (!video.scenes.some(drawn)) throw new HttpError(400, 'There are no scene pictures yet');
  const characters = await Character.find().lean(); const found = peopleIn(video, characters);
  if (!found.length) throw new HttpError(400, 'No scene with a picture says who is in it. Write the names under "Characters" in the scenes.');
  const out = await viaAi(compareLooks({
    title: video.title, design: video.design, signal,
    people: await Promise.all(found.map(async (p) => ({ name: p.name, look: p.saved ? lookText(p.saved) : '', patterns: await patternsOf(p.saved) }))),
    scenes: video.scenes.map((s, i) => ({ shows: s.shows || s.title, pictures: drawn(s) ? [path.join(UPLOADS, path.basename(s.art))] : [], who: found.flatMap((p, k) => (p.scenes.has(i) ? [k] : [])) })),
  }));
  if (!out.people.length) throw new HttpError(400, 'There is nothing to compare yet. A character needs two pictures, or a saved look and one picture.');
  const likeness = { at: new Date(), by: out.by, skipped: out.skipped, print: printOf(video, characters), people: out.people.map((p) => ({ name: p.name, score: p.score, scenes: p.scenes.map((s) => ({ ...s, scene: video.scenes[s.scene]._id })) })) };
  // Only when the pictures are still those that were compared.
  const saved = await Video.updateOne({ _id: video._id, touchedAt: video.touchedAt }, { $set: { likeness } });
  if (!saved.matchedCount) throw new HttpError(409, 'The video was changed while it was checked. Check it again.');
  return view(await load(id));
}

/** Draw a new picture for one saved scene. */
export async function drawPicture(id, sceneId, { signal } = {}) {
  const video = await load(id);
  const scene = must(video.scenes.id(sceneId), 'Scene');
  return { art: await viaAi(drawScene({ video, scene, characters: await Character.find().lean(), look: video.channel?.look, signal })) };
}
