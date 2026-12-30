/**
 * Check a Hindi script for the ear: length, long sentences, bookish words, mixed तू / तुम / आप, and how numbers are read. Changes nothing.
 *   check.mjs <script.txt | script.vN.json> [--seconds 45] [--pace 2.1] [--adult]
 *   check.mjs <script> --voice Asha [--out DIR]      also record it, to get the real length and to listen
 * Text: one scene per block, an empty line between scenes; "मिनी: ..." is a line of a character. JSON: a script of the AI studio, or { scenes: [...] } of a video.
 * --pace is spoken words a second: 2.1 for Videos, 1.5 for 3D films. --adult allows longer sentences and bookish words.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const stop = (t) => { console.error(t); process.exit(2); };
let repo = import.meta.dirname; while (!fs.existsSync(path.join(repo, 'server', 'src', 'engines', 'hindi.js'))) { const up = path.dirname(repo); if (up === repo) stop('The studio was not found.'); repo = up; }
let o; let file;
try { ({ values: o, positionals: [file] } = parseArgs({ allowPositionals: true, options: { seconds: { type: 'string' }, pace: { type: 'string' }, adult: { type: 'boolean' }, voice: { type: 'string' }, out: { type: 'string' } } })); } catch (e) { stop(e.message); }
if (!file) stop(fs.readFileSync(import.meta.filename, 'utf8').split('*/')[0].replace(/^\/\*\*|^ \* ?/gm, '').trim());
if (!fs.existsSync(file)) stop(`${file} does not exist`);
const load = (f) => import(pathToFileURL(path.join(repo, f)).href);

// --- Read --------------------------------------------------------------------------------------------------------------
const raw = fs.readFileSync(file, 'utf8').normalize('NFC'); let scenes; let film = false;
/** "मिनी: ..." begins a line of a character. A clock time such as 5:30 is none. */
const parts = (text, who = 'Narrator') => text.split('\n').map((x) => x.trim()).filter(Boolean).map((x) => { const m = x.match(/^([\p{L}\p{M}][\p{L}\p{M} ]{0,30}):\s*(\S.*)$/u); return m ? { who: m[1].trim(), text: m[2] } : { who, text: x }; });
if (file.endsWith('.json')) {
  let j; try { j = JSON.parse(raw); } catch (e) { stop(`${file} is not JSON: ${e.message}`); }
  if (!Array.isArray(j.scenes)) stop(`${file} has no scenes`); film = j.scenes.some((s) => Array.isArray(s.lines));
  const names = new Map((j.cast ?? []).map((c) => [c.id, c.name]));
  scenes = j.scenes.map((s) => ({ sec: s.duration ?? s.durationSec, lines: s.lines ? s.lines.map((l) => ({ who: l.speaker === 'narrator' ? 'Narrator' : names.get(l.speaker) ?? l.speaker, text: l.text })) : parts(s.narration ?? '', s.speaker || 'Narrator') }));
} else scenes = raw.trim().split(/\n\s*\n/).map((b) => ({ lines: parts(b) }));
scenes = scenes.filter((s) => s.lines.length); if (!scenes.length) stop('There is nothing to read in it');
const pace = Number(o.pace ?? (film ? 1.5 : 2.1)); if (!(pace > 0)) stop('--pace must be a number above 0');
const asked = o.seconds === undefined ? null : Number(o.seconds); if (asked !== null && !(asked > 0)) stop('--seconds must be a number above 0');

// --- Rules ---------------------------------------------------------------------------------------------------------------
const L = '[\\p{L}\\p{M}]'; const whole = (w, tail = '') => new RegExp(`(?<!${L})(?:${w})${tail}(?!${L})`, 'gu');
const wordsOf = (t) => t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
/** Written words, and what people say at home. A hint: a king, a god or a teacher in a story may well speak like this. */
const BOOKISH = { 'प्रातःकाल|प्रात:काल|प्रातः': 'सुबह', संध्या: 'शाम', रात्रि: 'रात', वृक्ष: 'पेड़', पुष्प: 'फूल', वन: 'जंगल', मित्र: 'दोस्त', मित्रता: 'दोस्ती', प्रसन्न: 'खुश', प्रसन्नता: 'खुशी', अत्यंत: 'बहुत', अत्यधिक: 'बहुत ज़्यादा', तत्पश्चात: 'फिर', 'पश्चात|उपरांत': 'के बाद', 'अतः|अत:': 'इसलिए', 'किंतु|किन्तु|परंतु|परन्तु': 'लेकिन, पर', यद्यपि: 'भले ही', 'तथा|एवं': 'और', भयभीत: 'डर गया', क्रोधित: 'गुस्से में', क्रोध: 'गुस्सा', भोजन: 'खाना', शीघ्र: 'जल्दी', 'समीप|निकट': 'पास', प्रतीक्षा: 'इंतज़ार', सहायता: 'मदद', आवश्यकता: 'ज़रूरत', आवश्यक: 'ज़रूरी', प्रयास: 'कोशिश', प्रश्न: 'सवाल', कठिन: 'मुश्किल', आश्चर्यचकित: 'हैरान', विशाल: 'बहुत बड़ा', नेत्र: 'आँख', स्वयं: 'खुद', सदैव: 'हमेशा', वर्षा: 'बारिश', सूर्य: 'सूरज', चंद्रमा: 'चाँद', संपूर्ण: 'पूरा', स्मरण: 'याद', ज्ञात: 'पता', प्रस्थान: 'चल पड़ना', निवास: 'रहना' };
const ADDRESS = { तू: 'तू|तुझे|तुझको|तेरा|तेरी|तेरे|तुझसे', तुम: 'तुम|तुम्हें|तुमको|तुम्हारा|तुम्हारी|तुम्हारे|तुमने|तुमसे', आप: 'आप|आपको|आपका|आपकी|आपके|आपने|आपसे' };
const HELLO = /^(नमस्ते|नमस्कार|हेलो|हैलो|प्यारे बच्चों?|तो बच्चों?|दोस्तों?)(?![\p{L}\p{M}])|स्वागत है/u;
const MORAL = /(इस कहानी से|हमें (यह |ये )?(सीख|शिक्षा)|शिक्षा मिलती|कहानी की सीख|सीख मिलती)/u;
const BEG = /(सब्सक्राइब|subscribe|लाइक कर|like and)/iu;
const longest = o.adult ? 18 : 12; const { spoken } = await load('server/src/engines/hindi.js');
const notes = scenes.map(() => []); const all = []; const people = new Map();
for (const [i, s] of scenes.entries()) for (const l of s.lines) {
  const say = (t) => notes[i].push(t);
  if (!/\p{Script=Devanagari}/u.test(l.text)) { say(`no Hindi letters in "${l.text.slice(0, 40)}"; the voice reads it as English`); }
  for (const t of l.text.split(/(?<=[।!?…])\s+|(?<=\.)\s+(?=\S)/u)) { const n = wordsOf(t).length; if (n) all.push({ i, t: t.trim(), n }); if (n > longest) say(`${n} words in one sentence, more than ${longest}: "${t.trim().slice(0, 60)}…"`); }
  if (!o.adult) for (const [w, plain] of Object.entries(BOOKISH)) { const hit = l.text.match(whole(w, '(?:ों|ें|े)?')); if (hit) say(`"${hit[0]}" is a written word; people say: ${plain}`); }
  const seen = people.get(l.who) ?? new Map(); people.set(l.who, seen); if (l.who !== 'Narrator') for (const [k, w] of Object.entries(ADDRESS)) if (whole(w).test(l.text)) seen.set(k, [...(seen.get(k) ?? []), i + 1]);
  const latin = l.text.match(/[A-Za-z]{3,}/g); if (latin && /\p{Script=Devanagari}/u.test(l.text)) say(`Latin letters: ${latin.join(', ')}. Listen to them, or write them in Hindi letters`);
  const heard = spoken(l.text).say; if (/[\d०-९%₹$°]/u.test(l.text)) say(`numbers are read as: "${heard}"`);
}
const first = scenes[0].lines[0].text; const ending = scenes.at(-1).lines.map((l) => l.text).join(' ');
if (HELLO.test(first)) notes[0].push('opens with a greeting. Open with a sound, a question or something that happens');
if (wordsOf(first).length > 25) notes[0].push(`the first line has ${wordsOf(first).length} words. Something must happen in the first ten`);
if (MORAL.test(ending)) notes.at(-1).push('tells the moral. Show it in what somebody does');
if (BEG.test(raw)) notes.at(-1).push('asks for likes or subscriptions inside the story');
for (let i = 0; i + 2 < all.length; i++) { const [a, b, c] = [0, 1, 2].map((k) => all[i + k].t.split(/\s+/)[0].replace(/[^\p{L}\p{M}]/gu, '')); if (a && a === b && b === c) notes[all[i].i].push(`three sentences in a row begin with "${a}"`); }

// --- Length, guessed or recorded -------------------------------------------------------------------------------------------
const sum = (a) => a.reduce((x, y) => x + y, 0); const count = scenes.map((s) => sum(s.lines.map((l) => wordsOf(l.text).length))); let real = null; let out;
if (o.voice) {
  const { VOICES } = await load('server/src/core/catalog.js'); if (!VOICES.includes(o.voice)) stop(`--voice must be one of: ${VOICES.join(', ')}`);
  out = path.resolve(o.out ?? fs.mkdtempSync(path.join(os.tmpdir(), 'hindi-script-'))); fs.mkdirSync(out, { recursive: true }); process.env.AUDIO_DIR = out; // before the voices are loaded: never in the studio's own folder
  const V = await load('server/src/engines/voice.js'); if (V.voiceStatus().state !== 'ready') stop('The voices are not installed. Open System > Engines in the dashboard, or leave --voice out.');
  try { real = []; let n = 0; for (const s of scenes) { let sec = 0; for (const l of s.lines) { const r = await V.record({ text: l.text, voice: o.voice }, []); sec += r.sec; const from = path.join(out, path.basename(r.url)); if (fs.existsSync(from)) fs.copyFileSync(from, path.join(out, `${String(++n).padStart(2, '0')}.wav`)); } real.push(sec); } } catch (e) { V.stopVoices(); stop(`Recording failed: ${e.message}`); }
  V.stopVoices();
}
for (const [i, s] of scenes.entries()) {
  const time = real ? real[i] : count[i] / pace; const over = s.sec && time > s.sec + 0.05 ? `, but the scene has ${s.sec} s` : '';
  console.log(`\nScene ${i + 1}: ${count[i]} words, ${real ? '' : 'about '}${time.toFixed(1)} s${over}`); for (const l of s.lines) console.log(`  ${l.who}: ${l.text}`); for (const n of new Set(notes[i])) console.log(`  > ${n}`);
}
const mixed = [...people].filter(([, seen]) => seen.size > 1); if (mixed.length) console.log(''); for (const [who, seen] of mixed) console.log(`> ${who} says ${[...seen].map(([k, at]) => `${k} (scene ${[...new Set(at)].join(', ')})`).join(' and ')}. Right only if they speak to different people`);
const total = real ? sum(real) : sum(count) / pace; const words = sum(count);
console.log(`\n${scenes.length} scenes, ${words} words, ${real ? 'recorded' : 'about'} ${total.toFixed(0)} s${real ? ` (${(words / total).toFixed(2)} words a second, without pauses between lines)` : ` at ${pace} words a second`}; ${(sum(all.map((x) => x.n)) / all.length).toFixed(1)} words a sentence.`);
if (asked) { const want = Math.round(asked * pace); const off = words - want; console.log(Math.abs(off) <= want * 0.1 ? `Fits ${asked} s.` : `For ${asked} s about ${want} words are needed: ${Math.abs(off)} ${off > 0 ? 'too many' : 'too few'}.`); }
if (real) console.log(`Listen: ${out}`); const n = sum(notes.map((x) => new Set(x).size)) + mixed.length; console.log(n ? `${n} hints. They are questions, not rules.` : 'No hints.');
