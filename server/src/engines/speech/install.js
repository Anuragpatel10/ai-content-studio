/**
 * Installs VoxCPM2 without administrator rights: a private Python with PyTorch in .tools/voice, and the model in server/.data/voice-models.
 * Every download has a fixed version. The program and the model are checked against their checksums; a stopped download continues later.
 * In a terminal: npm run voice:install
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { SpeechError } from './errors.js';
import { TOOLS } from './paths.js';
import { MODEL_DIR, PYTHON } from './voxcpm.js';

const UV = { version: '0.14.0', url: 'https://files.pythonhosted.org/packages/82/2e/71128f4d8235d7d82560f0c9ab305f26880a2122e4402f464dff7aae14f1/uv-0.14.0-py3-none-manylinux2014_x86_64.manylinux_2_17_x86_64.whl', sha: 'db600d1278ae358b79cad74f956e1e147a9d234303dbf67c2749bb9f0446bb66' };
const REPO = 'https://huggingface.co/openbmb/VoxCPM2/resolve/7936080b41163874f38610f46f438e2c0757f9fd';
// name, bytes, sha256 where Hugging Face publishes one
const FILES = [['config.json', 4336], ['special_tokens_map.json', 1632], ['tokenization_voxcpm2.py', 2895], ['tokenizer_config.json', 5059], ['tokenizer.json', 3676772],
  ['audiovae.pth', 376951122, '94b5d51e107e0507d4acc976cfdadb64edd6fd06d1f751dadbf2fd1594274bf1'], ['model.safetensors', 4580080592, 'f7f964cfa9da23653baec6e6f7750719977ad944ed9f95fe52fe3a620506891d']];
const TOTAL = FILES.reduce((a, [, n]) => a + n, 0);

const states = new Map(); // model id -> { running, step, pct, error, stop }
export function installState(id) { const s = states.get(id); return s ? { running: s.running, step: s.step, pct: s.pct, error: s.error } : { running: false }; }

export function runTool(bin, args, { signal, env }) {
  return new Promise((ok, no) => {
    const c = spawn(bin, args, { signal, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] }); let out = '';
    const keep = (d) => { out = (out + d).slice(-3000); };
    c.stdout.setEncoding('utf8').on('data', keep); c.stderr.setEncoding('utf8').on('data', keep);
    c.on('error', no); c.on('close', (code) => (code ? no(new Error(out.trim().split('\n').slice(-4).join(' | '))) : ok(out)));
  });
}

/** Download into `to`. It continues a part that is already there, and gives up when nothing arrives for a minute. */
export async function fetchFile(url, to, { size, sha, signal, onBytes }) {
  const part = `${to}.part`; await fsp.mkdir(path.dirname(to), { recursive: true });
  for (let n = 1; ; n++) {
    const have = (await fsp.stat(part).catch(() => null))?.size ?? 0;
    const stop = new AbortController(); const stall = setTimeout(() => stop.abort(new Error('the download stalled')), 60_000);
    try {
      if (!size || have < size) {
        const res = await fetch(url, { headers: have ? { Range: `bytes=${have}-` } : {}, signal: AbortSignal.any([stop.signal, signal]) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const more = res.status === 206; let got = more ? have : 0;
        await pipeline(Readable.fromWeb(res.body), new Transform({ transform(c, _, next) { stall.refresh(); got += c.length; onBytes?.(got); next(null, c); } }), fs.createWriteStream(part, { flags: more ? 'a' : 'w' }), { signal });
      }
      if (size && (await fsp.stat(part)).size !== size) throw new Error('the file has the wrong size');
      break;
    } catch (e) {
      if (signal.aborted) throw signal.reason;
      if (((await fsp.stat(part).catch(() => null))?.size ?? 0) > (size ?? Infinity)) await fsp.rm(part, { force: true });
      if (n >= 8) throw new Error(`${path.basename(to)}: ${e.message}`);
      await new Promise((ok) => { setTimeout(ok, 2000 * n); });
    } finally { clearTimeout(stall); }
  }
  if (sha) {
    const h = createHash('sha256'); await pipeline(fs.createReadStream(part), h);
    if (h.digest('hex') !== sha) { await fsp.rm(part, { force: true }); throw new Error(`${path.basename(to)} did not match its checksum`); }
  }
  await fsp.rename(part, to);
}

async function voxcpm(say, signal) {
  const env = { UV_CACHE_DIR: path.join(TOOLS, 'cache'), UV_PYTHON_INSTALL_DIR: path.join(TOOLS, 'python'), UV_HTTP_TIMEOUT: '900', UV_CONCURRENT_DOWNLOADS: '2' };
  const list = fileURLToPath(new URL('./requirements.txt', import.meta.url)); const mark = path.join(TOOLS, 'env', '.studio');
  const want = createHash('sha256').update(await fsp.readFile(list)).digest('hex');
  if (!fs.existsSync(PYTHON()) || (await fsp.readFile(mark, 'utf8').catch(() => '')) !== want) {
    if (process.platform !== 'linux' || process.arch !== 'x64') throw new SpeechError('The automatic installation is for Linux and WSL on a 64-bit Intel or AMD computer. See docs/ai-voice-studio/INSTALLATION.md for other systems.');
    const uv = path.join(TOOLS, 'bin', 'uv');
    if (!fs.existsSync(uv)) {
      say('Getting the Python installer', 1);
      const wheel = path.join(TOOLS, 'uv.whl'); await fetchFile(UV.url, wheel, { sha: UV.sha, signal });
      await runTool('python3', ['-I', '-c', 'import sys,zipfile,os\nz=zipfile.ZipFile(sys.argv[1]);n=next(x for x in z.namelist() if x.endswith("/scripts/uv"))\nos.makedirs(os.path.dirname(sys.argv[2]),exist_ok=True)\nopen(sys.argv[2],"wb").write(z.read(n));os.chmod(sys.argv[2],0o755)', wheel, uv], { signal });
      await fsp.rm(wheel, { force: true });
    }
    say('Installing Python', 2);
    if (!fs.existsSync(PYTHON())) await runTool(uv, ['venv', '--python', '3.12', '--managed-python', '--clear', path.join(TOOLS, 'env')], { signal, env });
    say('Installing PyTorch and the speech library, about 3 GB. There is no exact progress for this step', 3);
    // Every package, also the indirect ones, is in the list, so nothing else is looked up.
    for (let n = 1; ; n++) {
      try { await runTool(uv, ['pip', 'install', '--python', PYTHON(), '--no-deps', '--index-strategy', 'unsafe-best-match', '--extra-index-url', 'https://download.pytorch.org/whl/cu128', '-r', list], { signal, env }); break; } catch (e) { if (signal.aborted || n >= 5) throw e; }
    }
    say('Checking the speech library', 24);
    await runTool(PYTHON(), ['-I', '-c', 'import torch, voxcpm.model.voxcpm2'], { signal, env });
    await fsp.writeFile(mark, want);
  }
  let done = 0;
  for (const [name, size, sha] of FILES) {
    const to = path.join(MODEL_DIR, name);
    if ((await fsp.stat(to).catch(() => null))?.size !== size) {
      await fetchFile(`${REPO}/${name}`, to, { size, sha, signal, onBytes: (got) => say(`Downloading the model: ${((done + got) / 1e9).toFixed(1)} of ${(TOTAL / 1e9).toFixed(1)} GB`, 25 + Math.floor(((done + got) / TOTAL) * 74)) });
    }
    done += size;
  }
  say('Installed', 100);
}

export function startInstall(id, adapter) {
  if (states.get(id)?.running) return states.get(id).done;
  const stop = new AbortController(); const s = { running: true, step: 'Starting', pct: 0, error: null, stop }; states.set(id, s);
  const work = id === 'voxcpm2' ? voxcpm((step, pct) => { s.step = step; s.pct = pct; }, stop.signal) : adapter.loadModel();
  s.done = work.then(() => { s.error = null; }, (e) => {
    s.error = stop.signal.aborted ? 'Stopped. It continues from here when you start it again.' : e instanceof SpeechError ? e.message : `The installation stopped: ${e.message}`.slice(0, 400);
    if (!stop.signal.aborted) console.error('[voice install]', e.message);
  }).finally(() => { s.running = false; });
  return s.done;
}
export const stopInstall = (id) => states.get(id)?.stop.abort(new Error('stopped'));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(`VoxCPM2 needs about 15 GB of disk space.\n  Model (5 GB): ${MODEL_DIR}\n  Python and PyTorch (about 7 GB, 3 GB to download): ${TOOLS}\n`);
  const done = startInstall('voxcpm2'); let last = '';
  const timer = setInterval(() => { const s = installState('voxcpm2'); const t = `${String(s.pct).padStart(3)}%  ${s.step}`; if (t !== last) { last = t; console.log(t); } }, 2000);
  await done; clearInterval(timer);
  const { error } = installState('voxcpm2'); console.log(error ? `STOPPED: ${error}` : 'DONE: VoxCPM2 is installed.'); process.exitCode = error ? 1 : 0;
}
