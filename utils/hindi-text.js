'use strict';

/** Prepares written narration for the voice: spells out numbers and symbols, and applies the brand's pronunciations. */
const N = `शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस
बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस
चालीस इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ
साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उनासी
अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे`.split(/\s+/);

/** A whole number in Hindi words, with lakh and crore. */
function number(n) {
  if (n < 100) return N[n];
  const out = [];
  for (const [size, word] of [[1e7, 'करोड़'], [1e5, 'लाख'], [1000, 'हज़ार'], [100, 'सौ']]) {
    if (n >= size) { out.push(`${number(Math.floor(n / size))} ${word}`); n %= size; }
  }
  if (n) out.push(N[n]);
  return out.join(' ');
}

function digits(whole, fraction, grouped) {
  const n = Number(whole);
  // Very long or zero-led numbers (phone numbers, codes) are read digit by digit.
  let s;
  if ((whole.length > 9 && !grouped) || (whole.length > 1 && whole[0] === '0')) s = [...whole].map((d) => N[d]).join(' ');
  else if (!grouped && !fraction && n >= 1100 && n <= 1999) s = `${N[Math.floor(n / 100)]} सौ${n % 100 ? ` ${N[n % 100]}` : ''}`; // years: सोलह सौ बत्तीस
  else s = number(n);
  return fraction ? `${s} दशमलव ${[...fraction].map((d) => N[d]).join(' ')}` : s;
}

/** Clock times the way people say them: साढ़े छह बजे, डेढ़ बजे, सात बजकर बीस मिनट पर. */
function clock(h, m, after) {
  if (m === 0) return `${N[h]} बजे`;
  if (m === 30 && h > 0 && h < 13) return `${{ 1: 'डेढ़', 2: 'ढाई' }[h] ?? `साढ़े ${N[h]}`} बजे`;
  return `${N[h]} बजकर ${N[m]} मिनट${after ? '' : ' पर'}`;
}

// Units and short forms the voice garbles. Other Latin words and abbreviations (YouTube, DNA) it reads well.
const UNITS = { km: 'किलोमीटर', kg: 'किलोग्राम', cm: 'सेंटीमीटर', mm: 'मिलीमीटर', ml: 'मिलीलीटर', m: 'मीटर', g: 'ग्राम', 'km/h': 'किलोमीटर प्रति घंटा', kmph: 'किलोमीटर प्रति घंटा', '°': 'डिग्री', '°c': 'डिग्री सेल्सियस', '°f': 'डिग्री फ़ारेनहाइट' };
const unit = (all, n, u) => {
  const word = n ? UNITS[u] ?? (u.length > 1 && UNITS[u.toLowerCase()]) : u.length > 1 && UNITS[u]; // 5G is not grams, CM alone is not centimetres
  return word ? `${n ?? ''} ${word}` : all;
};
const ENGLISH = { 2: 'टू', 3: 'थ्री', 4: 'फ़ोर', 5: 'फ़ाइव' }; // 3D, 5G, 4K
const ORDINAL = { 1: 'पह', 2: 'दूस', 3: 'तीस', 4: 'चौ', 6: 'छ' };

function symbols(s) {
  return s.replace(/ॐ/g, 'ओम')
    .replace(/(?<![\p{L}\p{M}])ई\.\s?पू\.?(?![\p{L}\p{M}])/gu, 'ईसा पूर्व')
    .replace(/(\d\s*)ई\./g, '$1ईस्वी')
    .replace(/(?<![\p{L}\p{M}])डॉ(?:\.|(?![\p{L}\p{M}]))/gu, 'डॉक्टर ')
    .replace(/(?<![\p{L}\p{M}])प्रो\./gu, 'प्रोफ़ेसर ')
    .replace(/(?<![\p{L}\p{M}])(?:\p{L}\p{M}*\.){2,}/gu, (w) => w.replaceAll('.', ' ')) // ए.पी.जे.
    .replace(/(?<![\p{L}\p{M}])(?:Rs|रु)\.?\s*(?=\d)/gu, '₹')
    .replace(/([₹$])\s*(\d[\d,.]*\d|\d)((?:\s*(?:हज|लाख|करोड|अरब)[\p{L}\p{M}]*)?)/gu, (_, c, n, size) => `${n}${size} ${c === '$' ? 'डॉलर' : 'रुपये'}`)
    .replace(/(?<![\p{L}\p{M}])रु\.?(?![\p{L}\p{M}])/gu, 'रुपये')
    .replace(/(?<!\d)(\d\d?):([0-5]\d)\s*बजे(?=(\s+(?:से|तक|के|का|की)(?![\p{L}\p{M}]))?)/gu, (all, h, m, after) => (h < 25 ? clock(+h, +m, after) : all))
    .replace(/(\d):(?=\d)/g, '$1 ')
    .replace(/(?<![\d.,])6\s?व([ािीे])[ंँ]?(?![\p{L}\p{M}])/gu, 'छठ$1')
    .replace(/(?<![\d.,])([12346])(?=[लरथठ][ािीे](?![\p{L}\p{M}]))/gu, (d) => ORDINAL[d])
    .replace(/(?<![\d/])(\d)\/(?=\d(?![\d/]))/g, '$1 बटा ')
    .replace(/(\d)\s*[-–]\s*(?=\d)/g, '$1 से ')
    .replace(/(^|\s)[-−](?=\d[\d.]*\s*(?:°|डिग्री))/g, '$1माइनस ')
    .replace(/(\d\s*)?(?<![\p{L}\p{M}])(°[CF]?|[A-Za-z]{1,2}(?:\/h|ph)?)(?![\p{L}\p{M}\d])/gu, unit)
    .replace(/(?<![\p{L}\p{M}\d.,-])([2-5])(?=[DGK](?![\p{L}\p{M}\d]))/gu, (d) => `${ENGLISH[d]} `)
    .replace(/(\d)(?=[A-Za-z])/g, '$1 ')
    .replace(/(\d)\s*%/g, '$1 प्रतिशत')
    .replace(/(\d)\+(?!\s*\d)/g, '$1 से ज़्यादा')
    .replace(/\s&\s/g, ' और ').replace(/\s=\s/g, ' बराबर ');
}

// Zero-width characters are common in pasted Hindi (क् + या) and must not split the word.
// eslint-disable-next-line no-misleading-character-class -- these characters are removed one by one
const clean = (s) => String(s ?? '').normalize('NFC').replace(/[\u200b-\u200d\ufe0f\ufeff]/g, '');
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function spoken(text, words = []) {
  let s = clean(text);
  const hindi = /\p{Script=Devanagari}/u;
  const isHindi = hindi.test(s);
  for (const { word, say } of words) {
    // Whole words only, so a rule for "राम" does not change "आराम".
    // In a Hindi line the replacement must be in Devanagari too: the voice cannot sound out spellings such as "pan-cha-tan-tra".
    if (word?.trim() && say?.trim() && (!isHindi || hindi.test(say))) s = s.replace(new RegExp(`(?<![\\p{L}\\p{M}])${escape(clean(word).trim())}(?![\\p{L}\\p{M}])`, 'giu'), () => say.trim());
  }
  s = s.replace(/[<>]/g, ' ').replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u20e3]/gu, ' ');
  const lang = hindi.test(s) ? 'hi' : /\p{Script=Latin}/u.test(s) || !/\p{L}/u.test(s) ? 'en' : null;
  if (lang === 'hi') {
    s = symbols(s.replace(/[०-९]/g, (d) => d.charCodeAt(0) - 0x966))
      .replace(/(\d+(?:,\d+)*)(?:\.(\d+))?/g, (_, w, f) => digits(w.replaceAll(',', ''), f, w.includes(',')));
  }
  return { lang, say: s.replace(/\s+/g, ' ').trim() };
}

module.exports = { number, spoken };
