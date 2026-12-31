/** Compare what was heard with what was written. Hindi has many ways to spell one sound, so letters that sound alike count as the same. */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO } from './paths.mjs';

const { spoken } = await import(pathToFileURL(path.join(REPO, 'server', 'src', 'engines', 'hindi.js')).href);

/** Short words that people write in two ways. Both sides get the same one. */
const SAME = { ये: 'यह', वे: 'वह', वो: 'वह', पे: 'पर', ना: 'न', एंव: 'एवं', नही: 'नहीं', रुपए: 'रुपये', छः: 'छह', छे: 'छह' };
const LONG = { 'ी': 'ि', 'ू': 'ु', 'ई': 'इ', 'ऊ': 'उ', 'ृ': '्रि', 'ऋ': 'रि', 'ॉ': 'ा', 'ऑ': 'आ', 'ॅ': 'े', 'ण': 'न', 'ष': 'श', 'ञ': 'न', 'ङ': 'न', 'ळ': 'ल' };
/** One word by its sound: no nukta, one kind of nasal, no difference between short and long i and u. */
export function sound(word) {
  let s = word.normalize('NFD').toLowerCase().replace(/[\u200b-\u200d\ufeff]/g, '');
  s = SAME[s.normalize('NFC')] ?? s;
  return s.normalize('NFD').replace(/\u093c/g, '').replace(/[ँ]/g, 'ं').replace(/[ङञणनम]्(?=[क-ह])/g, 'ं')
    .replace(/./gu, (c) => LONG[c] ?? c).replace(/ः/g, '').replace(/([क-ह])्\1/g, '$1')
    .replace(/(?<=.)ये/gu, 'ए').replace(/(?<=.)यि/gu, 'इ'); // गये and गए, गयी and गई
}
/** The words of a text as they are spoken: numbers in words, no punctuation. */
export const wordsOf = (text) => (spoken(text)?.say ?? text).split(/[\s\-–—]+/).map((w) => w.replace(/[^\p{L}\p{M}\p{N}\u200c\u200d]/gu, '')).filter(Boolean);

/** Letters that are easily taken for each other, by the ear and by the program. They count half. */
const NEAR = new Map(['ंनम', 'कख', 'गघ', 'चछ', 'जझ', 'टठतथ', 'डढदध', 'पफ', 'बभव', 'सश', 'िे', 'ुो', 'ैे', 'ौो', 'इए'].flatMap((g, n) => [...g].map((c) => [c, n])).reduce((m, [c, n]) => m.set(c, [...(m.get(c) ?? []), n]), new Map()));
const near = (x, y) => !!NEAR.get(x)?.some((n) => NEAR.get(y)?.includes(n));

/** Line up two lists of letters with the fewest changes. Returns for each letter of `a` the letter of `b` beside it, or -1, and how alike they are (1, 0.5 or 0). */
function lineUp(a, b) {
  const w = b.length + 1; const d = new Uint32Array((a.length + 1) * w);
  for (let i = 0; i <= a.length; i++) d[i * w] = i * 2; for (let j = 0; j <= b.length; j++) d[j] = j * 2;
  const cost = (i, j) => (a[i] === b[j] ? 0 : near(a[i], b[j]) ? 1 : /\p{M}/u.test(a[i]) === /\p{M}/u.test(b[j]) ? 3 : 4);
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i * w + j] = Math.min(d[(i - 1) * w + j - 1] + cost(i - 1, j - 1), d[(i - 1) * w + j] + 2, d[i * w + j - 1] + 2);
  const to = new Array(a.length).fill(-1); const same = new Array(a.length).fill(0);
  for (let i = a.length, j = b.length; i && j;) {
    if (d[i * w + j] === d[(i - 1) * w + j - 1] + cost(i - 1, j - 1)) { i--; j--; to[i] = j; same[i] = a[i] === b[j] ? 1 : near(a[i], b[j]) ? 0.5 : 0; } else if (d[i * w + j] === d[(i - 1) * w + j] + 2) i--; else j--;
  }
  return { to, same };
}
const letters = (words) => { const c = []; const of = []; words.forEach((w, i) => { for (const x of sound(w)) { c.push(x); of.push(i); } }); return { c, of }; };

/**
 * Compare two lists of words by their letters, without the spaces: "मुस्कुरा उठा" and "मुस्कुराउठा" are the same.
 * Returns for each written word how much of it was heard (0 to 1) and which heard words lie beside it, and the heard words that nobody wrote.
 */
export function match(written, heard) {
  const a = letters(written); const b = letters(heard); const { to, same } = lineUp(a.c, b.c);
  const words = written.map((text) => ({ text, n: 0, ok: 0, beside: new Set() })); const used = heard.map(() => 0); const size = heard.map(() => 0);
  b.of.forEach((j) => { size[j]++; });
  a.c.forEach((_, i) => { const w = words[a.of[i]]; w.n++; if (same[i]) { w.ok += same[i]; used[b.of[to[i]]] += same[i]; } if (to[i] >= 0) w.beside.add(b.of[to[i]]); });
  return { words: words.map((w) => ({ text: w.text, share: w.n ? w.ok / w.n : 1, beside: [...w.beside].sort((x, y) => x - y) })), extra: heard.map((text, j) => ({ text, j, share: size[j] ? used[j] / size[j] : 1 })).filter((x) => x.share < 0.34 && size[x.j] > 2) };
}
/** Little words that are swallowed in natural speech and often left out by the program: alone they say nothing. */
const TINY = new Set('में को है हैं से ने का की के पर भी तो ही न यह वह और था थी थे हूँ हो कि जो'.split(' ').map(sound)); const tiny = (w) => TINY.has(sound(w));
const HEARD = 0.6; // a word of which less was heard is worth a listen

/** The places where a line and what was heard differ: neighbouring words together, as { written, heard, first }. */
export function differences(written, heard) {
  const m = match(written, heard); const out = [];
  m.words.forEach((w, i) => {
    if (w.share >= HEARD) return;
    const last = out.at(-1); if (last && last.to === i - 1) { last.to = i; last.beside.push(...w.beside); } else out.push({ from: i, to: i, beside: [...w.beside] });
  });
  for (const x of out) { while (x.to > x.from && tiny(written[x.from])) x.from++; while (x.to > x.from && tiny(written[x.to])) x.to--; }
  const list = out.filter((x) => x.to > x.from || !tiny(written[x.from])).map((x) => ({ written: written.slice(x.from, x.to + 1).join(' '), heard: [...new Set(x.beside)].map((j) => heard[j]).join(' '), first: x.from, count: x.to - x.from + 1 }));
  const known = new Set(out.flatMap((x) => x.beside));
  const extra = m.extra.filter((x) => !known.has(x.j)); if (extra.length >= 2) list.push({ written: '', heard: extra.map((x) => x.text).join(' '), first: -1, count: extra.length });
  return { list, share: m.words.reduce((s, w) => s + w.share, 0) / Math.max(1, m.words.length), words: m.words };
}

/** Subtitles of an SRT file. */
export const readSrt = (text) => text.replace(/\r/g, '').split(/\n\s*\n/).flatMap((b) => { const m = b.match(/(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)[^\n]*\n([\s\S]+)/); if (!m) return []; const t = (i) => m[i] * 3600 + m[i + 1] * 60 + +m[i + 2] + m[i + 3] / 1000; return [{ start: t(1), end: t(5), text: m[9].trim().replace(/\n/g, ' ') }]; });
