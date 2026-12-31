import path from 'node:path';
import { z } from 'zod';
import { blender } from '../blender.ts';
import { briefOf } from '../brief.ts';
import { fixedBy, picturesOf, printOf, recordOf } from '../cast.ts';
import { CharacterDesign, EnvironmentDesign } from '../contracts.ts';
import type { Script } from '../contracts.ts';
import { FatalError } from '../errors.ts';
import { inspectGlb } from '../glb.ts';
import { imageChoice, imageProvider } from '../providers/image.ts';
import type { View } from '../providers/image.ts';
import { think } from '../providers/llm.ts';
import { refOf } from '../storage.ts';
import { action, MIN, Ref } from './base.ts';
import type { Agent, Context } from './base.ts';
import { origin, thinkOr } from './story.ts';
import { slidePicture } from './universal.ts';
import { choseTool, used } from '../trace.ts';

const Which = z.object({ id: z.string() }).passthrough();
export const seedOf = (s: string) => [...s].reduce((a, c) => (Math.imul(a, 31) + c.codePointAt(0)!) >>> 0, 7) % 2 ** 31;
const lookOf = async (ctx: Context) => { const b = await briefOf(ctx.project); return b ? `\nLook of the whole film: ${b.look}\nAudience: ${b.audience}` : ''; };
const asked = (ctx: Context) => (ctx.feedback ? `\nThe creator rejected the last version and asked for this: ${ctx.feedback}` : '');
const NEGATIVE = 'text, watermark, logo, extra limbs, deformed, blurry, cropped, scary';
const FUR: Record<string, [string, string, string]> = { rabbit: ['#d9b48f', '#fff3e2', '#f2a7a7'], bear: ['#8a5a3b', '#d9b48f', '#5b3a26'], cat: ['#e79a4b', '#fff0dc', '#b8652a'], fox: ['#e2703a', '#fff4e6', '#5a2f1f'], dog: ['#c99762', '#fbead2', '#7a5234'], mouse: ['#a9a9b4', '#eceaf0', '#f2a7b5'], lion: ['#e5b159', '#fbe6b8', '#a8622a'], elephant: ['#9aa6b8', '#c9d1dd', '#e8b4b8'], monkey: ['#8c6242', '#e8c7a0', '#5c3c26'], bird: ['#4f9fe0', '#f4f0dc', '#f2a93b'], tiger: ['#ee9038', '#fff1dc', '#33211a'], cow: ['#f5eee2', '#f3c4b2', '#7a4d30'], tortoise: ['#8fae5c', '#ead9a0', '#7a5a34'], crocodile: ['#6aa653', '#ece6ac', '#41763a'], child: ['#d79f78', '#d79f78', '#2f2320'], adult: ['#c98f68', '#c98f68', '#2a201d'] };
/** What the kit paints with the accent colour, where another colour would look wrong. */
const MARKS: Record<string, string> = { tiger: 'the stripes', cow: 'the patches', tortoise: 'the shell', crocodile: 'the points on its back' };
const TALL: Record<string, number> = { rabbit: 1, bear: 1.5, cat: 0.95, fox: 1.05, dog: 1, mouse: 0.75, lion: 1.4, elephant: 1.7, monkey: 1.1, bird: 0.6, tiger: 1.4, cow: 1.5, tortoise: 0.6, crocodile: 1.45, child: 1.15, adult: 1.7 };

export const characterDesigner: Agent = {
  id: 'character-designer', name: 'Character Designer', tools: ['Claude or Codex', 'Design schema'],
  responsibilities: ['Design the characters', 'Describe them for the image and 3D steps', 'Keep each identity the same in every scene', 'Set clothes, materials and proportions'],
  retry: { attempts: 3, backoffMs: 5000 }, lane: () => 'llm',
  actions: {
    'design-character': action({
      input: Which, output: z.object({ design: CharacterDesign, ref: Ref }), timeoutMs: 12 * MIN,
      async run({ id }, ctx) {
        const { script } = ctx.dep<{ script: Script }>('script'); const c = script.cast.find((x) => x.id === id);
        if (!c) throw new FatalError(`${id} is not in the script`);
        const own = await recordOf(ctx.project, id); const facts = own && fixedBy(own); const colors = own?.dna?.colors ?? {};
        const { value, ai } = await thinkOr(ctx, async () => think({
          schema: CharacterDesign, effort: 'low', signal: ctx.signal,
          system: 'You design characters for stylised 3D animated family films: simple readable shapes, big expressive eyes, a clear silhouette and a limited, warm palette. Animals stand upright on two legs. Colours are #rrggbb. "prompt" describes the character alone in an A-pose for an image model, in English.',
          prompt: `Design ${c.name}, id "${c.id}", species "${c.species}" (${c.role}). ${own ? `This character exists already and looks the same in every film. Keep to all of it, and add only what is missing: ${facts!.description ?? c.look}${facts!.height ? `. Height: ${facts!.height} m` : ''}` : c.look}\nFilm: ${script.logline}${await lookOf(ctx)}\nOther characters, who must look clearly different: ${script.cast.filter((x) => x.id !== id).map((x) => `${x.name} (${x.species}): ${x.look}`).join('; ') || 'none'}\nHeight in metres: about ${TALL[c.species]} for this species as the hero scale of the film.${c.species === 'rabbit' ? ' The long ears are a third of it.' : ''} headScale between 1.1 and 1.5 looks cute.${MARKS[c.species] ? ` The accent colour is the colour of ${MARKS[c.species]}, so choose one that this animal has.` : ''}${asked(ctx)}`,
        }), (): CharacterDesign => {
          const [body, belly, accent] = FUR[c.species];
          return { id: c.id, name: c.name, species: c.species, description: c.look, clothing: 'a small scarf', materials: 'soft matte fur', height: TALL[c.species], headScale: 1.25, colors: { body, belly, accent, clothes: '#3f8fbf', eyes: '#2b1b14' }, prompt: `cute stylised 3D ${c.species} character, ${c.look}, ${facts?.clothing ? '' : 'small scarf, '}A-pose, full body`, negativePrompt: NEGATIVE };
        });
        const design = { ...value, id: c.id, name: c.name, species: c.species, ...(own && !ctx.feedback ? { ...facts, colors: { ...value.colors, ...colors }, prompt: facts!.description && !value.prompt.includes(facts!.description) ? `${value.prompt}. It must look exactly like this: ${facts!.description}` : value.prompt } : {}) }; // the script decides who this is, and its record how it looks
        if (own && ctx.feedback) ctx.log(`Your note comes first, so ${c.name} may look different in this film. To change ${c.name} everywhere, edit the record under Characters.`, 'warn');
        return { design, ref: refOf(await ctx.save({ kind: 'character', name: c.id, folder: 'characters', ext: 'json', data: design, ...origin(ai), ...(own && !ctx.feedback ? { meta: { record: String(own._id), print: printOf(own) } } : {}) })) };
      },
    }),
  },
};

const SUN = { forest: 'golden-hour', river: 'magic', village: 'day', house: 'day', mountains: 'day', interior: 'interior', meadow: 'golden-hour', school: 'interior', market: 'day' } as const;
const PropDone = z.object({ ref: Ref, height: z.number() });
/** Sets and props are always built from geometry: terrain, plants, water and sky pieces. A whole background in one generated mesh would not hold up to a moving camera. */
async function buildIn3D(ctx: Context, name: string, request: Record<string, unknown>, meta: Record<string, unknown>) {
  const out = path.join(ctx.tmp, `${name}.glb`);
  ctx.progress(0.1, 'Building in Blender');
  await blender('procedural', { ...request, out }, { tmp: ctx.tmp, signal: ctx.signal, log: ctx.log });
  const report = await inspectGlb(out);
  if (!report.ok) throw new Error(`The model ${name} is not usable: ${report.errors.join('; ')}`);
  const a = await ctx.save({ kind: 'model', name, folder: 'models/original', ext: 'glb', from: out, provider: 'procedural', procedural: true, label: 'Procedural 3D set built from code in Blender, not AI-generated', meta: { ...meta, stage: 'original', triangles: report.triangles, size: report.size } });
  return { ref: refOf(a), height: report.size[1] };
}
export const environmentDesigner: Agent = {
  id: 'environment-designer', name: 'Environment Designer', tools: ['Claude or Codex', 'Blender', 'Set kit'],
  responsibilities: ['Design the places', 'Set atmosphere and light', 'Build sets from terrain, plants, water and props', 'Build the props'],
  retry: { attempts: 3, backoffMs: 5000 }, lane: (a) => (a === 'design-environment' ? 'llm' : 'blender'),
  actions: {
    'design-environment': action({
      input: Which, output: z.object({ design: EnvironmentDesign, ref: Ref }), timeoutMs: 12 * MIN,
      async run({ id }, ctx) {
        const { script } = ctx.dep<{ script: Script }>('script'); const p = script.places.find((x) => x.id === id);
        if (!p) throw new FatalError(`${id} is not in the script`);
        const { value, ai } = await thinkOr(ctx, async () => think({
          schema: EnvironmentDesign, effort: 'low', signal: ctx.signal,
          system: 'You design environments for stylised 3D animated family films: rich but readable, a limited palette, and light that carries the mood. Colours are #rrggbb of the materials in neutral light. "prompt" describes the place without characters for an image model, in English.',
          prompt: `Design ${p.name}, id "${p.id}", kind "${p.kind}". ${p.look}\nFilm: ${script.logline}${await lookOf(ctx)}\nHappens here: ${script.scenes.filter((s) => s.place === id).map((s) => s.action).join(' ')}\nOther places: ${script.places.filter((x) => x.id !== id).map((x) => `${x.name}: ${x.look}`).join('; ') || 'none'}${asked(ctx)}`,
        }), (): EnvironmentDesign => ({ id: p.id, name: p.name, kind: p.kind, description: p.look, atmosphere: 'warm and calm', lighting: SUN[p.kind], colors: { ground: '#6f9a4a', foliage: '#4e8f3f', accent: '#f2b84b', water: '#4fb3c9' }, density: 0.7, prompt: `stylised 3D ${p.kind}, ${p.look}, animated film background`, negativePrompt: NEGATIVE }));
        const design = { ...value, id: p.id, name: p.name, kind: p.kind };
        return { design, ref: refOf(await ctx.save({ kind: 'environment', name: p.id, folder: 'environments', ext: 'json', data: design, ...origin(ai) })) };
      },
    }),
    'build-set': action({
      input: Which, output: PropDone, timeoutMs: 15 * MIN,
      run: ({ id }, ctx) => { const { design } = ctx.dep(`design.${id}`); return buildIn3D(ctx, id, { kind: 'environment', design, seed: seedOf(`${ctx.project.slug}${id}`) }, { role: 'environment', kind: design.kind }); },
    }),
    'build-prop': action({
      input: Which, output: PropDone, timeoutMs: 8 * MIN,
      run({ id }, ctx) {
        const p = ctx.dep<{ script: Script }>('script').script.props.find((x) => x.id === id);
        if (!p) throw new FatalError(`${id} is not in the script`);
        return buildIn3D(ctx, id, { kind: 'prop', prop: p, color: colourIn(p.look) ?? ({ butterfly: '#ff9d3c', star: '#ffd84f', lantern: '#ffb547' } as Record<string, string>)[p.kind] ?? '#e06a5a' }, { role: 'prop', kind: p.kind });
      },
    }),
  },
};
const NAMES: Record<string, string> = { golden: '#f7b733', gold: '#f7b733', yellow: '#ffd23f', orange: '#ff8c2e', red: '#e2453c', pink: '#f27ab0', purple: '#9b6bdf', violet: '#8f6be8', blue: '#3f8fe8', turquoise: '#2fc4c0', teal: '#1fa39a', green: '#58b04a', white: '#f6f3ea', brown: '#8a5a3b' };
export const colourIn = (s: string) => { const w = s.toLowerCase().match(/[a-z]+/g)?.find((x) => x in NAMES); return w ? NAMES[w] : null; };

const VIEWS: View[] = [
  { name: 'front', prompt: 'full body, front view, A-pose' }, { name: 'side', prompt: 'full body, exact side view facing right, A-pose' }, { name: 'back', prompt: 'full body, back view, A-pose' },
  { name: 'three-quarter', prompt: 'full body, three-quarter view' }, { name: 'face', prompt: 'close-up of the face, friendly look' }, { name: 'expressions', prompt: 'the head four times in a two by two grid: happy, surprised, sad, sleepy' },
];
const Pictures = z.object({ provider: z.string(), images: z.array(z.object({ view: z.string(), ref: Ref })).min(1) });
export async function draw(ctx: Context, r: { id: string; folder: string; prompt: string; negative: string; colors: string[]; views: View[]; width: number; height: number; role: string; references?: string[]; cutOut?: boolean }) {
  const { provider: p, why, passed } = await imageChoice(ctx.project._id); const s = await p.status();
  if (!s.ready) throw new FatalError(`${p.name} is not ready: ${s.note}`);
  if (p.procedural) ctx.log('No image model is available, so colour cards stand in for the pictures.', 'warn');
  if (passed) ctx.log(`${p.name} makes the pictures. ${why}`, 'warn');
  choseTool({ category: 'image', id: p.id, why });
  if (p.id !== 'claude') used(p.name); // the drawing notes which AI drew it
  if (r.references?.length && !p.capabilities.references) ctx.log(`${p.name} cannot look at pictures, so it follows the description and not the reference pictures.`, 'warn');
  const out = await p.generate({ ...(r.references?.length ? { references: r.references } : {}), ...(r.cutOut ? { cutOut: true } : {}), subject: r.id, prompt: r.prompt, negative: r.negative, views: r.views, width: r.width, height: r.height, seed: seedOf(`${r.id}${ctx.task.history.length}`), colors: r.colors, feedback: ctx.feedback }, { signal: ctx.signal, progress: ctx.progress, log: ctx.log, cost: ctx.cost });
  const images = [];
  for (const g of out) images.push({ view: g.view, ref: refOf(await ctx.save({ kind: 'image', name: `${r.id}-${g.view}${g.variation > 1 ? `-${g.variation}` : ''}`, folder: r.folder, ext: 'png', bytes: g.png, provider: p.id, procedural: p.procedural, label: p.label, meta: { ...g.meta, view: g.view, subject: r.id, role: r.role } })) });
  return { provider: p.id, images };
}
export const imageGeneration: Agent = {
  id: 'image-generation', name: 'Image Generation', tools: ['ComfyUI', 'AI drawing', 'Colour card'],
  responsibilities: ['Run ComfyUI workflows', 'Draw every view of a character', 'Use approved pictures as references', 'Make variations', 'Keep the settings of every picture'],
  retry: { attempts: 3, backoffMs: 8000 }, lane: async (_a, film) => { const p = await imageProvider(film._id); return p.usesGpu() ? 'gpu' : p.id === 'claude' ? 'llm' : 'cpu'; },
  actions: {
    'character-references': action({
      input: Which, output: Pictures, timeoutMs: 40 * MIN,
      async run({ id }, ctx) { const { design: d } = ctx.dep<{ design: CharacterDesign }>(`design.${id}`); return draw(ctx, { id, folder: 'characters', role: 'character', prompt: `${d.prompt}. ${d.description}. Clothes: ${d.clothing}. Materials: ${d.materials}`, negative: `${d.negativePrompt}, ${NEGATIVE}`, colors: Object.values(d.colors), views: VIEWS, width: 1024, height: 1024, cutOut: true, references: await picturesOf(await recordOf(ctx.project, id)) }); },
    }),
    'environment-reference': action({
      input: Which, output: Pictures, timeoutMs: 40 * MIN,
      run({ id }, ctx) { const { design: d } = ctx.dep<{ design: EnvironmentDesign }>(`design.${id}`); return draw(ctx, { id, folder: 'environments', role: 'environment', prompt: `${d.prompt}. ${d.description}. Atmosphere: ${d.atmosphere}. Light: ${d.lighting}. No characters`, negative: `${d.negativePrompt}, people, animals, ${NEGATIVE}`, colors: Object.values(d.colors), views: [{ name: 'wide', prompt: 'wide establishing view' }], width: 1344, height: 768 }); },
    }),
    'slide-picture': action({
      input: Which, output: z.object({ media: z.object({ file: z.string().nullable(), frames: z.null() }), provider: z.string(), ref: Ref }), timeoutMs: 40 * MIN,
      async run({ id }, ctx) { const { provider, images } = await slidePicture(ctx, id); return { media: { file: images[0].ref.file, frames: null }, provider, ref: images[0].ref }; },
    }),
  },
};
