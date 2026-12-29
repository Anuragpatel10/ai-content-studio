/** The motion engine. Draws any moment of a MotionFilm as a pure function of time; used by the renderer and by the live preview. */
import type { Layer, MotionFilm, MotionScene } from '../src/media.ts';
import { around, blend, canvasOf, card, clamp, context, contrast, group, inOut, isDark, light, mix, outBack, outCubic, ramp, readable, rgb, sprite, alpha, type Pen, type TextMark } from './base.ts';
import { background, effect } from './effects.ts';
import { chart, diagram, icon, points, type Box } from './layers.ts';
import { FAMILY, ROLES, fit, forgetText, paint, short, type Reveal } from './text.ts';

export const WEIGHTS = [500, 600, 700, 800] as const;
export interface MotionOptions {
  canvas: HTMLCanvasElement; film: MotionFilm;
  /** Where the project folder is served, for example "/movie-files/water-cycle". */
  baseUrl: string;
  /** Where a weight of Noto Sans Devanagari is served. */
  fontUrl(weight: (typeof WEIGHTS)[number]): string;
  /** Below 1 for a light preview. */
  pixelRatio?: number;
  /** Load only these scenes (and the scene each one comes from). */
  scenes?: string[];
  /** Leave out pictures that do not load, and list them, instead of stopping. Used by the checks. */
  lenient?: boolean;
}
export interface MotionEngine {
  ready: Promise<void>; duration: number;
  /** Draw the film at `t` seconds. Resolves when the picture is complete; a newer call replaces an older one. */
  seek(t: number): Promise<void>;
  /** Problems a viewer would notice in one scene. Needs `ready`. */
  check(sceneId: string): Promise<string[]>;
  dispose(): void;
}
type Media = Extract<Layer, { kind: 'media' }>;
type TextLayer = Extract<Layer, { kind: 'text' }>;
interface Plan { scene: MotionScene; start: number; first: number; count: number; layers: Layer[]; on: Map<Layer, string>; shades: Map<Layer, Layer[]> }

const endOf = (l: Layer, s: MotionScene) => Math.min(l.until ?? s.duration, s.duration);
const meets = (a: Layer, b: Layer, s: MotionScene) => a.at < endOf(b, s) && b.at < endOf(a, s);
const framePath = (m: NonNullable<Media['frames']>, n: number) => `${m.dir}/f${String(n).padStart(6, '0')}.png`;

/** What lies under each text decides its colour: a panel, a picture (which then gets a shade) or the background. */
function planOf(film: MotionFilm): Plan[] {
  let at = 0;
  return film.scenes.map((scene) => {
    const start = at; const first = Math.round(at * film.fps); at += scene.duration;
    const layers = scene.layers.map((l, i) => ({ l, i })).sort((a, b) => a.l.z - b.l.z || a.i - b.i).map((x) => x.l);
    const on = new Map<Layer, string>(); const shades = new Map<Layer, Layer[]>();
    for (const [i, l] of layers.entries()) {
      const under = layers.slice(0, i).findLast((o) => (o.kind === 'panel' || o.kind === 'media') && meets(o, l, scene) && Math.abs(o.x - l.x) < o.w / 2 && Math.abs(o.y - l.y) < o.h / 2);
      const ground = blend(scene.background.from, scene.background.to, clamp(l.y / 100));
      if (under?.kind === 'panel') on.set(l, under.color ?? film.palette.surface);
      else if (under && ['text', 'diagram', 'chart'].includes(l.kind)) { on.set(l, shadeColor(scene)); shades.set(under, [...(shades.get(under) ?? []), l]); } else on.set(l, ground);
    }
    return { scene, start, first, count: Math.round(at * film.fps) - first, layers, on, shades };
  });
}
const shadeColor = (s: MotionScene) => { const c = blend(s.background.from, '#060a18', 0.62); return isDark(c) && light(rgb(c)) < 0.04 ? c : '#0a1020'; };

export function createMotion({ canvas, film, baseUrl, fontUrl, pixelRatio = 1, scenes, lenient = false }: MotionOptions): MotionEngine {
  const W = Math.round(film.width * pixelRatio); const H = Math.round(film.height * pixelRatio);
  canvas.width = W; canvas.height = H;
  const main = context(canvas); const plans = planOf(film); const problems = new Set<string>(); const lost = new Set<string>();
  const pen: Pen = { g: main, W, H, S: Math.sqrt(W * H) / 1440, film, cache: new Map(), marks: null, report() {} };
  let second: ReturnType<typeof canvasOf> | null = null; let gone = false; let loaded = false; let turn = 0;
  const stills = new Map<string, ImageBitmap>(); const clips = new Map<string, ImageBitmap>(); const faces: FontFace[] = [];
  const wanted = plans.filter((p, i) => !scenes || scenes.includes(p.scene.sceneId) || (!!plans[i + 1] && scenes.includes(plans[i + 1].scene.sceneId) && plans[i + 1].scene.transition.type !== 'cut'));

  async function picture(file: string) {
    try {
      const res = await fetch(`${baseUrl}/${file.split('/').map(encodeURIComponent).join('/')}`);
      if (!res.ok) throw new Error(await res.text());
      return await createImageBitmap(await res.blob());
    } catch (e) {
      if (!lenient) throw new Error(`${file} could not be loaded: ${(e as Error).message}`);
      lost.add(file); return null;
    }
  }
  const ready = (async () => {
    forgetText();
    await Promise.all(WEIGHTS.map(async (w) => { const f = await new FontFace(FAMILY, `url(${JSON.stringify(fontUrl(w))})`, { weight: String(w) }).load(); document.fonts.add(f); faces.push(f); }));
    for (const p of wanted) for (const l of p.layers) {
      if (l.kind !== 'media') continue;
      if (!l.file && !l.frames) { if (!lenient) throw new Error(`The media layer "${l.id}" of ${p.scene.sceneId} has no picture`); continue; }
      if (l.file && !l.frames && !stills.has(l.file)) { const b = await picture(l.file); if (b) stills.set(l.file, b); }
    }
    loaded = !gone;
  })();

  const local = (p: Plan, frame: number) => clamp(frame / film.fps - p.start, 0, p.scene.duration);
  const lastMoment = (p: Plan) => local(p, p.first + p.count - 1);
  const clipFrame = (l: Media, t: number) => framePath(l.frames!, clamp(Math.floor((t - l.at) * l.frames!.fps + 1e-6), 0, Math.max(0, l.frames!.count - 1)));
  /** Read the clip pictures this moment needs. Only a few are kept. */
  async function fetchClips(p: Plan, t: number) {
    for (const l of p.layers) {
      if (l.kind !== 'media' || !l.frames || t < l.at || t > endOf(l, p.scene)) continue;
      const file = clipFrame(l, t); let b = clips.get(file) ?? null;
      if (b) clips.delete(file); else b = await picture(file);
      if (b) clips.set(file, b);
    }
    while (clips.size > 12) { const [k, b] = clips.entries().next().value!; b.close(); clips.delete(k); }
  }

  function media(l: Media, b: Box, t: number, life: number, shades: Layer[], dark: string) {
    const { g, S } = pen; const src = l.frames ? clips.get(clipFrame(l, t)) : l.file ? stills.get(l.file) : null;
    if (!src) return;
    const full = b.w >= W * 0.985 && b.h >= H * 0.985; const big = l.fit === 'cover' ? Math.max(b.w / src.width, b.h / src.height) : Math.min(b.w / src.width, b.h / src.height);
    const w = src.width * big; const h = src.height * big; const seen = { w: Math.min(b.w, w), h: Math.min(b.h, h) }; const x = b.x + b.w / 2; const y = b.y + b.h / 2; const r = full ? 0 : Math.min(30 * S, seen.w * 0.08, seen.h * 0.08);
    // Frames of a scene keep this size, so the push-in never changes speed between two pictures.
    const most = Math.max(l.zoom, 1 / l.zoom, 1); const p = clamp((t - l.at) / life); const zoom = l.zoom >= 1 ? 1 + (l.zoom - 1) * p : (1 / l.zoom) * (1 - p) + p;
    let from: CanvasImageSource = src;
    if (!l.frames && w * most < src.width * 0.75) from = sprite(pen, `still ${l.file} ${(w * most).toFixed(0)}`, w * most, h * most, (q, cw, ch) => { const half = halve(src, cw, ch); q.drawImage(half, 0, 0, cw, ch); });
    if (!full) card(pen, x, y, seen.w, seen.h, r, '#10151f');
    g.save(); g.beginPath(); g.roundRect(x - seen.w / 2, y - seen.h / 2, seen.w, seen.h, r); g.clip(); g.drawImage(from, x - (w * zoom) / 2, y - (h * zoom) / 2, w * zoom, h * zoom);
    if (shades.length) shade(b, shades, dark);
    g.restore();
  }
  /** Darken the side of a picture where a text is, so that it can be read on any picture. */
  function shade(b: Box, over: Layer[], dark: string) {
    // One shade for everything written on the picture, only as large as the words really are.
    const all = over.map((l) => {
      const o = boxOf(l); if (l.kind !== 'text') return o;
      const f = textFit(l, o); const x = l.align === 'left' ? o.x : l.align === 'right' ? o.x + o.w - f.w : o.x + (o.w - f.w) / 2; return { x, y: o.y + (o.h - f.h) / 2, w: f.w, h: f.h };
    });
    const x0 = Math.min(...all.map((o) => o.x)); const y0 = Math.min(...all.map((o) => o.y)); const s = { x: x0, y: y0, w: Math.max(...all.map((o) => o.x + o.w)) - x0, h: Math.max(...all.map((o) => o.y + o.h)) - y0 };
    const { g } = pen; const room = { top: s.y - b.y, bottom: b.y + b.h - s.y - s.h, left: s.x - b.x, right: b.x + b.w - s.x - s.w };
    const wide = s.w > b.w * 0.6; const side = (wide ? (['top', 'bottom'] as const) : (['left', 'right'] as const)).reduce((a, k) => (room[k] < room[a] ? k : a), wide ? 'bottom' as const : 'left' as const) as keyof typeof room;
    const far = Math.max(0, room[({ top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const)[side]]); const size = wide ? b.h : b.w; const reach = size - far;
    if (reach > size * 0.8) { g.fillStyle = alpha(dark, 0.6); g.fillRect(b.x, b.y, b.w, b.h); return; }
    const end = Math.min(size, reach + size * 0.34); const knee = reach / end;
    const f = side === 'top' ? g.createLinearGradient(0, b.y, 0, b.y + end) : side === 'bottom' ? g.createLinearGradient(0, b.y + b.h, 0, b.y + b.h - end) : side === 'left' ? g.createLinearGradient(b.x, 0, b.x + end, 0) : g.createLinearGradient(b.x + b.w, 0, b.x + b.w - end, 0);
    for (let i = 0; i <= 12; i++) { const u = i / 12; const fall = clamp((u - knee * 0.55) / (1 - knee * 0.55)); f.addColorStop(u, alpha(dark, 0.74 * (1 - fall * fall * (3 - 2 * fall)))); }
    g.fillStyle = f; g.fillRect(b.x, b.y, b.w, b.h);
  }

  const boxOf = (l: Layer): Box => ({ x: ((l.x - l.w / 2) / 100) * W, y: ((l.y - l.h / 2) / 100) * H, w: (l.w / 100) * W, h: (l.h / 100) * H });
  function moved(l: Layer, t: number) {
    const keys = [...l.keys].sort((a, b) => a.t - b.t); if (!keys.length) return { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 };
    const i = keys.findIndex((k) => k.t > t); if (i === 0) return keys[0]; if (i < 0) return keys.at(-1)!;
    const a = keys[i - 1]; const b = keys[i]; const u = inOut((t - a.t) / (b.t - a.t));
    return { x: mix(a.x, b.x, u), y: mix(a.y, b.y, u), scale: mix(a.scale, b.scale, u), rotate: mix(a.rotate, b.rotate, u), opacity: mix(a.opacity, b.opacity, u) };
  }
  const textFit = (l: TextLayer, b: Box) => { const f = fit(pen, l.text, b.w, b.h, ROLES[l.role]); if (!f.ok) pen.report(`"${short(l.text)}" does not fit in its box`); return f; };

  function layer(plan: Plan, l: Layer, t: number) {
    const { g, S } = pen; const end = endOf(l, plan.scene); if (t < l.at || t > end || end <= l.at || (l.until !== null && t >= l.until)) return;
    const life = end - l.at; const age = t - l.at; const b = boxOf(l); const cx = b.x + b.w / 2; const cy = b.y + b.h / 2; const on = plan.on.get(l)!;
    const short = Math.min(1, life / 1.6); const own = l.kind === 'points' || l.kind === 'diagram' || l.kind === 'chart';
    // Lists, diagrams and charts bring in their parts themselves; "draw" and "type" become a wipe where they mean nothing.
    let enter = own ? (l.enter === 'wipe' ? 'wipe' : 'none') : l.enter;
    if ((enter === 'draw' && l.kind !== 'icon') || (enter === 'type' && l.kind !== 'text')) enter = 'wipe';
    const p = ramp(age, 0, ({ none: 0, fade: 0.6, rise: 0.8, pop: 0.6, wipe: 0.9, draw: 0, type: 0 } as const)[enter] * short); const e = outCubic(p);
    const out = l.exit === 'none' ? 0 : ramp(t, end - 0.45 * short, 0.45 * short); const k = moved(l, t);
    let reveal: Reveal = null;
    if (l.kind === 'text' && enter === 'type') reveal = { kind: 'type', sec: age }; else if (l.kind === 'text' && enter === 'rise') { reveal = age < 1.6 ? { kind: 'rise', sec: age / short } : null; }
    let a = k.opacity * (1 - out * out); if (enter === 'fade') a *= e; if (enter === 'pop') a *= clamp(p * 2.5); if (enter === 'rise' && !reveal) a *= e;
    group(g, clamp(a), () => {
      g.translate((k.x / 100) * W, (k.y / 100) * H + (enter === 'rise' && l.kind !== 'text' ? (1 - e) * 70 * S : 0) + (l.exit === 'sink' ? out ** 2 * 60 * S : 0));
      const s = k.scale * (enter === 'pop' ? mix(0.6, 1, outBack(p)) : 1); if (s !== 1 || k.rotate) around(g, cx, cy, Math.max(0.001, s), (k.rotate * Math.PI) / 180);
      if (enter === 'wipe' && p < 1) { g.beginPath(); g.rect(b.x - 80 * S, b.y - 80 * S, (b.w + 160 * S) * inOut(p), b.h + 160 * S); g.clip(); }
      switch (l.kind) {
        case 'text': {
          const wish = l.color ?? (isDark(on) === isDark(film.palette.text) ? '#ffffff' : film.palette.text);
          paint(pen, textFit(l, b), cx, cy, b.w, l.align, l.color ?? readable(on, wish), reveal, on === shadeColor(plan.scene)); break;
        }
        case 'icon': icon(pen, l, b, age); break;
        case 'panel': card(pen, cx, cy, b.w, b.h, (l.radius / 100) * Math.min(W, H), l.color ?? film.palette.surface); break;
        case 'points': points(pen, l, b, age, life); break;
        case 'diagram': diagram(pen, l, b, age, life, on); break;
        case 'chart': chart(pen, l, b, age, life, on); break;
        case 'media': media(l, b, t, life, plan.shades.get(l) ?? [], shadeColor(plan.scene)); break;
        case 'effect': effect(pen, l.effect, b, l.amount, age, l.id); break;
      }
    });
  }
  function drawScene(plan: Plan, t: number) {
    const { g } = pen; g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip();
    background(pen, plan.scene, t); for (const l of plan.layers) layer(plan, l, t); g.restore();
  }
  /** Draw on the second canvas and return it. */
  function aside(draw: () => void) {
    second ??= canvasOf(W, H); const was = pen.g; pen.g = second.g;
    try { draw(); } finally { pen.g = was; }
    return second.c;
  }

  async function seek(time: number) {
    if (!loaded) throw new Error('Wait for engine.ready before seeking');
    const mine = ++turn; const frame = clamp(Math.round(time * film.fps), 0, plans.at(-1)!.first + plans.at(-1)!.count - 1);
    const i = plans.findLastIndex((p) => p.first <= frame && p.count > 0); const plan = plans[i];
    if (!wanted.includes(plan)) throw new Error(`Scene ${plan.scene.sceneId} is not loaded`);
    const t = local(plan, frame); const { type, duration } = plan.scene.transition; const u = type === 'cut' || duration <= 0 ? 1 : clamp((frame - plan.first + 1) / (duration * film.fps + 1));
    const before = u < 1 ? plans[i - 1] : undefined; const then = before ? lastMoment(before) : 0;
    await fetchClips(plan, t); if (before) await fetchClips(before, then);
    if (gone || mine !== turn) return;
    if (pen.cache.size > 400) pen.cache.clear();
    main.setTransform(1, 0, 0, 1, 0, 0); main.globalAlpha = 1;
    if (u >= 1) return drawScene(plan, t);
    if (type === 'slide' && before) {
      const x = inOut(u); drawPushed(before, then, -x * W * 0.35); main.fillStyle = `rgba(4,8,20,${0.45 * x})`; main.fillRect(0, 0, W, H);
      const next = aside(() => drawScene(plan, t)); const left = (1 - x) * W;
      const edge = main.createLinearGradient(left - 90 * pen.S, 0, left, 0); edge.addColorStop(0, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(0,0,0,0.35)'); main.fillStyle = edge; main.fillRect(left - 90 * pen.S, 0, 90 * pen.S, H);
      main.drawImage(next, left, 0); return;
    }
    if (before) drawScene(before, then); else { main.fillStyle = blend(film.palette.background, '#000000', 0.5); main.fillRect(0, 0, W, H); }
    const next = aside(() => drawScene(plan, t)); group(main, inOut(u), () => main.drawImage(next, 0, 0));
  }
  function drawPushed(p: Plan, t: number, dx: number) { main.save(); main.translate(dx, 0); drawScene(p, t); main.restore(); main.setTransform(1, 0, 0, 1, 0, 0); }

  async function check(sceneId: string) {
    if (!loaded) throw new Error('Wait for engine.ready before checking');
    const plan = plans.find((p) => p.scene.sceneId === sceneId); if (!plan) throw new Error(`There is no scene "${sceneId}" in this film`);
    const { scene } = plan; problems.clear(); for (const f of lost) problems.add(`${f} is missing or is not a picture`);
    const say = (l: Layer, m: string) => problems.add(`${l.id}: ${m}`);
    for (const l of plan.layers) {
      if (l.at >= scene.duration || endOf(l, scene) <= l.at) say(l, `is never seen: it starts at ${l.at} s and the scene is ${scene.duration} s long`);
      if (l.kind === 'media' && !l.file && !l.frames) say(l, 'has no picture');
      if (l.kind === 'text' && !l.text.trim()) say(l, 'is an empty text');
      if ((l.kind === 'points' || l.kind === 'diagram' || l.kind === 'chart') && !l.items.length) say(l, 'has no items');
    }
    const last = lastMoment(plan); const moments = [scene.duration / 3, (scene.duration * 2) / 3, last]; const seen = new Set<Layer>(); const dim = new Set<string>();
    const visible = (l: Layer, t: number) => t >= l.at + 1.2 && t < endOf(l, scene) - (l.exit === 'none' ? 0 : 0.5);
    // Texts that come and go between those moments are looked at in the middle of their own time.
    for (const l of plan.layers) if (['text', 'points', 'diagram', 'chart'].includes(l.kind) && !moments.some((t) => visible(l, t)) && l.at < scene.duration) moments.push((l.at + endOf(l, scene)) / 2);
    for (const t of moments) {
      await fetchClips(plan, t); for (const f of lost) problems.add(`${f} is missing or is not a picture`);
      // Once without texts, to know what each one is painted on.
      const marks: { l: Layer; m: TextMark }[] = []; const board = aside(() => {
        background(pen, scene, t);
        for (const l of plan.layers) { pen.marks = []; pen.report = (m) => say(l, m); layer(plan, l, t); marks.push(...pen.marks.map((m) => ({ l, m }))); }
      });
      pen.marks = null; pen.report = () => {};
      const { data } = second!.g.getImageData(0, 0, board.width, board.height);
      for (const { l, m } of marks) {
        const slack = 0.004 * Math.min(W, H);
        if (!seen.has(l) && (m.x0 < -slack || m.y0 < -slack || m.x1 > W + slack || m.y1 > H + slack)) { seen.add(l); say(l, `"${short(m.text)}" is partly outside the frame at ${t.toFixed(1)} s`); }
        if (dim.has(`${l.id} ${m.text}`) || m.alpha < 0.95) continue;
        let bad = 0; let all = 0; const ink = rgb(m.color);
        for (let i = 0; i < 24; i++) for (let j = 0; j < 6; j++) {
          const x = Math.round(mix(m.x0, m.x1, (i + 0.5) / 24)); const y = Math.round(mix(m.y0, m.y1, (j + 0.5) / 6)); if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const o = (y * W + x) * 4; all++; if (contrast(ink, [data[o], data[o + 1], data[o + 2]]) < 3) bad++;
        }
        if (all && bad / all > 0.15) { dim.add(`${l.id} ${m.text}`); say(l, `"${short(m.text)}" is hard to read at ${t.toFixed(1)} s: too little contrast with what is behind it`); }
      }
      for (const l of plan.layers) {
        if (t < l.at || t >= endOf(l, scene) || seen.has(l)) continue;
        const k = moved(l, t); const w = l.w * k.scale; const h = l.h * k.scale; const x = l.x + k.x; const y = l.y + k.y; if (k.opacity < 0.05) continue;
        const left = x - w / 2; const top = y - h / 2; const area = Math.max(0, Math.min(100, left + w) - Math.max(0, left)) * Math.max(0, Math.min(100, top + h) - Math.max(0, top)) / (w * h);
        // Pictures, panels and effects may run over the edge on purpose; content may not.
        const free = l.kind === 'media' || l.kind === 'panel' || l.kind === 'effect';
        if (free ? area < 0.4 && w * h * area < 2000 : left < -0.5 || top < -0.5 || left + w > 100.5 || top + h > 100.5) { seen.add(l); say(l, `is ${area < 0.01 ? '' : 'partly '}outside the frame at ${t.toFixed(1)} s`); }
      }
    }
    return [...problems];
  }

  return {
    ready, duration: film.scenes.reduce((a, s) => a + s.duration, 0), seek, check,
    dispose() { gone = true; loaded = false; for (const b of [...stills.values(), ...clips.values()]) b.close(); stills.clear(); clips.clear(); pen.cache.clear(); faces.forEach((f) => document.fonts.delete(f)); },
  };
}
/** Shrink in steps of a half: one big step would skip pixels and flicker. */
function halve(src: ImageBitmap, w: number, h: number): CanvasImageSource {
  let from: CanvasImageSource = src; let sw = src.width; let sh = src.height;
  while (sw > w * 2 && sh > h * 2) { sw = Math.round(sw / 2); sh = Math.round(sh / 2); const { c, g } = canvasOf(sw, sh); g.drawImage(from, 0, 0, sw, sh); from = c; }
  return from;
}
