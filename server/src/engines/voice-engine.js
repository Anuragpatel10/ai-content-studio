/** Child process that owns the speech model. Started by voice.js; takes one line at a time. */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const { OfflineTts, GenerationConfig } = createRequire(import.meta.url)('sherpa-onnx-node');
const at = (f) => path.join(process.env.VOICE_MODEL_DIR, f);
let tts;

function wav(samples, rate) {
  // Bring every voice to a similar loudness without clipping.
  let peak = 0; let power = 0; let n = 0;
  for (const x of samples) { const a = Math.abs(x); if (a > peak) peak = a; if (a > 0.01) { power += x * x; n++; } }
  const gain = peak ? Math.min(0.95 / peak, 0.13 / Math.sqrt(power / Math.max(1, n))) : 1;
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i] * gain)) * 32767), 44 + i * 2);
  return b;
}

process.on('message', ({ text, lang, sid, out }) => {
  try {
    tts ??= new OfflineTts({
      model: {
        supertonic: {
          durationPredictor: at('duration_predictor.int8.onnx'), textEncoder: at('text_encoder.int8.onnx'), vectorEstimator: at('vector_estimator.int8.onnx'),
          vocoder: at('vocoder.int8.onnx'), ttsJson: at('tts.json'), unicodeIndexer: at('unicode_indexer.bin'), voiceStyle: at('voice.bin'),
        },
        numThreads: Number(process.env.VOICE_THREADS) || 4,
      },
      maxNumSentences: 1,
    });
    const audio = tts.generate({ text, generationConfig: new GenerationConfig({ sid, speed: 1, numSteps: 8, extra: { lang } }) });
    if (!audio?.samples?.length) throw new Error('no audio');
    if (audio.sampleRate !== 44100) throw new Error(`unexpected sample rate ${audio.sampleRate}`);
    const data = wav(audio.samples, audio.sampleRate);
    fs.writeFileSync(`${out}.part`, data);
    fs.renameSync(`${out}.part`, out); // a half-written file is never served
    process.send({ bytes: data.length });
  } catch (e) { process.send({ error: String(e?.message ?? e) }); }
});
process.on('disconnect', () => process.exit());
