/**
 * The production team: every specialist and the code that does the work. Specialists are capabilities, not running processes:
 * one is active only while a task of its action runs. A test checks that every action named here exists.
 */
import type { AgentId } from './contracts.ts';

export type Standing = 'implemented' | 'partial' | 'planned';
export interface Specialist { id: string; name: string; description: string; status: Standing; note: string; runs: { agentId: AgentId; action: string }[] }
const s = (name: string, description: string, runs: string[], note = '', status?: Standing): Specialist => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, description, note, status: status ?? (runs.length ? (note ? 'partial' : 'implemented') : 'planned'),
  runs: runs.map((x) => { const [agentId, action] = x.split('/'); return { agentId: agentId as AgentId, action }; }),
});
export const DEPARTMENTS: { name: string; specialists: Specialist[] }[] = [
  { name: 'Direction', specialists: [
    s('Chief Director', 'Assigns the production and delivers the film.', ['director/assign-production', 'director/deliver']),
    s('Production Planner', 'Splits the film into tasks and what waits for what.', ['director/plan-production', 'director/assign-production']),
    s('Creative Strategist', 'Writes the creative brief: audience, look, scenes, characters and what must be right.', ['media-router/write-brief']),
    s('Model Router', 'Chooses how a request is made.', ['media-router/write-brief', 'media-router/choose-mode']),
    s('Budget Controller', 'Pauses a film at its limits and refuses paid jobs above them.', [], 'Part of the orchestrator, not a task.', 'implemented'),
    s('Workflow Optimizer', 'Learns from past run times.', [], 'Times and failures of every tool are recorded; nothing is chosen from them yet.', 'partial'),
    s('Production Memory', 'Keeps decisions and repairs, and adds them to later prompts of the same film.', [], 'Part of the orchestrator, not a task.', 'implemented'),
  ] },
  { name: 'Story', specialists: [
    s('Script Writer', 'Writes scripts for stories, explainers and adverts.', ['script-writer/write-anime-script', 'script-writer/write-script', 'script-writer/write-motion-script']),
    s('Researcher', 'Lists the claims in a script and looks for a source for each one.', ['script-writer/write-motion-script'], 'Searches the web only when you turn it on under System > AI. Stories in 3D are not checked.'),
    s('Storyboard Designer', 'Plans the shots of 3D films.', ['storyboard/draw-storyboard', 'script-writer/write-anime-script']),
    s('Character Designer', 'Designs the characters.', ['character-designer/design-character']),
    s('Environment Designer', 'Designs and builds the places.', ['environment-designer/design-environment', 'environment-designer/build-set', 'environment-designer/build-prop']),
    s('Art Director', 'One palette and picture style for the whole film.', ['script-writer/write-motion-script'], 'Sets the palette in explainers and adverts; 3D films have it in each design.'),
    s('Script Supervisor', 'Checks ids, cast, places and lengths of a script.', ['script-writer/write-script', 'script-writer/write-motion-script']),
    s('Localization Specialist', 'Makes other language versions of a finished film.', [], 'A film is written in one language. Make it again in another one.'),
  ] },
  { name: 'Pictures and video', specialists: [
    s('Image Generator', 'Draws characters, places and scene pictures.', ['image-generation/character-references', 'image-generation/environment-reference', 'image-generation/slide-picture']),
    s('Image Editor', 'Changes part of a picture.', [], 'A rejected picture is drawn again with your note instead.'),
    s('Video Generator', 'Makes shots with an AI video model.', ['video-generation/generate-clip'], 'Needs a video model. Without one it makes a labelled still with a camera move.'),
    s('Image-to-3D Specialist', 'Turns pictures into 3D models.', ['image-to-3d/generate-character'], 'Without an image-to-3D server the built-in model kit is used, and labelled so.'),
    s('Video-to-3D Specialist', 'Rebuilds a moving subject in 3D.', []),
    s('Texture Artist', 'Reduces textures and makes missing UVs.', ['technical-artist/process-model'], 'It does not paint new textures.'),
    s('Asset Curator', 'Keeps characters and places for other films.', ['asset-library/reuse-design', 'asset-library/reuse-model']),
    s('Visual Consistency Supervisor', 'Checks that a character looks the same everywhere.', ['quality-assurance/review-film', 'quality-assurance/review-motion'], 'In 3D films by comparing the models. Pictures and clips are compared by the AI, if you turn that on under System > AI.'),
  ] },
  { name: '3D', specialists: [
    s('3D Modeler', 'Builds sets, props and kit characters.', ['environment-designer/build-set', 'environment-designer/build-prop', 'image-to-3d/generate-character']),
    s('Technical Artist', 'Cleans meshes and checks every model.', ['technical-artist/process-model', 'technical-artist/check-model']),
    s('Mesh Optimizer', 'Reduces triangles and texture sizes.', ['technical-artist/process-model']),
    s('Rigging Specialist', 'Builds the skeleton and weights.', ['rigging/rig-character']),
    s('Motion Director', 'Animates slides, diagrams and charts.', ['motion-designer/build-slide', 'motion-designer/direct-motion']),
    s('Animation Director', 'Makes the clips and sets the timeline.', ['animation/animate-character', 'animation-director/direct-timeline', 'motion-designer/direct-anime']),
    s('Scene Builder', 'Puts sets, characters and light together.', ['scene-builder/build-scene', 'scene-builder/draw-anime']),
    s('Cinematographer', 'Works out every camera.', ['cinematographer/plan-cameras']),
    s('Lighting Artist', 'Sets the light of each scene.', ['environment-designer/design-environment', 'scene-builder/build-scene'], 'Chooses one of six light set-ups.'),
    s('VFX Supervisor', 'Rain, snow, fog, fire, smoke, sparkle and lightning.', ['motion-designer/build-slide'], 'In slide films. 3D films have water, drifting particles and fog only.'),
  ] },
  { name: 'Sound', specialists: [
    s('Voice Director', 'Gives every speaker a voice.', ['audio/record-voices']),
    s('TTS Specialist', 'Records the lines on this computer.', ['audio/record-voices']),
    s('Lip-Sync Specialist', 'Matches the mouth to the words.', ['audio/record-voices', 'animation-director/direct-timeline'], 'For characters from the built-in kit. A model made from a picture only plays a talking clip.'),
    s('Music Composer', 'Makes simple music from code.', ['audio/mix-sound']),
    s('Sound Designer', 'Ambience, steps and effects from code.', ['audio/mix-sound']),
    s('Audio Mixer', 'Balances voices, effects and music.', ['audio/mix-sound']),
    s('Subtitle Specialist', 'Times and splits the subtitles.', ['animation-director/direct-timeline', 'motion-designer/direct-motion', 'audio/mix-sound']),
  ] },
  { name: 'Finishing', specialists: [
    s('Film Editor', 'Exports your edits as new versions.', ['film-editor/export-edit']),
    s('Render Engineer', 'Renders every frame and puts the film together.', ['rendering/render-scene', 'rendering/assemble-video']),
    s('Colorist', 'Grades the picture.', [], 'Colour comes from the engines; there is no grading step.'),
    s('Transition Designer', 'Fades, dissolves and slides between scenes.', ['storyboard/draw-storyboard', 'motion-designer/build-slide']),
    s('Visual QA', 'Checks framing, readability, black and frozen pictures.', ['quality-assurance/review-film', 'quality-assurance/review-motion'], 'Measured by code. Nothing judges whether a picture is beautiful or right.'),
    s('Technical QA', 'Checks frames, length, format and sound.', ['quality-assurance/review-anime', 'quality-assurance/review-film', 'quality-assurance/review-motion']),
    s('Compliance Specialist', 'Labels the origin of every file and lists claims to check.', ['quality-assurance/review-film', 'quality-assurance/review-motion'], 'It does not check rights, laws or platform rules.'),
  ] },
  { name: 'Distribution', specialists: [
    s('Thumbnail Designer', 'Takes a frame of the film as its poster.', ['rendering/assemble-video'], 'No designed thumbnail yet.'),
    s('SEO Specialist', 'Titles, descriptions and tags.', [], 'Exists for Videos in this app, not for AI films yet.'),
    s('Publishing Agent', 'Uploads after you allow it.', [], 'Needs a YouTube sign-in with upload permission. Nothing is ever published by itself.'),
    s('Analytics Agent', 'Reads how videos do.', [], 'Public view counts exist under Analytics, not for AI films yet.'),
    s('Content Repurposing Agent', 'Makes upright and square versions.', ['film-editor/export-edit'], 'Crops the middle of the picture. It does not lay the scenes out again.'),
  ] },
];
