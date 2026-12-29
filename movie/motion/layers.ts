/** Draws the content layers: icons, lists, diagrams and charts. Boxes are in pixels, times in seconds since the layer began. */
import type { Layer } from '../src/media.ts';
import { TAU, alpha, around, blend, card, clamp, contrast, glow, group, inOut, mix, outBack, outCubic, outQuint, ramp, readable, rgb, sprite, type G, type Pen } from './base.ts';
import { ICON_FILLS, ICON_PATHS, type IconName } from './icons.ts';
import { ROLES, fit, fitAll, paint } from './text.ts';

export type Box = { x: number; y: number; w: number; h: number };
type Item = Extract<Layer, { kind: 'points' }>['items'][number];
type Of<K extends Layer['kind']> = Extract<Layer, { kind: K }>;

// --- Icons ------------------------------------------------------------------------------------------------------
const lengths = new Map<string, number>();
const lengthOf = (d: string) => { let n = lengths.get(d); if (n === undefined) { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); n = p.getTotalLength(); lengths.set(d, n); } return n; };
/** `drawn` from 0 to 1 draws the strokes one after another. */
export function glyph(g: G, name: IconName, x: number, y: number, size: number, color: string, drawn = 1, soft = 0.28, weight = 1.9) {
  const paths = ICON_PATHS[name]; const p = new Path2D();
  g.save(); g.translate(x - size / 2, y - size / 2); g.scale(size / 24, size / 24);
  for (const i of ICON_FILLS[name] ?? []) p.addPath(new Path2D(paths[i]));
  g.fillStyle = color; group(g, soft * ramp(drawn, 0.6, 0.4), () => g.fill(p));
  g.strokeStyle = color; g.lineWidth = weight; g.lineCap = 'round'; g.lineJoin = 'round';
  const total = paths.reduce((a, d) => a + lengthOf(d), 0); let left = total * drawn;
  for (const d of paths) { const n = lengthOf(d); if (left <= 0) break; if (left < n) g.setLineDash([left, n + 1]); g.stroke(new Path2D(d)); left -= n; }
  g.restore();
}
/** A round coloured badge with an icon, or a number when there is no icon. */
function badge(pen: Pen, x: number, y: number, r: number, icon: IconName | null, tint: string, n: number) {
  // One icon colour for the whole film: white on slightly deeper badges, or dark when a palette colour is as light as yellow.
  const { accent, second } = pen.film.palette; const pale = [accent, second].some((c) => contrast(rgb(c), [255, 255, 255]) < 1.95);
  let color = tint; if (!pale) for (let i = 0; i < 12 && contrast(rgb(color), [255, 255, 255]) < 3; i++) color = blend(color, '#0b1a5e', 0.06);
  const pad = Math.ceil(r * 0.7);
  const c = sprite(pen, `badge ${r.toFixed(1)} ${color}`, (r + pad) * 2, (r + pad) * 2, (g) => {
    const m = r + pad; g.save(); g.shadowColor = alpha(blend(color, '#050a1e', 0.55), 0.5); g.shadowBlur = r * 0.45; g.shadowOffsetY = r * 0.16; g.fillStyle = color; g.beginPath(); g.arc(m, m, r, 0, TAU); g.fill(); g.restore();
    const f = g.createLinearGradient(m - r * 0.5, m - r, m + r * 0.5, m + r); f.addColorStop(0, blend(color, '#ffffff', 0.26)); f.addColorStop(1, blend(color, '#050a1e', 0.1));
    g.fillStyle = f; g.beginPath(); g.arc(m, m, r, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.28)'; g.lineWidth = Math.max(1, r * 0.035); g.beginPath(); g.arc(m, m, r - g.lineWidth / 2, 0, TAU); g.stroke();
  });
  pen.g.drawImage(c, x - r - pad, y - r - pad);
  const ink = pale ? readable(color, '#1b1430', 3) : '#ffffff';
  if (icon) glyph(pen.g, icon, x, y, r * 1.2, ink); else paint(pen, fit(pen, String(n), r * 1.6, r * 1.6, { size: 40, min: 8, weight: 700, line: 1.2 }, r * 1.05), x, y, r * 1.6, 'center', ink);
}
const shade = (pen: Pen, i: number, n: number) => blend(pen.film.palette.accent, pen.film.palette.second, n > 1 ? i / (n - 1) : 0);
/** Seconds between items, shortened when the layer would end before the last one. */
const pace = (stagger: number, n: number, life: number) => Math.min(stagger, Math.max(0.05, (life - 1.2) / Math.max(1, n)));

export function icon(pen: Pen, l: Of<'icon'>, b: Box, t: number) {
  const { g, S } = pen; const color = l.color ?? pen.film.palette.accent; const x = b.x + b.w / 2; const y = b.y + b.h / 2 + Math.sin(t * 1.3) * Math.min(b.h * 0.012, 5 * S); const r = Math.min(b.w, b.h) / 2;
  const under = pen.film.palette.surface; const p = l.enter === 'draw' ? inOut(ramp(t, 0.1, 1.3)) : 1; const disc = l.enter === 'draw' ? outBack(ramp(t, 0, 0.6)) : 1;
  glow(pen, x, y, r * 1.25, color, 0.3 * clamp(disc));
  g.save(); around(g, x, y, Math.max(0.01, disc)); card(pen, x, y, r * 1.72, r * 1.72, r, under); g.restore();
  glyph(g, l.icon, x, y, r * 1.12, color, p, 0.24, 1.7);
}

// --- Lists ------------------------------------------------------------------------------------------------------
export function points(pen: Pen, l: Of<'points'>, b: Box, t: number, life: number) {
  const { g, S, film } = pen; const n = l.items.length; if (!n) return;
  const tall = b.w > b.h * 1.9 && n <= 5; const cols = tall ? n : n > 4 && b.w > b.h ? 2 : 1; const rows = Math.ceil(n / cols);
  const gap = Math.min(26 * S, (b.h / rows) * 0.16); const w = (b.w - gap * (cols - 1)) / cols; const h = Math.min((b.h - gap * (rows - 1)) / rows, (tall ? 420 : 176) * S);
  const top = b.y + (b.h - rows * h - gap * (rows - 1)) / 2; const r = tall ? Math.min(h * 0.22, w * 0.26) : h * 0.31;
  const inner = tall ? { w: w * 0.86, h: h - r * 2 - h * 0.24 } : { w: w - r * 2 - h * 0.62, h: h * 0.84 };
  const labels = fitAll(pen, l.items.map((i) => i.label), inner.w, inner.h, { ...ROLES.body, weight: 600, line: 1.28 }, 'its card');
  const each = pace(l.stagger, n, life); const ink = readable(film.palette.surface, film.palette.text);
  for (const [i, it] of l.items.entries()) {
    const at = 0.15 + i * each; const p = outQuint(ramp(t, at, 0.75)); const pop = outBack(ramp(t, at + 0.12, 0.55)); const color = shade(pen, i, n);
    const col = i % cols; const row = Math.floor(i / cols); const short = row === rows - 1 && n % cols ? (n % cols) : cols;
    const x = b.x + (b.w - short * w - (short - 1) * gap) / 2 + col * (w + gap) + w / 2; const y = top + row * (h + gap) + h / 2;
    group(g, p, () => {
      g.translate(tall ? 0 : (p - 1) * 70 * S, tall ? (1 - p) * 60 * S : 0);
      card(pen, x, y, w, h, Math.min(28 * S, h * 0.24), film.palette.surface, 0.7);
      // The newest item is marked until the next one arrives.
      const now = ramp(t, at + 0.1, 0.3) * (1 - ramp(t, at + Math.max(each, 0.5) + 0.1, 0.5));
      group(g, now * 0.9, () => { g.strokeStyle = color; g.lineWidth = 3.5 * S; g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, Math.min(28 * S, h * 0.24)); g.stroke(); });
      const bx = tall ? x : x - w / 2 + h * 0.18 + r; const by = tall ? y - h / 2 + h * 0.13 + r : y;
      group(g, clamp(pop * 1.5), () => { around(g, bx, by, Math.max(0.01, pop)); badge(pen, bx, by, r, it.icon, color, i + 1); });
      if (tall) paint(pen, labels[i], x, y + h / 2 - h * 0.05 - inner.h / 2, inner.w, 'center', ink); else paint(pen, labels[i], bx + r + h * 0.22 + inner.w / 2, y, inner.w, 'left', ink);
    });
  }
}

// --- Diagrams ---------------------------------------------------------------------------------------------------
type P = [number, number];
interface Node { x: number; y: number; r: number; w: number; labelH: number }
const within = (n: Node, [x, y]: P, pad: number) => Math.hypot(x - n.x, y - n.y) < n.r + pad || (Math.abs(x - n.x) < n.w / 2 + pad * 0.4 && y > n.y + n.r && y < n.y + n.r + n.labelH + pad * 0.6);
/** The part of a path between two nodes that is outside both of them. */
function between(a: Node, b: Node, at: (u: number) => P, pad: number): P[] {
  const all = Array.from({ length: 121 }, (_, i) => at(i / 120)); const from = all.findLastIndex((p) => within(a, p, pad)) + 1;
  let to = all.findIndex((p, i) => i >= from && within(b, p, pad)) - 1; if (to < 0) to = 120;
  return all.slice(from, to + 1);
}
function arrow(g: G, pts: P[], p: number, width: number, color: string, head: boolean) {
  if (p <= 0 || pts.length < 3) return;
  const run = [0]; for (let i = 1; i < pts.length; i++) run.push(run[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = run.at(-1)!; const size = Math.min(width * 4.4, total * 0.5);
  const where = (d: number): P => { let i = 1; while (i < pts.length - 1 && run[i] < d) i++; const u = clamp((d - run[i - 1]) / Math.max(1e-6, run[i] - run[i - 1])); return [mix(pts[i - 1][0], pts[i][0], u), mix(pts[i - 1][1], pts[i][1], u)]; };
  const tip = total * p; const end = where(tip); const back = where(Math.max(0, tip - size)); const stop = head ? Math.max(0, tip - size * 0.7) : tip;
  g.strokeStyle = color; g.fillStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(...pts[0]); for (let i = 1; i < pts.length && run[i] < stop; i++) g.lineTo(...pts[i]); g.lineTo(...where(stop)); g.stroke();
  if (head) { const a = Math.atan2(end[1] - back[1], end[0] - back[0]); const s = size * ramp(p, 0, 0.25); g.beginPath(); g.moveTo(...end); for (const k of [-1, 1]) g.lineTo(end[0] - Math.cos(a + k * 0.5) * s, end[1] - Math.sin(a + k * 0.5) * s); g.closePath(); g.lineWidth = width * 0.7; g.fill(); g.stroke(); }
  return where;
}

export function diagram(pen: Pen, l: Of<'diagram'>, b: Box, t: number, life: number, on: string) {
  const { g, S, film } = pen; const n = l.items.length; if (!n) return;
  const cx = b.x + b.w / 2; const cy = b.y + b.h / 2; const places: P[] = []; const ring = l.form === 'cycle' ? n : n - 1;
  let cell: { w: number; h: number }; let rx = 0; let ry = 0; let cols = n; let rows = 1; let down = false;
  if (l.form === 'flow') {
    down = b.h > b.w * 1.15; const long = n > 5 ? 2 : 1; rows = down ? Math.ceil(n / long) : long; cols = Math.ceil(n / rows);
    cell = { w: b.w / cols, h: b.h / rows };
    for (let i = 0; i < n; i++) {
      // Snakes: the second row (or column) runs back, so every arrow is short.
      const a = down ? i % rows : i % cols; const line = Math.floor(i / (down ? rows : cols)); const k = line % 2 ? (down ? rows : cols) - 1 - a : a;
      places.push(down ? [b.x + (line + 0.5) * cell.w, b.y + (k + 0.5) * cell.h] : [b.x + (k + 0.5) * cell.w, b.y + (line + 0.5) * cell.h]);
    }
    cell = down ? { w: cell.w * 0.94, h: cell.h * 0.72 } : { w: cell.w * 0.74, h: cell.h * (rows > 1 ? 0.76 : 0.9) };
  } else {
    const crowd = Math.max(3, ring); cell = { w: Math.min(b.w * 0.34, (b.w * 1.5) / crowd), h: Math.min(b.h * 0.42, (b.h * 1.9) / crowd) };
    rx = (b.w - cell.w) / 2; ry = (b.h - cell.h) / 2; rx = Math.min(rx, ry * 2.15); ry = Math.min(ry, rx * 1.5);
    if (l.form === 'hub') places.push([cx, cy]);
    // Around a hub in a wide box nothing stands straight above the middle, where there is least room for an arrow.
    const turn = l.form === 'hub' && rx > ry * 1.15 ? (ring % 2 ? 0 : -Math.PI / 2 + Math.PI / ring) : -Math.PI / 2;
    for (let i = 0; i < ring; i++) { const a = turn + (i / Math.max(1, ring)) * TAU; places.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
  }
  const labelH = Math.min(cell.h * 0.36, 118 * S); const r = Math.min((cell.h - labelH) / 2, cell.w * 0.38, 124 * S); const slack = cell.h - labelH - r * 2;
  const nodes: Node[] = places.map(([x, y], i) => { const big = l.form === 'hub' && i === 0 ? 1.22 : 1; return { x, y: y - labelH / 2 + slack * 0.1, r: r * big, w: cell.w, labelH }; });
  const gapTop = 14 * S; const labels = fitAll(pen, l.items.map((i) => i.label), cell.w, labelH - gapTop, { ...ROLES.label, size: 46, weight: 700 }, 'its place in the diagram');
  nodes.forEach((o, i) => { o.w = labels[i].w; o.labelH = gapTop + labels[i].h; });
  const each = pace(l.stagger, n, life); const start = (i: number) => 0.15 + i * each; const width = Math.max(2, 7.5 * S); const ink = readable(on, film.palette.text);
  const soft = blend(on, readable(on, film.palette.text), 0.16);
  if (l.form !== 'flow') {
    glow(pen, cx, cy, ry * 1.15, film.palette.accent, 0.13 * ramp(t, 0, 0.8), rx * 1.15);
    if (l.form === 'cycle') group(g, ramp(t, 0, 0.6), () => { g.strokeStyle = soft; g.lineWidth = width * 0.55; g.setLineDash([2 * S, 16 * S]); g.lineCap = 'round'; g.beginPath(); g.ellipse(cx, nodes.length ? cy - labelH / 2 + slack * 0.1 : cy, rx, ry, 0, 0, TAU); g.stroke(); });
  }
  const links: { from: number; to: number; at: number; path: (u: number) => P }[] = [];
  if (l.form === 'hub') for (let i = 1; i < n; i++) links.push({ from: 0, to: i, at: start(i) - each * 0.45, path: (u) => [mix(nodes[0].x, nodes[i].x, u), mix(nodes[0].y, nodes[i].y, u)] });
  else for (let i = 0; i < n - (l.form === 'cycle' && n > 1 ? 0 : 1); i++) {
    const j = (i + 1) % n; const a0 = -Math.PI / 2 + (i / n) * TAU; const mid = cy - labelH / 2 + slack * 0.1;
    links.push({ from: i, to: j, at: start(i) + Math.min(0.35, each * 0.5), path: l.form === 'cycle' ? (u) => [cx + rx * Math.cos(a0 + (u * TAU) / n), mid + ry * Math.sin(a0 + (u * TAU) / n)] : (u) => [mix(nodes[i].x, nodes[j].x, u), mix(nodes[i].y, nodes[j].y, u)] });
  }
  for (const k of links) {
    const p = inOut(ramp(t, k.at, Math.max(0.35, Math.min(0.8, each * 0.85)))); if (p <= 0) continue;
    const pts = between(nodes[k.from], nodes[k.to], k.path, 20 * S); const color = blend(shade(pen, k.from, n), shade(pen, k.to, n), 0.5);
    const where = arrow(g, pts, p, width, color, true);
    // Once everything is there, a light keeps running along the arrows.
    const idle = t - start(n) - 0.6; if (!where || idle < 0) continue;
    const order = l.form === 'hub' ? 0 : k.from; const trip = l.form === 'hub' ? 2.2 : n * 0.75; const u = (idle / trip) % 1 * (l.form === 'hub' ? 1 : n) - order;
    if (u > 0 && u < 1) { const len = pts.slice(1).reduce((a, q, i) => a + Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]), 0); const [x, y] = where(len * inOut(u)); glow(pen, x, y, 22 * S, '#ffffff', 0.95 * Math.sin(u * Math.PI)); }
  }
  for (const [i, o] of nodes.entries()) {
    const p = ramp(t, start(i), 0.6); if (p <= 0) continue;
    const s = outBack(p); const color = shade(pen, i, n);
    const wave = ramp(t, start(i) + 0.1, 0.9); group(g, (1 - wave) * 0.55, () => { g.strokeStyle = color; g.lineWidth = 4 * S; g.beginPath(); g.arc(o.x, o.y, o.r * (1 + 0.5 * outCubic(wave)), 0, TAU); g.stroke(); });
    group(g, clamp(p * 3), () => { around(g, o.x, o.y, Math.max(0.01, s)); badge(pen, o.x, o.y, o.r, l.items[i].icon, color, i + 1); });
    const q = outCubic(ramp(t, start(i) + 0.18, 0.5));
    group(g, q, () => paint(pen, labels[i], o.x, o.y + o.r + gapTop + labels[i].h / 2 + (1 - q) * 18 * S, cell.w, 'center', ink));
  }
}

// --- Charts -----------------------------------------------------------------------------------------------------
const money = /^[₹$€£¥]/;
/** The number as it is counted up, with the decimals the final value has. */
function count(value: number, p: number, unit: string) {
  const digits = Math.min(2, (String(value).split('.')[1] ?? '').length); const v = value * p;
  const s = Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits }); const minus = v < 0 && Number(s.replace(/,/g, '')) ? '−' : '';
  return money.test(unit) ? `${minus}${unit}${s}` : `${minus}${s}${unit && !/^[%°]/.test(unit) ? '\u00a0' : ''}${unit}`;
}
export function chart(pen: Pen, l: Of<'chart'>, b: Box, t: number, life: number, on: string) {
  const { g, S, film } = pen; const n = l.items.length; if (!n) return;
  const ink = readable(on, film.palette.text); const faint = blend(on, ink, 0.14); const quiet = blend(on, ink, 0.82); const values = l.items.map((i) => i.value);
  const hi = Math.max(0, ...values); const lo = Math.min(0, ...values); const span = hi - lo || 1; const each = Math.min(0.14, Math.max(0.02, (life - 1.8) / n));
  const num = { ...ROLES.label, size: 46, weight: 800 }; const name = { ...ROLES.label, size: 36, weight: 600 }; const grow = (i: number) => outQuint(ramp(t, 0.25 + i * each, 1.4));
  const texts = values.map((v) => count(v, 1, l.unit));
  if (l.form === 'donut') {
    if (lo < 0) pen.report('a donut chart cannot show values below zero');
    const side = b.w > b.h * 1.25; const r = side ? Math.min(b.h / 2, b.w * 0.24) : Math.min(b.w * 0.36, b.h * 0.29); const x = side ? b.x + r + Math.max(0, (b.w * 0.48 - r * 2) / 2) : b.x + b.w / 2; const y = side ? b.y + b.h / 2 : b.y + r;
    const band = r * 0.36; const sum = values.reduce((a, v) => a + Math.max(0, v), 0) || 1; const p = inOut(ramp(t, 0.2, 1.5)); let a = -Math.PI / 2;
    glow(pen, x, y, r * 1.35, film.palette.accent, 0.16 * p);
    g.lineWidth = band; g.lineCap = 'butt'; g.strokeStyle = faint; g.beginPath(); g.arc(x, y, r - band / 2, 0, TAU); g.stroke();
    for (const [i, v] of values.entries()) {
      const turn = (Math.max(0, v) / sum) * TAU * p; const gap = Math.min(turn * 0.2, n > 1 ? 0.022 : 0);
      if (turn > 0) { g.strokeStyle = shade(pen, i, n); g.beginPath(); g.arc(x, y, r - band / 2, a + gap, a + turn - gap); g.stroke(); }
      a += turn;
    }
    const top = values.indexOf(Math.max(...values)); const hole = (r - band) * 1.5;
    const big = fit(pen, texts[top], hole, hole * 0.5, num, r * 0.44); paint(pen, live(pen, big, count(values[top], p, l.unit), num), x, y, hole, 'center', ink);
    const box = side ? { x: b.x + b.w * 0.54, y: b.y, w: b.w * 0.46, h: b.h } : { x: b.x, y: b.y + r * 2 + b.h * 0.06, w: b.w, h: b.h * 0.94 - r * 2 };
    const h = Math.min(box.h / n, 110 * S); const y0 = box.y + (box.h - h * n) / 2; const dot = Math.min(h * 0.2, 15 * S); const vw = box.w * 0.36;
    const names = fitAll(pen, l.items.map((i) => i.label), box.w - vw - dot * 4, h * 0.92, name, 'the legend'); const nums = fitAll(pen, texts, vw, h * 0.8, num, 'the legend');
    for (const [i] of l.items.entries()) {
      const q = outCubic(ramp(t, 0.5 + i * 0.16, 0.6)); const yy = y0 + (i + 0.5) * h;
      group(g, q, () => { g.translate((1 - q) * 40 * S, 0); g.fillStyle = shade(pen, i, n); g.beginPath(); g.arc(box.x + dot, yy, dot, 0, TAU); g.fill(); paint(pen, names[i], box.x + dot * 4 + (box.w - vw - dot * 4) / 2, yy, box.w - vw - dot * 4, 'left', quiet); paint(pen, nums[i], box.x + box.w - vw / 2, yy, vw, 'right', ink); if (i < n - 1) { g.fillStyle = faint; g.fillRect(box.x, yy + h / 2 - S, box.w, Math.max(1, 1.5 * S)); } });
    }
    return;
  }
  if (l.form === 'bar' && b.h > b.w * 1.05) {
    // Tall frames: bars run to the right, with the name above each one.
    const h = Math.min(b.h / n, 210 * S); const y0 = b.y + (b.h - h * n) / 2; const vw = b.w * 0.3; const names = fitAll(pen, l.items.map((i) => i.label), b.w - vw, h * 0.42, name, 'the chart'); const nums = fitAll(pen, texts, vw, h * 0.42, num, 'the chart');
    for (const [i, v] of values.entries()) {
      const p = grow(i); const y = y0 + i * h; const bh = h * 0.3; const by = y + h * 0.5; const zero = b.x + (-lo / span) * b.w; const len = (v / span) * b.w * p; const color = shade(pen, i, n);
      g.fillStyle = faint; g.beginPath(); g.roundRect(b.x, by, b.w, bh, bh / 2); g.fill();
      if (Math.abs(len) > 0.5) { const f = g.createLinearGradient(b.x, 0, b.x + b.w, 0); f.addColorStop(0, blend(color, '#050a1e', 0.08)); f.addColorStop(1, blend(color, '#ffffff', 0.25)); g.save(); g.beginPath(); g.roundRect(b.x, by, b.w, bh, bh / 2); g.clip(); g.fillStyle = f; g.beginPath(); g.roundRect(Math.min(zero, zero + len), by, Math.abs(len), bh, Math.min(bh / 2, Math.abs(len) / 2)); g.fill(); g.restore(); }
      group(g, clamp(p * 3), () => { paint(pen, names[i], b.x + (b.w - vw) / 2, y + h * 0.25, b.w - vw, 'left', quiet); paint(pen, live(pen, nums[i], count(v, p, l.unit), num), b.x + b.w - vw / 2, y + h * 0.25, vw, 'right', ink); });
    }
    return;
  }
  const slot = b.w / n; const names = fitAll(pen, l.items.map((i) => i.label), slot * 0.92, Math.min(b.h * 0.2, 104 * S), name, 'the chart'); const under = Math.max(...names.map((f) => f.h)) + 22 * S;
  const nums = fitAll(pen, texts, slot * 0.96, 70 * S, num, 'the chart'); const over = Math.max(...nums.map((f) => f.h)) + 16 * S;
  const top = b.y + over; const base = b.y + b.h - under - (lo < 0 ? over : 0); const Y = (v: number) => base - ((v - lo) / span) * (base - top); const X = (i: number) => b.x + (i + 0.5) * slot;
  const rule = outCubic(ramp(t, 0, 0.7));
  for (let i = 0; i <= 4; i++) { const v = lo + (span * i) / 4; g.fillStyle = faint; g.fillRect(b.x, Y(v) - S, b.w * rule, Math.max(1, 1.6 * S)); }
  g.fillStyle = blend(on, ink, 0.5); g.fillRect(b.x, Y(0) - 1.5 * S, b.w * rule, Math.max(1, 3 * S));
  if (l.form === 'bar') {
    const w = Math.min(slot * 0.56, 190 * S);
    for (const [i, v] of values.entries()) {
      const p = grow(i); const color = shade(pen, i, n); const y = Y(v * p); const z = Y(0); const h = Math.abs(z - y); const r = Math.min(18 * S, w / 2, h); const x = X(i) - w / 2;
      if (h > 0.5) {
        const f = g.createLinearGradient(0, Math.min(y, z), 0, Math.max(y, z)); f.addColorStop(0, blend(color, '#ffffff', 0.24)); f.addColorStop(1, blend(color, '#050a1e', 0.06));
        g.save(); g.shadowColor = alpha(blend(color, '#050a1e', 0.6), 0.35); g.shadowBlur = 26 * S; g.shadowOffsetY = 6 * S; g.fillStyle = f; g.beginPath(); g.roundRect(x, Math.min(y, z), w, h, v < 0 ? [0, 0, r, r] : [r, r, 0, 0]); g.fill(); g.restore();
      }
      group(g, clamp(p * 3), () => paint(pen, live(pen, nums[i], count(v, p, l.unit), num), X(i), v < 0 ? y + over / 2 : y - over / 2, slot, 'center', ink));
      group(g, outCubic(ramp(t, 0.2 + i * each, 0.5)), () => paint(pen, names[i], X(i), b.y + b.h - under + 22 * S + names[i].h / 2, slot, 'center', quiet));
    }
    return;
  }
  const pts = values.map((v, i): P => [X(i), Y(v)]); const color = film.palette.accent; const p = inOut(ramp(t, 0.35, 1.8)); const edge = mix(pts[0][0], pts.at(-1)![0], p);
  const trace = () => { g.moveTo(...pts[0]); for (let i = 1; i < n; i++) { const m = (pts[i - 1][0] + pts[i][0]) / 2; g.bezierCurveTo(m, pts[i - 1][1], m, pts[i][1], ...pts[i]); } };
  if (n > 1 && p > 0) {
    g.save(); g.beginPath(); g.rect(b.x - 20 * S, b.y - 40 * S, edge - b.x + 20 * S, b.h + 80 * S); g.clip();
    const f = g.createLinearGradient(0, top, 0, base); f.addColorStop(0, alpha(color, 0.42)); f.addColorStop(1, alpha(color, 0.02));
    g.beginPath(); trace(); g.lineTo(pts.at(-1)![0], Y(0)); g.lineTo(pts[0][0], Y(0)); g.closePath(); g.fillStyle = f; g.fill();
    const s = g.createLinearGradient(pts[0][0], 0, pts.at(-1)![0], 0); s.addColorStop(0, color); s.addColorStop(1, film.palette.second);
    g.beginPath(); trace(); g.strokeStyle = s; g.lineWidth = 8 * S; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); g.restore();
  }
  for (const [i, q] of pts.entries()) {
    const s = outBack(ramp(t, 0.35 + 1.8 * (n > 1 ? inverse(i / (n - 1)) : 0), 0.45)); const c = shade(pen, i, n);
    group(g, outCubic(ramp(t, 0.2 + i * each, 0.5)), () => paint(pen, names[i], q[0], b.y + b.h - under + 22 * S + names[i].h / 2, slot, 'center', quiet));
    if (s <= 0) continue;
    g.save(); around(g, ...q, Math.max(0.01, s)); g.fillStyle = on; g.beginPath(); g.arc(...q, 15 * S, 0, TAU); g.fill(); g.fillStyle = c; g.beginPath(); g.arc(...q, 10 * S, 0, TAU); g.fill();
    const rise = [i ? pts[i - 1][1] - q[1] : 0, i < n - 1 ? q[1] - pts[i + 1][1] : 0]; const lean = rise[0] * rise[1] < 0 ? 0 : Math.sign(rise[0] + rise[1]); // away from the line where it climbs or falls
    paint(pen, nums[i], clamp(q[0] - lean * Math.min(slot * 0.26, nums[i].w * 0.5), b.x + nums[i].w / 2, b.x + b.w - nums[i].w / 2), q[1] - over / 2 - 12 * S, slot, 'center', ink); g.restore();
  }
}
/** When the eased line passes a share `x` of its way. */
const inverse = (x: number) => (x < 0.5 ? Math.cbrt(x / 4) : 1 - Math.cbrt((1 - x) / 4));
/** A number while it counts, at the size its final value got. */
const live = (pen: Pen, f: ReturnType<typeof fit>, text: string, style: typeof ROLES.label | object) => ({ ...f, h: f.step, lines: fit(pen, text, 1e6, 1e6, style as typeof ROLES.label, f.size).lines });
