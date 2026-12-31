'use strict';

/** Listens to recordings with Whisper on this computer, to find words that were spoken wrongly. */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { useGraphicsCard } = require('./graphics-card');
const { spoken } = require('./hindi-text');

const root = path.join(__dirname, '..', '.tools');
const modelDir = () => process.env.HEARING_DIR || path.join(root, 'speech-to-text', 'whisper-large-v3-turbo');
const python = () => process.env.FEELING_VOICE_PYTHON || path.join(root, 'voice', 'env', 'bin', 'python');
const hearingReady = () => fs.existsSync(python()) && fs.existsSync(path.join(modelDir(), 'config.json'));

function listen(files, language) {
  return new Promise((resolve, reject) => {
    const child = spawn(python(), [path.join(__dirname, 'hearing-worker.py')], {
      env: { ...process.env, HEARING_DIR: modelDir(), PYTHONNOUSERSITE: '1' }, stdio: ['pipe', 'pipe', 'pipe'], timeout: 5 * 60_000
    });
    let out = '';
    let last = '';
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8').on('data', data => { out += data; });
    child.stderr.setEncoding('utf8').on('data', data => { last = (last + data).slice(-600); });
    child.on('error', reject);
    child.on('close', () => {
      try { resolve(JSON.parse(out)); } catch { reject(new Error(`The recordings could not be listened to: ${last.trim().split('\n').at(-1)}`)); }
    });
    child.stdin.end(JSON.stringify({ files, language }));
  });
}

/** What is heard in each file. It ends when it is done, so there is nothing to release. */
const hear = (files, language = 'hi') => useGraphicsCard('hearing', async () => {}, () => listen(files, language));

/** Letters that sound alike are written alike: only a word that sounds different counts. */
const plain = text => (spoken(text).say || String(text)).toLowerCase().normalize('NFD').replace(/[\u093c\u0901\u0902]|[^\p{L}\p{M}\p{N}]/gu, '')
  .replace(/ी/g, 'ि').replace(/ू/g, 'ु').replace(/[शष]/g, 'स').replace(/[ङञणनम]्(?=[क-म])/g, '');

/** How much of the text was heard, from 0 to 1. Null for a line too short to judge, such as "टप, दो!". */
function wordsHeard(text, heard) {
  const [a, b] = [[...plain(text)], [...plain(heard)]];
  if (a.length < 10) return null;
  let row = b.map((_, i) => i + 1);
  for (const [i, letter] of a.entries()) {
    let before = i;
    let left = i + 1;
    row = b.map((other, j) => {
      const value = Math.min(row[j] + 1, left + 1, before + (letter === other ? 0 : 1));
      before = row[j];
      left = value;
      return value;
    });
  }
  return Math.max(0, 1 - (row.at(-1) ?? a.length) / a.length);
}

module.exports = { hearingReady, hear, wordsHeard };
