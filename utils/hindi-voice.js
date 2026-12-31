'use strict';

/** Hindi and English narration on this computer with Supertonic 3 (sherpa-onnx, on the processor). No text leaves the machine. */
const { fork } = require('node:child_process');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spoken } = require('./hindi-text');
const { runFFmpeg } = require('./ffmpeg');

const FILES = ['duration_predictor.int8.onnx', 'text_encoder.int8.onnx', 'vector_estimator.int8.onnx', 'vocoder.int8.onnx', 'tts.json', 'unicode_indexer.bin', 'voice.bin'];
/** Speaker numbers in the model, picked for clarity and to sound clearly different from each other. */
const SPEAKERS = { Asha: 2, Mohan: 6, Neel: 5 };
const VOICES = Object.keys(SPEAKERS);
const IDLE_MS = 3 * 60_000;
const LINE_MS = 2 * 60_000;

const modelDir = () => process.env.HINDI_VOICE_DIR || path.join(__dirname, '..', '.tools', 'voices', 'supertonic-3');
const hindiVoiceReady = () => FILES.every(file => fs.existsSync(path.join(modelDir(), file)));

/** The model reads short pieces best: split at sentence ends, and long sentences at commas or spaces. */
function pieces(text, max = 220) {
  const out = [];
  for (const sentence of text.match(/[^।॥.!?\n]+(?:[।॥.!?]+|\n|$)/gu) || [text]) {
    let rest = sentence.trim();
    while (rest.length > max) {
      const part = rest.slice(0, max);
      const at = Math.max(part.lastIndexOf(','), part.lastIndexOf(';'));
      const cut = at > max * 0.4 ? at + 1 : part.lastIndexOf(' ') > 0 ? part.lastIndexOf(' ') : max;
      out.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (/[\p{L}\p{N}]/u.test(rest)) out.push(rest);
  }
  return out;
}

// The engine runs in its own process: a crash cannot take the studio down, and its memory is freed when idle.
let child = null;
let idle = null;
let line = Promise.resolve();

function stopHindiVoice() {
  clearTimeout(idle);
  child?.kill();
  child = null;
}

function engine() {
  if (child) return child;
  const started = fork(path.join(__dirname, 'hindi-voice-engine.js'), [], {
    env: { ...process.env, VOICE_MODEL_DIR: modelDir(), VOICE_THREADS: String(Math.max(1, Math.min(6, Math.floor(os.availableParallelism() / 2)))) },
    execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  });
  started.on('exit', () => { if (child === started) child = null; });
  child = started;
  return started;
}

function speak(job) {
  return new Promise((resolve, reject) => {
    const worker = engine();
    worker.ref();
    worker.channel?.ref();
    const done = (error) => {
      clearTimeout(timer);
      worker.off('message', onMessage);
      worker.off('exit', onExit);
      worker.off('error', onExit);
      if (error) reject(error); else resolve();
    };
    const onMessage = message => {
      if (message.bytes) done();
      else if (message.error !== undefined) done(new Error(`This line could not be spoken: ${message.error}`));
    };
    const onExit = () => done(new Error('The Hindi voice stopped unexpectedly. Try again.'));
    const timer = setTimeout(() => { stopHindiVoice(); done(new Error('The Hindi voice took too long.')); }, LINE_MS);
    worker.on('message', onMessage);
    worker.once('exit', onExit);
    worker.once('error', onExit);
    worker.send(job);
  });
}

async function record(text, outputPath, voice) {
  if (!hindiVoiceReady()) throw new Error('The Hindi voice model is not on this computer.');
  const { lang, say } = spoken(text);
  if (!say) throw new Error('There is nothing to say in this line.');
  if (!lang) throw new Error('The Hindi voice speaks Hindi and English only.');
  await fsp.mkdir(path.dirname(outputPath), { recursive: true });
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'hindi-voice-'));
  try {
    const files = [];
    for (const part of pieces(say)) {
      const out = path.join(dir, `${files.length}.wav`);
      await speak({ text: part, lang, sid: SPEAKERS[voice] ?? SPEAKERS.Asha, out });
      files.push(out);
    }
    if (!files.length) throw new Error('There is nothing to say in this line.');
    // A short pause between sentences, as a storyteller would leave.
    const filters = files.map((_, i) => `[${i}:a]${i < files.length - 1 ? 'apad=pad_dur=0.25' : 'anull'}[a${i}]`);
    filters.push(`${files.map((_, i) => `[a${i}]`).join('')}concat=n=${files.length}:v=0:a=1[out]`);
    const codec = /\.wav$/i.test(outputPath) ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'libmp3lame', '-b:a', '192k'];
    await runFFmpeg(['-y', ...files.flatMap(file => ['-i', file]), '-filter_complex', filters.join(';'), '-map', '[out]', ...codec, outputPath]);
    return outputPath;
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

/** One recording at a time; the others wait their turn. */
function recordHindiVoice(text, outputPath, voice = 'Asha') {
  clearTimeout(idle);
  const mine = line.catch(() => {}).then(() => record(text, outputPath, voice));
  line = mine;
  const rest = () => { if (line === mine) { idle = setTimeout(stopHindiVoice, IDLE_MS); idle.unref(); } };
  mine.then(rest, rest);
  // The voice process must not keep a finished command line run alive.
  mine.finally(() => { child?.unref(); child?.channel?.unref(); }).catch(() => {});
  return mine;
}

module.exports = { VOICES, hindiVoiceReady, recordHindiVoice, stopHindiVoice, pieces };
