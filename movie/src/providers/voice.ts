/** Speech behind one interface. The default is the studio's own voices, which run on this computer. */
import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { AUDIO, record, stopVoices, voiceStatus } from '../../../server/src/engines/voice.js';
import { filmStatus, speakForFilm, stopFilmVoices } from '../../../server/src/features/voice-studio/film.js';
import { usual } from '../../../server/src/features/voice-studio/service.js';
import { config } from '../config.ts';
import { FatalError } from '../errors.ts';

export interface VoiceProvider { id: string; name: string; label: string; status(): Promise<{ ready: boolean; note: string }>; speak(r: { text: string; voice: string; /** The name in the script. */ speaker: string; /** Its record under Characters. */ character?: string | null; to: string; signal: AbortSignal }): Promise<void | { /** The name of the voice that spoke. */ voice: string; /** False when the narrator speaks for a character without a voice of its own. */ known: boolean; /** Pronunciations that were used. */ rules?: { word: string; say: string }[] }> }
/** What a film can choose. Null means the one from the settings file. */
export const FILM_VOICES = ['studio', 'ai-voice'] as const;
export type FilmVoice = (typeof FILM_VOICES)[number];
const studio: VoiceProvider = {
  id: 'studio', name: 'Studio voices (Supertonic 3)', label: 'AI voice made on this computer',
  async status() { const s: any = voiceStatus(); return { ready: s.state !== 'error', note: s.state === 'missing' ? `Downloads ${s.mb} MB on first use` : s.state === 'demo' ? 'Silent test voice' : s.error ?? 'Hindi and English' }; },
  async speak({ text, voice, to }) { const r = await record({ text, voice }, []); await fsp.copyFile(path.join(AUDIO, path.basename(r.url)), to); },
};
/** The AI Voice Studio: characters keep the voice saved for them, and lines have feeling. It shares the graphics card through withGpu. */
const expressive: VoiceProvider = {
  id: 'ai-voice', name: 'AI Voice Studio (VoxCPM2)', label: 'AI voice made on this computer',
  status: filmStatus,
  async speak({ text, speaker, character, to, signal }) {
    try { return await speakForFilm({ text, speaker, character, to, signal }); } catch (e: any) { if (signal.aborted || e.name !== 'SpeechError' || e.again) throw e; throw new FatalError(e.message); }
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
export const voiceProvider = (chosen?: string | null) => { const id = chosen || config.voiceProvider; const p = VOICE_PROVIDERS[id]; if (!p) throw new FatalError(`Unknown voice provider "${id}"`); return p; };
/** The voices of a new film when nobody chose: with feeling when they are installed and wanted. A provider named in the settings file wins. */
export async function usualVoice(): Promise<FilmVoice | null> {
  if (process.env.MOVIE_VOICE_PROVIDER) return null;
  return (await usual()).forNew ? 'ai-voice' : null;
}
export { stopFilmVoices, stopVoices };
