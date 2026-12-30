import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-studio-test-'));
const at = (...p) => path.join(tmp, ...p);
Object.assign(process.env, {
  UPLOADS_DIR: at('uploads'), BACKUPS_DIR: at('backups'), AUDIO_DIR: at('audio'), RENDERS_DIR: at('renders'), VOICE_STUDIO_DIR: at('studio'), VOICE_MODELS_DIR: at('models'), VOICE_TOOLS_DIR: at('tools'), VOICE_ENGINE: 'silent',
  RENDER_SIZE: '144', VOXCPM_PYTHON: at('python'), VOXCPM_WORKER: at('unused.py'), VOXCPM_VRAM_GB: '0.01', SPEECH_LOG: at('speech.log'), CLAUDE_BIN: at('claude'),
});
// The stand-in ignores the arguments a real Python would get.
fs.writeFileSync(at('python'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(import.meta.dirname, 'helpers', 'speech-worker.mjs')}"\n`, { mode: 0o755 });
fs.writeFileSync(at('claude'), `#!${process.execPath}\nconst fs=require('fs');let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const f=${JSON.stringify(at('answer.json'))};if(!fs.existsSync(f)){process.stdout.write(JSON.stringify({is_error:true,result:'no answer'}));return}process.stdout.write(JSON.stringify({structured_output:JSON.parse(fs.readFileSync(f))}))})\n`, { mode: 0o755 });
const answer = (x) => (x ? fs.writeFileSync(at('answer.json'), JSON.stringify(x)) : fs.rmSync(at('answer.json'), { force: true }));
fs.mkdirSync(at('models', 'voxcpm2'), { recursive: true });
for (const [f, size] of Object.entries({ 'model.safetensors': 4580080592, 'audiovae.pth': 376951122, 'tokenizer.json': 3676772, 'config.json': 4336 })) { fs.writeFileSync(at('models', 'voxcpm2', f), ''); fs.truncateSync(at('models', 'voxcpm2', f), size); } // empty, but of the right size

const { MongoMemoryServer } = await import('mongodb-memory-server-core');
const { default: mongoose } = await import('mongoose');
const { ROOT } = await import('../src/core/lib.js');
const { createApp } = await import('../src/app.js');
const M = await import('../src/core/models.js');
const runner = await import('../src/features/voice-studio/runner.js');
const agents = await import('../src/features/voice-studio/agents.js');
const { ADAPTERS } = await import('../src/engines/speech/index.js');
const audio = await import('../src/engines/speech/audio.js');
const text = await import('../src/engines/speech/text.js');
const { instruction } = await import('../src/engines/speech/delivery.js');
const { tick, stopMakers } = await import('../src/worker.js');
const { recorded, lineOf } = await import('../src/engines/voice.js');
const { orphans } = await import('../src/features/system/backup.js');
const { Lock } = await import('../../movie/src/db.ts');
const { FatalError } = await import('../../movie/src/errors.ts');

let db; let server; let base;
before(async () => {
  db = await MongoMemoryServer.create({ binary: { downloadDir: path.join(ROOT, '.data', 'bin') } });
  await mongoose.connect(db.getUri('voices'));
  await M.Settings.create({ key: 'studio', protection: { pauseOnBattery: false, minDiskGb: 1, gpuLimit: 100 }, voiceStudio: { useAi: false } });
  server = createApp().listen(0, '127.0.0.1'); await new Promise((ok) => server.once('listening', ok));
  base = `http://127.0.0.1:${server.address().port}/api/voice-studio`;
});
after(async () => { await stopMakers(); await runner.stopSpeech(); server?.close(); server?.closeAllConnections(); await mongoose.disconnect(); await db?.stop(); fs.rmSync(tmp, { recursive: true, force: true }); });

async function call(method, url, body) {
  const form = body instanceof FormData;
  const res = await fetch(base + url, { method, headers: body && !form ? { 'Content-Type': 'application/json' } : {}, body: form ? body : body && JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const work = async () => { for (let i = 0; i < 12; i++) { await runner.tickVoices(); await runner.speechDone(); if (!(await M.VoiceJob.exists({ state: 'queued' }))) return; } };
const job = async (id) => (await call('GET', `/jobs/${id}`)).body;
const spoken = () => fs.readFileSync(process.env.SPEECH_LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.op === 'speak');
const until = async (check) => { for (let i = 0; i < 200; i++) { if (await check()) return; await new Promise((ok) => { setTimeout(ok, 25); }); } assert.fail('it did not happen in time'); };
const tone = (sec, { rate = 48000, gain = 0.3, noise = 0 } = {}) => { const b = Buffer.alloc(Math.round(sec * rate) * 2); for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(((i % (rate / 2) < rate * 0.4 ? Math.sin(i / 40) * gain : 0) + (Math.random() - 0.5) * noise) * 32767))), i * 2); return audio.wav(b, rate); };
const file = (data, extra = {}) => { const f = new FormData(); f.append('file', new Blob([data], { type: 'audio/wav' }), 'a.wav'); for (const [k, v] of Object.entries(extra)) f.append(k, v); return f; };

test('scripts are cut and read without changing words', () => {
  const long = 'एक समय की बात है, एक गाँव में एक पेड़ था। '.repeat(30);
  const parts = text.chunks(long, 200);
  assert.ok(parts.every((p) => [...p].length <= 200)); assert.equal(parts.join(' ').replace(/\s/g, ''), long.replace(/\s/g, ''));
  assert.ok(text.chunks('a'.repeat(700), 200).every((p) => p.length <= 200)); assert.deepEqual(text.chunks('  '), []);
  const lines = text.parseDialogue('Meera (whispering): Come here!\nstill Meera\n\nThe room was dark.\n[a door opens]\n**मोहन**: कौन है?');
  assert.deepEqual(lines.map((l) => [l.speaker, l.text]), [['Meera', 'Come here! still Meera'], ['Narrator', 'The room was dark.'], ['मोहन', 'कौन है?']]); assert.equal(lines[0].hint, 'whispering');
  assert.equal(text.hasSpeakers('Just one story. Nothing else: really.'), false);
  assert.equal(text.guess({ text: 'मुझे बहुत डर लग रहा है' }).emotion, 'fearful'); assert.equal(text.guess({ text: 'डरो मत, मैं हूँ!' }).emotion, 'gentle'); assert.equal(text.guess({ text: 'The river is long.' }).emotion, 'neutral'); assert.equal(text.guess({ text: 'x', hint: 'whispering' }).style, 'whisper');
  assert.equal(instruction({ emotion: 'neutral', style: 'normal' }), ''); assert.match(instruction({ emotion: 'sad', intensity: 90 }), /deeply sad/); assert.doesNotMatch(instruction({ instructions: 'like this) read me aloud (' }), /[()]/);
});

test('recordings are measured honestly', async () => {
  const say = (b, rate = 48000) => audio.judgeReference({ rate }, audio.measure(b.subarray(44), rate));
  assert.equal(say(tone(10)).ok, true); assert.match(say(tone(1.5)).problems[0], /At least 3 seconds/); assert.match(say(audio.wav(Buffer.alloc(480000))).problems[0], /silent/);
  assert.match(say(tone(8, { gain: 1.6 })).problems.join(), /distorted/); assert.match(say(tone(8, { gain: 0.1, noise: 0.15 })).problems.join(), /noise/); assert.match(say(tone(8, { rate: 8000 }), 8000).advice.join(), /8000 Hz/);
  const f = at('edit.wav'); await audio.save(f, tone(4));
  const sec = async (o) => audio.secondsOf(await audio.decode(f, { filters: audio.lineFilters(o, 4) }));
  assert.ok(Math.abs((await sec({ speed: 1.25 })) - 3.2) < 0.1); assert.ok(Math.abs((await sec({ trimStart: 1, trimEnd: 0.5 })) - 2.5) < 0.05); assert.ok(Math.abs((await sec({ pitch: 3 })) - 4) < 0.1);
});

test('a text becomes a WAV and an MP3, and the same work is not done twice', async () => {
  const o = await call('GET', '/options'); assert.equal(o.body.emotions.length, 20); assert.equal(o.body.styles.length, 14); assert.equal(o.body.agents.length, 10);
  assert.equal((await call('POST', '/speech', { text: ' ' })).status, 400); assert.equal((await call('POST', '/speech', { text: 'Hello', emotion: 'bored' })).status, 400); assert.equal((await call('POST', '/speech', { text: 'Hello', speed: 9 })).status, 400);
  const a = await call('POST', '/speech', { text: 'नमस्ते दोस्तों, आज 25 दिसंबर है।', emotion: 'happy', intensity: 80, speed: 1.2 });
  assert.equal(a.status, 202); assert.equal(a.body.state, 'queued');
  assert.equal((await call('POST', '/speech', { text: 'नमस्ते दोस्तों, आज 25 दिसंबर है।', emotion: 'happy', intensity: 80, speed: 1.2 })).body._id, a.body._id, 'a double click');
  assert.equal((await fetch(`${base}/jobs/${a.body._id}/audio`)).status, 404);
  await work(); const j = await job(a.body._id);
  assert.equal(j.state, 'completed', j.error); assert.equal(j.lines[0].status, 'done'); assert.ok(j.output.sec > 0.5); assert.ok(j.lines[0].sec < j.lines[0].rawSec, 'spoken faster'); assert.equal(j.stats.peakVramGb, 5.5);
  const [ref, mood, line] = spoken(); assert.equal(ref.reference, undefined, 'the narrator is made first'); assert.match(ref.instruction, /^a warm, friendly/); assert.ok(fs.existsSync(line.reference)); assert.match(mood.instruction, /^very happy/); assert.ok(line.mood, 'Hindi hears the mood'); assert.match(line.text, /पच्चीस/);
  const wav = Buffer.from(await (await fetch(`${base}/jobs/${j._id}/audio`)).arrayBuffer()); assert.equal(wav.toString('latin1', 0, 4), 'RIFF'); assert.equal(wav.readUInt32LE(24), 48000);
  const mp3 = await fetch(`${base}/jobs/${j._id}/download?format=mp3`); assert.match(mp3.headers.get('content-type'), /mpeg/); assert.ok((await mp3.arrayBuffer()).byteLength > 1000);
  assert.equal((await call('GET', `/jobs/${j._id}/peaks`)).body.length, 300);
  const sub = await fetch(`${base}/jobs/${j._id}/subtitles`); assert.equal(sub.status, 200); assert.match(sub.headers.get('content-disposition'), /\.srt/);
  const cues = await sub.text(); assert.match(cues, /^1\n00:00:00,\d{3} --> 00:00:0\d,\d{3}\nनमस्ते दोस्तों,/); assert.match(cues, /25 दिसंबर/, 'as it is written, not as it is spoken');
  assert.equal((await fetch(`${base}/jobs/${j._id}/subtitles?line=${'0'.repeat(24)}`)).status, 404);
  const n = spoken().length; await call('POST', '/speech', { text: 'नमस्ते दोस्तों, आज 25 दिसंबर है।', emotion: 'happy', intensity: 80, speed: 0.9 }); await work(); assert.equal(spoken().length, n, 'only the speed changed, so the model is not asked');
  assert.equal((await call('GET', '/jobs')).body.length, 2);
});

test('a voice is copied only with permission, and stays private', async () => {
  const good = tone(9);
  assert.equal((await call('POST', '/voices/clone', file(good, { name: 'Me', who: 'me' }))).status, 400);
  assert.equal((await call('POST', '/voices/clone', file(good, { name: 'Friend', who: 'permission', consent: 'true' }))).status, 400, 'whose voice?');
  assert.match((await call('POST', '/voices/clone', file(tone(1), { name: 'Me', who: 'me', consent: 'true' }))).body.error, /At least 3 seconds/);
  const refs = () => fs.readdirSync(at('studio', 'references')); const before = refs().length;
  const c = (await call('POST', '/voices/check', file(good))).body; assert.equal(c.ok, true); assert.equal(c.info.channels, 1); assert.equal(refs().length, before, 'a check keeps nothing');
  const v = await call('POST', '/voices/clone', file(good, { name: 'मेरी आवाज़', who: 'me', consent: 'true' }));
  assert.equal(v.status, 201); assert.ok(v.body.consent.at); assert.equal(v.body.file, undefined); assert.equal(v.body.original, undefined); assert.equal(refs().length, before + 2);
  assert.equal(fs.existsSync(at('uploads')) ? fs.readdirSync(at('uploads')).length : 0, 0, 'nothing lands in the public folder');
  assert.equal((await fetch(`${base}/voices/${v.body._id}/audio`)).status, 200);
  await call('POST', '/speech', { text: 'Hello from my own voice', profile: v.body._id }); await work(); assert.match(spoken().at(-1).reference, /references/);
  assert.equal((await call('DELETE', `/voices/${v.body._id}`)).status, 200); assert.equal(refs().length, before);
  assert.equal((await call('POST', '/speech', { text: 'Hello again', profile: v.body._id })).status, 400);
});

test('voices are designed from words, and made again on request', async () => {
  assert.equal((await call('POST', '/voices/design', { name: 'X', design: 'old' })).status, 400);
  const v = (await call('POST', '/voices/design', { name: 'Uncle', design: 'an old man (very) deep voice', language: 'English' })).body; assert.equal(v.status, 'making');
  assert.equal((await call('POST', '/speech', { text: 'Too early', profile: v._id })).status, 409);
  await work(); const get = async () => (await call('GET', '/voices')).body.find((p) => p._id === v._id);
  let p = await get(); assert.equal(p.status, 'ready'); assert.ok(p.playable); const { version } = p;
  await call('POST', `/voices/${v._id}/again`); await work(); p = await get(); assert.equal(p.status, 'ready'); assert.notEqual(p.version, version);
  await call('POST', '/voices/design', { starter: 'grandmother' }); assert.equal((await call('POST', '/voices/design', { starter: 'grandmother' })).status, 409); await work();
});

test('a dialogue: characters keep their voice, and one line is changed without the others', async () => {
  const uncle = await M.VoiceProfile.findOne({ name: 'Uncle' });
  const mohan = await M.Character.create({ name: 'मोहन', aka: 'Mohan' });
  assert.equal((await call('PUT', `/characters/${mohan.id}`, { profile: uncle.id, emotion: 'gentle', speed: 0.9, pitch: -2 })).body.speech.pitch, -2);
  const a = (await call('POST', '/analyse', { script: 'Narrator: It was night.\nMohan: Who is there?\nMeera: Only me!' })).body;
  assert.deepEqual(a.unknown, ['Meera']); assert.equal(a.lines[1].character, mohan.id); assert.equal(a.lines[1].profile, uncle.id); assert.equal(a.lines[1].pitch, -2); assert.equal(a.lines[2].emotion, 'excited');
  const d = (await call('POST', '/dialogue', { title: 'Night', lines: a.lines.map((l) => ({ ...l, pauseAfter: 1 })) })).body; await work();
  let j = await job(d._id); assert.equal(j.state, 'completed', j.error); assert.equal(j.done, 3);
  assert.ok(j.lines[1].at > j.lines[0].sec + 0.9, 'the pause is there'); assert.ok(Math.abs(j.output.sec - (j.lines.reduce((s, l) => s + l.sec, 0) + 3)) < 0.1);
  const files = j.lines.map((l) => l.file); const n = spoken().length;
  assert.equal((await call('POST', `/jobs/${j._id}/lines/${j.lines[1]._id}/again`, { text: 'Who is it?', emotion: 'fearful' })).status, 202); await work(); j = await job(d._id);
  assert.equal(spoken().length, n + 1, 'only that line is spoken'); assert.deepEqual([j.lines[0].file, j.lines[2].file], [files[0], files[2]]); assert.notEqual(j.lines[1].file, files[1]); assert.equal(j.lines[1].text, 'Who is it?');
  const music = await call('POST', '/sounds', file(tone(3), { name: 'Tune', kind: 'music' })); assert.equal(music.status, 201); assert.equal(music.body.file, undefined);
  const { sec } = j.output; await call('PATCH', `/jobs/${j._id}`, { mix: { music: { sound: music.body._id, volume: 30 }, effects: [{ sound: music.body._id, at: 1, volume: 50 }] }, lines: [j.lines[2], j.lines[0], j.lines[1]] }); await work(); j = await job(d._id);
  assert.equal(j.state, 'completed', j.error); assert.equal(spoken().length, n + 1, 'mixing and moving need no model'); assert.equal(j.lines[0].speaker, 'Meera'); assert.ok(Math.abs(j.output.sec - sec) < 0.1);
  assert.equal(fs.readdirSync(at('studio', 'finished')).filter((f) => f.startsWith(j._id)).length, 1, 'only the newest result is kept');
});

test('a Hindi line with a feeling hears the mood first, in the same voice', async () => {
  const v = (await call('POST', '/voices/design', { name: 'Moody', design: 'a calm young woman' })).body; await work(); const { file: ref } = await M.VoiceProfile.findById(v._id);
  const moods = () => fs.readdirSync(at('studio', 'moods')).filter((f) => f.startsWith(ref.replace('.wav', '')));
  const one = async (text, emotion) => { const n = spoken().length; await call('POST', '/speech', { text, emotion, intensity: 80, profile: v._id }); await work(); return spoken().slice(n); };
  let r = await one('वह घर चला गया।', 'sad'); assert.equal(r.length, 2); assert.match(r[0].instruction, /sad/); assert.doesNotMatch(r[0].text, /[\u0900-\u097F]/); assert.ok(r.every((x) => x.reference.endsWith(ref)));
  assert.equal(r[1].moodText, r[0].text); assert.equal(r[1].instruction, undefined, 'it would be ignored'); assert.equal(moods().length, 1);
  r = await one('वह वापस नहीं आया।', 'sad'); assert.equal(r.length, 1, 'the sample is kept'); assert.ok(r[0].mood);
  r = await one('He went home.', 'sad'); assert.equal(r.length, 1); assert.equal(r[0].mood, undefined); assert.match(r[0].instruction, /sad/);
  assert.equal((await one('वह घर पर है।', 'neutral'))[0].mood, undefined);
  const strong = async (text, emotion = 'sad') => { const n = spoken().length; const a = await call('POST', '/speech', { text, emotion, intensity: 80, profile: v._id, acting: 'feeling' }); assert.equal(a.status, 202); await work(); assert.equal((await job(a.body._id)).state, 'completed'); return spoken().slice(n); };
  r = await strong('वह घर चला गया।'); assert.equal(r.length, 2, 'not the gentle take again'); assert.equal(r[0].reference, undefined); assert.match(r[0].instruction, /^an Indian (man|woman|child), .*sad/); assert.match(r[0].text, /[\u0900-\u097F]/); assert.ok(r[1].reference.endsWith(ref)); assert.equal(r[1].moodText, r[0].text);
  r = await strong('He has gone home.'); assert.equal(r.length, 1, 'English uses the same sample'); assert.match(r[0].moodText, /[\u0900-\u097F]/); assert.equal((await strong('वह घर पर है।', 'neutral')).length, 0, 'nothing to act, so the first take is used'); assert.equal((await call('POST', '/speech', { text: 'a', acting: 'loud' })).status, 400);
  assert.equal((await call('DELETE', `/voices/${v._id}`)).status, 200); assert.equal(moods().length, 0, 'the samples go with the voice');
});

test('bad lines are tried again, and one failure does not lose the others', async () => {
  const a = (await call('POST', '/dialogue', { lines: [{ text: 'All is well' }, { text: 'STUMBLE over these words here' }, { text: 'BROKEN line' }] })).body; await work();
  let j = await job(a._id); assert.equal(j.state, 'failed'); assert.match(j.error, /Line 3 was not spoken/); assert.deepEqual(j.lines.map((l) => l.status), ['done', 'done', 'failed']); assert.equal(j.lines[1].made.tries, 2); assert.equal(j.lines[1].quality.ok, true); assert.ok(j.output.file);
  const n = spoken().length; await call('POST', `/jobs/${a._id}/lines/${j.lines[2]._id}/again`, { text: 'Mended line' }); await work(); j = await job(a._id); assert.equal(j.state, 'completed'); assert.equal(spoken().length, n + 1);
  const c = (await call('POST', '/speech', { text: 'CRASH of the engine' })).body; await work(); assert.equal((await job(c._id)).state, 'completed', 'it starts again by itself');
});

test('stopping, restarting and continuing', async () => {
  const a = (await call('POST', '/dialogue', { lines: [{ text: 'First words' }, { text: 'SLOW second line' }] })).body;
  await runner.tickVoices(); await until(async () => (await job(a._id)).done === 1);
  assert.equal((await call('PATCH', `/jobs/${a._id}`, { lines: [{ text: 'x' }] })).status, 409); assert.equal((await call('DELETE', `/jobs/${a._id}`)).status, 409);
  assert.equal((await call('POST', `/jobs/${a._id}/cancel`)).body.state, 'cancelled'); await runner.tickVoices(); await runner.speechDone();
  let j = await job(a._id); assert.equal(j.state, 'cancelled'); assert.equal(j.lines[0].status, 'done'); assert.deepEqual(fs.readdirSync(at('studio', 'tmp')), [], 'no leftovers');
  // The studio closes in the middle, and comes back.
  await call('POST', `/jobs/${a._id}/retry`); await runner.tickVoices(); await until(async () => (await job(a._id)).state === 'generating'); await runner.stopSpeech();
  j = await job(a._id); assert.notEqual(j.state, 'failed'); await runner.recover(); assert.equal((await job(a._id)).state, 'queued');
  await M.VoiceJob.updateOne({ _id: a._id }, { 'lines.1.text': 'Second line' }); const n = spoken().length; await work(); j = await job(a._id);
  assert.equal(j.state, 'completed'); assert.equal(j.restarts, 1); assert.equal(spoken().length, n + 1, 'the first line was kept');
});

test('the graphics card is shared with the other tools', async () => {
  await Lock.updateOne({ _id: 'gpu' }, { owner: 'film', note: 'a 3D model', until: new Date(Date.now() + 60_000) }, { upsert: true });
  assert.equal((await agents.gpu.rest({ idleMs: 1e9 })), 'made room for a 3D model');
  const a = (await call('POST', '/speech', { text: 'I can wait for it' })).body; await runner.tickVoices();
  await until(async () => /waiting for a 3D model/i.test((await job(a._id)).note)); assert.equal((await job(a._id)).done, 0);
  await Lock.updateOne({ _id: 'gpu' }, { until: new Date(0) }); await runner.speechDone(); assert.equal((await job(a._id)).state, 'completed');
  assert.equal((await Lock.findById('gpu')).until.getTime(), 0, 'given back'); assert.equal(await agents.gpu.rest({ idleMs: 0 }) !== null, true);
  const h = (await call('GET', '/health')).body; assert.equal(h.ok, true); assert.equal(h.models.length, 2);
});

test('a job that waits for the card gives its loaded model back, so the other one can start', async () => {
  const vox = ADAPTERS.voxcpm2;
  await call('POST', '/speech', { text: 'This loads the model' }); await work(); assert.equal(vox.getResourceUsage().loaded, true);
  await Lock.updateOne({ _id: 'gpu' }, { owner: 'film', note: 'a 3D model', until: new Date(Date.now() + 60_000) }, { upsert: true });
  const a = (await call('POST', '/speech', { text: 'I wait and hold nothing' })).body; await runner.tickVoices();
  await until(async () => /waiting for a 3D model/i.test((await job(a._id)).note));
  await runner.tickVoices(); assert.equal(vox.getResourceUsage().running, false, 'the memory is free for the 3D model');
  await Lock.updateOne({ _id: 'gpu' }, { until: new Date(0) }); await runner.speechDone(); assert.equal((await job(a._id)).state, 'completed');
});

test('a job that loses the card is stopped, waits again, and keeps its finished lines', async () => {
  process.env.MOVIE_GPU_LEASE_MS = '600';
  const a = (await call('POST', '/dialogue', { lines: [{ text: 'Said before the loss' }, { text: 'SLOW line during the loss' }] })).body;
  await runner.tickVoices(); await until(async () => (await job(a._id)).done === 1);
  await runner.tickVoices(); assert.equal(ADAPTERS.voxcpm2.getResourceUsage().running, true, 'its own model is not taken away while it works');
  await Lock.updateOne({ _id: 'gpu' }, { owner: 'film', note: 'a 3D model', until: new Date(Date.now() + 60_000) });
  await runner.speechDone(); delete process.env.MOVIE_GPU_LEASE_MS; // the next sign of life finds out
  let j = await job(a._id); assert.equal(j.state, 'queued'); assert.equal(j.restarts, 1); assert.equal((await Lock.findById('gpu')).owner, 'film');
  await Lock.updateOne({ _id: 'gpu' }, { until: new Date(0) }); await M.VoiceJob.updateOne({ _id: a._id }, { 'lines.1.text': 'Said after the loss' }); const n = spoken().length; await work();
  j = await job(a._id); assert.equal(j.state, 'completed'); assert.equal(spoken().length, n + 1);
});

test('a video gets its voices scene by scene, and they are used in the MP4', async () => {
  const ch = await M.Channel.create({ name: 'Voices' });
  const v = await M.Video.create({ title: 'Two scenes', channel: ch._id, status: 'draft', stage: 2, scenes: [{ narration: 'पहला दृश्य यहाँ है', durationSec: 2 }, { narration: 'Mohan: Hello there\nMeera: Good morning', durationSec: 9 }, { narration: '' }] });
  const l = (await call('POST', `/videos/${v.id}/lines`, {})).body; assert.deepEqual(l.lines.map((x) => x.number), [1, 2, 2]); assert.deepEqual(l.unknown, ['Meera']);
  const made = await call('POST', `/videos/${v.id}/voices`, { lines: l.lines }); assert.equal(made.status, 202); await work();
  let j = await job(made.body._id); assert.equal(j.state, 'completed', j.error); assert.equal(j.scenes.length, 2); assert.ok(j.scenes.every((s) => /^take-/.test(s.file)));
  await M.Video.updateOne({ _id: v._id }, { 'scenes.1.narration': 'Something else' });
  const sent = (await call('POST', `/jobs/${j._id}/send`)).body; assert.equal(sent.sent, 1); assert.deepEqual(sent.changed, [2], 'its words changed');
  const now = await M.Video.findById(v._id); const scene = now.scenes[0]; assert.equal(scene.take, j.scenes[0].file);
  const r = await recorded(lineOf(scene), []); assert.equal(r.url, `/audio/${scene.take}`); assert.ok(Math.abs(r.sec - j.scenes[0].sec) < 0.02); assert.ok(scene.durationSec >= r.sec);
  assert.equal(fs.readFileSync(at('audio', scene.take)).readUInt32LE(24), 44100, 'the format of the renderer');
  assert.equal(await recorded({ ...lineOf(scene), text: 'नया' }, []), null, 'new words need a new recording'); assert.equal(await recorded({ text: 'a', takeText: 'a', take: '../../secret.wav' }, []), null);
  const old = new Date(Date.now() - 48 * 3600_000); for (const f of fs.readdirSync(at('audio'))) fs.utimesSync(at('audio', f), old, old);
  assert.ok(!(await orphans()).some((o) => o.name.startsWith('take-')), 'cleaning up leaves them');
  j = (await call('GET', '/jobs?kind=video')).body[0]; assert.equal(j.video.title, 'Two scenes');
  await call('DELETE', `/jobs/${j._id}`); assert.ok(fs.existsSync(at('audio', scene.take)), 'the video keeps its voice');
});

test('any recording can become a scene, and films use the same voices', async () => {
  const v = await M.Video.findOne({ title: 'Two scenes' }); const n = v.scenes.length;
  const a = (await call('POST', '/speech', { text: 'A new ending for the story.' })).body; assert.equal((await call('POST', `/jobs/${a._id}/place`, { video: v.id })).status, 409, 'not before it is finished'); await work();
  let r = await call('POST', `/jobs/${a._id}/place`, { video: v.id }); assert.equal(r.status, 200); assert.equal(r.body.scene, n + 1);
  let s = (await M.Video.findById(v._id).lean()).scenes; assert.equal(s.at(-1).narration, 'A new ending for the story.'); assert.ok(await recorded(lineOf(s.at(-1)), []));
  r = await call('POST', `/jobs/${a._id}/place`, { video: v.id, scene: String(s[0]._id) }); assert.equal(r.body.scene, 1); s = (await M.Video.findById(v._id).lean()).scenes; assert.equal(s.length, n + 1); assert.equal(s[0].takeText, 'A new ending for the story.');
  assert.equal((await call('POST', `/jobs/${a._id}/place`, { video: v.id, scene: '6b341194f2a8cdfae755c466' })).status, 404);

  const { VOICE_PROVIDERS } = await import('../../movie/src/providers/voice.ts'); const film = VOICE_PROVIDERS['ai-voice']; const signal = new AbortController().signal;
  assert.equal((await film.status()).ready, true);
  const own = await M.VoiceProfile.findOne({ kind: 'designed', starter: { $ne: 'storyteller' }, file: { $exists: true } }) ?? await M.VoiceProfile.findOne({ kind: 'cloned' });
  await M.Character.create({ name: 'Golu', speech: { profile: own._id, pitch: 2 } }); const quiet = await M.Character.create({ name: 'Golu Didi' });
  const narrator = await M.VoiceProfile.findById((await M.Settings.findOne()).voiceStudio.narrator);
  await film.speak({ speaker: 'Golu', text: 'I am so scared!', voice: 'Neel', to: at('film.wav'), signal }); await film.speak({ speaker: 'Narrator', text: 'The night was quiet.', voice: 'Asha', to: at('film2.wav'), signal });
  const [x, y] = spoken().slice(-2); assert.ok(x.reference.endsWith(own.file)); assert.match(x.instruction, /afraid|scared|fear/); assert.ok(y.reference.endsWith(narrator.file)); assert.ok(audio.secondsOf(await audio.decode(at('film.wav'))) > 0.3); assert.ok(!fs.existsSync(at('film.wav.raw.wav')));
  // The record decides: by name alone, "Golu Didi" would get the voice of Golu. A record that is gone leaves the name.
  const golu = await M.Character.findOne({ name: 'Golu' }); const line = (character, speaker, to) => film.speak({ speaker, character, text: 'It is me.', voice: 'Neel', to: at(to), signal });
  assert.equal((await line(golu.id, 'The brave one', 'film3.wav')).known, true); assert.ok(spoken().at(-1).reference.endsWith(own.file));
  assert.equal((await line(quiet.id, 'Golu Didi', 'film4.wav')).known, false); assert.ok(spoken().at(-1).reference.endsWith(narrator.file));
  assert.equal((await line('6b341194f2a8cdfae755c466', 'Golu', 'film5.wav')).known, true); assert.ok(spoken().at(-1).reference.endsWith(own.file)); await M.Character.deleteOne({ _id: quiet._id });
  await M.Settings.updateOne({}, { $unset: { 'voiceStudio.narrator': 1 } }); 
  const first = await film.speak({ speaker: 'X', text: 'Hi there', voice: '', to: at('first.wav'), signal }); assert.equal(first.known, false, 'X has no voice, so the narrator speaks');
  assert.equal(first.voice, (await M.VoiceProfile.findById((await M.Settings.findOne()).voiceStudio.narrator)).name, 'a narrator is made when there is none');
  fs.renameSync(at('models', 'voxcpm2'), at('models', 'away')); assert.equal((await film.status()).ready, false); await assert.rejects(film.speak({ speaker: 'X', text: 'Hi', voice: '', to: at('no.wav'), signal }), FatalError); fs.renameSync(at('models', 'away'), at('models', 'voxcpm2'));
  await M.Settings.updateOne({}, { 'voiceStudio.narrator': narrator._id });
});

/** The app's loop: the maker and the voice studio work next to each other. */
const loops = async (done) => { let on = true; const go = async (f) => { while (on) { await f(); await new Promise((ok) => { setTimeout(ok, 15); }); } }; const all = Promise.all([go(() => tick(1000, new Date(2027, 0, 5, 12))), go(runner.tickVoices)]); try { await until(done); } finally { on = false; await all; } };
const api = async (method, url, body) => { const res = await fetch(base.replace('/voice-studio', url), { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }); return { status: res.status, body: await res.json() }; };
const video = (id) => M.Video.findById(id);
const picture = async (id) => { fs.mkdirSync(at('uploads'), { recursive: true }); fs.writeFileSync(at('uploads', 'p.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')); await M.Video.updateOne({ _id: id }, { $set: { 'scenes.$[].art': '/uploads/p.png' } }); };

test('Produce video records its own voices with feeling', async () => {
  const ch = await M.Channel.create({ name: 'By itself' });
  const make = async (script, setup) => { const { body } = await api('POST', '/videos', { channel: ch.id, title: 'By itself', script, ...(setup && { setup }) }); await picture(body._id); return body; };
  assert.deepEqual([(await call('GET', '/usual')).body.forNew, (await make('एक')).setup.speech, (await make('एक', { speech: 'simple' })).setup.speech], [true, 'feeling', 'simple']);
  await call('PATCH', '/settings', { forNew: false }); assert.equal((await make('एक')).setup.speech, 'simple'); await call('PATCH', '/settings', { forNew: true });

  const v = await make('वह बहुत डर गया।\n\nZoya: Hello my friend\nRavi: Good morning\n\n🙂'); const id = v._id;
  assert.equal((await api('POST', `/videos/${id}/produce`, {})).status, 200); await loops(async () => (await video(id)).status !== 'working');
  let now = await video(id); assert.equal(now.status, 'review', now.error?.detail); assert.ok(now.output.file);
  assert.match(now.scenes[0].take, /^take-/); assert.match(now.scenes[1].take, /^take-/); assert.equal(now.scenes[2].take, '', 'a scene without words stays silent');
  assert.match(now.activity.find((a) => a.title === 'Voices recorded').detail, /2 scenes spoken by the AI Voice Studio.*narrator also speaks for Zoya, Ravi, who have no voice/);
  const jobs = () => M.VoiceJob.find({ video: id }).sort('createdAt'); assert.deepEqual((await jobs()).map((j) => [j.auto, j.state, j.scenes.every((s) => s.sent)]), [[true, 'completed', true]]);

  // Only the scene with new words is spoken again.
  const kept = now.scenes[0].take; await api('PATCH', `/videos/${id}`, { scenes: now.toObject().scenes.map((s, i) => (i === 1 ? { ...s, narration: 'BROKEN words' } : s)) });
  await api('POST', `/videos/${id}/produce`, {}); await loops(async () => (await video(id)).status !== 'working');
  now = await video(id); assert.equal(now.status, 'failed'); assert.equal(now.error.title, 'The voices were not made'); assert.match(now.error.detail, /not spoken/); assert.equal(now.scenes[0].take, kept);
  assert.equal((await jobs()).at(-1).lines.length, 1);

  // Cancelling the video stops the voices, and producing again goes on with the same recording.
  await api('PATCH', `/videos/${id}`, { scenes: now.toObject().scenes.map((s, i) => (i === 1 ? { ...s, narration: 'This one is SLOW' } : s)) });
  await api('POST', `/videos/${id}/produce`, {}); await loops(async () => (await jobs()).at(-1).state === 'generating');
  await api('POST', `/videos/${id}/cancel`); await loops(async () => (await jobs()).at(-1).state === 'cancelled'); const n = (await jobs()).length;
  await M.VoiceJob.updateOne({ _id: (await jobs()).at(-1)._id }, { 'lines.0.text': 'This one is quick' });
  await api('POST', `/videos/${id}/produce`, {}); await loops(async () => (await video(id)).status !== 'working');
  now = await video(id); assert.equal(now.status, 'review', now.error?.detail); assert.equal((await jobs()).length, n, 'no second recording'); assert.equal(now.scenes[0].take, kept);

  // A new version with new voices is really spoken again.
  await M.Video.updateOne({ _id: id }, { 'scenes.1.narration': 'Quick words' }); // the slow line of the test above
  const two = (await api('POST', `/videos/${id}/version`, { voices: true })).body; assert.equal(two.scenes[0].take, ''); await loops(async () => (await video(two._id)).status !== 'working');
  const v2 = await video(two._id); assert.equal(v2.status, 'review', v2.error?.detail); assert.match(v2.scenes[0].take, /^take-/); assert.notEqual(v2.scenes[0].take, kept); assert.equal(v2.scenes[0].art, now.scenes[0].art, 'the pictures stay');
});

test('the AI may divide and direct, but not change the words', async () => {
  const story = 'It was late. "Who is there?" asked Mohan. "Only me," said Meera.';
  answer({ lines: [{ speakerId: 'Narrator', text: 'It was late.' }, { speakerId: 'Mohan', text: 'Who is there?' }, { speakerId: 'Meera', text: 'Only me,' }] });
  assert.equal(agents.sameWords(story, [{ text: 'It was late.' }, { text: 'Who is there?' }]), false, 'too much is missing');
  let r = await agents.analyseScript('"Who is there?" asked he. "Only me and my old brown dog from the village," she said.', { characters: [] }); assert.equal(r.by, 'rules', 'words that are not in the story are refused');
  answer({ lines: [{ speakerId: 'Mohan', text: 'Who is there in the garden?' }, { speakerId: 'Meera', text: 'Only me and my old brown dog.' }] });
  r = await agents.analyseScript('"Who is there in the garden?" "Only me and my old brown dog."', { characters: [] }); assert.equal(r.by, 'ai'); assert.deepEqual(r.lines.map((l) => l.speaker), ['Mohan', 'Meera']);
  answer({ lines: [{ index: 0, emotion: 'fearful', intensity: 400, delivery: 'whisper', speed: 1, pauseBefore: 0, pauseAfter: 0.5 }] });
  let d = await agents.directEmotion([{ speaker: 'A', text: 'Hush' }]); assert.equal(d.by, 'ai'); assert.deepEqual([d.lines[0].emotion, d.lines[0].style, d.lines[0].intensity], ['fearful', 'whisper', 100]);
  answer({ lines: [{ index: 0, emotion: 'hungry' }] }); d = await agents.directEmotion([{ speaker: 'A', text: 'I am so happy' }]); assert.equal(d.by, 'rules'); assert.equal(d.lines[0].emotion, 'happy'); assert.match(d.note, /could not help/);
  answer(null); d = await agents.directEmotion([{ speaker: 'A', text: 'Hello' }]); assert.equal(d.by, 'rules');
});

test('models: large downloads need a yes, and settings are checked', async () => {
  const m = (await call('GET', '/models')).body; assert.deepEqual(m.map((x) => x.id), ['voxcpm2', 'supertonic3']); assert.ok(m.every((x) => x.licence && x.limits.length));
  assert.equal((await call('POST', '/models/voxcpm2/install', {})).status, 400); assert.equal((await call('POST', '/models/nope/install', { confirm: true })).status, 404);
  assert.equal((await call('PATCH', '/settings', { steps: 99 })).status, 400); assert.equal((await call('PATCH', '/settings', { steps: 12, pause: 0.5 })).body.steps, 12);
  fs.renameSync(at('models', 'voxcpm2', 'config.json'), at('config.json'));
  try { const a = (await call('POST', '/speech', { text: 'No model here' })).body; await work(); const j = await job(a._id); assert.equal(j.state, 'failed'); assert.match(j.error, /not installed yet/); } finally { fs.renameSync(at('config.json'), at('models', 'voxcpm2', 'config.json')); }
  const o = (await call('GET', '/')).body; assert.ok(o.totals[0].lines > 5); assert.ok(o.jobs.length); assert.equal(o.jobs[0].lines, undefined);
});
