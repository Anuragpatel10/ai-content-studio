'use strict';

/**
 * Voices with feeling on this computer: VoxCPM2 (OpenBMB, Apache-2.0) on the graphics card. No text and no recording leaves the machine.
 * A voice is a short recording. It is designed from a description, or copied from a person who allowed it.
 */
const { spawn } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { runFFmpeg } = require('./ffmpeg');
const { useGraphicsCard } = require('./graphics-card');
const { spoken } = require('./hindi-text');

const RATE = 48000;
const LINE_MS = 4 * 60_000;
const FILES = ['model.safetensors', 'audiovae.pth', 'tokenizer.json', 'config.json'];
const root = path.join(__dirname, '..', '.tools');
const modelDir = () => process.env.FEELING_VOICE_DIR || path.join(root, 'voices', 'voxcpm2');
const python = () => process.env.FEELING_VOICE_PYTHON || path.join(root, 'voice', 'env', 'bin', 'python');
const feelingVoiceReady = () => fs.existsSync(python()) && FILES.every(file => fs.existsSync(path.join(modelDir(), file)));

/** How a line is said: the instruction for the model, and words that fit the feeling for the sample it listens to. */
const FEELINGS = {
  neutral: ['', 'आज हम सब मिलकर यह काम पूरा करेंगे, ध्यान से सुनो।'],
  happy: ['happy, cheerful tone with a smile', 'अरे वाह, आज तो मज़ा आ गया! मैं बहुत खुश हूँ!'],
  excited: ['extremely excited, thrilled, very energetic', 'जल्दी आओ, देखो तो सही! यह तो कमाल हो गया!'],
  playful: ['playful, teasing, bouncy', 'पकड़ो मुझे, पकड़ो! तुम मुझे नहीं पकड़ सकते!'],
  surprised: ['surprised, astonished', 'अरे! यह क्या हो गया? मुझे यकीन नहीं हो रहा!'],
  sad: ['sad, sorrowful, slow', 'वह हमेशा के लिए चला गया, और अब कोई नहीं है।'],
  tired: ['tired, weak, slow, out of breath', 'बहुत थक गया हूँ, अब और नहीं चला जाता।'],
  angry: ['angry, harsh tone', 'बस, बहुत हो गया! चले जाओ यहाँ से, अभी!'],
  scared: ['scared, trembling voice', 'वहाँ कोई है! मुझे बहुत डर लग रहा है, मुझे बचाओ!'],
  curious: ['curious, wondering tone', 'यह क्या है? यह यहाँ कैसे आया होगा?'],
  gentle: ['gentle, kind, soft voice', 'डरो मत, मैं तुम्हारे साथ हूँ। सब ठीक हो जाएगा।'],
  proud: ['confident, proud, strong', 'देखा, मैंने कहा था न, मैं यह कर सकता हूँ!']
};
const SAMPLE = 'नमस्ते दोस्तों! मैं यहीं जंगल में रहता हूँ। चलो, आज मिलकर एक नई कहानी सुनते हैं, बहुत मज़ा आएगा।';

let child = null;
let current = null;
let count = 0;

async function stopFeelingVoice() {
  const old = child;
  child = null;
  if (!old || old.exitCode !== null || old.signalCode) return;
  await new Promise(resolve => { // the memory of the card is only given back when the process has ended
    const force = setTimeout(() => old.kill('SIGKILL'), 4000);
    old.once('exit', () => { clearTimeout(force); resolve(); });
    old.kill();
  });
}
process.once('exit', () => child?.kill());

function start() {
  const started = spawn(python(), ['-u', path.join(__dirname, 'feeling-voice-worker.py')], {
    env: { ...process.env, VOXCPM_DIR: modelDir(), PYTHONNOUSERSITE: '1' }, stdio: ['pipe', 'pipe', 'pipe']
  });
  let last = '';
  const lost = () => {
    if (child === started) child = null;
    current?.fail(new Error(`The voice with feeling stopped: ${last.trim().split('\n').at(-1) || 'no reason given'}`));
  };
  started.stdin.on('error', () => {});
  started.stderr.setEncoding('utf8').on('data', data => { last = (last + data).slice(-2000); });
  started.on('error', error => { last = error.message; lost(); });
  started.on('exit', lost);
  readline.createInterface({ input: started.stdout }).on('line', text => {
    let message;
    try { message = JSON.parse(text); } catch { return; }
    if (!current || message.id !== current.id || message.event) return;
    if (message.ok) current.done(message);
    else current.fail(new Error(message.code === 'memory' ? 'There was not enough memory on the graphics card for the voice. Close other programs that use it.' : `This line could not be spoken: ${message.error}`));
  });
  child = started;
}

function request(job) {
  return new Promise((resolve, reject) => {
    const id = ++count;
    const end = work => value => { clearTimeout(timer); current = null; work(value); };
    const timer = setTimeout(() => { const mine = current; stopFeelingVoice(); mine?.fail(new Error('The voice with feeling took too long.')); }, LINE_MS);
    current = { id, done: end(resolve), fail: end(reject) };
    if (!child) start();
    child.stdin.write(`${JSON.stringify({ ...job, id })}\n`);
  });
}

/** The middle pitch of a voice in Hz, or null. */
function pitchOf(pcm) {
  const step = 6;
  const hz = RATE / step;
  const sound = Float32Array.from({ length: Math.floor(pcm.length / 2 / step) }, (_, i) => {
    let sum = 0;
    for (let k = 0; k < step; k++) sum += pcm.readInt16LE((i * step + k) * 2);
    return sum / step / 32768;
  });
  const size = hz * 0.05;
  const found = [];
  for (let at = 0; at + size * 3 < sound.length && found.length < 400; at += size) {
    let power = 0;
    for (let i = 0; i < size; i++) power += sound[at + i] ** 2;
    if (power / size < 1e-4) continue;
    const scores = [];
    for (let lag = Math.floor(hz / 700); lag <= hz / 70; lag++) {
      let sum = 0;
      let other = 0;
      for (let i = 0; i < size; i++) { sum += sound[at + i] * sound[at + i + lag]; other += sound[at + i + lag] ** 2; }
      scores.push({ lag, score: sum / Math.sqrt(power * other || 1) });
    }
    const top = Math.max(...scores.map(item => item.score));
    if (top < 0.6) continue;
    let best = scores.findIndex(item => item.score > top * 0.92); // the first strong peak: its multiples match too
    while (scores[best + 1]?.score > scores[best].score) best++;
    found.push(hz / scores[best].lag);
  }
  return found.length < 5 ? null : found.sort((a, b) => a - b)[found.length >> 1];
}

/** Length, silence and distortion of a recording, in steps of 20 ms. */
async function measure(file) {
  const raw = path.join(os.tmpdir(), `voice-${randomUUID()}.raw`);
  let pcm;
  try {
    await runFFmpeg(['-y', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 's16le', raw]);
    pcm = await fsp.readFile(raw);
  } finally { await fsp.rm(raw, { force: true }); }
  const step = RATE / 50;
  const total = Math.floor(pcm.length / 2);
  const levels = [];
  let full = 0;
  for (let i = 0; i < total; i += step) {
    const end = Math.min(total, i + step);
    let sum = 0;
    for (let j = i; j < end; j++) { const value = pcm.readInt16LE(j * 2); sum += value * value; if (Math.abs(value) >= 32700) full++; }
    levels.push(10 * Math.log10(sum / (end - i) / 32768 ** 2 + 1e-12));
  }
  const loud = levels.toSorted((a, b) => a - b)[Math.floor(levels.length * 0.9)] ?? -120;
  const speaking = levels.map(level => level > Math.max(-55, loud - 30));
  const first = speaking.indexOf(true);
  const last = speaking.lastIndexOf(true);
  let gap = 0;
  let longest = 0;
  for (let i = Math.max(0, first); i <= last; i++) { gap = speaking[i] ? 0 : gap + 1; longest = Math.max(longest, gap); }
  const power = levels.filter((_, i) => speaking[i]).reduce((sum, level) => sum + 10 ** (level / 10), 0) / Math.max(1, speaking.filter(Boolean).length);
  const quiet = levels.toSorted((a, b) => a - b)[Math.floor(levels.length * 0.05)] ?? -120;
  return { level: 10 * Math.log10(power + 1e-12), noise: loud - quiet, pitch: pitchOf(pcm), seconds: total / RATE, spokenSeconds: speaking.filter(Boolean).length / 50, loud, gap: longest / 50, distorted: full / Math.max(1, total) };
}

const expected = text => Math.max(0.35, ((text.match(/[\p{L}\p{N}]/gu) || []).length + (text.match(/\p{M}/gu) || []).length * 0.35) / 13);
/** The longest that a text can take. Beyond it the model missed the end and goes on with sounds that are no words. */
const longest = text => expected(text) * 2.2 + 1.2;

/** What is wrong with a recording of this text. The speed gives most mistakes away: words left out, repeated or never ending. */
function faultsOf(sound, text) {
  const faults = [];
  if (sound.loud < -48 || !sound.spokenSeconds) faults.push('silent');
  else {
    if (sound.seconds > longest(text) + 0.8) faults.push('too long for its words');
    if (sound.spokenSeconds < expected(text) * 0.4) faults.push('too short for its words');
    if (sound.gap > 2.5) faults.push('a long gap');
    if (sound.distorted > 0.005) faults.push('distorted');
  }
  return faults;
}

const words = text => { const { lang, say } = spoken(text); return lang ? say : String(text).replace(/\s+/g, ' ').trim(); };

/** Cuts the silence at both ends and gives every line the same loudness. */
async function level(from, to, filters = [], limit = 0) {
  const trim = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05';
  const { level: now } = await measure(from);
  await runFFmpeg(['-y', '-i', from, '-af', [...filters, trim, 'areverse', trim, 'areverse', `volume=${Math.min(30, -20 - now).toFixed(1)}dB`, 'alimiter=limit=0.8:level=0'].join(','),
    ...(limit ? ['-t', String(limit)] : []), '-ar', String(RATE), '-ac', '1', '-c:a', 'pcm_s16le', to]);
  return to;
}

/** Says it up to three times until it sounds right, and keeps the best. */
async function takes(job, out, judge = () => null) {
  let best = null;
  const text = words(job.text);
  const files = [];
  try {
    for (let turn = 0; turn < 3 && best?.faults.length !== 0; turn++) {
      const file = `${out}.${turn}.wav`;
      files.push(file);
      await request({ op: 'speak', ...job, text, out: file, seed: (job.seed || 0) + turn * 1000, maxSec: longest(text) * 1.25 + 0.5, steps: 10, cfg: 2 });
      const sound = await measure(file);
      const other = judge(sound);
      const faults = [...faultsOf(sound, text), ...(other ? [other] : [])];
      if (!best || faults.length < best.faults.length) best = { file, faults, tries: turn + 1 };
    }
    if (best.faults.includes('silent')) throw new Error('The voice gave no sound for this line.');
    await level(best.file, out);
    return { file: out, faults: best.faults, tries: best.tries };
  } finally { await Promise.all(files.map(file => fsp.rm(file, { force: true }))); }
}

const onCard = work => {
  if (!feelingVoiceReady()) return Promise.reject(new Error('The voices with feeling (VoxCPM2) are not on this computer.'));
  return useGraphicsCard('voices', stopFeelingVoice, work);
};

/** Makes a new voice from a description, such as "a tiny, cheerful child". The recording is the voice. */
const designVoice = (description, out, seed = 1) => onCard(() => takes({ text: SAMPLE, instruction: description.replace(/[()[\]]/g, ' '), seed }, out));

/**
 * The recording that carries a feeling. For a designed voice it is designed again with the feeling, which is strong but can become somebody else,
 * so its pitch must stay near the voice. A copied voice says it itself: the feeling is weaker, but nobody else is heard.
 * Made once for each voice and feeling, then kept beside it.
 */
async function feelingSample(voice, feeling) {
  const [how, text] = FEELINGS[feeling];
  const mark = createHash('sha256').update(JSON.stringify([voice.description, how, text])).digest('hex').slice(0, 12);
  const file = voice.file.replace(/\.wav$/, `-${feeling}-${mark}.wav`);
  if (fs.existsSync(file)) return { mood: file, moodText: text };
  const job = voice.description ? { text, instruction: `${voice.description}, ${how}`.replace(/[()[\]]/g, ' '), seed: 1 } : { text, reference: voice.file, seed: 1 };
  const { pitch } = await measure(voice.file);
  const made = await takes(job, file, sound => (pitch && sound.pitch && Math.abs(Math.log2(sound.pitch / pitch)) > 0.5 ? OTHER : null));
  if (!made.faults.includes(OTHER)) return { mood: file, moodText: text };
  await fsp.rm(file, { force: true });
  return feelingSample({ ...voice, description: '' }, feeling);
}
const OTHER = 'sounds like somebody else';

/** `voice`: { file, description }. `turn`: another number gives another recording of the same line. */
const speakWithFeeling = (text, voice, feeling, out, turn = 0) => onCard(async () => {
  const sample = FEELINGS[feeling]?.[0] ? await feelingSample(voice, feeling) : {};
  return takes({ text, reference: voice.file, seed: 1 + turn * 10, ...sample }, out);
});

/** What makes a recording useless for copying a voice from it. */
function recordingProblem(sound) {
  if (sound.loud < -50 || !sound.spokenSeconds) return 'The recording is silent or far too quiet. Record it again, closer to the microphone.';
  if (sound.spokenSeconds < 3) return `Only ${sound.spokenSeconds.toFixed(1)} seconds of speech were found. At least 3 are needed, and 8 to 20 work best.`;
  if (sound.distorted > 0.01) return 'The recording is distorted, because it was too loud. Record it again with the microphone further away.';
  if (sound.noise < 12) return 'There is too much background noise. Record in a quiet room without music.';
  return null;
}

/** Prepares the recording of a person for copying: one channel, no silence at the ends, at most 30 seconds. */
async function copyVoice(recording, out) {
  let sound;
  try { sound = await measure(recording); } catch { throw new Error('This file is not a sound that can be read.'); }
  const problem = recordingProblem(sound);
  if (problem) throw new Error(problem);
  await level(recording, out, ['highpass=f=60'], 30);
  return { file: out };
}

module.exports = { FEELINGS, feelingVoiceReady, designVoice, copyVoice, recordingProblem, speakWithFeeling, stopFeelingVoice, measure, faultsOf, level, wordsToSay: words };
