/**
 * Every engine the studio can use, in one list. A category without an engine has no entry; nothing is listed that does not exist in the code.
 * Missing today: image-edit (ComfyUI only uses a picture as a guide for new views) and video-to-3d.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import { animeBlender, blenderBin, config } from '../config.ts';
import { messageOf } from '../errors.ts';
import { FFMPEG } from '../ffmpeg.ts';
import { choose, measured, NAMED, QUALITY } from './choose.ts';
import type { Candidate, Choice, Choosable, Measured } from './choose.ts';
import { imageCandidate, IMAGE_PROVIDERS } from './image.ts';
import { llmReady } from './llm.ts';
import { modelCandidate, MODEL_PROVIDERS } from './model3d.ts';
import { comfyVideo, isPaid, VIDEO_PROVIDERS } from './video.ts';
import { VOICE_PROVIDERS } from './voice.ts';

export const CATEGORIES = ['llm', 'image', 'image-edit', 'video', 'image-to-3d', 'video-to-3d', 'voice', 'music', 'sound-effects', 'render'] as const;
export type Category = (typeof CATEGORIES)[number];
/** run: has worked for real on this computer. fake-server: only tested against a copy of its protocol. never: not tested at all. */
export type Verified = 'run' | 'fake-server' | 'never';
export interface ProviderInfo { category: Category; id: string; name: string; capabilities: string[]; ready: boolean; note: string; needs: string; cost: string; paid: boolean; local: boolean; verified: Verified; /** the one a new film uses now */ active: boolean; /** Why this one, for the one in use where there is a choice. */ why?: string; /** Its last jobs in films, at most 20. */ measured?: Measured }
/** What `auto` tries, best first. A paid one is never in here. */
const AUTO: Partial<Record<Category, string[]>> = Object.fromEntries(Object.entries(QUALITY).map(([c, q]) => [c, Object.keys(q)]));
/** Marks the provider that a film would use now. One that is chosen by name stays the choice when it is not ready. */
export function markActive(list: Omit<ProviderInfo, 'active'>[], want: Partial<Record<Category, string>>, chosen: Partial<Record<Category, Choice | null>> = {}): ProviderInfo[] {
  const pick = (c: Category) => { const w = want[c]; return w && w !== 'auto' ? w : chosen[c]?.id ?? AUTO[c]?.find((id) => list.some((p) => p.category === c && p.id === id && p.ready)); };
  return list.map((p) => ({ ...p, active: AUTO[p.category] || want[p.category] ? pick(p.category) === p.id : true }));
}

type Row = Omit<ProviderInfo, 'active'>;
type Facts = Omit<Row, 'ready' | 'note'>;
type Status = { ready: boolean; note: string };
async function row(f: Facts, status: () => Promise<Status> | Status): Promise<Row> {
  let s: Status;
  try { s = await status(); } catch (e) { s = { ready: false, note: messageOf(e) }; }
  const { category, id, name, capabilities, ...rest } = f;
  return { category, id, name, capabilities, ready: s.ready, note: s.note, ...rest };
}
const OWN = 'Free, on your own computer';
const free = { cost: OWN, paid: false, local: true };
const codeMade = () => ({ ready: true, note: 'Made by code in this studio, not by AI' });

/** Change `verified` to "run" only after the adapter has made something real on this computer. */
const IMAGE: Record<string, Pick<Facts, 'capabilities' | 'needs' | 'cost' | 'paid' | 'local' | 'verified'>> = {
  comfyui: { capabilities: ['text to image', 'guide picture', 'variations', 'negative prompt'], needs: 'ComfyUI with a checkpoint, or with FLUX.2 klein', ...free, verified: 'run' },
  claude: { capabilities: ['vector drawing', 'several matching views'], needs: 'Claude Code or Codex, signed in', cost: 'Counts towards your Claude or ChatGPT usage limits', paid: false, local: false, verified: 'run' },
  card: { capabilities: ['colour placeholder, not a picture'], needs: '', ...free, verified: 'run' },
};
const MODEL: typeof IMAGE = {
  trellis2: { capabilities: ['one picture to a 3D model with colours'], needs: 'ComfyUI with the four files of TRELLIS.2', ...free, verified: 'run' },
  hunyuan3d: { capabilities: ['one picture to a 3D model'], needs: 'A running Hunyuan3D api_server.py', ...free, verified: 'fake-server' },
  trellis: { capabilities: ['one or more pictures to a 3D model'], needs: 'A running trellis-stable-projectorz server', ...free, verified: 'fake-server' },
  procedural: { capabilities: ['figure built from a design, not from a picture'], needs: 'Blender', ...free, verified: 'run' },
};
const VIDEO_COST: Record<string, string> = { comfyui: OWN, runway: '12 credits a second (read 2026-12-29)', gemini: 'About $0.07 a second at 720p (read 2026-12-29)' };
const VOICE: Record<string, Pick<Facts, 'capabilities' | 'needs' | 'verified'>> = {
  studio: { capabilities: ['Hindi', 'English'], needs: '', verified: 'run' },
  'ai-voice': { capabilities: ['Hindi', 'English', 'feelings', 'a voice of its own for each character', 'copied voices'], needs: 'VoxCPM2 and a narrator voice, both from the AI Voice Studio', verified: 'run' },
  command: { capabilities: ['any program that writes a WAV file'], needs: 'MOVIE_VOICE_COMMAND', verified: 'never' },
};
const UNKNOWN = { capabilities: [], needs: '', cost: 'Not known', paid: false, local: false, verified: 'never' as const };

const blenderFive = (): Status => { const bin = animeBlender(); return bin ? { ready: true, note: bin } : { ready: false, note: 'Needs Blender 5.1 or newer. Unpack it as .tools/blender-5.2, or set ANIME_BLENDER_BIN' }; };
const blender = (): Status => { const bin = blenderBin(); return bin ? { ready: true, note: bin } : { ready: false, note: 'Not found. Set BLENDER_BIN' }; };
/** Looks for the browser file only; starting it takes seconds. */
function browser(): Status {
  if (process.env.MOVIE_CHROME) return fs.existsSync(process.env.MOVIE_CHROME) ? { ready: true, note: process.env.MOVIE_CHROME } : { ready: false, note: 'MOVIE_CHROME is not a file' };
  const full = chromium.executablePath();
  const dir = full.replace(/([\\/])chromium-(\d+)[\\/].*$/, '$1chromium_headless_shell-$2');
  const found = [dir, full].find((f) => fs.existsSync(f));
  return found ? { ready: true, note: found } : { ready: false, note: 'Not found. Run "npx playwright-core install chromium-headless-shell" or set MOVIE_CHROME' };
}
async function ffmpegStatus(): Promise<Status> {
  try { const { stdout } = await promisify(execFile)(FFMPEG, ['-version'], { timeout: 5000 }); return { ready: true, note: stdout.split('\n')[0].split(' Copyright')[0] }; } catch { return { ready: false, note: 'ffmpeg does not start. Set FFMPEG_BIN' }; }
}

export async function providerList(): Promise<ProviderInfo[]> {
  const writing = llmReady('writing'); const drawing = llmReady('pictures'); // asked once: two questions at the same time can make one of them time out
  const named = (category: Category, facts: typeof IMAGE, all: Record<string, { id: string; name: string; status(): Promise<Status> }>) => Object.values(all).map((p) => row({ category, id: p.id, name: p.name, ...(facts[p.id] ?? UNKNOWN) }, () => (p.id === 'claude' ? drawing : p.status())));
  const list = await Promise.all([
    row({ category: 'llm', id: 'claude', name: 'Writing AI', capabilities: ['planning', 'writing', 'answers in a fixed format'], needs: 'Claude Code or Codex, signed in', cost: 'Counts towards your Claude or ChatGPT usage limits', paid: false, local: false, verified: 'run' }, () => writing),
    ...named('image', IMAGE, IMAGE_PROVIDERS),
    ...Object.values(VIDEO_PROVIDERS).map((p) => row({
      category: 'video', id: p.id, name: p.name, needs: p.needs, cost: VIDEO_COST[p.id] ?? 'Not known', paid: isPaid(p), local: p.local && !config.comfyRemote, verified: 'fake-server',
      capabilities: [...(p.capabilities.textToVideo ? ['text to video'] : []), ...(p.capabilities.imageToVideo ? ['picture to video'] : []), `${p.capabilities.seconds.join(' to ')} seconds`],
    }, () => p.status())),
    ...named('image-to-3d', MODEL, MODEL_PROVIDERS),
    ...Object.values(VOICE_PROVIDERS).filter((p) => p.id !== 'none').map((p) => row({ category: 'voice', id: p.id, name: p.name, ...(VOICE[p.id] ?? UNKNOWN), ...free }, () => p.status())),
    row({ category: 'music', id: 'synth', name: 'Built-in synthesiser', capabilities: ['calm or wondering background music'], needs: '', ...free, verified: 'run' }, codeMade),
    row({ category: 'sound-effects', id: 'synth', name: 'Built-in synthesiser', capabilities: ['effects', 'ambience'], needs: '', ...free, verified: 'run' }, codeMade),
    row({ category: 'render', id: 'chromium', name: 'Three.js in Chromium', capabilities: ['film frames'], needs: 'The Playwright headless browser', ...free, verified: 'run' }, browser),
    row({ category: 'render', id: 'blender', name: 'Blender', capabilities: ['building, cleaning, rigging and animating 3D models'], needs: 'Blender', ...free, verified: 'run' }, blender),
    row({ category: 'render', id: 'blender-anime', name: 'Blender 5 for anime films', capabilities: ['drawing 3D anime films'], needs: 'Blender 5.1', ...free, verified: 'run' }, blenderFive),
    row({ category: 'render', id: 'ffmpeg', name: 'ffmpeg', capabilities: ['MP4 export', 'checking media files'], needs: '', ...free, verified: 'run' }, ffmpegStatus),
  ]);
  const want: Partial<Record<Category, string>> = { image: config.imageProvider, video: config.videoProvider, 'image-to-3d': config.modelProvider, voice: config.voiceProvider };
  const ready = (c: Category, id: string) => !!list.find((p) => p.category === c && p.id === id)?.ready;
  const from: Record<Choosable, Candidate[]> = {
    image: Object.values(IMAGE_PROVIDERS).map((p) => imageCandidate(p, ready('image', p.id))), 'image-to-3d': Object.values(MODEL_PROVIDERS).map((p) => modelCandidate(p, ready('image-to-3d', p.id))),
    video: [{ id: comfyVideo.id, name: comfyVideo.name, ready: ready('video', comfyVideo.id), gpuGb: comfyVideo.usesGpu() ? config.comfyVideoVramGb : 0 }],
  };
  const known = await Promise.all((Object.keys(from) as Choosable[]).map(async (c) => {
    const ids = list.filter((p) => p.category === c).map((p) => p.id);
    return [c, want[c] === 'auto' ? await choose(c, from[c]) : { id: want[c]!, why: NAMED, passed: false }, await measured(c, ids).catch((): Record<string, Measured> => ({}))] as const;
  }));
  const chosen: Partial<Record<Category, Choice | null>> = Object.fromEntries(known.map(([c, x]) => [c, x])); const past: Partial<Record<Category, Record<string, Measured>>> = Object.fromEntries(known.map(([c, , m]) => [c, m]));
  return markActive(list, want, chosen).map((p) => ({ ...p, ...(p.active && chosen[p.category] ? { why: chosen[p.category]!.why } : {}), ...(past[p.category]?.[p.id] ? { measured: past[p.category]![p.id] } : {}) }));
}
