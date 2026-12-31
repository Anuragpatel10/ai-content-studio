/**
 * Download the speech-to-text model once: Whisper large-v3-turbo of OpenAI (MIT licence, 1.6 GB), from its official page on Hugging Face.
 *   install.mjs            download, or continue a download that stopped
 *   install.mjs --check    only say whether everything is there
 * It goes to .tools/speech-to-text, which git ignores. The program that runs it is the Python of the studio's voices (.tools/voice). Nothing about you or your films is sent.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO, MODEL, PYTHON, stop } from './paths.mjs';

const FROM = 'https://huggingface.co/openai/whisper-large-v3-turbo/resolve/41f01f3fe87f28c78e2fbf8b568835947dd65ed9';
// name, bytes, sha256 where Hugging Face publishes one
const FILES = [['config.json', 1256], ['generation_config.json', 3772], ['preprocessor_config.json', 340], ['special_tokens_map.json', 2186], ['added_tokens.json', 34648], ['normalizer.json', 52666], ['tokenizer_config.json', 282843], ['merges.txt', 493869], ['vocab.json', 1036558], ['tokenizer.json', 2710337],
  ['model.safetensors', 1617824864, '542566a422ae4f3fd23f1ba11add198fca01bbf82e66e6a2857b3f608b1eb9d1']];
const there = ([f, n]) => fs.statSync(path.join(MODEL, f), { throwIfNoEntry: false })?.size === n;

if (!fs.existsSync(PYTHON)) stop('The Python of the studio\'s voices is missing (.tools/voice). Install the voices first: npm run voice:install');
const missing = FILES.filter((f) => !there(f));
if (process.argv.includes('--check')) { console.log(missing.length ? `Missing: ${missing.map(([f]) => f).join(', ')}` : `Ready: ${MODEL}`); process.exit(missing.length ? 1 : 0); }
const { fetchFile } = await import(pathToFileURL(path.join(REPO, 'server', 'src', 'engines', 'speech', 'install.js')).href);
let shown = -1;
for (const [f, size, sha] of missing) await fetchFile(`${FROM}/${f}`, path.join(MODEL, f), { size, sha, signal: AbortSignal.timeout(3 * 3600_000), onBytes: (n) => { const p = Math.floor((n / size) * 10) * 10; if (size > 1e8 && p !== shown) { shown = p; console.log(`${f}: ${p}%`); } } });
console.log(`Ready: ${MODEL}`); process.exit(0);
