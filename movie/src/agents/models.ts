import fsp from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { blender } from '../blender.ts';
import { RIGHT_ARM } from '../clips.ts';
import { CLIPS } from '../contracts.ts';
import type { CharacterDesign } from '../contracts.ts';
import { inspectGlb } from '../glb.ts';
import { makeModel, modelChoice, modelProvider } from '../providers/model3d.ts';
import type { ViewName } from '../providers/model3d.ts';
import { FatalError } from '../errors.ts';
import { inside, refOf } from '../storage.ts';
import { action, MIN, Ref } from './base.ts';
import type { Agent, Context } from './base.ts';
import { choseTool } from '../trace.ts';

const Which = z.object({ id: z.string() }).passthrough();
const Loose = z.record(z.string(), z.unknown());
const designOf = (ctx: Context, id: string) => ctx.dep<{ design: CharacterDesign }>(`design.${id}`).design;
const good = async (file: string) => { const r = await inspectGlb(file); if (!r.ok) throw new Error(`${path.basename(file)} is not usable: ${r.errors.join('; ')}`); return r; };
/** A picture of a model for people to judge. Its absence does not stop the film. */
async function portrait(ctx: Context, id: string, name: string, input: string, extra: Record<string, unknown> = {}) {
  try {
    const out = path.join(ctx.tmp, `${name}.png`);
    await blender('preview', { input, out, size: 640, ...extra }, { tmp: ctx.tmp, signal: ctx.signal });
    return refOf(await ctx.save({ kind: 'image', name, folder: 'images', ext: 'png', from: out, provider: 'blender', procedural: true, label: 'Preview of the 3D model, rendered in Blender', meta: { subject: id, role: 'preview' } }));
  } catch (e) { ctx.signal.throwIfAborted(); ctx.log(`No preview picture: ${(e as Error).message}`, 'warn'); return null; }
}

export const imageTo3D: Agent = {
  id: 'image-to-3d', name: 'Image to 3D', tools: ['Hunyuan3D', 'TRELLIS', 'Built-in model kit', 'GLB checker'],
  responsibilities: ['Turn pictures into 3D models', 'Use several views where the model supports it', 'Follow generation jobs', 'Check every model file'],
  retry: { attempts: 3, backoffMs: 10_000 }, lane: async (_a, film) => { const p = await modelProvider(film._id); return p.usesGpu() ? 'gpu' : p.id === 'procedural' ? 'blender' : 'cpu'; },
  actions: {
    'generate-character': action({
      input: Which, output: z.object({ ref: Ref, provider: z.string(), landmarks: Loose.nullable() }), timeoutMs: 45 * MIN,
      async run({ id }, ctx) {
        const { provider: p, why, passed } = await modelChoice(ctx.project._id); const s = await p.status();
        if (!s.ready) throw new FatalError(`${p.name} is not ready: ${s.note}`);
        const pictures = ctx.dep<{ images: { view: string; ref: { file: string; procedural: boolean } }[] }>(`images.${id}`).images;
        const file = (v: string) => { const x = pictures.find((k) => k.view === v); return x && inside(ctx.project, x.ref.file); };
        if (p.procedural) ctx.log('No image-to-3D model is available. The built-in kit makes this figure from the design; it is not AI-generated.', 'warn');
        else if (pictures.some((x) => x.ref.procedural)) throw new FatalError('The pictures are only colour cards. An image-to-3D model needs real pictures: start ComfyUI or sign in to Claude.');
        if (passed) ctx.log(`${p.name} makes the model. ${why}`, 'warn');
        choseTool({ category: 'image-to-3d', id: p.id, why });
        // A figure that faces the right edge of the picture shows its own right side.
        const views = Object.fromEntries((([['front', file('front')], ['right', file('side')], ['back', file('back')]] as [ViewName, string | undefined][])).filter(([, f]) => f));
        const to = path.join(ctx.tmp, 'model.glb');
        const seed = 1000 + ctx.task.history.length;
        const out = await makeModel(p, { subject: id, image: file('front'), views, seed, design: designOf(ctx, id), tmp: ctx.tmp }, to, { signal: ctx.signal, progress: ctx.progress, log: ctx.log, cost: ctx.cost });
        const { landmarks = null, ...info } = out.info as { landmarks?: Record<string, unknown> | null };
        for (const w of out.report.warnings.slice(0, 5)) ctx.log(w, 'warn');
        const a = await ctx.save({ kind: 'model', name: id, folder: 'models/original', ext: 'glb', from: to, provider: p.id, procedural: p.procedural, label: p.label, meta: { role: 'character', stage: 'original', job: p.procedural ? undefined : out.job, seed, views: out.views, sources: pictures.map((x) => x.ref.file), ...info, triangles: out.report.triangles, textures: out.report.textures, size: out.report.size } });
        return { ref: refOf(a), provider: p.id, landmarks };
      },
    }),
  },
};

export const technicalArtist: Agent = {
  id: 'technical-artist', name: '3D Technical Artist', tools: ['Blender', 'GLB checker'],
  responsibilities: ['Clean meshes and fix normals', 'Create missing UVs', 'Reduce polygons and texture sizes', 'Prepare models for rigging', 'Export finished GLB files'],
  retry: { attempts: 2, backoffMs: 4000 }, lane: (a) => (a === 'check-model' ? 'cpu' : 'blender'),
  actions: {
    'process-model': action({
      input: Which, output: z.object({ ref: Ref, processed: Ref, preview: Ref.nullable(), report: Loose }), timeoutMs: 20 * MIN,
      async run({ id }, ctx) {
        const from = ctx.dep(`model.${id}`); const processed = path.join(ctx.tmp, 'processed.glb'); const optimized = path.join(ctx.tmp, 'optimized.glb');
        ctx.progress(0.1, 'Cleaning the mesh');
        // Generated models come in any size; the kit already has the height of the design.
        const { ok: _ok, error: _error, ...report } = await blender<any>('process_model', { input: inside(ctx.project, from.ref.file), processed, optimized, targetTriangles: 30_000, textureSize: 1024, ...(from.provider === 'procedural' ? {} : { height: designOf(ctx, id).height }) }, { tmp: ctx.tmp, signal: ctx.signal, log: ctx.log });
        await good(processed); const r = await good(optimized);
        const same = { provider: from.ref.procedural ? 'procedural' : from.provider, procedural: from.ref.procedural };
        const base = from.ref.label;
        const a = await ctx.save({ kind: 'model', name: `${id}-processed`, folder: 'models/processed', ext: 'glb', from: processed, ...same, label: `${base}; cleaned in Blender`, meta: { role: 'character', stage: 'processed', report } });
        ctx.progress(0.7, 'Taking a picture');
        const preview = await portrait(ctx, id, `${id}-model`, optimized);
        const b = await ctx.save({ kind: 'model', name: `${id}-optimized`, folder: 'models/optimized', ext: 'glb', from: optimized, ...same, label: `${base}; cleaned and optimised in Blender`, meta: { role: 'character', stage: 'optimized', triangles: r.triangles, size: r.size } });
        return { ref: refOf(b), processed: refOf(a), preview, report };
      },
    }),
    /** Sets and props are made clean, so they are only checked and copied: joining their parts would break water, wings and shared geometry. */
    'check-model': action({
      input: z.object({ id: z.string(), from: z.string() }).passthrough(), output: z.object({ ref: Ref, triangles: z.number(), height: z.number() }), timeoutMs: 5 * MIN,
      async run({ id, from }, ctx) {
        const src = ctx.dep(from); const r = await good(inside(ctx.project, src.ref.file));
        if (r.triangles > 400_000) throw new FatalError(`${id} has ${r.triangles} triangles, which is too many to render`);
        const copy = path.join(ctx.tmp, 'copy.glb'); await fsp.copyFile(inside(ctx.project, src.ref.file), copy);
        const a = await ctx.save({ kind: 'model', name: `${id}-optimized`, folder: 'models/optimized', ext: 'glb', from: copy, provider: 'procedural', procedural: true, label: src.ref.label, meta: { role: 'set', stage: 'optimized', triangles: r.triangles, size: r.size } });
        return { ref: refOf(a), triangles: r.triangles, height: src.height };
      },
    }),
  },
};

export const rigging: Agent = {
  id: 'rigging', name: 'Rigging', tools: ['Blender', 'GLB checker'],
  responsibilities: ['Keep a good existing skeleton', 'Build a skeleton where there is none', 'Weight the skin to the bones', 'Check joints and weights'],
  retry: { attempts: 2, backoffMs: 4000 }, lane: () => 'blender',
  actions: {
    'rig-character': action({
      input: Which, output: z.object({ ref: Ref, report: Loose }), timeoutMs: 15 * MIN,
      async run({ id }, ctx) {
        const out = path.join(ctx.tmp, 'rigged.glb'); const from = ctx.dep(`process.${id}`).ref; const { landmarks } = ctx.dep(`model.${id}`);
        const { ok: _ok, error: _error, ...report } = await blender<any>('rig', { input: inside(ctx.project, from.file), out, kind: designOf(ctx, id).species === 'bird' ? 'bird' : 'biped', ...(landmarks ? { landmarks } : {}) }, { tmp: ctx.tmp, signal: ctx.signal, log: ctx.log });
        const r = await good(out);
        if (r.joints < 3) throw new Error(`The skeleton of ${id} has only ${r.joints} joints`);
        const a = await ctx.save({ kind: 'model', name: `${id}-rigged`, folder: 'models/processed', ext: 'glb', from: out, provider: 'blender', procedural: from.procedural, label: `${from.label.split(';')[0]}; skeleton added in Blender`, meta: { role: 'character', stage: 'rigged', joints: r.joints, report } });
        return { ref: refOf(a), report };
      },
    }),
  },
};

export const animation: Agent = {
  id: 'animation', name: 'Animation', tools: ['Blender', 'Clip library', 'GLB checker'],
  responsibilities: ['Create walking, running, talking and other clips', 'Keep clips reusable', 'Make every clip loop', 'Check that all needed clips exist'],
  retry: { attempts: 2, backoffMs: 4000 }, lane: () => 'blender',
  actions: {
    'animate-character': action({
      input: Which, output: z.object({ ref: Ref, clips: z.array(z.object({ name: z.string(), sec: z.number() })), preview: Ref.nullable() }), timeoutMs: 15 * MIN,
      validate: (o) => CLIPS.filter((c) => !o.clips.some((k) => k.name === c && k.sec > 0)).map((c) => `the clip "${c}" is missing`),
      async run({ id }, ctx) {
        const from = ctx.dep(`rig.${id}`).ref; const out = path.join(ctx.tmp, 'animated.glb');
        await blender('animate', { input: inside(ctx.project, from.file), out, clips: [...CLIPS, ...Object.values(RIGHT_ARM)] }, { tmp: ctx.tmp, signal: ctx.signal, log: ctx.log });
        const r = await good(out);
        ctx.progress(0.7, 'Taking a picture');
        const preview = await portrait(ctx, id, `${id}-walk`, out, { clip: 'walk', frame: 6 });
        const a = await ctx.save({ kind: 'animation', name: id, folder: 'animations', ext: 'glb', from: out, provider: 'blender', procedural: true, label: `${from.label.split(';')[0]}; animated by code in Blender`, meta: { role: 'character', clips: r.clips, joints: r.joints, triangles: r.triangles, size: r.size } });
        return { ref: refOf(a), clips: r.clips, preview };
      },
    }),
  },
};
