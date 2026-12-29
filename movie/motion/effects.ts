/** Backgrounds and the weather-like effects. Every particle's place is worked out from t, never from the frame before it. */
import type { EFFECTS, MotionScene } from '../src/media.ts';
import { TAU, alpha, blend, chance, clamp, glow, group, isDark, mix, seedOf, sprite, type G, type Pen } from './base.ts';

export function background(pen: Pen, scene: MotionScene, t: number) {
  const { g, W, H, S, film } = pen; const { from, to, pattern } = scene.background; const dark = isDark(blend(from, to, 0.5)); const seed = seedOf(scene.sceneId);
  const f = g.createLinearGradient(0, 0, W * 0.35, H); f.addColorStop(0, from); f.addColorStop(1, to);
  g.fillStyle = f; g.fillRect(0, 0, W, H);
  const far = Math.max(W, H); const turn = chance(seed) * TAU;
  glow(pen, W * (0.12 + 0.05 * Math.sin(t * 0.21 + turn)), H * (0.1 + 0.06 * Math.cos(t * 0.17 + turn)), far * 0.5, film.palette.accent, dark ? 0.2 : 0.16);
  glow(pen, W * (0.92 + 0.05 * Math.cos(t * 0.19 + turn)), H * (0.95 + 0.05 * Math.sin(t * 0.23 + turn)), far * 0.55, film.palette.second, dark ? 0.2 : 0.16);
  if (pattern === 'none') return;
  const ink = dark ? '#ffffff' : blend(film.palette.text, film.palette.accent, 0.4);
  if (pattern === 'rays') {
    const n = 18; const cx = W / 2; const cy = H * 1.06; const r = Math.hypot(W, H) * 1.2;
    const fade = g.createRadialGradient(cx, cy, 0, cx, cy, far * 0.95); fade.addColorStop(0, alpha(ink, dark ? 0.1 : 0.14)); fade.addColorStop(1, alpha(ink, 0));
    g.fillStyle = fade; g.beginPath();
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU + t * 0.035; g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.lineTo(cx + Math.cos(a + TAU / n / 2) * r, cy + Math.sin(a + TAU / n / 2) * r); g.closePath(); }
    g.fill(); return;
  }
  // Drawn once, a little larger than the frame and faded toward the middle where the content is, then moved slowly.
  const step = (pattern === 'dots' ? 44 : 84) * S; const extra = step * 2;
  const c = sprite(pen, `pattern ${pattern} ${ink}`, W + extra, H + extra, (q, w, h) => {
    q.fillStyle = ink; q.strokeStyle = ink;
    if (pattern === 'dots') { q.beginPath(); for (let y = step / 2; y < h; y += step) for (let x = step / 2; x < w; x += step) { q.moveTo(x + 2.6 * S, y); q.arc(x, y, 2.6 * S, 0, TAU); } q.fill(); } else {
      q.lineWidth = Math.max(1, 1.5 * S); q.beginPath();
      for (let x = step / 2; x < w; x += step) { q.moveTo(x, 0); q.lineTo(x, h); }
      for (let y = step / 2; y < h; y += step) { q.moveTo(0, y); q.lineTo(w, y); }
      q.stroke();
    }
    q.globalCompositeOperation = 'destination-in'; q.setTransform(w / 2, 0, 0, h / 2, w / 2, h / 2);
    const m = q.createRadialGradient(0, 0, 0.2, 0, 0, 1.35); m.addColorStop(0, 'rgba(0,0,0,0.25)'); m.addColorStop(1, 'rgba(0,0,0,1)');
    q.fillStyle = m; q.fillRect(-1, -1, 2, 2);
  });
  group(g, dark ? 0.13 : 0.12, () => g.drawImage(c, -extra / 2 + Math.sin(t * 0.12) * step * 0.6, -extra / 2 + Math.cos(t * 0.1) * step * 0.6));
}

type Box = { x: number; y: number; w: number; h: number };
const wrap01 = (x: number) => x - Math.floor(x);
const star = (g: G, x: number, y: number, r: number) => { g.beginPath(); for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU; const b = a + TAU / 8; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.lineTo(x + Math.cos(b) * r * 0.16, y + Math.sin(b) * r * 0.16); } g.closePath(); g.fill(); };

export function effect(pen: Pen, kind: (typeof EFFECTS)[number], box: Box, amount: number, t: number, id: string) {
  if (amount <= 0) return;
  const { g, S, film } = pen; const seed = seedOf(id); const area = (box.w * box.h) / (1920 * 1080 * S * S);
  const many = (n: number) => Math.max(1, Math.round(n * amount * clamp(area, 0.15, 1)));
  const r = (i: number, k: number) => chance(seed + i * 131, k);
  g.save(); g.beginPath(); g.rect(box.x, box.y, box.w, box.h); g.clip();
  const X = (u: number) => box.x + u * box.w; const Y = (v: number) => box.y + v * box.h;
  switch (kind) {
    case 'rain':
      g.lineCap = 'round';
      for (const [k, near] of [0, 1].entries()) {
        g.strokeStyle = near ? 'rgba(205,228,255,0.6)' : 'rgba(180,210,245,0.32)'; g.lineWidth = (near ? 3 : 1.8) * S; g.beginPath();
        for (let i = 0; i < many(260); i++) {
          const len = (near ? 58 : 32) * S * (0.7 + 0.6 * r(i, 3 + k)); const speed = (near ? 1650 : 1050) * S * (0.85 + 0.3 * r(i, 5 + k)); const travel = box.h + len * 2;
          const y = box.y - len + wrap01(r(i, 7 + k) + (t * speed) / travel) * travel; const x = X(r(i, 9 + k) * 1.15) - (y - box.y) * 0.14;
          g.moveTo(x, y); g.lineTo(x - len * 0.14, y + len);
        }
        g.stroke();
      }
      break;
    case 'snow':
      for (let i = 0; i < many(240); i++) {
        const near = r(i, 1); const size = mix(3, 11, near ** 2) * S; const v = wrap01(r(i, 2) + (t * mix(45, 130, near) * S) / (box.h + 40 * S));
        glow(pen, X(r(i, 3)) + Math.sin(t * mix(0.5, 1.2, r(i, 4)) + r(i, 5) * TAU) * 34 * S, box.y - 20 * S + v * (box.h + 40 * S), size * 1.6, '#ffffff', mix(0.55, 1, near));
      }
      break;
    case 'dust':
      for (let i = 0; i < many(110); i++) {
        const near = r(i, 1); const u = wrap01(r(i, 2) + t * mix(0.004, 0.016, near)); const v = wrap01(r(i, 3) - t * mix(0.006, 0.02, r(i, 4)));
        const a = Math.sin(u * Math.PI) ** 0.5 * Math.sin(v * Math.PI) ** 0.5 * (0.45 + 0.55 * Math.sin(t * mix(0.6, 1.6, r(i, 5)) + r(i, 6) * TAU) ** 2);
        glow(pen, X(u), Y(v) + Math.sin(t * 0.7 + i) * 9 * S, mix(4, 16, near ** 2) * S, '#ffe9b8', a * 0.9);
      }
      break;
    case 'sparkle':
      for (let i = 0; i < many(60); i++) {
        const life = mix(1.1, 2.2, r(i, 1)); const turn = t / life + r(i, 2); const n = Math.floor(turn); const a = Math.sin((turn - n) * Math.PI) ** 2; const size = mix(9, 34, r(i, 3) ** 2) * S * a;
        const x = X(r(i, 10 + n * 2)); const y = Y(r(i, 11 + n * 2)); const color = i % 3 ? '#ffffff' : blend(film.palette.accent, '#ffffff', 0.45);
        glow(pen, x, y, size * 1.5, color, a * 0.5); g.fillStyle = alpha(color, a * 0.95); star(g, x, y, size);
      }
      break;
    case 'smoke':
      for (let i = 0; i < many(90); i++) {
        const life = mix(4.5, 7.5, r(i, 1)); const turn = t / life + r(i, 2); const n = Math.floor(turn); const u = turn - n; const grey = r(i, 3) > 0.5 ? '#c9d0da' : '#9aa4b2';
        glow(pen, X(0.5 + (r(i, 4 + n) - 0.5) * mix(0.35, 1.05, u)) + Math.sin(t * 0.5 + i) * 30 * S, Y(1.05 - u * 1.05), mix(0.1, 0.34, u) * Math.min(box.h, box.w), grey, Math.sin(u ** 0.6 * Math.PI) * 0.2);
      }
      break;
    case 'fire': {
      const reach = mix(0.45, 0.9, amount); const wide = Math.min(box.h, box.w * 0.7);
      glow(pen, X(0.5), Y(1.02), box.h * reach * 0.75, '#d8390f', 0.75 * (0.88 + 0.12 * Math.sin(t * 9) * Math.sin(t * 5.3)), box.w * 0.72);
      g.globalCompositeOperation = 'lighter';
      // Tongues of flame: each one is a column of glows that sways and gets thinner and redder toward its tip.
      const tongues = Math.max(5, Math.round((box.w / wide) * mix(7, 13, amount)));
      for (let i = 0; i < tongues; i++) {
        const x = (i + 0.5 + (r(i, 1) - 0.5) * 0.7) / tongues; const beat = 0.62 + 0.38 * Math.sin(t * mix(4, 8, r(i, 2)) + r(i, 3) * TAU) * Math.sin(t * mix(1.5, 3, r(i, 4)) + r(i, 5) * TAU);
        const tall = reach * box.h * mix(0.5, 1, r(i, 6)) * (0.55 + 0.45 * Math.sin(x * Math.PI)) * beat; const size = wide * mix(0.075, 0.12, r(i, 7));
        for (let k = 0; k < 13; k++) {
          const u = k / 12; const sway = Math.sin(t * 5 + i * 1.7 - u * 4.5) * size * 0.75 * u; const s = size * (1 - u * 0.86);
          glow(pen, X(x) + sway, Y(1.02) - u * tall, s * 1.5, u < 0.3 ? '#ffc44d' : u < 0.62 ? '#ff7a18' : '#d22d0c', (1 - u * 0.6) * 0.34, s);
        }
      }
      for (let i = 0; i < many(60); i++) { const u = wrap01(t / mix(1.4, 3, r(i, 21)) + r(i, 22)); glow(pen, X(r(i, 23)) + Math.sin(t * 2 + i) * 36 * S * u, Y(1 - u * 0.95), mix(3, 8, r(i, 24)) * S, '#ffb347', (1 - u) * 0.95); }
      break;
    }
    case 'fog':
      for (let i = 0; i < Math.max(6, many(30)); i++) {
        const w = mix(0.35, 0.7, r(i, 1)) * box.w; const u = wrap01(r(i, 2) + t * mix(0.008, 0.025, r(i, 3)) * (i % 2 ? 1 : -1));
        glow(pen, box.x - w + u * (box.w + w * 2), Y(mix(0.25, 1.05, r(i, 4) ** 0.6)), w * mix(0.22, 0.4, r(i, 5)), '#e8eef6', 0.3 * mix(0.4, 1, amount), w);
      }
      break;
    case 'lightning': {
      const gap = mix(4.2, 2.4, amount); const n = Math.floor(t / gap); const age = t - (n + 0.12 + 0.35 * r(n, 1)) * gap;
      if (age < 0 || age > 0.9) break;
      const flash = Math.exp(-age * 9) + (age > 0.13 ? 0.6 * Math.exp(-(age - 0.13) * 8) : 0);
      g.fillStyle = `rgba(214,228,255,${clamp(flash * 0.5 * mix(0.5, 1, amount))})`; g.fillRect(box.x, box.y, box.w, box.h);
      const bolt = (x: number, y: number, end: number, width: number, key: number) => {
        const pts: [number, number][] = [[x, y]]; const steps = 11;
        for (let i = 1; i <= steps; i++) pts.push([pts[i - 1][0] + (r(key + i, 40) - 0.5) * box.w * 0.075, mix(y, end, i / steps)]);
        for (const [w, a, c] of [[9, 0.22, '#8fb4ff'], [4, 0.55, '#c8dcff'], [1.4, 1, '#ffffff']] as const) { g.strokeStyle = alpha(c, a * clamp(flash * 1.5)); g.lineWidth = w * width * S; g.lineJoin = 'round'; g.lineCap = 'round'; g.beginPath(); pts.forEach((p) => g.lineTo(...p)); g.stroke(); }
        return pts;
      };
      const main = bolt(X(mix(0.2, 0.8, r(n, 2))), box.y - 10 * S, Y(mix(0.6, 0.85, r(n, 3))), 2.6, n * 97);
      for (const k of [3, 6]) bolt(...main[k], main[k][1] + box.h * 0.24, 1.2, n * 97 + k * 31);
      break;
    }
  }
  g.restore();
}
