/** How words are pronounced, in the sounds of the timing model (IPA, english_mfa), and the mouth shape of each sound. Hindi is written as it is spoken, so rules are enough for it. */
const VOWELS = { अ: 'ə', आ: 'aː', इ: 'ɪ', ई: 'iː', उ: 'ʊ', ऊ: 'uː', ए: 'eː', ऐ: 'ɛː', ओ: 'oː', औ: 'ɔ', ऑ: 'ɒː', ऍ: 'æ', ऎ: 'ɛ', ऒ: 'o', ऋ: 'ɹ ɪ' };
const SIGNS = { 'ा': 'aː', 'ि': 'ɪ', 'ी': 'iː', 'ु': 'ʊ', 'ू': 'uː', 'े': 'eː', 'ै': 'ɛː', 'ो': 'oː', 'ौ': 'ɔ', 'ॉ': 'ɒː', 'ॅ': 'æ', 'ॆ': 'ɛ', 'ॊ': 'o', 'ृ': 'ɹ ɪ' };
const LETTERS = {
  क: 'k', ख: 'kʰ', ग: 'ɡ', घ: 'ɡ', ङ: 'ŋ', च: 'tʃ', छ: 'tʃ', ज: 'dʒ', झ: 'dʒ', ञ: 'ɲ', ट: 'ʈ', ठ: 'ʈ', ड: 'ɖ', ढ: 'ɖ', ण: 'n', त: 't̪', थ: 't̪', द: 'd̪', ध: 'd̪', न: 'n',
  प: 'p', फ: 'pʰ', ब: 'b', भ: 'b', म: 'm', य: 'j', र: 'ɾ', ल: 'l', ळ: 'l', व: 'ʋ', श: 'ʃ', ष: 'ʃ', स: 's', ह: 'h',
};
const DOTTED = { क: 'k', ख: 'k', ग: 'ɡ', ज: 'z', फ: 'f', ड: 'ɾ', ढ: 'ɾ', न: 'n', र: 'ɾ', य: 'j' };
const LIPS = new Set(['p', 'pʰ', 'b', 'm']); const BACK = new Set(['k', 'kʰ', 'ɡ']);

/** The sounds of a word in Devanagari, or null when it has other letters. */
export function hindi(word) {
  const s = [...word.normalize('NFD').replace(/[\u200c\u200d]/g, '')]; const out = []; // { c: consonant sounds, v: vowel | '' , own: the vowel is written }
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (LETTERS[ch]) {
      const dot = s[i + 1] === '़'; if (dot) i++;
      const c = (dot && DOTTED[ch]) || LETTERS[ch];
      if (s[i + 1] === '्') { out.push({ c, v: '', own: true }); i++; } else if (SIGNS[s[i + 1]]) out.push({ c, v: SIGNS[s[++i]], own: true }); else out.push({ c, v: 'ə', own: false });
    } else if (VOWELS[ch]) out.push({ c: '', v: VOWELS[ch], own: true });
    else if (ch === 'ं' || ch === 'ँ') { if (out.length) { out.at(-1).nose = ch; out.at(-1).own = true; } } else if (ch === 'ः') out.push({ c: 'h', v: '', own: true });
    else if (ch !== '़' && ch !== 'ऽ') return null;
  }
  // The "a" that is not written is often not spoken either: at the end of a word, and between two spoken vowels.
  const n = out.length; const drop = (x) => { x.v = ''; };
  if (n > 1 && !out[n - 1].own && !(out[n - 2].v === '' && /^[jʋɾl]$/.test(out[n - 1].c))) drop(out[n - 1]);
  for (let i = n - 2; i > 0; i--) { const x = out[i]; if (!x.own && x.c && out[i - 1].v && out[i + 1].v && out[i + 1].c) drop(x); }
  const phones = out.flatMap((x, i) => {
    const next = out[i + 1]?.c; const nose = !x.nose || !next ? null : LIPS.has(next) ? 'm' : BACK.has(next) ? 'ŋ' : x.nose === 'ं' ? 'n' : null;
    return [...(x.c ? [x.c] : []), ...(x.v ? x.v.split(' ') : []), ...(nose ? [nose] : [])];
  });
  return phones.length ? phones : null;
}

const NAMES = { a: 'ej', b: 'b iː', c: 's iː', d: 'd iː', e: 'iː', f: 'ɛ f', g: 'dʒ iː', h: 'ej tʃ', i: 'aj', j: 'dʒ ej', k: 'kʰ ej', l: 'ɛ l', m: 'ɛ m', n: 'ɛ n', o: 'ow', p: 'pʰ iː', q: 'c ʉː', r: 'ɑ ɹ', s: 'ɛ s', t: 'tʰ iː', u: 'j ʉː', v: 'v iː', w: 'd ɐ b ə l j ʉː', x: 'ɛ k s', y: 'w aj', z: 'z ɛ d' };
const PAIRS = [['tch', 'tʃ'], ['sch', 'ʃ'], ['igh', 'aj'], ['sh', 'ʃ'], ['ch', 'tʃ'], ['th', 'θ'], ['ph', 'f'], ['wh', 'w'], ['ck', 'k'], ['ng', 'ŋ'], ['qu', 'k w'], ['ee', 'iː'], ['ea', 'iː'], ['oo', 'ʉː'], ['ou', 'aw'], ['ow', 'ow'], ['oa', 'ow'], ['ai', 'ej'], ['ay', 'ej'], ['au', 'ɒː'], ['aa', 'ɑː'], ['oi', 'ɔj'], ['oy', 'ɔj'], ['er', 'ɚ'], ['ar', 'ɑ ɹ'], ['or', 'ɒ ɹ'],
  ['a', 'æ'], ['b', 'b'], ['c', 'k'], ['d', 'd'], ['e', 'ɛ'], ['f', 'f'], ['g', 'ɡ'], ['h', 'h'], ['i', 'ɪ'], ['j', 'dʒ'], ['k', 'k'], ['l', 'l'], ['m', 'm'], ['n', 'n'], ['o', 'ɒ'], ['p', 'p'], ['q', 'k'], ['r', 'ɹ'], ['s', 's'], ['t', 't'], ['u', 'ɐ'], ['v', 'v'], ['w', 'w'], ['x', 'k s'], ['y', 'i'], ['z', 'z']];
/** A guess for an English word that is not in the dictionary, such as a name. Capitals are read letter by letter. */
export function english(word) {
  const w = word.normalize('NFD').replace(/\p{M}/gu, ''); if (!/^[A-Za-z']+$/.test(w)) return null;
  const plain = w.replaceAll("'", '').toLowerCase(); if (!plain) return null;
  if (plain.length === 1 || (/^[A-Z]{2,5}$/.test(w) && !/[AEIOUY]/.test(w))) return [...plain].flatMap((c) => NAMES[c].split(' '));
  const out = []; let left = plain.length > 3 ? plain.replace(/([^aeiou])e$/, '$1') : plain;
  while (left) { const [k, v] = PAIRS.find(([p]) => left.startsWith(p)); out.push(...v.split(' ')); left = left.slice(k.length).replace(new RegExp(`^${k.length === 1 && !'aeiou'.includes(k) ? k : '\u0000'}`), ''); }
  return out;
}

/** The mouth, in ten shapes. `rest` is closed and still; `closed` is pressed together, as for m, b and p. */
export const SHAPES = ['rest', 'closed', 'teeth', 'tongue', 'narrow', 'open', 'mid', 'wide', 'round', 'pucker'];
const MOUTH = {
  closed: 'p pʰ pʲ pʷ kp b bʲ ɡb m mʲ m̩', teeth: 'f fʲ fʷ v vʲ vʷ ʋ ɱ', tongue: 'θ ð t̪ d̪ l ɫ ɫ̩ ʎ n n̩ ɲ t tʰ tʲ tʷ d dʲ ʈ ʈʲ ʈʷ ɖ ɾ ɾʲ ɾ̃', narrow: 's z ʃ ʒ tʃ dʒ',
  open: 'a aː ɑ ɑː æ ɐ', mid: 'ə ɛ ɛː e eː ɜ ɜː ɚ ɝ h k kʰ kʷ c cʰ cʷ ɡ ɡʷ ɟ ɟʷ ŋ ç ʔ', wide: 'i iː ɪ j', round: 'ɔ ɒ ɒː o oː', pucker: 'u uː ʊ ʉ ʉː w ɹ',
};
const SHAPE = new Map(Object.entries(MOUTH).flatMap(([k, v]) => v.split(' ').map((p) => [p, [k]])));
for (const [p, l] of Object.entries({ aj: ['open', 'wide'], aw: ['open', 'pucker'], ej: ['mid', 'wide'], ow: ['round', 'pucker'], əw: ['round', 'pucker'], ɔj: ['round', 'wide'] })) SHAPE.set(p, l);
/** All sounds that the rules above may use, for the check against the model. */
export const known = (phone) => SHAPE.has(phone);
/** Mouth shapes over time, from sounds with their times. Times without a sound are `rest`. */
export function mouth(sounds, sec) {
  const out = []; const add = (shape, from, to) => { if (to - from < 0.001) return; const last = out.at(-1); if (last?.shape === shape && from - last.to < 0.001) last.to = to; else out.push({ shape, from, to }); };
  let at = 0;
  for (const s of sounds) {
    if (s.from > at) add('rest', at, s.from);
    const shapes = SHAPE.get(s.sound) ?? ['mid']; const step = (s.to - s.from) / shapes.length;
    shapes.forEach((x, i) => add(x, s.from + i * step, s.from + (i + 1) * step)); at = Math.max(at, s.to);
  }
  if (sec > at) add('rest', at, sec);
  const r = (n) => Math.round(n * 1000) / 1000;
  return out.map((x) => ({ shape: x.shape, from: r(x.from), to: r(x.to) }));
}
