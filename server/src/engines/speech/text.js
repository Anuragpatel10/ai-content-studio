/** Text for speech: cutting long texts, reading "Name: line" scripts, and guessing a feeling when no AI is asked. */

/** Cut at sentence ends, then at commas, then between words, so that no part is longer than `max` characters. */
export function chunks(text, max = 260) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const cut = (s, seams) => {
    if ([...s].length <= max) return [s];
    const [seam, ...rest] = seams;
    if (!seam) { const all = [...s]; return Array.from({ length: Math.ceil(all.length / max) }, (_, i) => all.slice(i * max, (i + 1) * max).join('')); }
    return join(s.split(seam).filter((p) => p.trim()).flatMap((p) => cut(p.trim(), rest)));
  };
  const join = (parts) => {
    const out = [];
    for (const p of parts) if (out.length && [...out.at(-1)].length + [...p].length + 1 <= max) out[out.length - 1] += ` ${p}`; else out.push(p);
    return out;
  };
  return cut(clean, [/(?<=[।॥?!.…]["'”’)]*)\s+/u, /(?<=[,;:—–])\s+/u, /\s+/u]);
}

// "मीरा:", "Meera (whispering):", "[Meera]:" and "MEERA -" at the start of a line.
const SPEAKER = /^\s*[[*"“]*([\p{L}\p{M}][\p{L}\p{M}\p{N} .'’-]{0,38}?)[\]*"”]*\s*(?:[([]([^)\]]{1,60})[)\]])?\s*[*]*\s*[:：]\s*[*]*\s*(\S.*)$/u;
/** A name is short; "He said one thing: run" is not a speaker. */
const named = (s) => s.trim().split(/\s+/).length <= 4;

/** Lines of a script. Lines without a speaker belong to the one before, or to the narrator after an empty line. */
export function parseDialogue(script, narrator = 'Narrator') {
  const out = [];
  let open = null;
  for (const raw of String(script ?? '').replace(/\r/g, '').split('\n')) {
    if (!raw.trim()) { open = null; continue; }
    const m = raw.match(SPEAKER);
    if (m && named(m[1])) { open = { speaker: m[1].trim(), text: m[3].trim(), ...(m[2] && { hint: m[2].trim() }) }; out.push(open); continue; }
    const stage = raw.trim().match(/^[([](.+)[)\]]$/); // a stage direction is not spoken
    if (stage) continue;
    if (open) open.text += ` ${raw.trim()}`; else { open = { speaker: narrator, text: raw.trim() }; out.push(open); }
  }
  return out;
}
export const hasSpeakers = (script) => new Set(parseDialogue(script).map((l) => l.speaker)).size > 1;

// Word beginnings, so that forms such as रोता, रोती and रोने are all found.
const CUES = [
  ['whisper', 'style', /फुसफुसा|whisper/iu], ['shout', 'style', /चिल्ला|चीख|shout|scream|yell/iu], ['cry', 'style', /सिसक|sobb|crying/iu], ['laugh', 'style', /हँसत|हंसत|ठहाक|laugh|giggl/iu],
  ['angry', 'emotion', /गुस्स|क्रोध|नाराज|दफ़ा|angr|furious|\brage|how dare/iu],
  ['gentle', 'emotion', /डरो मत|मत डर|डरने की (कोई )?(बात|ज़रूरत|जरूरत) नहीं|don['’]?t be (afraid|scared)|do not be (afraid|scared)|don['’]t worry/iu],
  ['fearful', 'emotion', /डर|भय|भूत|काँप|कांप|बचाओ|afraid|scared|terrif|\bhelp me/iu],
  ['sad', 'emotion', /दुख|दुःख|उदास|रोने|रोता|रोती|रोया|आँसू|आंसू|अकेला|मर गय|\bsad|\bcried|tears|lonely|sorrow|miss you/iu],
  ['surprised', 'emotion', /अरे वाह|हैरान|अचंभ|चौंक|अचानक|what\?!|suddenly|surpris|\bwow/iu],
  ['happy', 'emotion', /खुश|ख़ुश|आनंद|मज़ा|शाबाश|बधाई|मुस्कु|happy|\bjoy|delight|congratulat|smil/iu],
  ['romantic', 'emotion', /प्यार करत|प्रेम|मोहब्बत|दिलबर|\bi love you|beloved|darling/iu],
  ['mysterious', 'emotion', /रहस्य|राज़|गुप्त|myster|secret/iu],
  ['inspirational', 'emotion', /हिम्मत|सपने|मेहनत|हार मत|never give up|dream big|believe in/iu],
  ['curious', 'emotion', /क्यों|कैसे|जानते हो|पता है|\bwhy\b|\bhow\b|wonder/iu],
  ['calm', 'emotion', /शांत|धीरे-धीरे|आराम|calm|peaceful|quiet/iu],
];
const HINTS = [['angry', /angr|गुस्स/iu], ['sad', /sad|दुख|उदास/iu], ['happy', /happ|cheer|खुश/iu], ['excited', /excit|उत्साह/iu], ['fearful', /scar|fear|afraid|डर/iu], ['surprised', /surpris|shock|हैरान/iu], ['gentle', /gentl|soft|प्यार से/iu], ['serious', /serious|गंभीर/iu], ['sarcastic', /sarcas|व्यंग/iu], ['playful', /playful|teas|शरारत/iu]];

/** A feeling worked out from words and punctuation alone. Rough, but always the same and free. */
export function guess({ text, hint = '' }) {
  const out = { emotion: 'neutral', intensity: 50, style: 'normal' };
  for (const [id, kind, rx] of CUES) if (rx.test(`${hint} ${kind === 'style' ? '' : text}`) && out[kind] === (kind === 'style' ? 'normal' : 'neutral')) out[kind] = id;
  const told = HINTS.find(([, rx]) => rx.test(hint));
  if (told) { [out.emotion] = told; out.intensity = 65; }
  const bangs = (text.match(/[!！]/g) ?? []).length;
  if (bangs && out.emotion === 'neutral') out.emotion = 'excited';
  if (bangs > 1) out.intensity = 75;
  return out;
}
