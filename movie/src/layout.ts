/** Places the content of a slide on the screen. Writers never choose coordinates, so every scene is readable and nothing overlaps. */
import type { Layer, MotionScene, MotionScript, Slide } from './media.ts';

type Item = { label: string; icon: Slide['items'][number]['icon'] | null; value: number };
export interface Media { file: string | null; frames: { dir: string; count: number; fps: number } | null }
const base = { z: 1, until: null, exit: 'none' as const, keys: [] };
type Text = Extract<Layer, { kind: 'text' }>;
const text = (id: string, t: string, role: Text['role'], box: [number, number, number, number], at: number, more: Partial<Text> = {}): Layer => ({ ...base, id, kind: 'text', text: t, role, x: box[0], y: box[1], w: box[2], h: box[3], at, enter: 'rise', align: 'center', color: null, ...more });

/** What a slide needs so that it can be drawn. */
export function checkSlide(s: Slide, where = 'slide'): string[] {
  const bad: string[] = []; const n = s.items.length; const need = (ok: boolean, why: string) => { if (!ok) bad.push(`${where} (${s.template}): ${why}`); };
  if (s.template === 'points') need(n >= 2 && n <= 5, 'needs 2 to 5 items');
  if (s.template === 'diagram') { need(n >= 3 && n <= 6, 'needs 3 to 6 items'); need(['flow', 'cycle', 'hub'].includes(s.form), 'form must be flow, cycle or hub'); }
  if (s.template === 'chart') { need(n >= 2 && n <= 7, 'needs 2 to 7 items'); need(['bar', 'line', 'donut'].includes(s.form), 'form must be bar, line or donut'); need(s.items.every((x) => x.value >= 0) && s.items.some((x) => x.value > 0), 'needs values of 0 or more'); }
  if (s.template === 'compare') need(n >= 2 && n <= 6 && n % 2 === 0, 'needs 2, 4 or 6 items: the first half is the left side');
  if (['picture', 'clip'].includes(s.template)) need(s.visual.trim().length > 10, '"visual" must describe the picture');
  if (['title', 'quote', 'outro', 'points', 'diagram', 'chart', 'compare'].includes(s.template)) need(!!s.heading.trim() || (s.template === 'quote' && !!s.text.trim()), 'needs a heading');
  return bad;
}
/** Shorter wording without a writer: the fallback when text does not fit. */
export function trimSlide(s: Slide): Slide {
  const cut = (t: string, max: number) => { if ([...t].length <= max) return t; const words = t.split(/\s+/); let out = ''; for (const w of words) { if ([...`${out} ${w}`].length > max) break; out = `${out} ${w}`.trim(); } return out || [...t].slice(0, max).join(''); };
  return { ...s, heading: cut(s.heading, 32), text: cut(s.text, 70), items: s.items.map((x) => ({ ...x, label: cut(x.label, 18) })) };
}

export function layoutSlide(sc: MotionScript['scenes'][number], index: number, palette: MotionScript['palette'], media: Media | null): MotionScene {
  const s = sc.slide; const items: Item[] = s.items; const layers: Layer[] = []; const d = sc.duration;
  /** Everything is on screen by 60 % of the scene, so there is time to read the last item. */
  const stagger = Math.min(0.9, Math.max(0.15, (d * 0.6 - 0.8) / Math.max(1, items.length)));
  const head = () => { if (s.heading) layers.push(text('heading', s.heading, 'heading', [50, 12, 86, 12], 0.1)); };
  const foot = () => { if (s.text) layers.push(text('note', s.text, 'body', [50, 78, 80, 8], Math.min(d * 0.5, 0.8 + stagger * items.length))); };
  if (s.template === 'title' || s.template === 'outro') {
    if (items[0]) layers.push({ ...base, id: 'icon', kind: 'icon', icon: items[0].icon!, color: palette.accent, x: 50, y: 21, w: 14, h: 20, at: 0.1, enter: 'pop' });
    layers.push(text('heading', s.heading, 'title', [50, items[0] ? 46 : 38, 84, 26], 0.35), ...(s.text ? [text('text', s.text, 'body', [50, items[0] ? 68 : 62, 72, 12], 0.9)] : []));
  } else if (s.template === 'quote') {
    layers.push({ ...base, id: 'card', kind: 'panel', color: palette.surface, radius: 3, x: 50, y: 44, w: 82, h: 56, at: 0, enter: 'pop' }, text('text', s.text || s.heading, 'title', [50, 41, 72, 36], 0.3, { z: 2 }), ...(s.text && s.heading ? [text('by', s.heading, 'label', [50, 65, 60, 7], 1, { z: 2, color: palette.accent })] : []));
  } else if (s.template === 'points') {
    head(); layers.push({ ...base, id: 'points', kind: 'points', items, stagger, x: 50, y: s.text ? 45 : 49, w: 76, h: s.text ? 50 : 58, at: 0.6, enter: 'rise' }); foot();
  } else if (s.template === 'diagram') {
    head(); layers.push({ ...base, id: 'diagram', kind: 'diagram', form: s.form as 'flow', items, stagger, x: 50, y: s.text ? 45 : 49, w: 86, h: s.text ? 50 : 60, at: 0.6, enter: 'draw' }); foot();
  } else if (s.template === 'chart') {
    head(); layers.push({ ...base, id: 'chart', kind: 'chart', form: s.form as 'bar', items, unit: s.unit, x: 50, y: s.text ? 45 : 49, w: 80, h: s.text ? 50 : 60, at: 0.6, enter: 'draw' }); foot();
  } else if (s.template === 'compare') {
    head(); const half = items.length / 2;
    for (const [k, x] of [[0, 27.5], [1, 72.5]]) layers.push({ ...base, id: `side-${k}`, kind: 'panel', color: palette.surface, radius: 3, x, y: s.text ? 45 : 49, w: 41, h: s.text ? 50 : 58, at: 0.4 + k * 0.3, enter: 'rise' }, { ...base, id: `list-${k}`, kind: 'points', items: items.slice(k * half, (k + 1) * half), stagger, x, y: s.text ? 45 : 49, w: 36, h: s.text ? 42 : 50, z: 2, at: 0.8 + k * 0.4, enter: 'rise' });
    foot();
  } else { // picture, clip
    if (media) layers.push({ ...base, id: 'media', kind: 'media', file: media.file, frames: media.frames, fit: 'cover', zoom: media.frames ? 1 : 1.12, x: 50, y: 50, w: 100, h: 100, z: 0, at: 0, enter: 'none' });
    if (s.heading) {
      const tall = s.text ? 30 : 17; const y = 8 + tall / 2;
      /** The card is as wide as a short heading needs, so that it hides little of the picture. */
      const w = s.text ? 50 : Math.min(50, Math.max(22, [...s.heading].length * 2.1 + 8)); const x = 5 + w / 2;
      layers.push({ ...base, id: 'card', kind: 'panel', color: palette.surface, radius: 2, x, y, w, h: tall, at: 0.4, enter: 'wipe' }, text('heading', s.heading, 'heading', [x, s.text ? 16 : y, w - 5, 12], 0.7, { z: 2, align: 'left' }), ...(s.text ? [text('text', s.text, 'body', [30, 29.5, 45, 13], 1, { z: 2, align: 'left' })] : []));
    }
  }
  if (s.effect !== 'none') layers.push({ ...base, id: 'effect', kind: 'effect', effect: s.effect, amount: 0.4, x: 50, y: 50, w: 100, h: 100, z: ['title', 'outro', 'picture', 'clip'].includes(s.template) ? 1 : 0, at: 0, enter: 'fade' });
  return {
    sceneId: sc.id, title: sc.title, duration: d, layers, transition: { type: index === 0 ? 'fade' : index % 3 === 2 ? 'slide' : 'fade', duration: 0.5 },
    background: { from: palette.background, to: palette.surface, pattern: (['dots', 'none', 'grid', 'none', 'rays'] as const)[index % 5] },
  };
}
