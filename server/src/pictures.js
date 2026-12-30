/**
 * Scene pictures: the chosen AI draws each scene as an SVG, which is turned into a PNG on this computer.
 * The drawing is treated as untrusted: it cannot run code or load files and links.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { renderAsync } from '@resvg/resvg-js';
import { UPLOADS } from './lib.js';
import { WriterError, ask } from './ai.js';

const SYSTEM = `You are an illustrator who draws rich, polished storybook scenes as SVG code.
Build depth with a layered background, middle ground and foreground. Use gradients, soft shadows, rim light and a limited palette. Give people and animals believable proportions, clear silhouettes, faces with expression, and limbs that connect to the body.
Use only <defs>, gradients, <g>, <path>, basic shapes, <clipPath>, <mask>, <use> of your own ids, and a few small blurs. Never use <image>, <script>, <style>, <foreignObject>, links, fonts or animation. Draw no text, letters or numbers.
For children keep it gentle. Never draw religious figures disrespectfully, and draw no real person's likeness.`;
const SCHEMA = { type: 'object', additionalProperties: false, required: ['svg'], properties: { svg: { type: 'string', description: 'One complete <svg> element' } } };

export const canvas = (format) => (format === 'short' ? [1080, 1920] : [1920, 1080]);

/** Reject anything that is not a plain drawing. */
export function clean(svg) {
  const s = String(svg ?? '').replace(/<!--[\s\S]*?-->/g, '');
  const body = s.slice(s.indexOf('<svg'), s.lastIndexOf('</svg>') + 6);
  if (!body.startsWith('<svg') || body.length > 400_000) return null;
  // Only plain shapes, and references only to the drawing's own parts (#id).
  const bad = body.match(/<(image|script|foreignObject|style|iframe|feImage|a)\b|<!|<\?|\bon\w+\s*=|@import|url\((?!\s*['"]?\s*#)|href\s*=(?!\s*["']#)/i);
  if (bad) { console.error(`[pictures] refused a drawing with ${body.slice(bad.index, bad.index + 60)}`); return null; }
  return body;
}

export async function drawScene({ video, scene, characters = [], signal }) {
  const [w, h] = canvas(video.format);
  const known = characters.filter((c) => c.look && `${scene.cast} ${scene.speaker}`.toLowerCase().includes(c.name.toLowerCase()));
  const rows = [
    ['Scene', scene.shows || scene.title], ['What is said here', scene.narration.slice(0, 600)], ['Characters', scene.cast], ['Place', scene.place], ['Shot', scene.camera],
    ['Look of the whole video, the same in every scene', video.design], ['Style', video.setup?.style], ['Audience', video.audience],
  ];
  const request = {
    task: 'pictures', system: SYSTEM, schema: SCHEMA, effort: 'low', timeoutMs: 6 * 60_000, signal,
    prompt: `Draw one picture for the video "${video.title}".

${rows.filter(([, x]) => x).map(([k, x]) => `${k}: ${x}`).join('\n')}
${known.map((c) => `${c.name} looks like this: ${c.look}`).join('\n')}

Canvas: viewBox="0 0 ${w} ${h}", painted to every edge. Put the subject in the middle and keep the bottom fifth calm, because captions cover it. Aim for 60 to 150 shapes.`,
  };
  const body = clean((await ask(request)).svg) ?? clean((await ask(request)).svg); // one more try, a fresh drawing is usually fine
  if (!body) throw new WriterError('The AI did not return a usable picture. Try again, or upload your own.');
  let png;
  try {
    png = (await renderAsync(body, { fitTo: { mode: 'width', value: w }, font: { loadSystemFonts: false } })).asPng();
  } catch (e) {
    console.error('[pictures]', e.message);
    throw new WriterError('The picture could not be drawn. Try again, or upload your own.');
  }
  await fs.mkdir(UPLOADS, { recursive: true });
  const name = `${crypto.randomUUID()}.png`;
  await fs.writeFile(path.join(UPLOADS, name), png);
  return `/uploads/${name}`;
}
