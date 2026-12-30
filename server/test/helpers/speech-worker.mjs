#!/usr/bin/env node
// Stands in for the Python process in tests: it follows the same protocol and writes tones as long as the words would take.
import fs from 'node:fs';
import readline from 'node:readline';

let loaded = false; let cancelled = false; let busy = false; const queue = []; const once = new Set();
const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const sleep = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
function tone(sec, hz) {
  const n = Math.round(sec * 48000); const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((i / 48000) * hz * 6.283) * 9000 * (i % 12000 < 9000 ? 1 : 0.02)), 44 + i * 2);
  return b;
}
async function next() {
  if (busy) return; const r = queue.shift(); if (!r) return; busy = true; cancelled = false;
  fs.appendFileSync(process.env.SPEECH_LOG, `${JSON.stringify(r)}\n`);
  const usage = { device: 'cuda', loaded: true, loadSec: 1, ramGb: 2, vramGb: 5, peakVramGb: 5.5 };
  if (r.op === 'load') { loaded = true; say({ id: r.id, ok: true, ...usage }); } else {
    const text = r.text.replace(/^\([^)]*\)/, ''); const letters = [...text.replace(/[^\p{L}\p{N}]/gu, '')].length;
    say({ id: r.id, event: 'step', stage: 'speaking', sec: 0 });
    if (/SLOW/.test(text)) for (let i = 0; i < 200 && !cancelled; i++) await sleep(25);
    if (cancelled) say({ id: r.id, ok: false, code: 'cancelled', error: 'Stopped' });
    else if (/BROKEN/.test(text)) say({ id: r.id, ok: false, code: 'failed', error: 'test' });
    else if (/CRASH/.test(text) && !fs.existsSync(`${process.env.SPEECH_LOG}.crashed`)) { fs.writeFileSync(`${process.env.SPEECH_LOG}.crashed`, ''); process.exit(3); }
    else {
      const bad = /STUMBLE/.test(text) && r.seed < 1000; const sec = bad ? 0.15 : Math.max(0.5, letters / 13);
      fs.writeFileSync(r.out, tone(sec, 180 + (r.seed % 7) * 20)); say({ id: r.id, ok: true, sec, rate: 48000, tookSec: 0.2, rtf: 0.2 / sec, ...usage });
    }
  }
  busy = false; next();
}
readline.createInterface({ input: process.stdin }).on('line', (l) => { const r = JSON.parse(l); if (r.op === 'cancel') cancelled = true; else { queue.push(r); next(); } }).on('close', () => process.exit());
say({ event: 'ready', loaded, n: once.size });
