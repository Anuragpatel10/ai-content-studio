/** Where the voice studio keeps its files. Nothing here is served as a public folder: reference voices are private. */
import path from 'node:path';
import { ROOT } from '../../core/lib.js';

export const HOME = process.env.VOICE_STUDIO_DIR || path.join(ROOT, '.data', 'voice-studio');
export const DIRS = { takes: path.join(HOME, 'takes'), refs: path.join(HOME, 'references'), out: path.join(HOME, 'finished'), assets: path.join(HOME, 'sounds'), moods: path.join(HOME, 'moods'), tmp: path.join(HOME, 'tmp') };
export const TOOLS = process.env.VOICE_TOOLS_DIR || path.join(ROOT, '..', '.tools', 'voice');
export const MODELS = process.env.VOICE_MODELS_DIR || path.join(ROOT, '.data', 'voice-models');
/** A stored file by its name. The name comes from the database, and never leads out of its folder. */
export const inside = (dir, name) => path.join(DIRS[dir], path.basename(String(name)));
