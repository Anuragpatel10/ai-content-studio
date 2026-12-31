/**
 * Check one character or one place of the model kit: is it entered everywhere, can it be measured, and how does it look.
 *   kit.mjs list                                      every character and place, and where one is missing
 *   kit.mjs character <species> [--numbers] [--model file.glb]
 *   kit.mjs place <kind> [--numbers] [--model file.glb]
 * --numbers: without pictures. --model: check this file instead of building it. --home: another folder for the results.
 * No AI, no database, no running studio. Exit code 0: no fault; 1: a fault; 2: it could not run.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const stop = (text) => { console.error(text); process.exit(2); };
process.on('uncaughtException', (e) => stop(e.stack ?? String(e))); process.on('unhandledRejection', (e) => stop(e?.stack ?? String(e)));
let repo = process.env.MOVIE_REPO || import.meta.dirname;
while (!fs.existsSync(path.join(repo, 'movie', 'src', 'cinematography.ts'))) { const up = path.dirname(repo); if (up === repo) stop('The studio was not found. Set MOVIE_REPO to its folder.'); repo = up; }
const load = (f) => import(pathToFileURL(path.join(repo, 'movie', f)).href); const text = (f) => fs.readFileSync(path.join(repo, f), 'utf8');
let o; let args;
try { ({ values: o, positionals: args } = parseArgs({ allowPositionals: true, options: { numbers: { type: 'boolean', default: false }, model: { type: 'string' }, home: { type: 'string' } } })); } catch (e) { stop(e.message); }
const [command, name] = args; const HOME = path.resolve(o.home ?? path.join(repo, 'server', '.data', 'kit-character'));
if (!['list', 'character', 'place'].includes(command) || (command === 'list') !== (args.length === 1) || args.length > 2) stop(fs.readFileSync(import.meta.filename, 'utf8').split('*/')[0].replace(/^\/\*\*|^ \* ?/gm, '').trim());
if (o.model && !fs.existsSync(o.model)) stop(`There is no file ${o.model}`);
const C = await load('src/contracts.ts'); const G = await load('src/cinematography.ts');

// --- Where a character or a place has to be entered ------------------------------------------------------------------
/** The names in one list of the code. A list that is no longer found is an error, so that the check never passes for the wrong reason. */
function names(file, start, inside) {
  const all = text(file); const at = all.search(start); if (at < 0) stop(`${file} has no ${start} any more. Bring this script up to date.`);
  const rest = all.slice(at); const found = [...rest.slice(0, rest.search(inside.end)).matchAll(inside.name)].map((m) => m[1]); if (!found.length) stop(`Nothing was found in the list ${start} of ${file}. Bring this script up to date.`); return found;
}
const list = { end: /[\]};]/, name: /'([a-z-]+)'/g }; const keys = { end: /\}/, name: /[{,]\s*'?([a-z-]+)'?:/g }; const DESIGN = 'movie/src/agents/design.ts';
const WHERE = {
  character: [
    ['movie/src/contracts.ts', 'SPECIES', [...C.SPECIES]], ['movie/workers/blender/make_character.py', 'SPECIES', names('movie/workers/blender/make_character.py', /^SPECIES = \{/m, { end: /^\}/m, name: /^ {4}'([a-z-]+)': dict/gm })],
    [DESIGN, 'FUR', names(DESIGN, /const FUR\b.*= \{/, keys)], [DESIGN, 'TALL', names(DESIGN, /const TALL\b.*= \{/, keys)],
    ['client/src/pages/movies/Brief.jsx', 'SPECIES', names('client/src/pages/movies/Brief.jsx', /const SPECIES = \[/, list)], ['client/src/pages/Characters.jsx', 'FIGURES', names('client/src/pages/Characters.jsx', /const FIGURES = \[/, list)],
  ],
  place: [
    ['movie/src/contracts.ts', 'PLACES', [...C.PLACES]], ['movie/workers/blender/make_environment.py', 'KINDS', names('movie/workers/blender/make_environment.py', /^KINDS = \{/m, keys)],
    [DESIGN, 'SUN', names(DESIGN, /const SUN = \{/, keys)], ['movie/src/sound.ts', 'AmbienceKind', names('movie/src/sound.ts', /type AmbienceKind =/, list)],
  ],
};
const missing = (kind, id) => WHERE[kind].filter(([, , l]) => !l.includes(id)).map(([file, l]) => `not in ${l} of ${file}`);
if (command === 'list') {
  let bad = 0;
  for (const kind of ['character', 'place']) { console.log(`${kind}s`); for (const id of new Set(WHERE[kind].flatMap(([, , l]) => l))) { const m = missing(kind, id); bad += m.length; console.log(`  ${id.padEnd(12)}${m.length ? `FAULT ${m.join('; ')}` : 'entered everywhere'}`); } }
  process.exit(bad ? 1 : 0);
}
if (!name || !WHERE[command].some(([, , l]) => l.includes(name))) stop(`No list of the kit has the ${command} "${name}". There are: ${[...new Set(WHERE[command].flatMap(([, , l]) => l))].join(', ')}`);

const faults = []; const notes = []; const facts = []; const fault = (t) => faults.push(t); const began = Date.now(); const signal = AbortSignal.timeout(9 * 60_000);
for (const m of missing(command, name)) fault(m);
const finish = (sheet) => {
  const L = [`${command} ${name}`, ...faults.map((f) => `- FAULT ${f}`), ...(faults.length ? [] : ['- no fault found by measuring']), ...notes.map((n) => `- look: ${n}`), ...facts.map((f) => `- ${f}`), ...(sheet ? [`Sheet: ${sheet.file}`, ...sheet.rows.map((r, i) => `  row ${i + 1}: ${r}`)] : [])];
  console.log(`${L.join('\n')}\n${faults.length} faults, ${((Date.now() - began) / 1000).toFixed(0)} s`); process.exitCode = faults.length ? 1 : 0;
};

// --- Building, with the studio's own workers and in its order ----------------------------------------------------------
const { blender } = await load('src/blender.ts'); const { inspectGlb } = await load('src/glb.ts'); const { RIGHT_ARM } = await load('src/clips.ts');
const WORKERS = path.join(repo, 'movie', 'workers', 'blender'); const CLIPS = [...C.CLIPS, ...Object.values(RIGHT_ARM)]; const COLORS = { ground: '#6f9a4a', foliage: '#4e8f3f', accent: '#f2b84b', water: '#4fb3c9' };
const table = (n) => { const m = text(DESIGN).match(new RegExp(`const ${n}\\b.*?= (\\{.*?\\});`)); if (!m) stop(`${DESIGN} has no table ${n} any more. Bring this script up to date.`); return new Function(`return ${m[1]}`)(); };
const FUR = table('FUR'); const TALL = table('TALL');
/** Built once, and again when the request or the Blender code changes. Returns the file and what the workers said about it. */
async function built(kind, id, request, steps) {
  const hash = createHash('sha256').update(JSON.stringify([request, CLIPS])); for (const f of fs.readdirSync(WORKERS).filter((x) => x.endsWith('.py')).sort()) hash.update(f).update(fs.readFileSync(path.join(WORKERS, f)));
  const dir = path.join(HOME, 'models'); const stem = `${kind}-${id}-`; const file = `${stem}${hash.digest('hex').slice(0, 12)}`; const glb = path.join(dir, `${file}.glb`); const said = path.join(dir, `${file}.json`);
  if (!fs.existsSync(said)) {
    console.error(`Building the ${kind} ${id} in Blender ...`); fs.mkdirSync(dir, { recursive: true }); const tmp = fs.mkdtempSync(path.join(dir, 'building-'));
    try { const report = await steps(tmp, { tmp, signal }); for (const f of fs.readdirSync(dir)) if (f.startsWith(stem) && !f.startsWith(file)) fs.rmSync(path.join(dir, f)); fs.renameSync(path.join(tmp, 'done.glb'), glb); fs.writeFileSync(said, JSON.stringify(report)); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  return { file: glb, ...JSON.parse(fs.readFileSync(said, 'utf8')) };
}
const person = (id) => {
  const [body, belly, accent] = FUR[id] ?? ['#b08a5a', '#f3e3c8', '#7a4a2a']; const design = { id, name: id, species: id, description: '', clothing: 'a small scarf', materials: 'soft matte fur', height: TALL[id] ?? 1, headScale: 1.25, colors: { body, belly, accent, clothes: '#3f8fbf', eyes: '#2b1b14' }, prompt: '', negativePrompt: '' };
  return built('character', id, design, async (tmp, r) => {
    const t = (x) => path.join(tmp, `${x}.glb`); const { landmarks } = await blender('procedural', { kind: 'character', design, out: t('kit') }, r);
    await blender('process_model', { input: t('kit'), processed: t('processed'), optimized: t('optimized'), targetTriangles: 30_000, textureSize: 1024 }, r);
    const rig = await blender('rig', { input: t('optimized'), out: t('rigged'), kind: id === 'bird' ? 'bird' : 'biped', ...(landmarks ? { landmarks } : {}) }, r); const anim = await blender('animate', { input: t('rigged'), out: t('done'), clips: CLIPS }, r);
    return { warnings: [...rig.warnings, ...anim.warnings], missing: rig.missing, unweighted: rig.unweighted };
  });
};
const thing = (id, color) => built('prop', id, { id, color }, async (tmp, r) => { await blender('procedural', { kind: 'prop', prop: { id, name: id, kind: id, look: '' }, color, out: path.join(tmp, 'done.glb') }, r); return {}; });
const setOf = (id) => { const design = { id, name: id, kind: id, description: '', atmosphere: '', lighting: 'day', colors: COLORS, density: 0.7, prompt: '', negativePrompt: '' }; return built('place', id, design, async (tmp, r) => { await blender('procedural', { kind: 'environment', seed: 7, design, out: path.join(tmp, 'done.glb') }, r); return {}; }); };

// --- Reading and measuring -----------------------------------------------------------------------------------------
async function asset(file) {
  const b = fs.readFileSync(file); const g = await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), ''); g.scene.updateMatrixWorld(true);
  return { root: g.scene, clips: g.animations, size: new THREE.Box3().setFromObject(g.scene).getSize(new THREE.Vector3()) };
}
/** All triangles as they stand now: nine numbers each, and whose they are. */
function triangles(root, keep = () => true) {
  const P = []; const of = []; const meshes = []; const p = new THREE.Vector3();
  root.traverse((m) => {
    if (!m.isMesh || !m.visible || !keep(m)) return; const n = m.geometry.attributes.position.count; const at = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) { m.getVertexPosition(i, p).applyMatrix4(m.matrixWorld); at[i * 3] = p.x; at[i * 3 + 1] = p.y; at[i * 3 + 2] = p.z; }
    const ix = m.geometry.index; const count = ix ? ix.count : n; const id = meshes.push({ mesh: m, at }) - 1;
    for (let k = 0; k < count; k++) { const v = (ix ? ix.getX(k) : k) * 3; P.push(at[v], at[v + 1], at[v + 2]); if (k % 3 === 0) of.push(id); }
  });
  return { P: Float64Array.from(P), of, meshes };
}
/** The first thing on the way from `a` to `b`: the distance and the mesh, or null. `far` looks further than b. */
function first({ P, of }, a, b, far = 1) {
  const [ox, oy, oz] = a; const d = [b[0] - ox, b[1] - oy, b[2] - oz]; const long = Math.hypot(...d); const [dx, dy, dz] = d.map((x) => x / long); let best = long * far; let hit = -1;
  for (let i = 0; i < P.length; i += 9) {
    const ax = P[i]; const ay = P[i + 1]; const az = P[i + 2]; const e1x = P[i + 3] - ax; const e1y = P[i + 4] - ay; const e1z = P[i + 5] - az; const e2x = P[i + 6] - ax; const e2y = P[i + 7] - ay; const e2z = P[i + 8] - az;
    const px = dy * e2z - dz * e2y; const py = dz * e2x - dx * e2z; const pz = dx * e2y - dy * e2x; const det = e1x * px + e1y * py + e1z * pz; if (det > -1e-14 && det < 1e-14) continue;
    const tx = ox - ax; const ty = oy - ay; const tz = oz - az; const u = (tx * px + ty * py + tz * pz) / det; if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y; const qy = tz * e1x - tx * e1z; const qz = tx * e1y - ty * e1x; const v = (dx * qx + dy * qy + dz * qz) / det; if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) / det; if (t > 1e-5 && t < best) { best = t; hit = i; }
  }
  return hit < 0 ? null : { far: best, mesh: of[hit / 9] };
}
const flatGround = () => { // a plain floor in one file, so that nothing hides the feet
  const v = Float32Array.from([-30, 0, 30, 30, 0, 30, 30, 0, -30, -30, 0, -30, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]); const ix = Uint16Array.from([0, 1, 2, 0, 2, 3]); const bin = Buffer.concat([Buffer.from(v.buffer), Buffer.from(ix.buffer)]);
  let json = JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'floor' }], materials: [{ name: 'floor', pbrMetallicRoughness: { baseColorFactor: [0.42, 0.45, 0.4, 1], metallicFactor: 0, roughnessFactor: 1 } }], meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    buffers: [{ byteLength: bin.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 48 }, { buffer: 0, byteOffset: 48, byteLength: 48 }, { buffer: 0, byteOffset: 96, byteLength: 12 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [-30, 0, -30], max: [30, 0, 30] }, { bufferView: 1, componentType: 5126, count: 4, type: 'VEC3' }, { bufferView: 2, componentType: 5123, count: 6, type: 'SCALAR' }] }); json = json.padEnd(Math.ceil(json.length / 4) * 4);
  const head = (n, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(n, 0); b.write(type, 4, 'latin1'); return b; }; const body = Buffer.concat([head(json.length, 'JSON'), Buffer.from(json), head(bin.length, 'BIN\0'), bin]); const top = Buffer.alloc(12); top.write('glTF'); top.writeUInt32LE(2, 4); top.writeUInt32LE(body.length + 12, 8); return Buffer.concat([top, body]);
};
/** Whether any point of the skin belongs mostly to a hand. */
function handsMoved(root, side) {
  let any = false; root.traverse((m) => { if (!m.isSkinnedMesh || any) return; const id = m.skeleton.bones.findIndex((b) => b.name === `hand_${side}`); const J = m.geometry.attributes.skinIndex; const W = m.geometry.attributes.skinWeight; for (let v = 0; v < J.count && !any; v++) for (let k = 0; k < 4; k++) if (J.getComponent(v, k) === id && W.getComponent(v, k) > 0.6) any = true; }); return any;
}
/** Draw one moment of each shot with the engine of the films, and lay the pictures on one sheet. */
async function sheet(movie, moments, files, columns, rows) {
  const { renderStills } = await load('src/render.ts'); const { ffmpeg } = await load('src/ffmpeg.ts'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-')); const out = path.join(HOME, `${command}-${name}.jpg`); fs.mkdirSync(HOME, { recursive: true });
  try {
    for (const [to, from] of Object.entries(files)) { const f = path.join(dir, to); fs.mkdirSync(path.dirname(f), { recursive: true }); if (Buffer.isBuffer(from)) fs.writeFileSync(f, from); else fs.cpSync(from, f, { recursive: true }); }
    const pics = await renderStills({ movie, projectDir: dir, outDir: path.join(dir, 'out'), times: moments, signal }); const W = movie.width; const H = movie.height; const g = 6;
    await ffmpeg(['-y', ...pics.flatMap((p) => ['-i', p]), '-filter_complex', `${pics.map((_, k) => `[${k}:v]pad=${W + g}:${H + g}:${g / 2}:${g / 2}:white[c${k}]`).join(';')};${pics.map((_, k) => `[c${k}]`).join('')}xstack=inputs=${pics.length}:fill=white:layout=${pics.map((_, k) => `${(k % columns) * (W + g)}_${Math.floor(k / columns) * (H + g)}`).join('|')}[v]`, '-map', '[v]', '-frames:v', '1', '-update', '1', '-q:v', '3', out], { signal });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  return { file: out, rows };
}
const pc = (x) => `${Math.round(x * 100)}%`; const round = (v, n = 2) => Number(v.toFixed(n));

await (command === 'character' ? checkCharacter() : checkPlace());

// --- A character ---------------------------------------------------------------------------------------------------
async function checkCharacter() {
  if (!o.model && missing('character', name).some((m) => m.includes('make_character'))) return finish();
  const made = o.model ? { file: path.resolve(o.model) } : await person(name); const ball = await thing('ball', '#e2453c'); const r = await inspectGlb(made.file); const wanted = TALL[name] ?? 1;
  for (const e of r.errors) fault(`the file: ${e}`); if (!r.ok) return finish();
  // The file
  const bones = ['hips', 'spine', 'chest', 'neck', 'head', ...['upper_arm', 'lower_arm', 'hand', 'upper_leg', 'lower_leg', 'foot'].flatMap((b) => [`${b}_L`, `${b}_R`])].filter((b) => !r.nodes.includes(b)); if (bones.length) fault(`bones are missing: ${bones.join(', ')}`);
  const clips = CLIPS.filter((c) => !r.clips.some((k) => k.name === c && k.sec > 0)); if (clips.length) fault(`movements are missing: ${clips.join(', ')}`);
  if (r.triangles > 33_000) fault(`${r.triangles} triangles; the studio makes models of at most about 30000`);
  if (Math.abs(r.size[1] / wanted - 1) > 0.05) fault(`it is ${r.size[1]} m tall and should be ${wanted} m`);
  for (const w of made.warnings ?? []) fault(`Blender: ${w}`); if (made.unweighted) fault(`${made.unweighted} points belong to no bone and stay behind`);
  facts.push(`${r.size[1]} m tall, ${r.size[0]} m wide with the arms out, ${r.triangles} triangles, ${r.joints} bones, ${r.clips.length} movements`); if (bones.length) return finish();
  const a = await asset(made.file); let marks = null; a.root.traverse((x) => { if (typeof x.userData.landmarks === 'string') marks ??= JSON.parse(x.userData.landmarks); });
  const need = ['eye_L', 'eye_L_top', 'eye_R', 'eye_R_top', ...(marks?.jaw ? ['jaw', 'jaw_tip'] : ['mouth', 'mouth_L'])].filter((k) => !marks?.[k]); if (need.length) { fault(`places on the face are missing, so it cannot blink or speak: ${need.join(', ')}`); return finish(); }
  const H = r.size[1]; const eye = marks.eye_L; const mouth = marks.mouth ?? marks.jaw_tip; const high = marks.eye_L_top[1] - eye[1];
  // Close shots aim at the face with one number for each species.
  const face = (eye[1] + mouth[1]) / 2 / H; const aim = G.faceAt(name); if (Math.abs(face - aim) > 0.08) fault(`the face is at ${pc(face)} of the height, but close shots look at ${pc(aim)}: change faceAt in movie/src/cinematography.ts`); facts.push(`face at ${pc(face)} of the height, close shots look at ${pc(aim)}`);

  const limp = new Set(['L', 'R'].filter((s) => !handsMoved(a.root, s))); for (const s of limp) fault(`no part of the skin follows hand_${s}, so that arm hangs still and cannot wave or hold`);

  // One scene with a shot for each picture. The figure looks to +Z; cameras are given by the angle, what they look at and how much they see, in heights.
  const cam = (angle, at, share, up = 0.12) => { const mm = 60; const far = share * H * mm / 36; const t = angle * Math.PI / 180; const target = [0, at * H, 0]; const position = [Math.sin(t) * far, at * H + up * far, Math.cos(t) * far]; return { position, target, toPosition: position, toTarget: target, focalLength: mm }; };
  const step = 0.9 * H; const cells = [
    ['standing, front', 'idle', cam(0, 0.5, 1.3)], ['standing, from half the side', 'idle', cam(40, 0.5, 1.3)], ['standing, side', 'idle', cam(90, 0.5, 1.3)], ['standing, back', 'idle', cam(180, 0.5, 1.3)],
    ['face', 'idle', cam(12, face, 0.62, 0.05)], ['speaking', 'talk', cam(-20, face, 0.62, 0.05), { speaks: true }], ['sad', 'sad', cam(20, 0.45, 1.2, 0.05)], ['surprised', 'surprised', cam(-15, 0.5, 1.3)],
    ['walking', 'walk', cam(65, 0.5, 1.4), { walk: true }], ['walking, other foot', 'walk', cam(65, 0.5, 1.4), { walk: true, later: true }], ['waving', 'wave', cam(10, 0.52, 1.4)], ['waving with the right arm', 'wave', cam(-35, 0.52, 1.4)],
    ['holding', 'idle', cam(15, 0.5, 1.3), { holds: true }], ['holding, side', 'talk', cam(80, 0.5, 1.3), { holds: true }], ['sitting', 'sit', cam(30, 0.35, 1.3)], ['asleep', 'sleep', cam(30, 0.3, 1.3, 0.3)],
  ].map(([what, clip, camera, more = {}], i) => ({ what, clip, camera, i, ...more }));
  const D = 3; const at0 = [0, 0, 0];
  const scene = C.SceneConfig.parse({
    sceneId: 'kit', title: 'kit', duration: cells.length * D, environment: { id: 'floor', model: 'floor.glb', kind: 'meadow', colors: COLORS }, characters: [{ id: 'it', model: 'it.glb', scale: 1 }], props: [{ id: 'ball', model: 'ball.glb', scale: 1 }], lighting: { type: 'day', shadows: true },
    speech: cells.filter((c) => c.speaks).map((c) => ({ id: 'it', at: c.i * D, sec: D, mouth: [[0, 'open']] })),
    shots: cells.map((c) => ({ shotId: `s${c.i}`, start: c.i * D, end: (c.i + 1) * D, type: 'medium', movement: 'static', purpose: c.what, transition: { type: 'cut', duration: 0 }, camera: { ...c.camera, ...(c.walk ? { follow: 'it' } : {}) },
      actors: [{ id: 'it', animation: c.clip, from: c.walk ? [0, 0, -step] : at0, to: c.walk ? [0, 0, step] : at0, rotationY: 0 }], props: c.holds ? [{ id: 'ball', from: at0, to: at0, motion: 'none', heldBy: 'it' }] : [{ id: 'ball', from: [0, -9, 0], to: [0, -9, 0], motion: 'none' }] })),
  });
  // The engine itself poses the figure, so what is measured is what a film shows.
  const { CharacterManager } = await load('engine/CharacterManager.ts'); const stage = new CharacterManager(scene, { characters: [a], props: [await asset(ball.file)] }); const skins = []; a.root.traverse((m) => { if (m.isSkinnedMesh) skins.push(m); });
  const inBall = new Set(); stage.props.get('ball').holder.traverse((m) => inBall.add(m));
  const mine = (m) => skins.includes(m); const body = (i, t) => { stage.update(i, i * D + t); return triangles(stage.group, (m) => mine(m) || inBall.has(m)); }; // the ball waits under the floor while nobody holds it
  const head = skins[0].skeleton; const hb = head.bones.findIndex((b) => b.name === 'head'); const onHead = (p) => new THREE.Vector3(...p).applyMatrix4(skins[0].bindMatrix).applyMatrix4(head.boneInverses[hb]).applyMatrix4(head.bones[hb].matrixWorld).toArray();
  const eyeOf = (c) => (c.walk ? c.camera.position.map((v, k) => v + a.root.parent.position.toArray()[k]) : c.camera.position);
  /** Whether the camera sees a place on the skin: the first surface on the way is there. */
  const sees = (T, from, p, slack) => { const long = Math.hypot(...p.map((v, k) => v - from[k])); const h = first(T, from, p); return !h || h.far > long - slack; };
  const handsOf = skins.map((m) => { const J = m.geometry.attributes.skinIndex; const W = m.geometry.attributes.skinWeight; const id = Object.fromEntries(['L', 'R'].map((s) => [s, m.skeleton.bones.findIndex((b) => b.name === `hand_${s}`)])); const list = { L: [], R: [] }; for (let v = 0; v < J.count; v++) for (const s of ['L', 'R']) for (let k = 0; k < 4; k++) if (J.getComponent(v, k) === id[s] && W.getComponent(v, k) > 0.6) list[s].push(v); return list; });
  const handPoints = (T, side, n = 60) => { const all = T.meshes.flatMap(({ mesh, at }) => { const k = skins.indexOf(mesh); return k < 0 ? [] : handsOf[k][side].map((v) => [at[v * 3], at[v * 3 + 1], at[v * 3 + 2]]); }); const every = Math.max(1, Math.floor(all.length / n)); return all.filter((_, i) => i % every === 0); };

  // Feet and skin, for every movement and not only for the pictures.
  const { AnimationManager } = await load('engine/AnimationManager.ts'); const holder = a.root.parent; stage.update(0, 1); const rest = triangles(holder, mine); const edges = []; const long = (P, i, k) => Math.hypot(P[i + (k * 3)] - P[i + ((k + 1) % 3) * 3], P[i + k * 3 + 1] - P[i + ((k + 1) % 3) * 3 + 1], P[i + k * 3 + 2] - P[i + ((k + 1) % 3) * 3 + 2]);
  for (let i = 0; i < rest.P.length; i += 9) for (let k = 0; k < 3; k++) edges.push(long(rest.P, i, k));
  const anim = stage.actors.get('it').anim ?? new AnimationManager(a.root, a.clips); const worst = { tear: 0 }; const lows = {}; const UP = ['jump', 'run', 'cheer', 'dance'];
  for (const c of CLIPS) {
    const sec = r.clips.find((k) => k.name === c)?.sec; if (!sec) continue; let low = Infinity; let top = -Infinity; let tear = 0;
    for (let n = 0; n < 8; n++) {
      stage.actors.get('it').hands.free(); anim.pose([{ clip: c, time: sec * n / 8, weight: 1 }]); holder.updateMatrixWorld(true); const T = triangles(holder, mine); let y = Infinity; for (let i = 1; i < T.P.length; i += 3) if (T.P[i] < y) y = T.P[i]; low = Math.min(low, y); top = Math.max(top, y);
      let torn = 0; for (let i = 0, e = 0; i < T.P.length; i += 9) for (let k = 0; k < 3; k++, e++) { const now = long(T.P, i, k); if (now > 0.05 * H && now > 3 * edges[e]) torn++; } tear = Math.max(tear, torn);
    }
    lows[c] = [low / H, top / H]; if (tear > worst.tear) Object.assign(worst, { tear, clip: c });
    if (low < -0.03 * H) fault(`${c}: goes ${pc(-low / H)} of its height into the ground`); if ((UP.includes(c) ? low : top) > 0.03 * H) fault(`${c}: floats, ${pc((UP.includes(c) ? low : top) / H)} of its height above the ground`);
    if (tear > 40) fault(`${c}: the skin is pulled out at ${tear} edges`);
  }
  facts.push(`deepest point below the ground ${pc(-Math.min(...Object.values(lows).map((x) => x[0])))} of the height, skin pulled out at most at ${worst.tear} edges${worst.clip ? ` (${worst.clip})` : ''}`);

  // What the camera sees in the pictures.
  const moments = []; const silent = [];
  for (const c of cells) {
    let t = 1.2;
    if (c.clip === 'wave') { // the moment at which most of the waving hand is seen
      let best = { seen: -1 };
      for (let u = 0.6; u < 2.8; u += 0.2) { const T = body(c.i, u); const side = stage.clipOf(stage.actors.get('it'), 'wave', c.i) === 'wave' ? 'L' : 'R'; const p = handPoints(T, side); if (!p.length) break; const y = p.reduce((s, q) => s + q[1], 0) / p.length / H; const seen = p.filter((q) => sees(T, c.camera.position, q, 0.05 * H)).length / p.length; if (seen > best.seen + 0.02) best = { seen, t: u, y, side }; }
      if (best.seen >= 0) { t = best.t; facts.push(`${c.what}: ${pc(best.seen)} of the hand is seen, at ${pc(best.y)} of the height`); if (best.seen < 0.6) fault(`${c.what}: only ${pc(best.seen)} of the hand is seen, the rest is hidden by its own body`); if (best.y < 0.38) fault(`${c.what}: the hand is only at ${pc(best.y)} of the height`); }
    }
    if (c.what === 'face') while (t < 2.8 && (body(c.i, t), stage.actors.get('it').face.lids.some((l) => l.mesh.visible))) t += 0.1; // not while it blinks
    if (c.walk) { // the widest step, with one foot in front and with the other
      let best = 0; for (let u = 0.6; u < 2.8; u += 0.05) { body(c.i, u); const z = (s) => new THREE.Vector3().setFromMatrixPosition(a.root.getObjectByName(`foot_${s}`).matrixWorld).z; const gap = (z('L') - z('R')) * (c.later ? -1 : 1); if (gap > best) { best = gap; t = u; } }
      if (best < 0.1 * H) fault(`${c.what}: the feet are only ${pc(best / H)} of the height apart`);
    }
    moments.push(c.i * D + t); const T = body(c.i, t); const from = eyeOf(c);
    if (!['sad', 'sleep', 'sit'].includes(c.clip) && Math.abs(Math.atan2(c.camera.position[0], c.camera.position[2])) < 0.8) {
      const hid = [['the left eye', eye, 1.5 * high], ['the right eye', marks.eye_R, 1.5 * high], ['the mouth', mouth, 0.03 * H]].filter(([, p, slack]) => !sees(T, from, onHead(p), slack)).map(([w]) => w);
      const eyes = hid.filter((w) => w !== 'the mouth'); if (eyes.length) fault(`${c.what}: ${eyes.join(' and ')} cannot be seen`); if (hid.length > eyes.length) silent.push(c.what);
    }
    if (c.holds) {
      const b = new THREE.Box3().setFromObject(stage.props.get('ball').holder); const m = b.getCenter(new THREE.Vector3()).toArray(); const rad = b.getSize(new THREE.Vector3()).x / 2;
      for (const s of ['L', 'R']) if (!limp.has(s)) { const gap = Math.min(...handPoints(T, s, 400).map((p) => Math.hypot(...p.map((v, k) => v - m[k])) - rad)); if (gap > 0.05 * H) fault(`${c.what}: hand ${s} is ${pc(gap / H)} of the height away from the ball`); }
      const dots = Array.from({ length: 24 }, (_, i) => { const y = 1 - (i + 0.5) / 12; const q = Math.sqrt(1 - y * y); const f = i * 2.4; return [m[0] + Math.cos(f) * q * rad, m[1] + y * rad, m[2] + Math.sin(f) * q * rad]; }).filter((p) => p.reduce((s, v, k) => s + (v - m[k]) * (from[k] - m[k]), 0) > 0);
      const seen = dots.filter((p) => sees(T, from, p, 0.25 * rad)).length / dots.length; if (seen < 0.35) fault(`${c.what}: only ${pc(seen)} of the ball can be seen`);
    }
  }
  if (silent.length) notes.push(`the mouth is behind something in: ${silent.join(', ')}. With a trunk or a beard that may be meant`);
  if (o.numbers) return finish();
  const movie = C.Movie.parse({ title: 'kit', fps: 24, width: 380, height: 380, scenes: [scene], subtitles: [] });
  finish(await sheet(movie, moments, { 'floor.glb': flatGround(), 'it.glb': made.file, 'ball.glb': ball.file }, 4, [0, 4, 8, 12].map((k) => cells.slice(k, k + 4).map((c) => c.what).join(' | '))));
}

// --- A place -------------------------------------------------------------------------------------------------------
async function checkPlace() {
  if (!o.model && missing('place', name).some((m) => m.includes('make_environment'))) return finish();
  const made = o.model ? { file: path.resolve(o.model) } : await setOf(name); const r = await inspectGlb(made.file); for (const e of r.errors) fault(`the file: ${e}`); if (!r.ok) return finish();
  if (r.triangles > 400_000) fault(`${r.triangles} triangles; the studio refuses more than 400000`); else if (r.triangles > 300_000) notes.push(`${r.triangles} triangles is close to the limit of 400000, and a design may ask for more plants`);
  const a = await asset(made.file); const { SURFACES } = await load('src/surfaces.ts'); const mats = new Set(); a.root.traverse((m) => { if (m.isMesh) for (const x of [m.material].flat()) mats.add(x.name); });
  const CARPET = /^(grass|(meadow_)?flowers)/i; const carpet = (m) => [m.name, m.parent?.name ?? '', m.geometry.name].some((n) => CARPET.test(n)); const T = triangles(a.root, (m) => !carpet(m)); const nameOf = (h) => { const m = T.meshes[h.mesh].mesh; return m.name || m.parent?.name || 'something'; };
  facts.push(`${r.triangles} triangles, ${(r.bytes / 1e6).toFixed(1)} MB, ${r.size[0]} x ${r.size[2]} m`, `materials: ${[...mats].sort().join(', ')}`, `with photographed surfaces: ${[...mats].filter((m) => m in SURFACES).join(', ') || 'none'}`);
  // The stage: flat, empty and without holes.
  let holes = 0; const rough = []; const blocked = new Map();
  for (let x = -6; x <= 6; x += 0.5) for (let z = -4; z <= 4; z += 0.5) {
    const h = first(T, [x + 0.003, 2.4, z + 0.007], [x + 0.003, -1, z + 0.007]); if (!h) { holes++; continue; } const y = 2.4 - h.far; const inner = Math.abs(x) <= 5 && Math.abs(z) <= 3.5; // a river begins at the rim
    if (y > 0.15 && inner) { const n = nameOf(h); blocked.set(n, [...(blocked.get(n) ?? []), [x, z, y]]); } else if (inner && (y < -0.06 || (y > 0.08 && y <= 0.15))) rough.push([x, z, y]);
  }
  if (holes) fault(`the stage has no ground at ${holes} of 425 places`); if (rough.length) fault(`the stage is not flat at ${rough.length} places, such as x ${rough[0][0]}, z ${rough[0][1]}: ${round(rough[0][2])} m`);
  for (const [n, l] of blocked) fault(`"${n}" stands on the stage at x ${l[0][0]}, z ${l[0][1]}, where characters walk`);
  // The cameras of the studio, with one small and one large figure at the places where stories happen.
  const indoors = new RegExp(`const SUN = \\{.*\\b${name}: 'interior'`).test(text(DESIGN));
  let looks = 0; const lost = new Map(); const spots = [[0, 0], [-4, 1], [4, 1], [-2, -2.5], [2, 3]]; const types = ['wide', 'medium', 'close-up', 'low-angle', 'high-angle', 'tracking'];
  for (const h of [0.7, 1.7]) for (const [k, [x, z]] of spots.entries()) for (const [j, type] of types.entries()) {
    const board = { type, subject: 'it', duration: 3, movement: 'static', purpose: '', transition: { type: 'cut', duration: 0 }, actors: [{ id: 'it', animation: 'idle', from: [x, 0, z], to: [x, 0, z], rotationY: 0 }], props: [] }; const c = G.planCamera(board, { it: h }, k + j, { it: 0.7 }); const eye = c.position; looks++;
    const say = (what) => lost.set(what, [...(lost.get(what) ?? []), `${type} at x ${x}, z ${z}`]); const under = first(T, [eye[0], eye[1] + 0.001, eye[2]], [eye[0], eye[1] - 60, eye[2]]); if (under && under.far < 0.05) say(`the camera touches "${nameOf(under)}"`);
    for (const s of [0.15, 0.5, 0.7]) { const b = first(T, eye, [x, s * h, z], 0.97); if (b) { say(`"${nameOf(b)}" stands before the figure`); break; } }
    // Below the horizon there must be ground everywhere in the picture.
    const f = new THREE.Vector3(...c.target).sub(new THREE.Vector3(...eye)).normalize(); const right = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize(); const up = new THREE.Vector3().crossVectors(right, f); const half = 18 / c.focalLength;
    if (type === 'wide' || type === 'high-angle') for (const u of [-0.95, -0.5, 0, 0.5, 0.95]) for (const v of [-0.95, -0.4, 0.2]) { const d = f.clone().addScaledVector(right, u * half).addScaledVector(up, v * half * 9 / 16).normalize(); if (d.y > -0.06) continue; if (!first(T, eye, d.multiplyScalar(300).toArray().map((q, i) => q + eye[i]))) { say('the world ends inside the picture'); break; } }
  }
  // In a room, whoever looks to the side has a wall behind them, up to the edges of the picture.
  if (indoors) for (const h of [0.7, 1.7]) for (const [x, z] of spots) for (const type of ['medium', 'close-up']) for (const rotationY of [90, -90]) for (const k of [0, 1]) {
    const board = { type, subject: 'it', duration: 3, movement: 'static', purpose: '', transition: { type: 'cut', duration: 0 }, actors: [{ id: 'it', animation: 'idle', from: [x, 0, z], to: [x, 0, z], rotationY }], props: [] }; const c = G.planCamera(board, { it: h }, k, { it: 0.7 }); const eye = c.position; looks++;
    const f = new THREE.Vector3(...c.target).sub(new THREE.Vector3(...eye)).normalize(); const right = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
    if ([-0.95, 0.95].some((u) => { const d = f.clone().addScaledVector(right, u * 18 / c.focalLength).setY(0).normalize(); return !first(T, eye, d.multiplyScalar(60).toArray().map((q, i) => q + eye[i])); })) { const what = 'a look to the side goes past the end of the walls'; lost.set(what, [...(lost.get(what) ?? []), `${type} at x ${x}, z ${z}, turned ${rotationY}`]); }
  }
  for (const [what, l] of lost) fault(`${what} in ${new Set(l).size} of ${looks} camera positions: ${[...new Set(l)].slice(0, 3).join('; ')}`); facts.push(`${looks} camera positions of the studio tried`);
  if (o.numbers) return finish();
  const who = 'rabbit'; const p = await person(who); const h = TALL[who]; const plan = (type, x, z, i, more = {}) => ({ type, subject: 'it', x, z, i, ...more });
  const shots = [plan('wide', 0, 0, 0, { what: 'wide' }), plan('wide', -5, 0, 1, { what: 'left end' }), plan('wide', 5, 0, 0, { what: 'right end' }), plan('close-up', 0, 1, 0, { what: 'close' }), plan('low-angle', 2, 1, 1, { what: 'from below' }), plan('high-angle', -2, 1, 0, { what: 'from above' }),
    plan('wide', 0, 1, 0, { what: 'towards the camera side', camera: { position: [0.8, 1.5, -3.6], target: [0, 0.6, 3], toPosition: [0.8, 1.5, -3.6], toTarget: [0, 0.6, 3], focalLength: 28 } }), plan('wide', 0, -2.5, 0, { what: 'night', light: 'night' }), plan('wide', 0, 0, 0, { what: 'whole place', camera: { position: [0, 9, 17], target: [0, 0.5, -3], toPosition: [0, 9, 17], toTarget: [0, 0.5, -3], focalLength: 24 } })];
  const D = 2; const files = { 'set.glb': made.file, 'it.glb': p.file }; let surfaces; // photographs, when the library has them all
  const lib = path.join(repo, 'library', 'surfaces'); if (Object.values(SURFACES).every((s) => fs.existsSync(path.join(lib, s.id, 'color.jpg')) && fs.existsSync(path.join(lib, s.id, 'normal.jpg')))) { files.surfaces = lib; surfaces = Object.fromEntries(Object.entries(SURFACES).map(([k, s]) => [k, { color: `surfaces/${s.id}/color.jpg`, normal: `surfaces/${s.id}/normal.jpg`, size: s.size, strength: s.strength }])); } else notes.push('the library has no photographed surfaces, so the pictures show smooth ones');
  const scene = C.SceneConfig.parse({ sceneId: 'kit', title: 'kit', duration: shots.length * D, environment: { id: 'set', model: 'set.glb', kind: C.PLACES.includes(name) ? name : 'meadow', colors: COLORS, ...(surfaces ? { surfaces } : {}) }, characters: [{ id: 'it', model: 'it.glb', scale: 1 }], props: [], lighting: { type: indoors ? 'interior' : 'day', shadows: true },
    shots: shots.map((s, i) => { const board = { type: s.type, subject: 'it', duration: D, movement: 'static', purpose: '', transition: { type: 'cut', duration: 0 }, actors: [{ id: 'it', animation: 'idle', from: [s.x, 0, s.z], to: [s.x, 0, s.z], rotationY: 0 }], props: [] }; const { subject: _s, duration: _d, ...rest } = board; return { ...rest, shotId: `s${i}`, start: i * D, end: (i + 1) * D, camera: s.camera ?? G.planCamera(board, { it: h }, s.i, { it: G.faceAt(who) }), ...(s.light ? { lighting: s.light } : {}) }; }) });
  const movie = C.Movie.parse({ title: 'kit', fps: 24, width: 640, height: 360, scenes: [scene], subtitles: [] });
  finish(await sheet(movie, shots.map((_, i) => i * D + 1), files, 3, [0, 3, 6].map((k) => shots.slice(k, k + 3).map((s) => s.what).join(' | '))));
}
