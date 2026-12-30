/**
 * Turns SVG into PNG in a process of its own. The library is native code, and a drawing it cannot handle aborts the whole process
 * instead of throwing. Here that ends only this helper.
 *
 * The known case: a half-transparent, clipped or filtered group that lies completely outside the picture, which is common when one view is cut
 * out of a sheet. Such a drawing is made again with a wide border, so that the group is inside, and the border is cut off.
 */
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const VIEW = /(<svg\b[^>]*?)\sviewBox\s*=\s*["'][^"']*["']/; const SIZE = /(?<=<svg\b[^>]*)\s(?:width|height)\s*=\s*["'][^"']*["']/g;
function viewBox(svg: string) {
  const n = svg.match(/<svg\b[^>]*?\sviewBox\s*=\s*["']([^"']*)["']/)?.[1].trim().split(/[\s,]+/).map(Number);
  return n?.length === 4 && n.every(Number.isFinite) && n[2] > 0 && n[3] > 0 ? n : null;
}
/** Widths of the border to try, in pictures on each side. A sheet has up to three views in a row. */
const BORDERS = [0, 1, 3];
const exists = (f: string) => fsp.access(f).then(() => true, () => false);

export async function rasterize(svgs: string[], width: number, signal?: AbortSignal): Promise<Buffer[]> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'movie-svg-'));
  try {
    for (const [i, s] of svgs.entries()) await fsp.writeFile(path.join(dir, `${i}.svg`), s);
    const border = svgs.map(() => 0); // for each drawing, a place in BORDERS
    const run = () => new Promise<{ code: number | null; why: string | null; err: string }>((ok, no) => {
      const child = spawn(process.execPath, [import.meta.filename, dir, String(width), ...border.map((b) => String(BORDERS[b]))], { stdio: ['ignore', 'ignore', 'pipe'], signal, timeout: 120_000 });
      let err = '';
      child.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-1500); });
      child.on('error', no).on('close', (code, why) => ok({ code, why, err }));
    });
    let r = await run();
    while (r.code !== 0 && !signal?.aborted) { // finished pictures are kept; the first one that is missing is the one that failed
      const done = await Promise.all(svgs.map((_, i) => exists(path.join(dir, `${i}.png`)))); const i = done.indexOf(false);
      if (i < 0 || border[i] === BORDERS.length - 1 || !viewBox(svgs[i])) break;
      border[i]++; r = await run();
    }
    signal?.throwIfAborted();
    const { code, why, err } = r;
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
  const [dir, size, ...borders] = process.argv.slice(2); const width = Number(size);
  for (const [i, b] of borders.map(Number).entries()) {
    const to = path.join(dir, `${i}.png`); if (await exists(to)) continue;
    let svg = await fsp.readFile(path.join(dir, `${i}.svg`), 'utf8'); let crop;
    if (b) {
      const [x, y, w, h] = viewBox(svg)!; const height = Math.round((width * h) / w); const [left, top] = [b * width, Math.round((b * h * width) / w)];
      svg = svg.replace(VIEW, `$1 viewBox="${x - b * w} ${y - b * h} ${w * (1 + 2 * b)} ${h * (1 + 2 * b)}"`).replace(SIZE, ''); crop = { left, top, right: left + width, bottom: top + height };
    }
    await fsp.writeFile(`${to}.part`, new Resvg(svg, { fitTo: { mode: 'width', value: width * (1 + 2 * b) }, font: { loadSystemFonts: false }, ...(crop && { crop }) }).render().asPng()); await fsp.rename(`${to}.part`, to);
  }
}
