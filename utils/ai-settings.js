'use strict';

// Which AI writes, for all channels on this computer. Read on every request, so a change applies from the next script.
const fs = require('node:fs');
const path = require('node:path');

const ENGINE_IDS = ['api', 'claude', 'codex'];
const EFFORTS = ['auto', 'low', 'medium', 'high'];
const LANGUAGES = ['auto', 'hindi', 'english'];
const MODEL_NAME = /^[\w.:/[\]-]{0,120}$/;
const DEFAULTS = Object.freeze({ engine: 'api', model: '', effort: 'auto', fallback: false, language: 'auto', checkPictures: true });

const settingsFile = () => process.env.AI_SETTINGS_FILE || path.join(__dirname, '..', 'config', 'ai.json');

function readAiSettings() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { /* not set up yet */ }
  const pick = (key, list) => (list.includes(saved?.[key]) ? saved[key] : DEFAULTS[key]);
  return {
    engine: pick('engine', ENGINE_IDS),
    model: typeof saved?.model === 'string' && MODEL_NAME.test(saved.model) ? saved.model : '',
    effort: pick('effort', EFFORTS),
    fallback: saved?.fallback === true,
    language: pick('language', LANGUAGES),
    checkPictures: saved?.checkPictures !== false
  };
}

function invalid(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function saveAiSettings(changes = {}) {
  const next = { ...readAiSettings() };
  for (const [key, list] of [['engine', ENGINE_IDS], ['effort', EFFORTS], ['language', LANGUAGES]]) {
    if (changes[key] === undefined) continue;
    if (!list.includes(changes[key])) throw invalid(`Unknown ${key}`);
    if (key === 'engine' && changes.engine !== next.engine && changes.model === undefined) next.model = '';
    next[key] = changes[key];
  }
  if (changes.model !== undefined) {
    if (typeof changes.model !== 'string' || !MODEL_NAME.test(changes.model)) throw invalid('Unknown model name');
    next.model = changes.model;
  }
  if (changes.fallback !== undefined) next.fallback = changes.fallback === true;
  if (changes.checkPictures !== undefined) next.checkPictures = changes.checkPictures === true;
  const file = settingsFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(next, null, 2)}\n`);
  fs.renameSync(`${file}.tmp`, file); // never half-written
  return next;
}

/** True when Claude Code or Codex was chosen. */
const usesSignedInApp = () => readAiSettings().engine !== 'api';

module.exports = { readAiSettings, saveAiSettings, usesSignedInApp, MODEL_NAME };
