/**
 * Turns SVG into PNG in a process of its own. The library is native code, and a drawing it cannot handle aborts the whole process
 * instead of throwing. Here that ends only this helper, and the task fails and is tried again like any other.
 */
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export async function rasterize(svgs: string[], width: number, signal?: AbortSignal): Promise<Buffer[]> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'movie-svg-'));
  try {
    for (const [i, s] of svgs.entries()) await fsp.writeFile(path.join(dir, `${i}.svg`), s);
    const { code, why, err } = await new Promise<{ code: number | null; why: string | null; err: string }>((ok, no) => {
      const child = spawn(process.execPath, [import.meta.filename, dir, String(svgs.length), String(width)], { stdio: ['ignore', 'ignore', 'pipe'], signal, timeout: 120_000 });
      let err = '';
      child.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-1500); });
      child.on('error', no).on('close', (code, why) => ok({ code, why, err }));
    });
    if (code !== 0) {
      const kept = path.join(os.tmpdir(), 'movie-failed-drawing');
      await fsp.rm(kept, { recursive: true, force: true }); await fsp.cp(dir, kept, { recursive: true });
      const line = err.split('\n').map((l) => l.trim()).filter((l) => l && !/^note:/i.test(l)).slice(0, 2).join(' ');
      throw new Error(`The drawing could not be turned into a picture (${why ?? `code ${code}`}${line ? `: ${line.slice(0, 200)}` : ''}). It is kept in ${kept}`);
    }
    return await Promise.all(svgs.map((_, i) => fsp.readFile(path.join(dir, `${i}.png`))));
  } finally { await fsp.rm(dir, { recursive: true, force: true }); }
}

if (process.argv[1] === import.meta.filename) {
  const { Resvg } = await import('@resvg/resvg-js');
  const [dir, count, width] = process.argv.slice(2);
  for (let i = 0; i < Number(count); i++) {
    const svg = await fsp.readFile(path.join(dir, `${i}.svg`), 'utf8');
    await fsp.writeFile(path.join(dir, `${i}.png`), new Resvg(svg, { fitTo: { mode: 'width', value: Number(width) }, font: { loadSystemFonts: false } }).render().asPng());
  }
}
