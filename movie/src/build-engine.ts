/** Bundles an engine for the render page. Also a command that writes the 3D one: node src/build-engine.ts */
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ENGINE_DIST = path.join(HERE, '..', 'engine', 'dist', 'page.js');

/** three = the 3D engine in engine/, motion = the 2D and hybrid engine in motion/. */
export type EngineKind = 'three' | 'motion';
const PAGES: Record<EngineKind, string> = { three: path.join(HERE, '..', 'engine', 'render-page.ts'), motion: path.join(HERE, '..', 'motion', 'page.ts') };
const done: Partial<Record<EngineKind, Promise<{ code: string; hash: string }>>> = {};
/** The bundled page script and its hash. Built once per process, so a changed engine is always picked up. */
export function buildEngine(kind: EngineKind = 'three') {
  return done[kind] ??= (async () => {
    const out = await build({ entryPoints: [PAGES[kind]], bundle: true, format: 'esm', target: 'es2023', minify: true, write: false, logLevel: 'silent' });
    const code = out.outputFiles[0].text;
    return { code, hash: createHash('sha256').update(code).digest('hex').slice(0, 16) };
  })().catch((e) => { delete done[kind]; throw e; });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { code, hash } = await buildEngine();
  await fs.mkdir(path.dirname(ENGINE_DIST), { recursive: true });
  await fs.writeFile(ENGINE_DIST, code);
  console.log(`${path.relative(process.cwd(), ENGINE_DIST)} ${Math.round(code.length / 1024)} KB, ${hash}`);
}
