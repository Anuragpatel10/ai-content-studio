/** Child process that owns the timing model. Started by timing.js; takes one recording at a time. A crash in the library ends only this process. */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { english, hindi } from './sounds.js';

const { ForcedAligner } = createRequire(import.meta.url)('sherpa-onnx-node');
const DIR = process.env.TIMING_MODEL_DIR;
let words;
/** English pronunciations by word. A word can have several. */
function dictionary() {
  if (words) return words;
  words = new Map();
  for (const l of fs.readFileSync(path.join(DIR, 'lexicon.txt'), 'utf8').split('\n')) { const i = l.indexOf(' '); if (i > 0) { const k = l.slice(0, i); words.set(k, [...(words.get(k) ?? []), l.slice(i + 1).trim()]); } }
  return words;
}
const sayings = (w) => { const h = hindi(w); if (h) return [h.join(' ')]; const known = w.length > 1 && dictionary().get(w.toLowerCase()); return known || [english(w)?.join(' ')].filter(Boolean); };

process.on('message', ({ id, say, pcm }) => {
  const list = path.join(os.tmpdir(), `timing-${process.pid}.txt`);
  try {
    // Every word gets its own entry, so that the answer says which one it is.
    const entries = say.flatMap((w, i) => sayings(w).map((s) => `w${i} ${s}`)); const used = say.map((_, i) => `w${i}`).filter((k) => entries.some((e) => e.startsWith(`${k} `)));
    if (!used.length) { process.send({ id, left: 1, words: [], sounds: [] }); return; }
    fs.writeFileSync(list, `${entries.join('\n')}\n`);
    const aligner = new ForcedAligner({ modelDir: DIR, lexicon: list }); const stream = aligner.createStream();
    const s16 = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length)); const samples = Float32Array.from(s16, (x) => x / 32768); stream.acceptWaveform({ samples, sampleRate: 16000 });
    const { tiers = [] } = aligner.compute(stream, used.join(' ')); const of = (name) => tiers.find((t) => t.name === name)?.intervals ?? [];
    // The part of the recording that is speech but that no word covers.
    const loudness = (from, to) => { let sum = 0; let n = 0; for (let k = Math.floor(from * 16000); k < Math.min(samples.length, to * 16000); k++, n++) sum += samples[k] ** 2; return n ? Math.sqrt(sum / n) : 0; };
    const sec = samples.length / 16000; const half = loudness(0, sec) / 2; const silence = of('phones').filter((x) => !x.text || x.text === 'sil');
    const left = silence.reduce((sum, x) => sum + (loudness(x.start, x.end) > half ? x.end - x.start : 0), 0) / sec;
    process.send({ id, left, words: of('words').filter((x) => x.text).map((x) => ({ i: Number(x.text.slice(1)), from: x.start, to: x.end })), sounds: of('phones').filter((x) => x.text && x.text !== 'sil').map((x) => ({ sound: x.text, from: x.start, to: x.end })) });
  } catch (e) { process.send({ id, error: String(e?.message ?? e) }); } finally { fs.rmSync(list, { force: true }); }
});
process.on('disconnect', () => process.exit());
