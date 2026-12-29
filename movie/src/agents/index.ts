import type { AgentId } from '../contracts.ts';
import type { Agent } from './base.ts';
import { characterDesigner, environmentDesigner, imageGeneration } from './design.ts';
import { animation, imageTo3D, rigging, technicalArtist } from './models.ts';
import { audio, qualityAssurance, rendering } from './output.ts';
import { animationDirector, cinematographer, sceneBuilder } from './staging.ts';
import { director, scriptWriter, storyboard } from './story.ts';
import { assetLibrary, filmEditor, mediaRouter, motionDesigner, videoGeneration } from './universal.ts';

const all = [director, scriptWriter, storyboard, characterDesigner, environmentDesigner, imageGeneration, imageTo3D, technicalArtist, rigging, animation, sceneBuilder, cinematographer, animationDirector, audio, rendering, qualityAssurance, mediaRouter, motionDesigner, videoGeneration, assetLibrary, filmEditor];
export const AGENTS = Object.fromEntries(all.map((a) => [a.id, a])) as Record<AgentId, Agent>;
