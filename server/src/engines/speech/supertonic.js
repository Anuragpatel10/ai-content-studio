/** The studio's first voices (Supertonic 3) behind the same interface: three fixed voices on the processor, without feelings or copying. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { VOICES } from '../../core/catalog.js';
import { spoken } from '../hindi.js';
import { AUDIO, VoiceError, ensureVoices, record, stopVoices, voiceStatus } from '../voice.js';
import { SpeechError } from './errors.js';

const plain = async (work) => { try { return await work; } catch (e) { throw e instanceof VoiceError ? new SpeechError(e.message) : e; } };
export const supertonic = {
  id: 'supertonic3',
  getCapabilities: () => ({
    name: 'Supertonic 3', version: '3 (int8)', maker: 'Supertone', licence: 'OpenRAIL-M', commercial: true, source: 'https://huggingface.co/Supertone/supertonic-3',
    languages: ['Hindi', 'English'], device: 'cpu', vramGb: 0, downloadGb: 0.15, rate: 44100, maxChars: 400, voices: VOICES,
    clone: false, design: false, emotions: false, styles: false, instructions: false, strictness: false, seed: false, streaming: false,
    limits: ['Three fixed voices: Asha, Mohan and Neel.', 'It cannot show feelings or copy a voice. Speed, pitch and pauses still work.'],
  }),
  needs: () => 0,
  validateInput({ text }) { if (!text?.trim()) throw new SpeechError('There is nothing to say in this line.', { code: 'input' }); },
  prepare(text, words = []) {
    const { lang, say } = spoken(text, words);
    if (!lang) throw new SpeechError('Supertonic speaks Hindi and English only. Choose VoxCPM2 for other languages.', { code: 'input' });
    return say;
  },
  loadModel: () => plain(ensureVoices()),
  async unloadModel() { stopVoices(); },
  async generateSpeech(r, { signal, onStep } = {}) {
    this.validateInput(r); signal?.throwIfAborted();
    onStep?.({ stage: 'speaking', sec: 0 });
    const began = Date.now();
    const done = await plain(record({ text: r.text, voice: VOICES.includes(r.voice) ? r.voice : VOICES[0] }, []));
    signal?.throwIfAborted();
    await fs.copyFile(path.join(AUDIO, path.basename(done.url)), r.out);
    const tookSec = (Date.now() - began) / 1000;
    return { sec: done.sec, rate: 44100, tookSec, rtf: done.sec ? tookSec / done.sec : null, device: 'cpu' };
  },
  cloneVoice() { throw new SpeechError('Supertonic cannot copy a voice. Choose VoxCPM2.', { code: 'input' }); },
  async healthCheck() { const s = voiceStatus(); return { state: { ready: 'ready', demo: 'ready', downloading: 'installing', error: 'error' }[s.state] ?? 'missing', engine: true, model: ['ready', 'demo'].includes(s.state), error: s.error }; },
  getResourceUsage: () => ({ running: false, busy: false }),
};
