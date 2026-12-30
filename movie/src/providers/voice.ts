/** Speech behind one interface. The default is the studio's own voices, which run on this computer. */
import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { AUDIO, record, stopVoices, voiceStatus } from '../../../server/src/engines/voice.js';
import { filmStatus, speakForFilm, stopFilmVoices } from '../../../server/src/features/voice-studio/film.js';
import { config } from '../config.ts';
import { FatalError } from '../errors.ts';

export interface VoiceProvider { id: string; name: string; label: string; status(): Promise<{ ready: boolean; note: string }>; speak(r: { text: string; voice: string; /** The name in the script. */ speaker: string; to: string; signal: AbortSignal }): Promise<void> }
const studio: VoiceProvider = {
  id: 'studio', name: 'Studio voices (Supertonic 3)', label: 'AI voice made on this computer',
  async status() { const s: any = voiceStatus(); return { ready: s.state !== 'error', note: s.state === 'missing' ? `Downloads ${s.mb} MB on first use` : s.state === 'demo' ? 'Silent test voice' : s.error ?? 'Hindi and English' }; },
  async speak({ text, voice, to }) { const r = await record({ text, voice }, []); await fsp.copyFile(path.join(AUDIO, path.basename(r.url)), to); },
};
/** The AI Voice Studio: characters keep the voice saved for them, and lines have feeling. It shares the graphics card through withGpu. */
const expressive: VoiceProvider = {
  id: 'ai-voice', name: 'AI Voice Studio (VoxCPM2)', label: 'AI voice made on this computer',
  status: filmStatus,
  async speak({ text, speaker, to, signal }) {
    try { await speakForFilm({ text, speaker, to, signal }); } catch (e: any) { if (signal.aborted || e.name !== 'SpeechError' || e.again) throw e; throw new FatalError(e.message); }
  },
};
/** Any program that writes a WAV: MOVIE_VOICE_COMMAND='["piper","--model","hi.onnx","--output_file","{out}","--text","{text}"]' */
const command: VoiceProvider = {
  id: 'command', name: 'Your own voice program', label: 'Voice from MOVIE_VOICE_COMMAND',
  async status() { return process.env.MOVIE_VOICE_COMMAND ? { ready: true, note: 'MOVIE_VOICE_COMMAND' } : { ready: false, note: 'MOVIE_VOICE_COMMAND is not set' }; },
  async speak({ text, voice, to, signal }) {
    let args: string[];
    try { args = JSON.parse(process.env.MOVIE_VOICE_COMMAND ?? ''); } catch { throw new FatalError('MOVIE_VOICE_COMMAND must be a JSON list of the program and its arguments'); }
    const [bin, ...rest] = args.map((a) => a.replaceAll('{text}', text).replaceAll('{voice}', voice).replaceAll('{out}', to));
    await promisify(execFile)(bin, rest, { signal, timeout: 5 * 60_000 });
  },
};
const none: VoiceProvider = { id: 'none', name: 'No voices', label: 'No voice', async status() { return { ready: true, note: 'Subtitles only' }; }, async speak() { throw new FatalError('Voices are turned off'); } };
export const VOICE_PROVIDERS: Record<string, VoiceProvider> = { studio, 'ai-voice': expressive, command, none };
export const voiceProvider = () => { const p = VOICE_PROVIDERS[config.voiceProvider]; if (!p) throw new FatalError(`Unknown voice provider "${config.voiceProvider}"`); return p; };
export { stopFilmVoices, stopVoices };
