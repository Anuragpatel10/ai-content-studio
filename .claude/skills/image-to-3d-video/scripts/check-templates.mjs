/** Checks JSON files against the studio's own schemas. No arguments: the six templates. Or: check-templates.mjs scene my-scene.json */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const here = import.meta.dirname;
let repo = process.env.MOVIE_REPO || here;
while (!fs.existsSync(path.join(repo, 'movie', 'src', 'contracts.ts'))) { const up = path.dirname(repo); if (up === repo) { console.error('The movie studio was not found. Set MOVIE_REPO to its folder.'); process.exit(2); } repo = up; }
const load = (f) => import(pathToFileURL(path.join(repo, 'movie', 'src', f)).href);
const { CharacterDesign, CLIPS, EnvironmentDesign, Movie, SceneConfig, Script, Shot } = await load('contracts.ts');
const { Project } = await load('db.ts');
const zod = (schema) => (x) => { const r = schema.safeParse(x); return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.') || 'file'}: ${i.message}`); };
const checks = {
  character: zod(CharacterDesign), environment: zod(EnvironmentDesign), scene: zod(SceneConfig), shot: zod(Shot), movie: zod(Movie), script: zod(Script),
  project: (x) => { const known = ['title', 'prompt', 'language', 'durationSec', 'auto', 'fps', 'height']; const e = new Project({ slug: 'check', ...x }).validateSync(); return [...Object.keys(x).filter((k) => !known.includes(k)).map((k) => `${k}: not a field of a new project`), ...Object.values(e?.errors ?? {}).map((i) => i.message)]; },
  animation: (x) => [...['input', 'out'].filter((k) => typeof x[k] !== 'string' || !x[k].endsWith('.glb')).map((k) => `${k}: must be a .glb path`), ...(Array.isArray(x.clips) && x.clips.length ? x.clips.filter((c) => !CLIPS.includes(c)).map((c) => `clips: "${c}" is unknown`) : ['clips: must be a list'])],
};
const [kind, file] = process.argv.slice(2);
if (kind && (!checks[kind] || !file)) { console.error(`Use: check-templates.mjs ${Object.keys(checks).join('|')} <file.json>`); process.exit(2); }
const jobs = kind ? [[kind, file]] : ['project', 'character', 'environment', 'scene', 'shot', 'animation'].map((k) => [k, path.join(here, '..', 'templates', `${k}.json`)]);
let bad = 0;
for (const [k, f] of jobs) {
  let errors;
  try { errors = checks[k](JSON.parse(fs.readFileSync(f, 'utf8'))); } catch (e) { errors = [e.message]; }
  if (errors.length) bad++;
  console.log(`${errors.length ? 'BAD' : 'ok '} ${k.padEnd(12)} ${path.basename(f)}`); for (const e of errors) console.log(`      ${e}`);
}
process.exit(bad ? 1 : 0);
