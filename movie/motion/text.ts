/** Text: measured, wrapped, shrunk to fit its box, and painted. The browser shapes it, so Hindi conjuncts are right. */
import { clamp, group, outCubic, sprite, type G, type Pen } from './base.ts';

export const FAMILY = 'StudioText';
export interface Style { size: number; min: number; weight: number; line: number }
/** Sizes for a 1080p film. Below `min` a text is too small to read in a video. */
export const ROLES = {
  title: { size: 124, min: 52, weight: 800, line: 1.24 }, heading: { size: 72, min: 38, weight: 700, line: 1.28 },
  body: { size: 50, min: 27, weight: 500, line: 1.42 }, label: { size: 32, min: 21, weight: 600, line: 1.32 },
} as const satisfies Record<string, Style>;
export interface Fitted { lines: { text: string; w: number }[]; size: number; step: number; weight: number; w: number; h: number; ok: boolean }

const clusters = new Intl.Segmenter('hi', { granularity: 'grapheme' });
export const graphemes = (s: string) => [...clusters.segment(s)].map((x) => x.segment);
export function font(g: G, size: number, weight: number) {
  g.font = `${weight} ${size}px ${FAMILY}`; g.textRendering = 'geometricPrecision'; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
}
/** Words into lines. A word wider than the box is broken between letters only when `force` is set. */
function wrap(g: G, text: string, width: number, force: boolean): Fitted['lines'] | null {
  const lines: string[] = [];
  for (const part of text.split('\n')) {
    let line = '';
    for (let word of part.split(/[ \t]+/).filter(Boolean)) {
      if (g.measureText(word).width > width) {
        if (!force) return null;
        if (line) { lines.push(line); line = ''; }
        let piece = '';
        for (const c of graphemes(word)) { if (piece && g.measureText(piece + c).width > width) { lines.push(piece); piece = ''; } piece += c; }
        word = piece;
      }
      const next = line ? `${line} ${word}` : word;
      if (line && g.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
  }
  return lines.map((t) => ({ text: t, w: g.measureText(t).width }));
}
const memo = new Map<string, Fitted>();
export const forgetText = () => memo.clear();
/** The largest size at which the text fits, with lines of similar length. */
export function fit(pen: Pen, text: string, w: number, h: number, style: Style, start = style.size * pen.S): Fitted {
  const { g, S } = pen; const clean = text.trim(); const key = [clean, w.toFixed(1), h.toFixed(1), style.min, style.weight, start.toFixed(2), S].join('|');
  const old = memo.get(key); if (old) return old;
  g.save();
  const least = Math.min(start, style.min * S);
  const attempt = (size: number, width = w, force = false): Fitted | null => {
    font(g, size, style.weight);
    const lines = wrap(g, clean, width, force); const step = size * style.line;
    return lines && { lines, size, step, weight: style.weight, w: Math.max(0, ...lines.map((l) => l.w)), h: lines.length * step, ok: true };
  };
  const good = (f: Fitted | null) => !!f && f.h <= h + 0.5;
  let best = attempt(start);
  if (!good(best)) {
    best = attempt(least);
    if (good(best)) { let a = least; let b = start; for (let i = 0; i < 9; i++) { const m = (a + b) / 2; const f = attempt(m); if (good(f)) { best = f; a = m; } else b = m; } } else {
      let f = attempt(least, w, true)!;
      for (let size = least; f.h > h && size > 8 * S; size *= 0.93) f = attempt(size, w, true)!;
      best = { ...f, ok: false };
    }
  }
  let out = best!;
  if (out.ok && out.lines.length > 1 && !clean.includes('\n')) {
    let a = out.w / 2; let b = w;
    for (let i = 0; i < 8; i++) { const m = (a + b) / 2; const f = attempt(out.size, m); if (f && f.lines.length === out.lines.length) { out = f; b = m; } else a = m; }
  }
  g.restore();
  if (memo.size > 4000) memo.clear();
  memo.set(key, out);
  return out;
}
/** One size for a set of labels, so a list looks even. */
export function fitAll(pen: Pen, texts: string[], w: number, h: number, style: Style, what: string) {
  const first = texts.map((t) => fit(pen, t, w, h, style));
  first.forEach((f, i) => { if (!f.ok) pen.report(`"${short(texts[i])}" does not fit in ${what}`); });
  const size = Math.min(...first.map((f) => f.size));
  return texts.map((t, i) => (first[i].ok ? fit(pen, t, w, h, style, size) : first[i]));
}
export const short = (s: string) => { const g = graphemes(s.trim()); return g.length > 32 ? `${g.slice(0, 31).join('')}…` : g.join(''); };

export type Reveal = { kind: 'rise' | 'type'; sec: number } | null;
/** Paint a fitted text in a box centred on x, y. `reveal` brings it in word by word or letter by letter. */
export function paint(pen: Pen, f: Fitted, x: number, y: number, w: number, align: 'left' | 'center' | 'right', color: string, reveal: Reveal = null, shadow = false) {
  const { g, S } = pen; const top = y - f.h / 2;
  const left = (l: { w: number }) => x + (align === 'center' ? -l.w / 2 : align === 'right' ? w / 2 - l.w : -w / 2);
  g.save(); font(g, f.size, f.weight); g.fillStyle = color;
  if (pen.marks) {
    const m = g.getTransform();
    for (const [i, l] of f.lines.entries()) {
      if (!l.text) continue;
      const pts = [[0, 0.1], [1, 0.1], [0, 0.9], [1, 0.9]].map(([a, b]) => new DOMPoint(left(l) + a * l.w, top + (i + b) * f.step).matrixTransform(m));
      pen.marks.push({ text: l.text, color, alpha: g.globalAlpha, x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)) });
    }
    g.restore(); return;
  }
  // Hindi letters overlap where they join. Half-transparent, those places would show as darker lines, so such text is
  // first drawn solid on its own and then laid over the picture.
  const put = (s: string, px: number, py: number) => {
    if (g.globalAlpha > 0.995) { g.fillText(s, px, py); return; }
    const pad = Math.ceil(f.size * 0.6); const wide = g.measureText(s).width + pad * 2; const up = Math.ceil(f.size * 1.15) + pad;
    const c = sprite(pen, `text ${s}|${f.size.toFixed(2)}|${f.weight}|${color}|${shadow}`, wide, up + f.size * 0.6 + pad, (q) => { font(q, f.size, f.weight); q.fillStyle = color; if (shadow) shadowOn(q); q.fillText(s, pad, up); });
    g.save(); g.shadowColor = 'transparent'; g.drawImage(c, px - pad, py - up); g.restore();
  };
  const shadowOn = (q: G) => { q.shadowColor = 'rgba(0,0,0,0.55)'; q.shadowBlur = f.size * 0.22; q.shadowOffsetY = f.size * 0.04; };
  if (shadow) shadowOn(g);
  let word = 0; let letter = 0; const words = f.lines.reduce((n, l) => n + l.text.split(' ').length, 0);
  for (const [i, l] of f.lines.entries()) {
    const at = left(l); const base = top + (i + 0.5) * f.step + f.size * 0.33;
    if (!reveal) { put(l.text, at, base); continue; }
    if (reveal.kind === 'type') {
      const all = graphemes(l.text); const shown = clamp(Math.floor(reveal.sec * 24) - letter, 0, all.length); const typing = shown > 0 && shown < all.length;
      const part = all.slice(0, shown).join('');
      if (part) put(part, at, base);
      if (typing) g.fillRect(at + g.measureText(part).width + 5 * S, base - f.size * 0.74, Math.max(2, f.size * 0.06), f.size * 0.92);
      letter += all.length; continue;
    }
    let done = '';
    for (const wd of l.text.split(' ')) {
      const p = outCubic(clamp((reveal.sec - (word++ * 0.6) / Math.max(6, words)) / 0.6));
      const dx = done ? g.measureText(`${done} `).width : 0; done = done ? `${done} ${wd}` : wd;
      group(g, p, () => put(wd, at + dx, base + (1 - p) * f.size * 0.55));
    }
  }
  g.restore();
}
