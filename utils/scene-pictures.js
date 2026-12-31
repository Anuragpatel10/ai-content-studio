'use strict';

/** Turns a script into one picture description per scene. FLUX.2 needs plain English that says everything the picture must show. */
const { scriptScenes } = require('./scene-repair-service');

/** How every story looks: a 3D animated film. */
const LOOK = 'Still frame from a high-end 3D animated family film, 3D computer animation render, cute characters with big round heads and large glossy expressive eyes, soft detailed fur, feathers and cloth, soft global illumination, warm light, softly blurred background';

/** `cast`: the saved characters of the channel. They keep their description and portrait. */
async function planScenePictures(writer, script, cast = []) {
  const scenes = scriptScenes(script);
  const request = `You direct the pictures of a narrated video. Write one picture description for each of its ${scenes.length} scenes, for an image model that knows nothing about the story.

Title: ${script.title || ''}
${scenes.map((scene, i) => `Scene ${i + 1} (${scene.label}): ${scene.scriptText}`).join('\n')}
${cast.length ? `
Characters of this channel, already designed. When one of them is in this story, use its name exactly as written here in "who" and in the pictures, and do not add it to "characters":
${cast.map(item => `- ${item.name}${item.alsoCalled ? ` (${item.alsoCalled})` : ''}: ${item.description}`).join('\n')}
` : ''}
Rules:
- Write in English, whatever the language of the script.
- "characters": for each recurring character, one exact description of kind, size, colours, eyes and clothes, fitting the look: in a story, cute and rounded. Give a character only what it really has.
- "look": one style for all pictures, in one sentence. For every story, use exactly this: "${LOOK}". For other videos choose what suits the subject.
- "picture": one moment that can be seen, in 40 to 80 words: how many characters there are (such as "exactly one crow"), what each does, its feelings, the place, the light and the kind of shot. Show things as they are in that scene, such as "dry cracked mud" for a pond without water. List the characters in "who".
- At most two characters in one picture, in "who" and in "picture": with three, the image model mixes up their bodies. When more take part, show the two that matter most in that scene and leave the others out completely, also as a crowd or in the background. Give the others their turn in another scene.
- Animals keep the body of their kind and act with it: a bird has two feathered wings, two legs and no hands or arms. Never write that an animal waves, points, claps or holds with a hand. For a greeting, a bird spreads both feathered wings wide, and a dog lifts a paw.
- Every picture has a full setting painted to all four edges: foreground, middle and a background with a sky, landscape or room. "place": the setting that most scenes share, in one sentence with its fixed objects and their colours; repeat what is seen of it in each picture. Mostly wide shots that show the whole character and the whole object.
- Only what an eye could really see: whole, unbroken objects. Never a cutaway, cross-section, see-through wall, diagram or arrow. What is hidden, such as water deep in a pot, is told by the character's face and pose instead.
- The lower fifth of each picture is calm ground, because captions are put there.
- No text, letters, numbers, logos or split pictures. The last scenes, such as a goodbye, also show the characters and never a button or a screen.

Reply with JSON only: {"look":"…","place":"…","characters":[{"name":"…","description":"…"}],"scenes":[{"who":["…"],"picture":"…"}]}`;
  const ask = async text => {
    const answer = await writer.generateText(text, { maxTokens: 6000, keepLanguage: true });
    return JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1));
  };
  let plan = await ask(request);
  const crowded = (Array.isArray(plan.scenes) ? plan.scenes : []).flatMap((scene, i) => (scene?.who?.length > 2 ? [i + 1] : []));
  if (crowded.length) plan = await ask(`${request}\n\nYour last answer had more than two characters in scene ${crowded.join(', ')}. Show at most two in every scene.`);
  if (!Array.isArray(plan.scenes) || plan.scenes.length !== scenes.length || plan.scenes.some(scene => typeof scene?.picture !== 'string' || !scene.picture.trim())) {
    throw new Error('The descriptions of the pictures do not match the scenes');
  }
  const known = new Map([...(plan.characters || []), ...cast].map(item => [item.name, item.description])); // the saved ones win
  return plan.scenes.map(({ who, picture }) => {
    const seen = (Array.isArray(who) ? who : []).filter(name => known.has(name));
    const describe = shown => [...seen.map(name => `${name} is ${known.get(name)}`), shown, plan.look || LOOK, 'No text, no letters'].map(part => part.trim().replace(/\.$/, '')).join('. ');
    return { cast: seen, portraits: Object.fromEntries(cast.filter(item => seen.includes(item.name)).map(item => [item.name, item.picture])), prompt: describe(picture), describe };
  });
}

module.exports = { planScenePictures };
