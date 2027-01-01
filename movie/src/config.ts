/** Settings and tool locations. Everything can be overridden from server/.env (see .env.example). */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Lane } from './contracts.ts';

export const MOVIE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO = path.resolve(MOVIE, '..');
const TOOLS = path.join(REPO, '.tools');
const num = (name: string, fallback: number) => { const n = Number(process.env[name]); return process.env[name] && Number.isFinite(n) && n > 0 ? n : fallback; };

/** Read when used, so tests can set them after import. */
export const config = {
  get projects() { return path.resolve(process.env.MOVIE_PROJECTS_DIR || path.join(REPO, 'projects')); },
  get library() { return path.resolve(process.env.MOVIE_LIBRARY_DIR || path.join(this.projects, '..', 'library')); },
  get rabbitUrl() { return process.env.RABBITMQ_URL || ''; },
  get llm() { return process.env.MOVIE_LLM || 'claude'; },
  get imageProvider() { return process.env.MOVIE_IMAGE_PROVIDER || 'auto'; },
  get modelProvider() { return process.env.MOVIE_MODEL3D_PROVIDER || 'auto'; },
  get voiceProvider() { return process.env.MOVIE_VOICE_PROVIDER || 'studio'; },
  get comfyUrl() { return (process.env.COMFYUI_URL || 'http://127.0.0.1:8188').replace(/\/$/, ''); },
  get comfyCheckpoint() { return process.env.COMFYUI_CHECKPOINT || ''; },
  /** FLUX.2 klein draws the pictures when ComfyUI has no checkpoint. */
  get flux2() { return { checkpoint: process.env.COMFYUI_FLUX2_MODEL || 'flux-2-klein-4b-fp8.safetensors', textEncoder: process.env.COMFYUI_FLUX2_TEXT_ENCODER || 'qwen_3_4b.safetensors', vae: process.env.COMFYUI_FLUX2_VAE || 'flux2-vae.safetensors' }; },
  get comfyRemote() { return process.env.COMFYUI_REMOTE === '1'; },
  get hunyuanUrl() { return (process.env.HUNYUAN3D_URL || 'http://127.0.0.1:8081').replace(/\/$/, ''); },
  get hunyuanKey() { return process.env.HUNYUAN3D_API_KEY || ''; },
  get hunyuanRemote() { return process.env.HUNYUAN3D_REMOTE === '1'; },
  get trellisUrl() { return (process.env.TRELLIS_URL || 'http://127.0.0.1:7960').replace(/\/$/, ''); },
  get trellisRemote() { return process.env.TRELLIS_REMOTE === '1'; },
  /** auto (a local one or none), comfyui, runway, gemini or none. */
  get videoProvider() { return process.env.MOVIE_VIDEO_PROVIDER || 'auto'; },
  get comfyVideoModel() { return process.env.COMFYUI_VIDEO_MODEL || 'wan2.2_ti2v_5B_fp16.safetensors'; },
  get comfyVideoTextEncoder() { return process.env.COMFYUI_VIDEO_TEXT_ENCODER || 'umt5_xxl_fp8_e4m3fn_scaled.safetensors'; },
  get comfyVideoVae() { return process.env.COMFYUI_VIDEO_VAE || 'wan2.2_vae.safetensors'; },
  get comfyVideoSteps() { return num('COMFYUI_VIDEO_STEPS', 20); },
  get comfyVideoVramGb() { return num('COMFYUI_VIDEO_VRAM_GB', 6); },
  get runwayKey() { return process.env.RUNWAYML_API_SECRET || ''; },
  get runwayUrl() { return (process.env.RUNWAY_URL || 'https://api.dev.runwayml.com').replace(/\/$/, ''); },
  get runwayModel() { return process.env.RUNWAY_MODEL || 'gen4.5'; },
  get geminiKey() { return process.env.GEMINI_API_KEY || ''; },
  get geminiUrl() { return (process.env.GEMINI_URL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, ''); },
  get geminiVideoModel() { return process.env.GEMINI_VIDEO_MODEL || 'gemini-omni-1.2-flash'; },
  /** How many tasks of each lane may run at once in this process. One GPU job at a time suits 8 GB of video memory. */
  get lanes(): Record<Lane, number> {
    return { llm: num('MOVIE_LANE_LLM', 3), cpu: num('MOVIE_LANE_CPU', 3), gpu: num('MOVIE_LANE_GPU', 1), blender: num('MOVIE_LANE_BLENDER', 1), render: num('MOVIE_LANE_RENDER', 1) };
  },
  /** A job that gives no sign of life for this long loses the graphics card. It gives one three times in this time. */
  get gpuLeaseMs() { return num('MOVIE_GPU_LEASE_MS', 30_000); },
  /** Video memory for drawing 3D scenes, when the browser draws on the card at all. */
  get renderVramGb() { return num('MOVIE_RENDER_VRAM_GB', 1); },
  /** Video memory kept free for the desktop. */
  get vramReserveGb() { return num('MOVIE_VRAM_RESERVE_GB', 0.7); },
};

export function blenderBin() {
  if (process.env.BLENDER_BIN) return process.env.BLENDER_BIN;
  const name = process.platform === 'win32' ? 'blender.exe' : 'blender';
  const dirs = [path.join(TOOLS, 'blender'), ...(process.env.PATH ?? '').split(path.delimiter), '/usr/local/bin', '/snap/bin'];
  if (process.platform === 'win32') {
    const base = 'C:\\Program Files\\Blender Foundation';
    if (fs.existsSync(base)) dirs.push(...fs.readdirSync(base).sort().reverse().map((d) => path.join(base, d)));
  }
  return dirs.filter(Boolean).map((d) => path.join(d, name)).find((f) => fs.existsSync(f)) ?? null;
}

/** Blender 5 for anime films, whose shadows need it; the 3D models are made with the usual Blender. Null when there is none. */
let five: { at: number; bin: string | null } | null = null;
export function animeBlender(): string | null {
  if (process.env.ANIME_BLENDER_BIN) return process.env.ANIME_BLENDER_BIN;
  if (five && Date.now() - five.at < 60_000) return five.bin;
  const local = path.join(os.homedir(), '.local'); const kept = [TOOLS, local].flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => /^blender-[5-9]/.test(f)).sort().reverse().map((f) => path.join(d, f, process.platform === 'win32' ? 'blender.exe' : 'blender')) : []));
  const usual = blenderBin(); const bin = [...kept, ...(usual ? [usual] : [])].find((b) => { if (!fs.existsSync(b)) return false; const v = spawnSync(b, ['--version'], { env: toolEnv(), encoding: 'utf8', timeout: 20_000 }).stdout?.match(/Blender (\d+)\.(\d+)/); return !!v && Number(v[1]) * 100 + Number(v[2]) >= 501; }) ?? null;
  five = { at: Date.now(), bin }; return bin;
}

/** Environment for Blender and Chromium. Adds the libraries unpacked in .tools when the system does not have them installed. */
export function toolEnv(): NodeJS.ProcessEnv {
  const libs = path.join(TOOLS, 'syslibs', 'usr', 'lib', 'x86_64-linux-gnu');
  if (!fs.existsSync(libs)) return process.env;
  return { ...process.env, LD_LIBRARY_PATH: [libs, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') };
}
