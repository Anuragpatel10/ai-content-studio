/** Where things are. The studio is found by looking upwards from this folder; set MOVIE_REPO if the skill lives somewhere else. */
import fs from 'node:fs';
import path from 'node:path';

export const stop = (text) => { console.error(text); process.exit(2); };
let repo = process.env.MOVIE_REPO || import.meta.dirname;
while (!fs.existsSync(path.join(repo, 'movie', 'src', 'ffmpeg.ts'))) { const up = path.dirname(repo); if (up === repo) stop('The studio was not found. Set MOVIE_REPO to its folder.'); repo = up; }
export const REPO = repo;
export const MODEL = process.env.SPEECH_MODEL_DIR || path.join(repo, '.tools', 'speech-to-text', 'whisper-large-v3-turbo');
export const PYTHON = path.join(process.env.VOICE_TOOLS_DIR || path.join(repo, '.tools', 'voice'), 'env', 'bin', 'python');
