const f = (key, label, placeholder, optional) => ({ key, label, placeholder, optional });
export const TEMPLATES = {
  birthday: { name: 'Birthday card', blurb: 'Make a greeting with a name and message.', sec: 24, fields: [f('name', 'Name', 'Meera'), f('age', 'Age', '8', true), f('message', 'Message', 'मीरा, जन्मदिन मुबारक!'), f('from', 'From', 'तुम्हारी टीम', true)] },
  wedding: { name: 'Wedding invite', blurb: 'Share the date, venue and hosts.', sec: 36, fields: [f('name', 'Couple', 'Diya & Arjun'), f('message', 'Message', 'आप सादर आमंत्रित हैं'), f('date', 'Date', '14 February, 7 pm'), f('venue', 'Venue', 'Amer Bagh, Jaipur'), f('from', 'Hosts', 'Sharma family', true)] },
  lyric: { name: 'Lyric video', blurb: 'Put timed words over a music track.', sec: 40, fields: [f('name', 'Song', 'चंदा मामा'), f('message', 'Lyrics (one line per row)', 'चंदा मामा दूर के'), f('from', 'Singer', 'Asha', true)] },
  promo: { name: 'Promo', blurb: 'Bring an event or business to life.', sec: 30, fields: [f('name', 'Event or business', 'Agra Heritage Walk'), f('message', 'Offer', 'पहली सैर मुफ़्त'), f('date', 'When', 'Every Sunday, 7 am', true), f('venue', 'Where', 'East Gate', true)] },
  qawwali: { name: 'Qawwali night', blurb: 'Introduce the artists, time and venue.', sec: 32, fields: [f('name', 'Artists', 'Rang Party'), f('message', 'Message', 'एक शाम क़व्वाली के नाम'), f('date', 'Time', 'Friday, 8 pm'), f('venue', 'Venue', 'Town Hall')] },
  cricket: { name: 'Gully cricket', blurb: 'Celebrate the team and match highlights.', sec: 30, fields: [f('name', 'Team', 'Gully Tigers'), f('score', 'Score', '48 / 3', true), f('message', 'Message', 'क्या मैच था!'), f('from', 'Player of the match', 'Neel', true)] },
};

// --- Backgrounds, drawn in code. `t` is seconds, so previews and recordings match. ---
const TAU = Math.PI * 2;
/** Repeatable random numbers: the same shapes in every frame. */
const rng = (n) => () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
const circle = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
const wash = (g, w, h, ...stops) => { const l = g.createLinearGradient(0, 0, w * 0.3, h); stops.forEach((c, i) => l.addColorStop(i / (stops.length - 1), c)); g.fillStyle = l; g.fillRect(0, 0, w, h); };
const glow = (g, x, y, r, c) => { const l = g.createRadialGradient(x, y, 0, x, y, r); l.addColorStop(0, c); l.addColorStop(1, 'transparent'); g.fillStyle = l; g.fillRect(x - r, y - r, r * 2, r * 2); };
const DRAW = {
  birthday(g, w, h, u, t) {
    wash(g, w, h, '#ff7eb3', '#8f5bd8', '#3b2a78');
    const r = rng(11);
    for (let i = 0; i < 7; i++) {
      const x = w * (0.08 + 0.14 * i) + Math.sin(t + i) * u * 0.015; const y = h * (0.3 + 0.2 * r()) + Math.sin(t * 0.8 + i * 2) * u * 0.02; const b = u * (0.07 + 0.03 * r());
      g.strokeStyle = '#ffffff70'; g.lineWidth = u * 0.003; g.beginPath(); g.moveTo(x, y + b); g.quadraticCurveTo(x + u * 0.03, y + b * 2.4, x, h); g.stroke();
      g.fillStyle = ['#ffd166', '#5fd6ff', '#ff6b8b', '#8ef0b5'][i % 4]; g.beginPath(); g.ellipse(x, y, b * 0.85, b, 0, 0, TAU); g.fill();
      g.fillStyle = '#ffffff66'; g.beginPath(); g.ellipse(x - b * 0.3, y - b * 0.4, b * 0.13, b * 0.24, 0.6, 0, TAU); g.fill();
    }
    for (let i = 0; i < 70; i++) {
      const x = r() * w; const y = ((r() + t * (0.04 + r() * 0.05)) % 1.1) * h - h * 0.05; const s = u * 0.014;
      g.save(); g.translate(x, y); g.rotate(t * 1.5 + i); g.fillStyle = ['#fff3b0', '#ff9ecb', '#9be7ff', '#c9ffbf'][i % 4]; g.fillRect(-s / 2, -s / 4, s, s / 2); g.restore();
    }
  },
  wedding(g, w, h, u, t) {
    wash(g, w, h, '#7a1230', '#a8322f', '#5a0d2b');
    g.save(); g.translate(w / 2, h * 0.4); g.rotate(t * 0.05); g.strokeStyle = '#f3c26b'; g.lineWidth = u * 0.004;
    for (const [n, a, b] of [[12, 0.1, 0.2], [18, 0.2, 0.31], [24, 0.31, 0.42]]) for (let i = 0; i < n; i++) { g.save(); g.rotate((i / n) * TAU); g.globalAlpha = 0.75; g.beginPath(); g.moveTo(0, u * a); g.quadraticCurveTo(u * 0.05, u * (a + b) / 2, 0, u * b); g.quadraticCurveTo(-u * 0.05, u * (a + b) / 2, 0, u * a); g.stroke(); g.restore(); }
    g.restore();
    for (let i = 0; i < 9; i++) {
      const x = (w * (i + 0.5)) / 9; const y = h * 0.1; const f = 1 + 0.12 * Math.sin(t * 7 + i * 3); const s = u * 0.022;
      g.strokeStyle = '#f3c26b88'; g.lineWidth = u * 0.002; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, y); g.stroke();
      glow(g, x, y, s * 5, '#ffd27a88'); g.fillStyle = '#d98236'; g.beginPath(); g.arc(x, y, s, 0, Math.PI); g.fill();
      g.fillStyle = '#ffe9a8'; g.beginPath(); g.moveTo(x, y - s * 1.7 * f); g.quadraticCurveTo(x + s * 0.7, y - s * 0.3, x, y); g.quadraticCurveTo(x - s * 0.7, y - s * 0.3, x, y - s * 1.7 * f); g.fill();
    }
  },
  lyric(g, w, h, u, t) {
    wash(g, w, h, '#0b1740', '#27357c', '#5b4a9c');
    const r = rng(5);
    for (let i = 0; i < 110; i++) { g.globalAlpha = 0.35 + 0.6 * Math.abs(Math.sin(t * (0.4 + r()) + i)); g.fillStyle = '#fff'; circle(g, r() * w, r() * h * 0.8, u * (0.0015 + r() * 0.003)); }
    g.globalAlpha = 1;
    const x = w * 0.72; const y = h * 0.3; const m = u * 0.15;
    glow(g, x, y, m * 2.6, '#fff1c266'); g.fillStyle = '#fff4d0'; circle(g, x, y, m); g.fillStyle = '#e9d9a6'; for (const [a, b, c] of [[-0.3, -0.2, 0.18], [0.25, 0.3, 0.24], [0.35, -0.35, 0.1]]) circle(g, x + a * m, y + b * m, c * m);
    g.fillStyle = '#ffffff1f'; for (let i = 0; i < 5; i++) { const c = ((r() + t * 0.008 * (i + 1)) % 1.4 - 0.2) * w; const d = h * (0.35 + 0.1 * i); g.beginPath(); for (const [a, b] of [[-0.09, 0.05], [0, 0.075], [0.09, 0.05]]) { g.moveTo(c + a * u + b * u, d); g.arc(c + a * u, d, b * u, 0, TAU); } g.fill(); }
  },
  promo(g, w, h, u, t) {
    wash(g, w, h, '#0f6bd7', '#14b8a6', '#0b3f73');
    g.save(); g.translate(w / 2, h * 0.42); g.rotate(t * 0.06); g.fillStyle = '#ffffff17';
    for (let i = 0; i < 16; i++) { g.rotate(TAU / 16); g.beginPath(); g.moveTo(0, 0); g.lineTo(-u * 0.13, -Math.max(w, h)); g.lineTo(u * 0.13, -Math.max(w, h)); g.fill(); }
    g.restore();
    const p = 1 + 0.03 * Math.sin(t * 2); g.fillStyle = '#ffd166'; circle(g, w / 2, h * 0.42, u * 0.2 * p); g.fillStyle = '#ff7a59'; circle(g, w / 2, h * 0.42, u * 0.155 * p);
    g.fillStyle = '#fff'; g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const q = u * (i % 2 ? 0.045 : 0.105) * p; g.lineTo(w / 2 + Math.cos(a) * q, h * 0.42 + Math.sin(a) * q); } g.fill();
  },
  qawwali(g, w, h, u, t) {
    wash(g, w, h, '#0b3b34', '#0f5a4a', '#06231f');
    g.strokeStyle = '#e8c06a2e'; g.lineWidth = u * 0.004; const s = u * 0.13;
    for (let y = 0; y < h + s; y += s) for (let x = 0; x < w + s; x += s) for (const q of [0, Math.PI / 4]) { g.save(); g.translate(x, y); g.rotate(q); g.strokeRect(-s * 0.35, -s * 0.35, s * 0.7, s * 0.7); g.restore(); }
    for (let i = 0; i < 5; i++) {
      const x = (w * (i + 0.5)) / 5 + Math.sin(t * 0.9 + i) * u * 0.008; const y = h * (i % 2 ? 0.34 : 0.22); const b = u * 0.045;
      g.strokeStyle = '#e8c06a'; g.lineWidth = u * 0.003; g.beginPath(); g.moveTo((w * (i + 0.5)) / 5, 0); g.lineTo(x, y - b * 1.6); g.stroke();
      glow(g, x, y, b * 5, `rgba(255,190,90,${0.42 + 0.08 * Math.sin(t * 5 + i * 2)})`);
      g.fillStyle = '#e8a33d'; g.beginPath(); g.moveTo(x, y - b * 1.6); g.quadraticCurveTo(x + b * 1.5, y, x, y + b * 1.5); g.quadraticCurveTo(x - b * 1.5, y, x, y - b * 1.6); g.fill(); g.fillStyle = '#fff0c0'; g.beginPath(); g.ellipse(x, y, b * 0.35, b * 0.75, 0, 0, TAU); g.fill();
    }
  },
  cricket(g, w, h, u, t) {
    wash(g, w, h, '#ff9a56', '#ffd27a', '#ffe9b8');
    g.fillStyle = '#fff6d8'; circle(g, w * 0.2, h * 0.26, u * 0.09);
    g.fillStyle = '#b86a4a'; const r = rng(23); for (let i = 0, x = 0; x < w; i++) { const b = u * (0.1 + r() * 0.12); const y = h * 0.56 - u * (0.08 + r() * 0.16); g.fillStyle = i % 2 ? '#c67a55' : '#a95e46'; g.fillRect(x, y, b, h); g.fillStyle = '#ffe2a0'; g.fillRect(x + b * 0.35, y + u * 0.03, b * 0.25, u * 0.03); x += b; }
    g.fillStyle = '#5b9a4b'; g.fillRect(0, h * 0.56, w, h); g.fillStyle = '#d9b27c'; g.beginPath(); g.moveTo(w * 0.42, h * 0.56); g.lineTo(w * 0.58, h * 0.56); g.lineTo(w * 0.74, h); g.lineTo(w * 0.26, h); g.fill();
    g.fillStyle = '#f7ead0'; for (const x of [-1, 0, 1]) g.fillRect(w / 2 + x * u * 0.03 - u * 0.006, h * 0.44, u * 0.012, u * 0.17); g.fillRect(w / 2 - u * 0.036, h * 0.44 - u * 0.008, u * 0.072, u * 0.008);
    const q = (t * 0.45) % 1; const bx = w * (0.95 - 0.85 * q); const by = h * 0.42 - Math.abs(Math.sin(q * Math.PI * 1.5)) * h * 0.24; g.fillStyle = '#c62f3a'; circle(g, bx, by, u * 0.026); g.strokeStyle = '#fff'; g.lineWidth = u * 0.003; g.beginPath(); g.arc(bx, by, u * 0.026, t * 6, t * 6 + 2); g.stroke();
  },
};
const paint = (g, tpl, w, h, t) => { g.save(); (DRAW[tpl] ?? DRAW.birthday)(g, w, h, Math.min(w, h), t); g.restore(); };

const covers = {};
/** A still of a template's background, for cards and previews. */
export function cover(tpl, vertical = false) {
  const key = tpl + vertical;
  if (!covers[key]) {
    const [width, height] = vertical ? [540, 960] : [960, 540];
    const c = Object.assign(document.createElement('canvas'), { width, height });
    paint(c.getContext('2d'), tpl, width, height, 2);
    covers[key] = c.toDataURL('image/webp', 0.85);
  }
  return covers[key];
}

/** Lines shown on the card, in order. */
export const lines = (tpl, fields) => TEMPLATES[tpl].fields.filter((x) => x.key !== 'name').flatMap((x) => String(fields[x.key] ?? '').split('\n')).map((x) => x.trim()).filter(Boolean);

/** Record the card animation in the browser and return a WebM file. Takes as long as the film. */
export async function record(film, onProgress) {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) throw new Error('This browser cannot save video. Try Chrome, Edge or Firefox.');
  const [w, h] = film.format === 'short' ? [720, 1280] : [1280, 720];
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = canvas.getContext('2d');
  await document.fonts.ready;
  const text = [film.fields?.name || film.title, ...lines(film.template, film.fields ?? {})];
  const total = film.durationSec * 1000;
  const wrap = (t, max) => { const out = ['']; for (const x of t.split(' ')) { const next = `${out.at(-1)} ${x}`.trim(); if (g.measureText(next).width > max && out.at(-1)) out.push(x); else out[out.length - 1] = next; } return out; };
  const draw = (ms) => {
    const p = ms / total;
    paint(g, film.template, w, h, ms / 1000);
    const each = 1 / text.length;
    const i = Math.min(text.length - 1, Math.floor(p / each));
    const q = p / each - i;
    g.globalAlpha = Math.min(1, q * 8, i === text.length - 1 ? 1 : (1 - q) * 8);
    const size = Math.round(w * (h > w ? 0.085 : 0.055));
    g.font = `700 ${size}px "Inter Variable", "Noto Sans Devanagari", sans-serif`;
    g.textAlign = 'center';
    const rows = wrap(text[i], w * 0.84);
    const top = h * 0.84 - (rows.length - 1) * size * 1.35;
    g.fillStyle = '#080d16b8';
    g.fillRect(0, top - size * 1.35, w, rows.length * size * 1.35 + size * 0.7);
    g.fillStyle = '#fff';
    rows.forEach((r, n) => g.fillText(r, w / 2, top + n * size * 1.35));
    g.globalAlpha = 1;
  };
  draw(0);
  const type = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 5e6 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise((ok, no) => { rec.onstop = ok; rec.onerror = () => no(new Error('Recording failed')); });
  rec.start(500);
  const t0 = performance.now();
  await new Promise((ok) => {
    const id = setInterval(() => { const ms = Math.min(total, performance.now() - t0); draw(ms); onProgress?.(ms / total); if (ms >= total) { clearInterval(id); ok(); } }, 33);
  });
  rec.stop();
  await stopped;
  const blob = new Blob(chunks, { type });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${film.title.replace(/[\\/:*?"<>|]/g, '')}.${type.includes('mp4') ? 'mp4' : 'webm'}` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
