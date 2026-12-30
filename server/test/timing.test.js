/** Word timing without the real model: a stand-in library answers in the real child process. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'timing-test-')); const at = (...p) => path.join(tmp, ...p);
Object.assign(process.env, { TIMING_MODEL_DIR: at('model'), TIMING_DIR: at('cache'), VOICE_ENGINE: 'silent' });
const T = await import('../src/engines/speech/timing.js');
const { english, hindi, known, mouth, SHAPES } = await import('../src/engines/speech/sounds.js');
const { captions } = await import('../src/engines/render.js');
const { wav } = await import('../src/engines/speech/audio.js');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const SIZES = { 'final.alimdl': 50106787, tree: 468787, 'lda.mat': 14575, 'meta.json': 4294, 'phones.txt': 650, 'lexicon.txt': 1104823 };
const model = () => { fs.mkdirSync(at('model'), { recursive: true }); for (const [f, n] of Object.entries(SIZES)) { fs.writeFileSync(at('model', f), f === 'lexicon.txt' ? 'hello h ə l ow\nhello h ɛ l ow\nworld w ɝ l d\n' : ''); fs.truncateSync(at('model', f), n); } };
const sound = (name, sec) => { const pcm = Buffer.alloc(Math.round(sec * 48000) * 2); for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(Math.round(9000 * Math.sin(i / 20)), i * 2); fs.writeFileSync(at(name), wav(pcm)); return at(name); };
/** One word a second. Words of BAD are squeezed, and CRASH ends the process. */
fs.writeFileSync(at('sherpa.cjs'), `const M = require('module'); const fs = require('fs'); const load = M._load;
class ForcedAligner { constructor(c) { this.list = fs.readFileSync(c.lexicon, 'utf8'); fs.appendFileSync(${JSON.stringify(at('asked.txt'))}, this.list + '--\\n'); }
  createStream() { return { acceptWaveform: ({ samples }) => { this.sec = samples.length / 16000; } }; }
  compute(_, text) { const w = text.split(' ');
    if (this.sec > 8) process.exit(7);
    const each = this.sec < 1 ? 0.03 : 1;
    return { tiers: [{ name: 'phones', intervals: w.map((x, i) => ({ start: i * each, end: (i + 1) * each, text: 'a' })) }, { name: 'words', intervals: w.map((x, i) => ({ start: i * each, end: (i + 1) * each, text: x })) }] }; } }
M._load = function (id, ...a) { return id === 'sherpa-onnx-node' ? { ForcedAligner } : load.call(this, id, ...a); };`);
process.env.NODE_OPTIONS = `--require ${at('sherpa.cjs')}`;
const asked = () => (fs.existsSync(at('asked.txt')) ? fs.readFileSync(at('asked.txt'), 'utf8').split('--\n').length - 1 : 0);

test('Hindi and English spelling becomes sounds that the mouth has a shape for', () => {
  assert.equal(hindi('hello'), null);
  for (const w of ['नमस्ते', 'दोस्तों', 'ज़िंदगी', 'क्षमा', 'ज्ञान', 'आँख', 'वृक्ष', 'पढ़ना', 'दुःख']) { const s = hindi(w); assert.ok(s.length > 1, w); for (const p of s) assert.ok(known(p), `${w}: ${p}`); }
  for (const w of ['strength', 'WhatsApp', 'NASA', 'BBC', 'queue', 'x']) for (const p of english(w)) assert.ok(known(p), `${w}: ${p}`);
  const m = mouth([{ sound: 'm', from: 0.1, to: 0.2 }, { sound: 'aj', from: 0.2, to: 0.4 }], 0.5);
  assert.deepEqual(m.map((x) => x.shape), ['rest', 'closed', 'open', 'wide', 'rest']); assert.equal(m.at(-1).to, 0.5); assert.ok(m.every((x) => SHAPES.includes(x.shape)));
});

test('times go to the words as they are written', () => {
  const t = [0, 1, 2, 3, 4].map((n) => ({ from: n, to: n + 1 }));
  const a = T.onto(['मेरे', 'पास', '25', 'आम', 'हैं।'], ['मेरे', 'पास', 'पच्चीस', 'आम', 'हैं'], t);
  assert.deepEqual(a.map((x) => [x.text, x.from, x.to]), [['मेरे', 0, 1], ['पास', 1, 2], ['25', 2, 3], ['आम', 3, 4], ['हैं।', 4, 5]]);
  const b = T.onto(['अब', '—', '5', 'km', 'चलो'], ['अब', 'पाँच', 'किलो', 'मीटर', 'चलो'], t);
  assert.deepEqual([b[1].to - b[1].from, b[2].from, b[3].to, b[4].from], [0, 1, 4, 4], 'a dash takes no time, and words that are said differently share theirs');
});

test('captions start with their first word, and wait in a real pause only a moment', () => {
  const text = 'एक दो। तीन चार।'; const words = ['एक', 'दो।', 'तीन', 'चार।'].map((w, i) => ({ text: w, from: [0.5, 1, 4, 5][i], to: [1, 1.5, 5, 6][i] }));
  const c = captions(text, 7, 8, { by: 'sound', words }); assert.deepEqual(c, [{ text: 'एक दो।', from: 0.4, to: 1.9 }, { text: 'तीन चार।', from: 4, to: 6.4 }]);
  assert.deepEqual(captions(text, 7, 8, { by: 'sound', words: words.slice(1) }), captions(text, 7, 8), 'other words: by length');
  assert.equal(T.srt(c), '1\n00:00:00,400 --> 00:00:01,900\nएक दो।\n\n2\n00:00:04,000 --> 00:00:06,400\nतीन चार।\n');
});

test('without the model words share the time; with it the answer is kept, checked, and a crash is no error', async () => {
  const file = sound('a.wav', 2); const plain = await T.timing(file, 'Hello world');
  assert.equal(plain.by, 'length'); assert.equal(plain.words[1].to, 2); assert.equal(plain.mouth, undefined); assert.equal(T.timingStatus().state, 'missing'); assert.equal(asked(), 0);
  model(); assert.equal(T.timingStatus().state, 'ready');
  const a = await T.timing(file, 'Hello world'); assert.equal(a.by, 'sound'); assert.deepEqual(a.words, [{ text: 'Hello', from: 0, to: 1 }, { text: 'world', from: 1, to: 2 }]); assert.equal(a.mouth[0].shape, 'open');
  assert.match(fs.readFileSync(at('asked.txt'), 'utf8'), /w0 h ə l ow\nw0 h ɛ l ow\nw1 w ɝ l d/, 'every pronunciation is offered');
  assert.deepEqual(await T.timing(file, 'Hello world'), a); assert.equal(asked(), 1, 'the answer was kept');
  await T.timing(file, 'Hello there'); assert.equal(asked(), 2, 'other words are worked out again');
  const { error } = console; const logged = []; console.error = (...x) => logged.push(x.join(' '));
  try {
    assert.equal((await T.timing(sound('short.wav', 0.5), 'one two three four')).by, 'length'); assert.match(logged.at(-1), /not found/);
    const [crash, next] = await Promise.all([T.timing(sound('long.wav', 9), 'Hello world'), T.timing(sound('b.wav', 2.1), 'Hello world')]);
    assert.equal(crash.by, 'length'); assert.match(logged.join('\n'), /stopped/); assert.equal(next.words.length, 2);
    assert.equal((await T.timing(sound('c.wav', 2.2), 'Hello world')).by, 'sound', 'a new process answers');
  } finally { console.error = error; }
  assert.deepEqual(fs.readdirSync(at('cache')).filter((f) => !f.endsWith('.json')), []);
  await assert.rejects(T.timing(file, 'stop now', { signal: AbortSignal.abort(new Error('stopped')) }), /stopped|abort/i);
});

test('a download that is not the expected file is refused and leaves nothing behind', async () => {
  fs.rmSync(at('model'), { recursive: true }); const { fetch: get, setTimeout: later } = globalThis; const { error } = console; console.error = () => {};
  globalThis.fetch = async () => new Response('not the model'); globalThis.setTimeout = (f, ms, ...a) => later(f, ms < 20_000 ? 1 : ms, ...a);
  try { await T.installTiming(); } finally { globalThis.fetch = get; globalThis.setTimeout = later; console.error = error; }
  assert.equal(T.timingStatus().state, 'error'); assert.equal(fs.existsSync(at('model')), false);
});
