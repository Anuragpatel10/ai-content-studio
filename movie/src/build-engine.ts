/** Bundles the engine for the render page. Also a command: node src/build-engine.ts */
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ENGINE_DIST = path.join(HERE, '..', 'engine', 'dist', 'page.js');

let done: Promise<{ code: string; hash: string }> | null = null;
/** The bundled page script and its hash. Built once per process, so a changed engine is always picked up. */
export function buildEngine() {
  done ??= (async () => {
    const out = await build({ entryPoints: [path.join(HERE, '..', 'engine', 'render-page.ts')], bundle: true, format: 'esm', target: 'es2023', minify: true, write: false, logLevel: 'silent' });
    const code = out.outputFiles[0].text;
    return { code, hash: createHash('sha256').update(code).digest('hex').slice(0, 16) };
  })().catch((e) => { done = null; throw e; });
  return done;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { code, hash } = await buildEngine();
  await fs.mkdir(path.dirname(ENGINE_DIST), { recursive: true });
  await fs.writeFile(ENGINE_DIST, code);
  console.log(`${path.relative(process.cwd(), ENGINE_DIST)} ${Math.round(code.length / 1024)} KB, ${hash}`);
}
