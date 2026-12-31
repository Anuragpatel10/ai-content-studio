import * as THREE from 'three';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fitScenes, checkScript, ruleBoards, ruleScript, keepStanding, missingHolds, missingMoves, missingThings } from '../src/agents/story.ts';
import { newestSteps } from '../src/steps.ts';
import { fitVoices, sleepTalk, subtitlesOf } from '../src/agents/staging.ts';
import { AGENTS } from '../src/agents/index.ts';
import { Hands } from '../engine/Hold.ts';
import { across, crowds, cutOff, faceAt, feelsAway, hidden, onScreen, outOfSight, planCamera, settle, sleepOn, sleepsAway, stay, strayThings, together, turnedAway, walksThrough } from '../src/cinematography.ts';
import { grown, lanes, pieces } from '../engine/EnvironmentManager.ts';
import { closest, RIGHT_ARM, rightIsNear } from '../src/clips.ts';
import { AGENT_IDS, CLIPS, MOVES, SceneConfig, Script, sceneFrames, frameCount } from '../src/contracts.ts';
import type { Shot } from '../src/contracts.ts';
import { inspectGlb } from '../src/glb.ts';
import { ambience, mixdown, music, RATE, readWav } from '../src/sound.ts';
import { mouthOf, speechOf } from '../src/speech.ts';
import { inside, slugOf } from '../src/storage.ts';
import { tinyGlb } from './helpers.ts';

const script = fitScenes(ruleScript('Rabbit', 'A cute rabbit walks through a forest, discovers a butterfly and reaches a river.', 'Hindi', 20, 3), 20);
const heights = { rabbit: 1, butterfly: 0.35 };
test('every agent is complete and executable', () => {
  assert.equal(Object.keys(AGENTS).length, 21);
  for (const id of AGENT_IDS) { const a = AGENTS[id]; assert.equal(a.id, id); assert.ok(a.responsibilities.length && a.tools.length && a.retry.attempts >= 1); for (const x of Object.values(a.actions)) { assert.equal(typeof x.run, 'function'); assert.ok(x.input && x.output && x.timeoutMs > 0); } }
});
test('the built-in script is valid, has the asked length and finds the subjects in the brief', () => {
  assert.deepEqual(checkScript(Script.parse(script)), []); assert.equal(script.scenes.reduce((a, s) => a + s.duration, 0), 20); assert.equal(script.cast[0].species, 'rabbit'); assert.deepEqual(script.places.map((p) => p.kind), ['forest', 'river']); assert.equal(script.props[0].kind, 'butterfly');
});
test('script problems are found', () => { const bad = structuredClone(script); bad.scenes[0].place = 'moon'; bad.scenes[1].lines[0].speaker = 'ghost'; assert.equal(checkScript(bad).length, 2); });
test('the production graph has no loops or loose ends', () => {
  const tasks = newestSteps().story(script); const keys = new Set([...tasks.map((t) => t.key), 'plan', 'script', 'assign']); assert.equal(keys.size, tasks.length + 3);
  const done = new Set(['plan', 'script', 'assign']); let left = tasks; const waves: number[] = [];
  while (left.length) { const now = left.filter((t) => t.after!.every((k) => { assert.ok(keys.has(k), `${t.key} → ${k}`); return done.has(k); })); assert.ok(now.length, 'a loop'); now.forEach((t) => done.add(t.key)); waves.push(now.length); left = left.filter((t) => !now.includes(t)); }
  assert.ok(waves[0] >= 4, 'designs start side by side'); for (const t of tasks) assert.ok(AGENTS[t.agentId].actions[t.action], `${t.agentId} ${t.action}`);
  assert.deepEqual([...new Set(tasks.map((t) => t.gate).filter(Boolean))].sort(), ['animation-preview', 'character-3d', 'character-design', 'environment-design', 'final-video']);
});
const shots = ruleBoards(script).scenes.map((s, i) => settle(s.shots, script.scenes[i].duration, heights));
const film = script.scenes.map((s, i): SceneConfig => { let t = 0; return SceneConfig.parse({ sceneId: s.id, title: s.title, duration: s.duration, environment: { id: s.place, model: 'a.glb', kind: 'forest', colors: { ground: '#000000', foliage: '#000000', accent: '#000000', water: '#000000' } }, characters: [{ id: 'rabbit', model: 'r.glb', scale: 1 }], props: [{ id: 'butterfly', model: 'b.glb', scale: 1 }], lighting: { type: 'day', shadows: true }, shots: shots[i].map(({ duration, subject: _s, ...b }, k) => { const start = t; t = k === shots[i].length - 1 ? s.duration : t + duration; return { ...b, shotId: `${s.id}-${k}`, start, end: t, camera: planCamera(shots[i][k], heights, k) }; }) }); });
test('cameras keep their subject in the picture and above the ground, in every shot type and move', () => {
  const cue = { id: 'rabbit', from: [-2, 0, 0] as any, to: [1, 0, 0] as any, animation: 'walk' as const }; const still = { ...cue, from: [0, 0, 0] as any, to: [0, 0, 0] as any, animation: 'idle' as const };
  for (const a of [cue, still, { ...still, rotationY: 180 }, { ...still, animation: 'sit' as const }, { ...still, animation: 'sleep' as const }]) for (const type of ['wide', 'medium', 'close-up', 'extreme-close-up', 'tracking', 'two-shot', 'low-angle', 'high-angle'] as const) for (const movement of MOVES) for (let i = 0; i < 4; i++) {
    const b = { type, movement, purpose: '', duration: 3, subject: 'rabbit', actors: [a], props: [], transition: { type: 'cut' as const, duration: 0 } }; const shot = { ...b, shotId: 's', start: 0, end: 3, camera: planCamera(b, heights, i) } as Shot;
    for (const u of [0, 0.5, 1]) { const p = onScreen(shot, 'rabbit', 1, u); assert.ok(p && Math.abs(p[0]) < 0.95 && Math.abs(p[1]) < 1, `${type} ${movement} ${i} ${u}: ${p}`); }
    if (!shot.camera.follow) assert.ok(shot.camera.position[1] >= 0.2);
  }
});
test('a shot of two shows both faces, wherever the two stand, and moves along when they walk together', () => {
  const actor = (id: string, from: number[], to: number[], more: object = {}) => ({ id, from, to, animation: 'talk', ...more }) as any; const tall = { rabbit: 1, bear: 1.6 }; const cut = { type: 'cut' as const, duration: 0 };
  const plan = (movement: any, actors: any[], props: any[] = []) => { const b = { type: 'two-shot' as const, movement, purpose: '', duration: 3, subject: 'rabbit', actors, props, transition: cut }; return { ...b, shotId: 's', start: 0, end: 3, camera: planCamera(b, { ...tall, fly: 0.3 }, 1) } as Shot; };
  const pairs = [
    [actor('rabbit', [-1, 0, 0], [-1, 0, 0], { lookAt: 'bear' }), actor('bear', [1, 0, 0], [1, 0, 0], { lookAt: 'rabbit' })], [actor('rabbit', [0, 0, 1], [0, 0, 1], { lookAt: 'bear' }), actor('bear', [0, 0, -1.5], [0, 0, -1.5], { lookAt: 'rabbit' })],
    [actor('rabbit', [-3, 0, 0], [0, 0, 0], { animation: 'walk' }), actor('bear', [-4.5, 0, 0.5], [-1.5, 0, 0.5], { animation: 'walk' })], [actor('rabbit', [-4, 0, 0], [-1, 0, 0], { animation: 'walk' }), actor('bear', [1, 0, 0], [1, 0, 0], { rotationY: 0 })],
  ];
  for (const [i, p] of pairs.entries()) for (const movement of MOVES) { const s = plan(movement, p); assert.equal(s.camera.follow, i === 2 ? 'rabbit' : undefined); for (const id of ['rabbit', 'bear'] as const) for (const u of [0, 0.5, 1]) { const at = onScreen(s, id, tall[id], u); assert.ok(at && Math.abs(at[0]) < 1 && Math.abs(at[1]) < 1, `${i} ${movement} ${id} ${u}: ${at}`); } }
  const away = plan('static', [actor('rabbit', [-1, 0, -3], [-1, 0, -3], { rotationY: 180 }), actor('bear', [1, 0, -3], [1, 0, -3], { rotationY: 180 })]); assert.ok(away.camera.position[2] < -3, 'two who look away are seen from the front');
  const fly = plan('static', [actor('rabbit', [0, 0, 0], [0, 0, 0], { lookAt: 'fly' })], [{ id: 'fly', from: [1.5, 1.6, 0], to: [1.5, 1.6, 0], motion: 'flutter' }]); const p = onScreen(fly, 'fly', 0.3, 0.5)!; assert.ok(Math.abs(p[0]) < 0.95 && Math.abs(p[1]) < 0.95, String(p));
  assert.deepEqual(plan('static', [pairs[0][0]]).camera, planCamera({ ...plan('static', [pairs[0][0]]), type: 'medium', duration: 3, subject: 'rabbit' } as any, tall, 1), 'alone it is a medium shot');
});
test('angles look up and down, a zoom moves only the lens, and the camera follows a head that sits lower', () => {
  const b = (type: any, movement: any, animation: any = 'idle') => planCamera({ type, movement, purpose: '', duration: 3, subject: 'rabbit', actors: [{ id: 'rabbit', from: [0, 0, 0], to: [0, 0, 0], animation }], props: [], transition: { type: 'cut', duration: 0 } }, heights, 0);
  const low = b('low-angle', 'static'); const high = b('high-angle', 'static'); assert.ok(low.position[1] < low.target[1] - 0.3 && low.position[1] >= 0.2); assert.ok(high.position[1] > high.target[1] + 1.5);
  const zoom = b('medium', 'zoom-in'); assert.deepEqual([zoom.position, zoom.target], [zoom.toPosition, zoom.toTarget]); assert.ok(zoom.toFocalLength! > zoom.focalLength); assert.equal(b('medium', 'zoom-out').toFocalLength, zoom.focalLength); assert.equal(b('medium', 'dolly-in').toFocalLength, undefined);
  for (const [species, faceSit, faceSleep] of [['rabbit', 0.415, 0.312], ['bear', 0.545, 0.39]] as const) for (const [clip, y] of [['sit', faceSit], ['sleep', faceSleep]] as const) for (const type of ['close-up', 'extreme-close-up'] as const) { // measured on the finished models
    const s = { type, movement: 'static' as const, purpose: '', duration: 3, subject: 'rabbit', actors: [{ id: 'rabbit', from: [0, 0, 0] as any, to: [0, 0, 0] as any, animation: clip }], props: [], transition: { type: 'cut' as const, duration: 0 } };
    const shot = { ...s, shotId: 's', start: 0, end: 3, camera: planCamera(s, heights, 0, { rabbit: faceAt(species) }) } as Shot; const p = onScreen({ ...shot, actors: [{ ...s.actors[0], animation: 'idle' }] }, 'rabbit', 1, 0.5, y)!; assert.ok(Math.abs(p[1]) < 0.55, `${species} ${clip} ${type}: ${p[1]}`);
  }
  assert.ok(faceAt('crocodile') > faceAt('lion'), 'and so do eyes on top of the head');
  assert.ok(faceAt('adult') > faceAt('child'), 'the face of somebody tall sits higher');
  assert.ok(b('close-up', 'static', 'sleep').target[1] < b('close-up', 'static', 'sit').target[1] && b('close-up', 'static', 'sit').target[1] < b('close-up', 'static').target[1]);
});
test('Blender can make every movement, and an older model has a stand-in for each', () => {
  const made = fs.readFileSync(new URL('../workers/blender/animate.py', import.meta.url), 'utf8').match(/^CLIPS = \{[\s\S]*?\}$/m)![0]; assert.deepEqual([...made.matchAll(/'([a-z]+)': \(/g)].map((m) => m[1]).sort(), [...CLIPS].sort());
  const old = ['idle', 'walk', 'run', 'jump', 'talk', 'look', 'sit', 'dance']; for (const c of CLIPS) { const use = closest(c, (n) => old.includes(n))!; assert.ok(old.includes(use)); if (old.includes(c)) assert.equal(use, c); else assert.notEqual(use, 'walk'); }
  assert.equal(closest('sleep', (n) => old.includes(n)), 'sit'); assert.equal(closest('cheer', (n) => n === 'idle'), 'idle'); assert.equal(closest('wave', () => false), null);
});
test('whoever looks at someone turns to them, and the report finds who does not', () => {
  const pair = (type: string, a: object, b: object) => [{ type, movement: 'static', purpose: '', duration: 3, subject: 'rabbit', props: [], transition: { type: 'cut', duration: 0 }, actors: [{ id: 'rabbit', from: [0, 0, 0], to: [0, 0, 0], animation: 'laugh', ...a }, { id: 'fox', from: [-1.5, 0, 1], to: [-1.5, 0, 1], animation: 'laugh', ...b }] }] as any[];
  const shot = (b: any) => ({ ...b, shotId: 's' }) as Shot; const h = { rabbit: 1, fox: 1 };
  const test1 = pair('two-shot', { rotationY: 90, lookAt: 'fox' }, { rotationY: -90, lookAt: 'rabbit' }); assert.equal(turnedAway(shot(test1[0])).length, 2, 'as in the first test film'); const [fixed] = settle(test1, 3, h); assert.deepEqual(turnedAway(shot(fixed)), []); assert.deepEqual(fixed.actors.map((a) => a.rotationY), [undefined, undefined]);
  assert.match(turnedAway(shot(pair('two-shot', { rotationY: 90 }, { rotationY: -90 })[0])).join(), /back to back/); assert.deepEqual(turnedAway(shot(pair('two-shot', { rotationY: 0 }, { rotationY: 0 })[0])), [], 'both to the camera is fine'); assert.deepEqual(turnedAway(shot(pair('wide', { rotationY: 90 }, { rotationY: -90 })[0])), []);
  assert.equal(settle(pair('wide', { rotationY: 45, lookAt: 'nobody' }, {}), 3, h)[0].actors[0].rotationY, 45, 'a direction counts when there is nobody to look at'); assert.equal(settle(pair('wide', { to: [2, 0, 0], rotationY: -90, animation: 'walk' }, {}), 3, h)[0].actors[0].rotationY, undefined, 'nobody walks backwards');
});
test('nobody walks through anybody, and whoever comes to greet stops in front', () => {
  const h = { rabbit: 0.8, fox: 1.1, tree: 3, butterfly: 0.35 }; const shot = (b: any) => ({ ...b, shotId: 's' }) as Shot; const at = (id: string, from: number[], to: number[], animation = 'walk', more = {}) => ({ id, from, to, animation, ...more });
  const board = (actors: any[], props: any[] = []) => ({ type: 'wide', movement: 'static', purpose: '', duration: 3, subject: 'fox', props, transition: { type: 'cut', duration: 0 }, actors }) as any; const rabbit = at('rabbit', [0, 0, 0], [0, 0, 0], 'sleep');
  // As in the second test film: past the sleeping rabbit, then a wave from there.
  const film = [board([rabbit, at('fox', [-3, 0, 0], [0.9, 0, 0])]), board([rabbit, at('fox', [0.9, 0, 0], [0.9, 0, 0], 'wave', { lookAt: 'rabbit' })])]; assert.equal(walksThrough(shot(film[0]), h).length, 1);
  const [one, two] = settle(film, 6, h); const fox = one.actors[1].to; assert.ok(fox[0] < -0.6 && fox[0] > -1.4, `${fox}`); assert.deepEqual([two.actors[1].from, two.actors[1].to, two.actors[1].animation], [fox, fox, 'wave'], 'and stays there'); assert.deepEqual(walksThrough(shot(one), h), []);
  const [by] = settle([board([rabbit, at('fox', [-4, 0, 0], [4, 0, 0])])], 9, h); assert.equal(by.actors[1].to[0], 4, 'who only passes by goes all the way'); assert.ok(Math.abs(by.actors[1].to[2]) >= 0.35); assert.deepEqual(walksThrough(shot(by), h), []);
  const tree = { id: 'tree', from: [0, 0, 0], to: [0, 0, 0], motion: 'none' }; assert.deepEqual(walksThrough(shot(settle([board([at('fox', [-4, 0, 0], [4, 0, 0])], [tree])], 9, h)[0]), h), []);
  const free = board([at('fox', [-2, 0, 0], [0, 0, 0])], [{ id: 'butterfly', from: [0, 1.2, 0], to: [0, 1.2, 0], motion: 'flutter' }]); assert.deepEqual(settle([free], 3, h)[0].actors[0].to, [0, 0, 0], 'a butterfly is no obstacle'); const side = board([at('rabbit', [-2, 0, 0], [1, 0, 0]), at('fox', [-3, 0, 0.7], [0, 0, 0.7])]); assert.deepEqual(settle([side], 4, h)[0].actors.map((a) => a.to), [[1, 0, 0], [0, 0, 0.7]], 'walking side by side stays as it is');
  let seed = 7; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; const p = () => [r() * 8 - 4, 0, r() * 5 - 2.5];
  let before = 0; for (let k = 0; k < 400; k++) { const a = [p(), p(), p(), p()]; const c = [p(), p()]; const l = [board([at('rabbit', a[0], a[0], 'idle'), at('fox', a[1], a[2])], [{ ...tree, from: a[3], to: a[3] }]), board([at('rabbit', a[0], c[0]), at('fox', a[2], c[1])], [{ ...tree, from: a[3], to: a[3] }])];
    if (Math.hypot(a[0][0] - a[1][0], a[0][2] - a[1][2]) < 0.6 || Math.hypot(a[3][0] - a[1][0], a[3][2] - a[1][2]) < 0.8 || Math.hypot(a[3][0] - a[0][0], a[3][2] - a[0][2]) < 0.8) continue;
    before += l.flatMap((x) => walksThrough(shot(x), h)).length; const s = settle(l, 8, h); assert.deepEqual(s.flatMap((x) => walksThrough(shot(x), h)), [], `case ${k}`); for (const x of s) for (const y of x.actors) assert.ok(Math.abs(y.to[0]) <= 6 && Math.abs(y.to[2]) <= 4); assert.deepEqual(s[1].actors.map((y) => y.from), s[0].actors.map((y) => y.to)); }
  assert.ok(before > 50, `${before}`);
});
// As in the third test film.
const cue = (id: string, at: number[], more = {}) => ({ id, from: at, to: at, animation: 'idle', ...more }); const thing = (id: string, at: number[], motion = 'none') => ({ id, from: at, to: at, motion });
const plan = (type: string, subject: string, actors: any[], props: any[] = []) => ({ type, movement: 'static', purpose: '', duration: 3, subject, actors, props, transition: { type: 'cut', duration: 0 } }) as any;
const sizes = { rabbit: 0.8, fox: 1.1, tree: 3, butterfly: 0.35 }; const film3 = (b: any, i = 0) => ({ ...b, shotId: 's', start: 0, end: 3, camera: planCamera(b, sizes, i, { rabbit: faceAt('rabbit') }) }) as Shot;
test('whoever sleeps shows their face, also when they should look at the tree behind them', () => {
  const tree = thing('tree', [-1, 0, -1]); const b = plan('wide', 'rabbit', [cue('rabbit', [-1, 0, 0], { animation: 'sleep', lookAt: 'tree' })], [tree]); assert.match(sleepsAway(film3(b)).join(), /rabbit sleeps with their back/);
  const [s] = settle([b], 3, sizes); assert.deepEqual(sleepsAway(film3(s)), []); assert.equal(s.actors[0].lookAt, undefined); assert.equal(Math.abs(s.actors[0].rotationY!), 45);
  assert.equal(settle([plan('wide', 'rabbit', [cue('rabbit', [0, 0, 0], { animation: 'sleep', lookAt: 'fox' }), cue('fox', [2, 0, 1])])], 3, sizes)[0].actors[0].lookAt, 'fox', 'turned a little to the side is fine');
  assert.equal(settle([plan('wide', 'rabbit', [cue('rabbit', [-1, 0, 0], { lookAt: 'tree' })], [tree])], 3, sizes)[0].actors[0].lookAt, 'tree', 'awake it may look at the tree');
});
test('the camera moves to the side when somebody hides another who does something', () => {
  const b = plan('wide', 'butterfly', [cue('rabbit', [-1, 0, 0], { animation: 'point', lookAt: 'butterfly' }), cue('fox', [0, 0, 1], { animation: 'look', lookAt: 'butterfly' })], [thing('butterfly', [1.2, 1.2, -1], 'flutter')]);
  const old = { ...film3(b, 2), camera: { position: [1.69, 1.137, 2.47], target: [0.25, 0.7, 0], toPosition: [1.69, 1.137, 2.47], toTarget: [0.25, 0.7, 0], focalLength: 28 } } as Shot; assert.match(outOfSight(old, sizes).join(), /fox hides rabbit, who should be seen \(point\)/); assert.deepEqual(outOfSight({ ...old, actors: [cue('rabbit', [-1, 0, 0]), old.actors[1]] as any }, sizes), [], 'who only stands there may be hidden');
  for (const i of [0, 1, 2, 3]) assert.deepEqual(outOfSight(film3(b, i), sizes), []);
  const two = film3(plan('two-shot', 'rabbit', [cue('rabbit', [-1, 0, 0], { animation: 'cheer', lookAt: 'butterfly' }), cue('fox', [0, 0, 1], { animation: 'cheer', lookAt: 'butterfly' })], [thing('butterfly', [1.2, 1.2, -1], 'flutter')])); assert.deepEqual(hidden(two, sizes), []); for (const id of ['rabbit', 'fox', 'butterfly']) { const p = onScreen(two, id, 1, 0.5)!; assert.ok(Math.abs(p[0]) < 1 && Math.abs(p[1]) < 1, `${id} ${p}`); }
  // Any stage: never worse than the sum of what was hidden before, and the subject stays in the picture.
  let seed = 11; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; let blocked = 0; let n = 0;
  for (let k = 0; k < 600; k++) { const p = () => [r() * 6 - 3, 0, r() * 4 - 2]; const [a, c, t] = [p(), p(), p()]; const far = (x: number[], y: number[]) => Math.hypot(x[0] - y[0], x[2] - y[2]); if (far(a, c) < 0.7 || far(a, t) < 0.9 || far(c, t) < 0.9) continue; n++;
    const s = film3(plan(['wide', 'medium', 'two-shot', 'close-up'][k % 4], 'rabbit', [cue('rabbit', a, { animation: 'wave', lookAt: 'fox' }), cue('fox', c, { animation: 'laugh', lookAt: 'rabbit' })], [thing('tree', t)]), k); blocked += outOfSight(s, sizes).length ? 1 : 0; const q = onScreen(s, 'rabbit', 0.8, 0.5, faceAt('rabbit'))!; assert.ok(q && Math.abs(q[0]) < 1 && Math.abs(q[1]) < 1.05, `case ${k}: ${q}`); }
  assert.ok(n > 300 && blocked / n < 0.02, `${blocked} of ${n}`);
});
// As in the fourth test film.
test('friends who watch a butterfly are filmed from the front, and closer when they cheer', () => {
  const fly = thing('butterfly', [1.5, 1.2, -0.5], 'flutter'); const pair = (a: string, b: string) => settle([plan('two-shot', 'rabbit', [cue('rabbit', [-1, 0, 0], { animation: a, lookAt: 'butterfly' }), cue('fox', [0.2, 0, 0], { animation: b, lookAt: 'butterfly' })], [fly])], 3, sizes)[0];
  const far = (s: Shot) => Math.hypot(...s.camera.position.map((x, i) => x - s.camera.target[i])); const point = film3(pair('point', 'look')); const cheer = film3(pair('cheer', 'cheer'));
  for (const s of [point, cheer]) { assert.ok(s.camera.position[2] > 1, `${s.camera.position}`); for (const id of ['rabbit', 'fox']) { const p = onScreen(s, id, sizes[id as 'fox'], 0.5)!; assert.ok(Math.abs(p[0]) < 1 && Math.abs(p[1]) < 1, `${id} ${p}`); } assert.ok(onScreen(s, 'rabbit', 1, 0.5)![0] < onScreen(s, 'fox', 1, 0.5)![0], 'they keep their sides'); }
  const p = onScreen(point, 'butterfly', 0.35, 0.5)!; assert.ok(Math.abs(p[0]) < 1 && Math.abs(p[1]) < 1, `${p}`); assert.ok(far(cheer) < far(point) * 0.9); assert.deepEqual(cheer.actors.map((a) => a.rotationY), [35, 35]); assert.deepEqual(point.actors.map((a) => a.lookAt), ['butterfly', 'butterfly']);
});
test('a sleeper wakes when the visitor is there, not before', () => {
  const lies = cue('rabbit', [-1, 0, 0], { animation: 'sleep' }); const up = cue('rabbit', [-1, 0, 0], { animation: 'sit', lookAt: 'fox' }); const comes = { ...cue('fox', [3, 0, 0], { animation: 'walk' }), to: [0.2, 0, 0] }; const waves = cue('fox', [0.2, 0, 0], { animation: 'wave', lookAt: 'rabbit' });
  const does = (l: any[], asleep: string[] = []) => sleepOn(l, new Set(asleep)).map((b) => b.actors.find((a) => a.id === 'rabbit')!.animation); const w = (...a: any[]) => plan('wide', 'rabbit', a);
  assert.deepEqual(does([w(lies), w(up, comes), w(up, waves)]), ['sleep', 'sleep', 'sit']); assert.deepEqual(does([w(up, comes), w(up, waves)], ['rabbit']), ['sleep', 'sit']);
  assert.deepEqual(does([w(up, comes), w(up, waves)]), ['sit', 'sit'], 'who was awake stays awake'); assert.deepEqual(does([w(lies), w(up), w(up, comes), w(up, waves)]), ['sleep', 'sit', 'sit', 'sit'], 'woke alone'); assert.deepEqual(does([w(lies), w(up, comes)]), ['sleep', 'sit'], 'there must be a shot to wake in');
  const all = stay([{ place: 'a', stands: [], shots: [w(lies)] }, { place: 'a', stands: [], shots: [w(up, comes), w(up, waves)] }], sizes, (l) => l); assert.equal(all[1][0].actors[0].animation, 'sleep', 'also over a change of scene');
});
test('whoever comes to greet speaks when they are there', () => {
  const s = structuredClone(film[0]); s.characters = [{ id: 'rabbit', model: 'a.glb', scale: 1 }, { id: 'fox', model: 'a.glb', scale: 1 }]; s.props = []; s.duration = 7; const cut = { type: 'cut' as const, duration: 0 }; const rabbit = cue('rabbit', [-1, 0, 0]);
  const shot = (n: number, start: number, end: number, actors: any[]) => ({ ...film[0].shots[0], shotId: `s${n}`, start, end, actors, props: [], transition: cut }) as any; const walk = { ...cue('fox', [3, 0, 0], { animation: 'walk' }), to: [0.2, 0, 0] };
  s.shots = [shot(1, 0, 3, [rabbit, walk]), shot(2, 3, 7, [rabbit, cue('fox', [0.2, 0, 0], { animation: 'wave', lookAt: 'rabbit' })])]; const l = (speaker: string, sec: number) => ({ sceneId: s.sceneId, index: 0, speaker, text: 'नमस्ते', file: null, sec }); const at = (...x: any[]) => fitVoices([s], x).placed.map((p) => p.at);
  assert.deepEqual(at(l('fox', 1)), [3.15]); assert.ok(at(l('narrator', 1))[0] < 1, 'the narrator need not wait'); assert.ok(at(l('rabbit', 1))[0] < 1);
  const two = at(l('fox', 1), l('rabbit', 2.4)); assert.ok(two[0] > 2.9 && two[1] >= two[0] + 1.25 && two[1] + 2.4 <= 6.85, `${two}`); const tight = fitVoices([s], [l('fox', 5)]); assert.equal(tight.placed[0].at, tight.scenes[0].shots[0].end + 0.15, 'a full scene gets longer, and nobody speaks on the way'); assert.ok(tight.longer > 1.2 && tight.longer < 1.6 && tight.placed[0].at + 5 <= tight.scenes[0].duration - 0.19, `${tight.longer}`);
});
// As in the fifth test film.
test('whoever wakes is first seen asleep, and says nothing in their sleep', () => {
  const lies = cue('rabbit', [-1, 0, 0], { animation: 'sleep' }); const up = cue('rabbit', [-1, 0, 0], { animation: 'sit', lookAt: 'fox' }); const waves = cue('fox', [0.2, 0, 0], { animation: 'wave', lookAt: 'rabbit' }); const w = (...a: any[]) => plan('two-shot', 'rabbit', a);
  const wakes = (l: any[]) => sleepOn(l, new Set()).map((b) => b.actors[0].wakesAt); assert.deepEqual(wakes([w(lies, waves), w(up, waves), w(up, waves)]), [undefined, 0.45, undefined], 'once'); assert.deepEqual(wakes([w({ ...up, wakesAt: 0.5 }, waves)]), [undefined], 'who did not sleep does not wake');
  const [, woke] = settle(sleepOn([w(lies, waves), w(up, waves)], new Set()), 6, sizes); assert.equal(woke.actors[0].wakesAt, 0.45); assert.equal(woke.actors[0].lookAt, 'fox');
  const s = structuredClone(film[0]); s.characters = [{ id: 'rabbit', model: 'a.glb', scale: 1 }, { id: 'fox', model: 'a.glb', scale: 1 }]; s.props = []; s.duration = 8; const shot = (n: number, start: number, end: number, a: any) => ({ ...film[0].shots[0], shotId: `s${n}`, start, end, actors: [a, waves], props: [], transition: { type: 'cut', duration: 0 } }) as any;
  s.shots = [shot(1, 0, 3, lies), shot(2, 3, 8, { ...up, wakesAt: 0.4 })]; const [l] = fitVoices([SceneConfig.parse(s)], [{ sceneId: s.sceneId, index: 0, speaker: 'rabbit', text: 'नमस्ते', file: null, sec: 1 }]).placed; assert.ok(l.at >= 5.6 && l.at + 1 <= 7.85, `${l.at}`);
});
test('a visitor comes in from the side and is in the picture from head to foot', () => {
  const come = (from: number[], to: number[]) => settle([plan('wide', 'fox', [cue('rabbit', [-1, 0, -2]), { ...cue('fox', from, { animation: 'walk' }), to }])], 3, sizes)[0]; const b = come([3, 0, 2], [0.5, 0, -2]); const fox = b.actors[1];
  assert.ok(fox.from[0] > 2.5 && fox.from[2] < -1, `${fox.from}`); assert.deepEqual(fox.to, [0.5, 0, -2]); for (const i of [0, 1, 2, 3]) for (const u of [0, 0.5, 1]) { const s = film3(b, i); const [head, feet] = [onScreen(s, 'fox', 1.1, u, 1)!, onScreen(s, 'fox', 1.1, u, 0)!]; assert.ok(Math.abs(head[0]) < 1 && head[1] < 1 && feet[1] > -1.001, `${i} ${u} ${head} ${feet}`); }
  assert.deepEqual(come([3, 0, -2], [0.5, 0, -2]).actors[1].from, [3, 0, -2], 'from the side already'); assert.deepEqual(come([3, 0, 3], [4, 0, -3]).actors[1].from, [3, 0, 3], 'who comes to nobody goes as written');
});
test('no plant grows where somebody stands, and plants keep their shape', () => {
  const l = lanes({ shots: [{ ...film3(plan('medium', 'rabbit', [cue('rabbit', [0, 0, 0])])), camera: { position: [0, 1, 4], target: [0, 0.5, 0], toPosition: [0, 1, 4], toTarget: [0, 0.5, 0], focalLength: 45 } }] } as any);
  assert.equal(grown(l, 0, 0), 0); assert.equal(grown(l, 0, 1.3), 0, 'towards the camera'); assert.equal(grown(l, 0, -1), 1); assert.equal(grown(l, 2, 0), 1); const edge = grown(l, 0.6, 0); assert.ok(edge > 0 && edge < 1);
  const at = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [5, 0, 0], [6, 0, 0], [5, 1, 0]]; const pos = { count: at.length, getX: (i: number) => at[i][0], getY: (i: number) => at[i][1], getZ: (i: number) => at[i][2] }; const p = pieces(pos, null); assert.equal(new Set(p.slice(0, 6)).size, 1); assert.equal(new Set(p).size, 2);
});
// As in the film of the hare and the tortoise.
test('nobody says sorry in their sleep: a full scene gets longer, and another scene gives the time', () => {
  const base = structuredClone(film[0]); base.characters = [{ id: 'rabbit', model: 'a.glb', scale: 1 }, { id: 'fox', model: 'a.glb', scale: 1 }]; base.props = []; const fox = cue('fox', [3.8, 0, 0]); const lies = cue('rabbit', [0, 0, 0], { animation: 'sleep' }); const runs = { ...cue('rabbit', [0, 0, 0], { animation: 'run' }), to: [2, 0, 0] }; const there = cue('rabbit', [2, 0, 0], { animation: 'sad', lookAt: 'fox' });
  const scene = (id: string, l: any[]) => SceneConfig.parse({ ...structuredClone(base), sceneId: id, duration: l.at(-1)[1], shots: l.map(([start, end, says, a], i) => ({ ...film[0].shots[0], shotId: `${id}-${i}`, start, end, says, actors: [a, fox], props: [], transition: { type: 'cut', duration: 0 } })) });
  const line = (sceneId: string, index: number, speaker: string, sec: number) => ({ sceneId, index, speaker, text: 'एक', file: null, sec }); const end = scene('b', [[0, 2, [], lies], [2, 3.5, [], runs], [3.5, 6, [0, 1], there], [6, 8, [2], there]]); const words = [line('b', 0, 'rabbit', 1.4), line('b', 1, 'fox', 1.2), line('b', 2, 'narrator', 2.4)];
  const alone = fitVoices([end], words); SceneConfig.parse(alone.scenes[0]); const [, runsIn] = alone.scenes[0].shots; assert.ok(Math.abs(runsIn.end - 3.5) < 0.01 && alone.placed[0].at >= 3.6, `${alone.placed.map((l) => l.at)}`); assert.ok(alone.longer > 0.5 && alone.longer < 2, `${alone.longer}`); assert.deepEqual(sleepTalk(alone.scenes, alone.placed), []);
  const both = fitVoices([scene('a', [[0, 10, [], there]]), end], words); assert.ok(Math.abs(both.longer) < 0.02, `${both.longer}`); assert.ok(both.scenes[0].duration < 9.5); assert.ok(both.placed[0].at >= both.scenes[0].duration + both.scenes[1].shots[1].end); assert.equal(end.duration, 8, 'the scene that came in is not changed');
  assert.equal(sleepTalk([end], [{ ...words[0], at: 1 }]).length, 1); for (const f of [alone, both]) f.scenes.forEach((s) => s.shots.forEach((x, i) => assert.ok(x.end > x.start && (!i || s.shots[i - 1].end === x.start))));
});
test('the camera does not stand right behind somebody small', () => {
  const h = { rabbit: 1, tortoise: 0.6 }; const face = { rabbit: faceAt('rabbit') }; const b = plan('low-angle', 'rabbit', [cue('rabbit', [0.6, 0, 0], { animation: 'point', lookAt: 'tortoise' }), cue('tortoise', [-0.7, 0, 0], { lookAt: 'rabbit' })]);
  const shot = (camera: any) => ({ ...b, shotId: 's', start: 0, end: 3, camera }) as Shot; const old = { position: [-0.9, 0.34, -0.49], target: [0.6, 0.78, 0], toPosition: [-0.9, 0.34, -0.49], toTarget: [0.6, 0.78, 0], focalLength: 20 };
  assert.match(crowds(shot(old), h).join(), /tortoise stands right before the camera/); for (const i of [0, 1, 2, 3]) { const s = shot(planCamera(b, h, i, face)); assert.deepEqual(crowds(s, h), [], `${i}`); const p = onScreen(s, 'rabbit', 1, 0.5, 0.52)!; assert.ok(Math.abs(p[0]) < 1 && Math.abs(p[1]) < 1.05, `${p}`); }
});
test('racers go between the poles of a finish line, and it hides nobody', () => {
  const h = { rabbit: 1, fox: 1.1, end: 2.3 }; const goes = { ...cue('fox', [1, 0, 0.2], { animation: 'walk' }), to: [3.8, 0, 0.2] }; const l = [plan('wide', 'fox', [goes], [thing('end', [2.2, 0, 1.4])]), plan('wide', 'fox', [cue('fox', [3.8, 0, 0.2])], [thing('end', [2.2, 0, 1.4])])]; const open = new Set(['end']);
  const moved = across(l, open); assert.deepEqual(moved.map((b) => b.props[0].from), [[2.2, 0, 0.2], [2.2, 0, 0.2]]); assert.equal(across([l[1]], open)[0], l[1], 'nobody goes through it');
  const [scene] = stay([{ place: 'a', stands: ['end'], shots: moved }], h, (x) => settle(x, 6, h), open); assert.ok(scene.every((b) => b.props[0].open)); assert.deepEqual(scene[0].actors[0].to, [3.8, 0, 0.2], 'nobody walks around it');
  const s = { ...scene[0], shotId: 's', start: 0, end: 3, camera: planCamera(scene[0], h, 0) } as Shot; assert.deepEqual(walksThrough(s, h), []); assert.deepEqual(hidden(s, h), []); const top = onScreen({ ...s, actors: [{ ...s.actors[0], id: 'end', from: [2.2, 0, 0.2], to: [2.2, 0, 0.2] } as any], props: [] }, 'end', 2.3, 0.5, 1)!; assert.ok(Math.abs(top[0]) < 1 && top[1] < 1.02, `${top}`);
  for (const i of [0, 1, 2, 3]) assert.ok(planCamera(scene[0], h, i).position[0] > 3.5, 'the camera is ahead of the winner');
  const one = (action: string, props: string[]) => missingThings({ ...script, props: [{ ...script.props[0], id: 'end', kind: 'finish-line' }], scenes: [{ ...script.scenes[0], action, props }] }); assert.equal(one('Rabbit runs through the finish line.', []).length, 1); assert.deepEqual(one('Rabbit runs through the finish line.', ['end']), []); assert.deepEqual(one('Rabbit eats the last carrot to finish.', []), []);
});
// As in the sixth test film.
test('a single thing that the script names must be in the props', () => {
  const one = (action: string, props: string[] = [], cast = script.cast) => missingThings({ ...script, cast, props: [{ ...script.props[0], id: 'big-tree', kind: 'tree' }], scenes: [{ ...script.scenes[0], action, props }] });
  assert.match(one('Rabbit is curled up asleep beside the big tree, facing the viewer.').join(), /"the big tree" is in the action/); assert.deepEqual(one('Rabbit is asleep beside the big tree.', ['big-tree']), []); assert.equal(one('A butterfly lands on his nose.').length, 1);
  for (const t of ['Rabbit walks between the tall trees', 'They sit near the flowers', 'He leans on a tree trunk', 'The forest is quiet', 'A star-shaped leaf falls']) assert.deepEqual(one(t), [], t); assert.deepEqual(one('The bird hops along.', [], [{ ...script.cast[0], species: 'bird' }]), [], 'a bird that is a character');
});
test('a sentence begins with the shot that shows it, and the picture comes earlier when the words cannot wait', () => {
  const s = structuredClone(film[0]); s.characters = [{ id: 'rabbit', model: 'a.glb', scale: 1 }, { id: 'fox', model: 'a.glb', scale: 1 }]; s.props = []; const fox = cue('fox', [0.6, 0, 0], { animation: 'wave' }); const lies = cue('rabbit', [-0.6, 0, 0], { animation: 'sleep' });
  const film6 = (sec: number, l: any[]) => { const x = { ...structuredClone(s), duration: sec, shots: l.map(([start, end, says, a], i) => ({ ...film[0].shots[0], shotId: `s${i}`, start, end, says, actors: [a, fox], props: [], transition: { type: 'cut', duration: 0 } })) as any }; return SceneConfig.parse(x); };
  const line = (index: number, speaker: string, sec: number) => ({ sceneId: s.sceneId, index, speaker, text: 'एक', file: null, sec }); const up = { ...lies, animation: 'idle', wakesAt: 0.45 };
  const late = film6(9, [[0, 5, [], lies], [5, 9, [0], cue('rabbit', [-0.6, 0, 0], { animation: 'cheer' })]]); const a = fitVoices([late], [line(0, 'narrator', 2)]); assert.deepEqual(a.placed.map((l) => l.at), [5.1]); assert.equal(a.scenes[0].shots[1].start, 5, 'there was time');
  const tight = film6(6, [[0, 3.5, [0], lies], [3.5, 6, [1], up]]); const b = fitVoices([tight], [line(0, 'fox', 1.2), line(1, 'narrator', 2.4)]); const [x, y] = b.scenes[0].shots; SceneConfig.parse(b.scenes[0]); const eyes = y.start + y.actors[0].wakesAt! * (y.end - y.start); const said = b.placed[1].at;
  assert.ok(x.end === y.start && y.start < 3.5 && x.end - x.start >= 1.2, `${y.start}`); assert.ok(Math.abs(eyes - said) < 0.35, `eyes ${eyes}, words ${said}`); assert.ok(said + 2.4 <= 5.81 && said >= b.placed[0].at + 1.2); assert.equal(tight.shots[1].actors[0].wakesAt, 0.45, 'the scene that came in is not changed');
  const plain = film6(6, [[0, 3, undefined, lies], [3, 6, undefined, lies]]); assert.deepEqual(fitVoices([plain], [line(0, 'narrator', 1)]).scenes[0].shots.map((q) => q.start), [0, 3], 'older films stay as they are');
});
test('whoever looks at someone keeps their face on them', () => {
  const [b] = settle([plan('two-shot', 'rabbit', [cue('rabbit', [-0.6, 0, 0], { animation: 'look', lookAt: 'fox' }), cue('fox', [0.6, 0, 0], { animation: 'look', rotationY: 0 })])], 3, sizes); assert.deepEqual(b.actors.map((a) => a.animation), ['idle', 'look'], 'who looks at nobody may look around');
});
// As in the seventh test film.
test('friends who laugh together are seen together, and nobody stands half in a near shot', () => {
  const pair = (type: string, b = 'laugh', x = 0.2) => plan(type, 'rabbit', [cue('rabbit', [-1, 0, 0], { animation: 'laugh', lookAt: 'fox' }), cue('fox', [x, 0, 0], { animation: b, lookAt: 'rabbit' })]); const types = (...l: any[]) => together(l).map((b) => b.type);
  assert.deepEqual(types(pair('close-up')), ['two-shot']); assert.deepEqual(types(pair('two-shot'), pair('close-up')), ['two-shot', 'close-up'], 'seen together already'); assert.deepEqual(types(pair('close-up'), pair('medium')), ['two-shot', 'medium'], 'once is enough');
  assert.deepEqual(types(pair('close-up', 'idle')), ['close-up'], 'only one laughs'); assert.deepEqual(types(pair('close-up', 'laugh', 4)), ['close-up'], 'far from each other');
  let seed = 11; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; let n = 0; let cut = 0; let gone = 0;
  for (let k = 0; k < 500; k++) { const [a, c] = [[r() * 3 - 1.5, 0, r() * 3 - 1.5], [r() * 3 - 1.5, 0, r() * 3 - 1.5]]; if (Math.hypot(a[0] - c[0], a[2] - c[2]) < 0.8) continue; n++; const b = plan('close-up', 'rabbit', [cue('rabbit', a, { animation: 'talk', lookAt: 'fox' }), cue('fox', c, { lookAt: 'rabbit' })]); const s = film3(b, k); cut += cutOff({ ...s, subject: 'rabbit' }, sizes) ? 1 : 0; gone += outOfSight(s, sizes).length; }
  assert.ok(n > 300 && cut / n < 0.12, `${cut} of ${n}`); assert.equal(gone, 0);
});
test('the arrival of a visitor is filmed from near, also when a tree stands far to the side', () => {
  const b = (props: any[]) => settle([plan('wide', 'fox', [cue('rabbit', [-1, 0, 0], { animation: 'sleep' }), { ...cue('fox', [4.5, 0, 0], { animation: 'walk' }), to: [0.2, 0, 0] }], props)], 3, sizes)[0]; const [near, tree] = [b([]), b([thing('tree', [-4, 0, -1])])];
  assert.ok(near.actors[1].from[0] < 2.71, 'a short way'); assert.deepEqual(film3(tree).camera, film3(near).camera); const still = plan('wide', 'rabbit', [cue('rabbit', [-1, 0, 0])], [thing('tree', [-3, 0, -1])]); assert.ok(Math.abs(onScreen(film3(still), 'tree', 3, 0.5)![0]) < 1, 'when nobody walks the tree is in the picture');
});
test('a tree stays where it is while the story stays at the same spot', () => {
  const one = structuredClone(script); one.places = [one.places[0], { ...one.places[0], id: 'other' }]; one.props = [{ ...one.props[0], id: 'tree', kind: 'tree' }, one.props[0]]; const at = one.places[0].id;
  one.scenes = [['tree'], [], [one.props[1].id], []].map((props, i) => ({ ...one.scenes[0], id: `s${i}`, place: i === 3 ? 'other' : at, cast: ['rabbit'], props })); assert.deepEqual(keepStanding(one).scenes.map((x) => x.props), [['tree'], ['tree'], [one.props[1].id, 'tree'], []]); assert.deepEqual(checkScript(keepStanding(one)), []);
  const same = (l: any[]) => l; const s = (shots: any[], place = 'a') => ({ place, stands: ['tree'], shots }); const lies = plan('wide', 'rabbit', [cue('rabbit', [-1, 0, 0])]); const with1 = plan('wide', 'rabbit', [cue('rabbit', [-1, 0, 0])], [thing('tree', [-1, 0, -1])]);
  const trees = (l: any[][]) => l.map((x) => x.map((b) => b.props.find((p: any) => p.id === 'tree')?.from));
  assert.deepEqual(trees(stay([s([lies, with1]), s([lies]), s([plan('wide', 'rabbit', [cue('rabbit', [-1, 0, 0])], [thing('tree', [3, 0, 2])])])], sizes, same)), [[[-1, 0, -1], [-1, 0, -1]], [[-1, 0, -1]], [[-1, 0, -1]]], 'in every shot, and it does not jump');
  assert.deepEqual(trees(stay([s([with1]), s([plan('wide', 'rabbit', [cue('rabbit', [4, 0, 2])])])], sizes, same))[1], [undefined], 'somewhere else in the forest'); assert.deepEqual(trees(stay([s([with1]), s([lies], 'b')], sizes, same))[1], [undefined], 'another place');
  assert.deepEqual(trees(stay([s([with1]), s([plan('wide', 'rabbit', [cue('rabbit', [-1, 0, 0]), cue('fox', [-1, 0, -1])])])], sizes, same))[1], [undefined], 'nobody stands in the tree');
});
test('a movement that the script names must be in the shots', () => {
  const sc = (action: string) => ({ ...script.scenes[0], cast: ['rabbit'], action }); const has = (...l: string[]) => [{ actors: l.map((animation) => ({ animation })) }];
  const cheer = sc('Rabbit points toward it, and both friends look at it, cheer happily together, then laugh together.'); assert.match(missingMoves(cheer, has('point', 'laugh')).join(), /"cheer"/); assert.deepEqual(missingMoves(cheer, has('point', 'cheer', 'laugh')), []);
  assert.equal(missingMoves(sc('Fox stops near Rabbit, and waves one paw.'), has('idle')).length, 1); for (const t of ['The waves of the river sparkle', 'From this point of view the forest is calm', 'A cheerful morning', 'Rabbit walks home']) assert.deepEqual(missingMoves(sc(t), has('walk')), [], t); assert.deepEqual(missingMoves({ ...cheer, cast: [] }, []), []);
});
test('somebody who waves is told from the waves of the river', () => {
  const cast = [{ id: 'mini', name: 'Mini', species: 'mouse' as const }, { id: 'old-bear', name: 'Bholu', species: 'bear' as const }]; const said = (action: string) => missingMoves({ ...script.scenes[0], cast: ['mini', 'old-bear'], action }, [], cast).filter((x) => x.includes('"wave"')).length;
  for (const t of ['The mouse comes to the bear and waves in a friendly way.', 'Mini waves.', 'Bholu waves happily from the bank.', 'The bear smiles, waves and walks off', 'Bholu gives a friendly wave', 'Both friends wave', 'Bholu raises a paw to wave', 'The old bear slowly waves', 'Mini waved at Bholu', 'Mini is waving to Bholu by the waves of the river', 'Mini, standing by the waves, waves back', 'Mini runs to the river and waves', 'With a big wave Mini says goodbye']) assert.equal(said(t), 1, t);
  for (const t of ['The waves of the river sparkle', 'Small waves lap at the shore', 'The waves at the river bank are calm', 'Mini listens to the wind and waves', 'The grass waves in the wind', 'A big wave splashes Bholu', 'Mini does not wave', 'Mini stops waving', 'Bholu watches, and waves splash his feet', 'Bholu sits by the river, waves rolling past', 'Mini jumps in the waves']) assert.equal(said(t), 0, t);
  const moves = (action: string) => missingMoves({ ...script.scenes[0], cast: ['mini'], action }, []).length; assert.equal(moves('Mini laughed'), 1); for (const t of ['Mini sits down without laughing', 'Mini cheers Bholu up']) assert.equal(moves(t), 0, t);
});
test('a wave is made with the arm that the camera sees', () => {
  const made = fs.readFileSync(new URL('../workers/blender/animate.py', import.meta.url), 'utf8'); for (const x of Object.values(RIGHT_ARM)) assert.match(made, new RegExp(`'${x}': \\(`));
  const right = Math.PI / 2; assert.equal(rightIsNear(right, 0, 5), true, 'facing screen right, the right arm is near'); assert.equal(rightIsNear(-right, 0, 5), false); assert.equal(rightIsNear(0, 0, 5), false, 'facing the camera it stays the left one'); assert.equal(rightIsNear(right, 0, -5), false, 'seen from behind the stage');
});
test('characters move without jumps, and the walk fits the distance', () => {
  for (const s of shots) { const at = new Map<string, any>(); for (const b of s) for (const a of b.actors) { if (at.has(a.id)) assert.deepEqual(a.from, at.get(a.id)); at.set(a.id, a.to); } }
  const [b] = settle([{ ...shots[0][0], actors: [{ id: 'rabbit', from: [-6, 0, 0], to: [6, 0, 9], animation: 'walk' }] }], 2, heights); assert.equal(b.actors[0].animation, 'run'); assert.ok(b.actors[0].to[2] <= 4);
  const still = (more: object) => ({ ...shots[0][0], props: [], actors: [{ id: 'rabbit', from: [1, 0, 0] as any, to: [1, 0, 0] as any, animation: 'idle' as const, ...more }] });
  const l = settle([{ ...still({}), actors: [{ id: 'rabbit', from: [-1, 0, 0], to: [1, 0, 0], animation: 'walk' }] }, still({}), still({ rotationY: 10 }), still({})], 12, heights); assert.deepEqual(l.map((x) => x.actors[0].rotationY), [undefined, 90, 10, 10], 'standing still keeps the last direction');
  const cam = planCamera({ ...l[1], type: 'close-up' }, heights, 0); assert.ok(cam.position[0] > 2, 'and the camera goes to where the face is');
});
test('scenes grow only when the voices do not fit, and lines never overlap', () => {
  const l = (sceneId: string, sec: number) => ({ sceneId, index: 0, speaker: 'narrator', text: 'एक दो तीन', file: null, sec });
  const same = fitVoices(film, [l('scene-1', 6.5)]); assert.ok(Math.abs(same.longer) < 0.01); assert.ok(same.scenes[0].duration >= 7.1);
  const more = fitVoices(film, [l('scene-1', 12), l('scene-2', 9), l('scene-2', 3)]); assert.ok(more.longer > 1); more.scenes.forEach((s) => SceneConfig.parse(s));
  more.placed.forEach((p, i) => { if (i) assert.ok(p.at >= more.placed[i - 1].at + more.placed[i - 1].sec); }); assert.equal(subtitlesOf(more.placed)[0].text, 'एक दो तीन');
  const said = [['एक', 0.2, 0.5], ['दो', 0.5, 0.9], ['तीन', 0.9, 1.4]].map(([text, from, to]) => ({ text, from, to })) as { text: string; from: number; to: number }[];
  assert.deepEqual(subtitlesOf([{ ...l('scene-1', 3), at: 10, words: said }]), [{ start: 10.1, end: 11.8, text: 'एक दो तीन' }]); assert.deepEqual(subtitlesOf([{ ...l('scene-1', 3), at: 10, words: said.slice(1) }]), [{ start: 10, end: 13.15, text: 'एक दो तीन' }], 'times for other words are not used');
});
test('frames add up over scenes of uneven length', () => { const m = { fps: 24 as const, scenes: [{ duration: 3.33 }, { duration: 2.01 }, { duration: 1.17 }] as any }; const f = sceneFrames(m); assert.equal(f.reduce((a, x) => a + x.count, 0), frameCount(m)); assert.equal(f[1].first, f[0].count); });
test('a scene file with a gap, an unknown actor or a wrong length is refused', () => {
  const s = structuredClone(film[0]); s.shots[1].start += 0.5; s.shots[0].actors[0].id = 'ghost'; s.duration = 99; const r = SceneConfig.safeParse(s); assert.equal(r.success, false); assert.ok(r.error!.issues.length >= 3);
});
test('GLB check: accepts a good file and explains a bad one', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glb-')); const put = (n: string, b: Buffer) => { fs.writeFileSync(path.join(dir, n), b); return path.join(dir, n); };
  const good = await inspectGlb(put('a.glb', tinyGlb({ clip: true }))); assert.deepEqual([good.ok, good.triangles, good.size, good.clips], [true, 1, [1, 1, 0], [{ name: 'walk', sec: 1 }]]);
  assert.match((await inspectGlb(put('b.glb', tinyGlb().subarray(0, 300)))).errors[0], /bytes long/); assert.match((await inspectGlb(put('c.glb', tinyGlb({ image: { uri: 'skin.png' } })))).errors[0], /Texture image 0 is missing/);
  assert.match((await inspectGlb(put('d.glb', Buffer.from('hello, this is not a model')))).errors[0], /not a GLB/); assert.match((await inspectGlb(path.join(dir, 'none.glb'))).errors[0], /does not exist/); fs.rmSync(dir, { recursive: true });
});
test('sound is the same every time, never clips, and lasts as long as the film', async () => {
  const mix = () => mixdown(3, { voice: [], effects: [], ambience: [{ pcm: ambience('river', 3, 1), at: 0, gain: 0.4 }], music: [{ pcm: music(3, 2), at: 0, gain: 3 }] }); const a = mix(); assert.deepEqual(a, mix());
  const f = path.join(os.tmpdir(), `mix-${process.pid}.wav`); fs.writeFileSync(f, a); const w = await readWav(f); fs.unlinkSync(f); assert.equal(w.pcm.length, 3 * RATE); const peak = w.pcm.reduce((m, x) => Math.max(m, Math.abs(x)), 0); assert.ok(peak > 0.05 && peak <= 0.85, String(peak));
});
test('names are safe and files stay inside the project', () => { assert.equal(slugOf('Rabbit Adventure!'), 'rabbit-adventure'); assert.equal(slugOf('खरगोश'), 'movie'); assert.throws(() => inside({ slug: 'x' }, '../../etc/passwd'), /outside/); });
test('drawings become pictures in their own process, and one that fails is only an error', async () => {
  const { rasterize } = await import('../src/raster.ts');
  const svg = (x: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${x}</svg>`;
  const [a, b] = await rasterize([svg('<rect width="10" height="10" fill="#f00"/>'), svg('')], 32);
  assert.equal(a.readUInt32BE(16), 32); assert.equal(b.toString('latin1', 1, 4), 'PNG');
  await assert.rejects(rasterize(['<svg'], 32), /could not be turned into a picture/);
  // A half-transparent group outside the picture aborts the library. The picture is the same as without that group, also when it is not square.
  const wide = (x: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90" viewBox="10 20 160 90"><rect x="10" y="20" width="80" height="45" fill="#f00"/><circle cx="130" cy="80" r="20" fill="#00f"/>${x}</svg>`;
  const [near, far, plain] = await rasterize([wide('<g opacity=".5"><path d="M250 30h20v20h-20zM280 30h9v9h-9z"/></g>'), wide('<g opacity=".5"><path d="M450 30h20v20h-20zM480 30h9v9h-9z"/></g>'), wide('')], 333);
  const { Resvg } = await import('@resvg/resvg-js'); const pixels = (png: Buffer) => new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="333" height="188"><image width="333" height="188" href="data:image/png;base64,${png.toString('base64')}"/></svg>`).render().pixels;
  const want = pixels(plain); for (const x of [near, far]) { assert.deepEqual([x.readUInt32BE(16), x.readUInt32BE(20)], [plain.readUInt32BE(16), plain.readUInt32BE(20)]); const got = pixels(x); let off = 0; for (let i = 0; i < want.length; i++) if (Math.abs(want[i] - got[i]) > 40) off++; assert.ok(off < want.length * 0.005, `${off} of ${want.length}`); }
});
test('close shots of a long-eared character show the whole face above the subtitle', () => {
  const a = { id: 'rabbit', from: [0, 0, 0] as any, to: [0, 0, 0] as any, animation: 'talk' as const };
  for (const type of ['close-up', 'extreme-close-up'] as const) for (const movement of ['static', 'dolly-in', 'dolly-out', 'orbit'] as const) {
    const b = { type, movement, purpose: '', duration: 3, subject: 'rabbit', actors: [a], props: [], transition: { type: 'cut' as const, duration: 0 } };
    const shot = { ...b, shotId: 's', start: 0, end: 3, camera: planCamera(b, { rabbit: 1 }, 0, { rabbit: faceAt('rabbit') }) } as Shot;
    for (const u of [0, 0.5, 1]) { const mouth = onScreen(shot, 'rabbit', 1, u, 0.45)!; const brow = onScreen(shot, 'rabbit', 1, u, 0.6)!; assert.ok(mouth[1] > -0.62 && brow[1] < 0.8, `${type} ${movement} ${u}: ${mouth[1]} ${brow[1]}`); }
  }
});
test('the providers page marks what a film would use now, and never a paid one by itself', async () => {
  const { markActive } = await import('../src/providers/registry.ts');
  const p = (category: any, id: string, ready: boolean) => ({ category, id, ready } as any);
  const list = (comfy: boolean) => [p('llm', 'claude', true), p('image', 'comfyui', comfy), p('image', 'claude', true), p('image', 'card', true), p('video', 'comfyui', comfy), p('video', 'runway', true), p('voice', 'studio', true), p('voice', 'command', false)];
  const on = (comfy: boolean, want: any) => markActive(list(comfy), { image: 'auto', video: 'auto', voice: 'studio', ...want }).filter((x) => x.active).map((x) => `${x.category}/${x.id}`);
  assert.deepEqual(on(false, {}), ['llm/claude', 'image/claude', 'voice/studio']); assert.deepEqual(on(true, {}), ['llm/claude', 'image/comfyui', 'video/comfyui', 'voice/studio']);
  assert.deepEqual(on(false, { image: 'comfyui', video: 'runway', voice: 'none' }), ['llm/claude', 'image/comfyui', 'video/runway'], 'a named one stays, ready or not');
});

test('mouths come from the sounds, or from the loudness, and only for characters who are in the scene', () => {
  assert.deepEqual(mouthOf([{ shape: 'rest', from: 0 }, { shape: 'open', from: 0.1 }], new Float32Array(10), 48000), [[0, 'rest'], [0.1, 'open']]);
  const pcm = new Float32Array(48000); for (let i = 14400; i < 33600; i++) pcm[i] = 0.4 * Math.sin(i / 20); const m = mouthOf(undefined, pcm, 48000);
  assert.equal(m[0][1], 'rest'); assert.ok(m.some(([t, s]) => s === 'open' && Math.abs(t - 0.3) < 0.07)); assert.equal(m.at(-1)![1], 'rest'); assert.deepEqual(mouthOf(undefined, new Float32Array(48000), 48000), [], 'silence');
  const l = { sceneId: 'scene-2', speaker: 'rabbit', at: 12.5, sec: 1, mouth: m }; const s = { sceneId: 'scene-2', characters: [{ id: 'rabbit', model: 'x', scale: 1 }] };
  assert.deepEqual(speechOf(s, 10, [l, { ...l, speaker: 'narrator' }, { ...l, sceneId: 'scene-1' }, { ...l, mouth: undefined }]), [{ id: 'rabbit', at: 2.5, sec: 1, mouth: m }]);
  const one = structuredClone(film[0]); assert.ok(SceneConfig.parse(one)); assert.equal(SceneConfig.parse(one).speech, undefined, 'older films stay as they are'); assert.equal(SceneConfig.parse({ ...one, speech: [{ id: 'rabbit', at: 0, sec: 1, mouth: [[0, 'open']] }] }).speech!.length, 1);
});

const ids = new Set(['ball', 'lamp']); const big = { ...sizes, ball: 0.35, lamp: 0.5, mouse: 0.5 };
test('a small thing lies where it was left, until somebody takes it or it rolls', () => {
  const at = (x: number, more = {}) => ({ ...thing('ball', [x, 0, 1]), ...more }); const b = (...props: any[]) => plan('wide', 'rabbit', [cue('rabbit', [0, 0, 0]), cue('fox', [1.5, 0, 0])], props);
  const run = (l: any[], start?: Map<string, any>) => settle(l, 3 * l.length, big, { ids, start }).map((x) => x.props[0]);
  assert.deepEqual(run([b(at(1)), b(at(-2)), b(at(3))]).map((p) => p.to), [[1, 0, 1], [1, 0, 1], [1, 0, 1]]); assert.deepEqual(run([b(at(-2))], new Map([['ball', [1, 0, 1]]]))[0].to, [1, 0, 1], 'also from the scene before');
  const [, roll, after] = run([b(at(1)), b(at(1, { to: [3, 0, 1] })), b(at(0))]); assert.deepEqual([roll.from, roll.to, after.to], [[1, 0, 1], [3, 0, 1], [3, 0, 1]]);
  const [, held, , down] = run([b(at(1)), b(at(1, { heldBy: 'fox' })), b(at(1, { heldBy: 'fox' })), b(at(-5))]); assert.equal(held.heldBy, 'fox'); assert.ok(held.to[1] > 0.3 && Math.abs(held.to[0] - 1.5) < 0.4); assert.equal(down.to[1], 0); assert.ok(Math.abs(down.to[0] - 1.5) < 0.5, 'put down beside whoever had it');
  const scenes = [{ place: 'a', stands: [], shots: [b(at(1))] }, { place: 'a', stands: [], shots: [b(at(-2))] }, { place: 'b', stands: [], shots: [b(at(-2))] }]; assert.deepEqual(stay(scenes, big, (l, _i, start) => settle(l, 3, big, { ids, start })).map((x) => x[0].props[0].to[0]), [1, 1, -2]);
});
test('things in hands: said or drawn in the air, one each, not too big, and hands that are full do not clap', () => {
  const run = (actors: any[], ...props: any[]) => settle([plan('medium', actors[0].id, actors, props)], 3, big, { ids })[0]; const fox = (more = {}) => cue('fox', [0, 0, 0], more); const air = thing('ball', [0.1, 0.9, 0]);
  assert.equal(run([fox()], air).props[0].heldBy, 'fox'); assert.equal(run([fox()], { ...air, motion: 'bob' }).props[0].heldBy, undefined); assert.equal(run([fox()], thing('butterfly', [0.1, 0.9, 0])).props[0].heldBy, undefined, 'a butterfly sits where it wants');
  assert.deepEqual(run([fox()], { ...air, from: [3, 0.9, 0], to: [3, 0.9, 0] }).props[0].to, [3, 0, 0], 'nothing hangs in the air');
  const two = run([fox()], { ...thing('ball', [0, 0, 0]), heldBy: 'fox' }, { ...thing('lamp', [0, 0, 0]), heldBy: 'fox' }); assert.deepEqual(two.props.map((p) => p.heldBy), ['fox', undefined]);
  assert.equal(run([cue('mouse', [0, 0, 0])], { ...thing('lamp', [0, 0, 0]), heldBy: 'mouse' }).props[0].heldBy, undefined, 'too big'); assert.equal(run([fox()], { ...air, heldBy: 'nobody' }).props[0].heldBy, 'fox');
  const a = run([fox({ animation: 'clap', lookAt: 'ball' })], { ...air, heldBy: 'fox' }).actors[0]; assert.deepEqual([a.animation, a.lookAt], ['cheer', undefined]);
  const go = run([{ ...fox({ animation: 'walk' }), to: [2, 0, 0] }], { ...air, heldBy: 'fox' }).props[0]; assert.ok(Math.abs(go.to[0] - go.from[0] - 2) < 0.01, 'it goes along');
  const film = (props: any[]) => ({ ...film3(plan('wide', 'fox', [fox()], [])), props }) as Shot; assert.deepEqual(strayThings([film([thing('ball', [1, 0, 0])]), film([{ ...air, heldBy: 'fox' }]), film([thing('ball', [0.3, 0, 0])])], ids), []);
  assert.match(strayThings([film([thing('ball', [1, 0, 0])]), film([thing('ball', [3, 0, 0])]), film([air])], ids).join(), /jumps.*hangs in the air/);
});
test('hands hold a thing before the belly, and a trunk that moves with the head is not the belly', () => {
  const figure = (of: 'head' | 'chest') => {
    const bone = (name: string, x: number, y: number, up?: THREE.Object3D) => { const b = new THREE.Bone(); b.name = name; b.position.set(x, y, 0); up?.add(b); return b; };
    const chest = bone('chest', 0, 0.45); const bones = [chest, bone('head', 0, 0.15, chest)];
    for (const [s, k] of [['L', 1], ['R', -1]] as const) { const upper = bone(`upper_arm_${s}`, 0.1 * k, 0.04, chest); const lower = bone(`lower_arm_${s}`, 0.1 * k, -0.06, upper); bones.push(upper, lower, bone(`hand_${s}`, 0.09 * k, -0.06, lower)); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.4, 0.12, 0, 0.4, 0.4, 0.01, 0.4, 0.4], 3)); // the belly, and twice the tip of the trunk
    const trunk = bones.findIndex((b) => b.name === of); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0, trunk, 0, 0, 0, trunk, 0, 0, 0], 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
    const mesh = new THREE.SkinnedMesh(g); const root = new THREE.Group(); root.add(chest, mesh); root.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones)); return { root, bones };
  };
  const ball = new THREE.Vector3(0.05, 0.05, 0.05); const { root, bones } = figure('head'); const at = new Hands(root, 1).hold(ball, 0); assert.ok(at.z > 0.12 && at.z < 0.2, `before the belly: ${at.z}`);
  root.updateMatrixWorld(true); for (const b of bones.filter((x) => x.name.startsWith('hand_'))) { const d = new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).distanceTo(at); assert.ok(d < 0.07, `${b.name} is at the ball: ${d}`); }
  assert.ok(new Hands(figure('chest').root, 1).hold(ball, 0).z > 0.4, 'what belongs to the body counts');
});
test('a market and a classroom have people talking far away, softly, and the same each time', () => {
  const loud = (p: Float32Array) => Math.sqrt(p.reduce((s, x) => s + x * x, 0) / p.length); const of = (k: Parameters<typeof ambience>[0]) => ambience(k, 4, 5);
  const [market, school, village, room] = (['market', 'school', 'village', 'interior'] as const).map((k) => loud(of(k))); assert.ok(market > village * 1.05 && market < village * 4, `${market} ${village}`); assert.ok(school > room && school < market, `${school} ${room}`);
  for (const k of ['market', 'school'] as const) { assert.ok(of(k).every((x) => Math.abs(x) < 1), `${k} is not too loud`); assert.deepEqual(of(k), of(k)); }
});
test('a script that puts something into hands finds out when nobody holds it', () => {
  const props = [{ ...script.props[0], id: 'red-ball', name: 'Lal Gend', kind: 'ball' as const }, { ...script.props[0], id: 'tree', name: 'Tree', kind: 'tree' as const }];
  const n = (action: string, heldBy?: string) => missingHolds({ ...script.scenes[0], action, props: ['red-ball', 'tree'] }, [{ props: [{ id: 'red-ball', heldBy }] }], props).length;
  for (const t of ['Mini picks up the red ball', 'The bear is holding a big shiny ball', 'She carries the Lal Gend home', 'He hugs his ball']) { assert.equal(n(t), 1, t); assert.equal(n(t, 'fox'), 0, t); }
  for (const t of ['Mini looks at the ball', 'Mini hugs the tree', 'She holds still and watches the ball', 'Mini never picks up the ball', 'They hug and the ball rolls away']) assert.equal(n(t), 0, t);
});
test('a sad scene shows somebody sad, and the thing somebody walks to is in the picture', () => {
  const n = (action: string, animation = 'sit') => missingMoves({ ...script.scenes[0], cast: ['fox'], action }, [{ actors: [{ animation }] }]).length;
  assert.equal(n('Bholu sits alone on the bank, slumped and sad'), 1); assert.equal(n('Bholu sits alone, sad', 'sad'), 0); for (const t of ['Bholu is no longer sad', 'He is not sad']) assert.equal(n(t), 0, t);
  const s = film3(plan('wide', 'fox', [{ ...cue('fox', [-3.2, 0, 0], { animation: 'walk' }), to: [-0.1, 0, 0] }], [thing('ball', [0.5, 0, 0])])); const p = onScreen({ ...s, camera: planCamera(plan('wide', 'fox', s.actors, s.props), big, 0) }, 'ball', 0.35, 0.5)!; assert.ok(Math.abs(p[0]) < 0.9, `${p}`);
});
test('who shows a feeling never has their back to the viewer', () => {
  const back = plan('wide', 'fox', [cue('fox', [0, 0, -3], { animation: 'sad', rotationY: 180 })]); assert.match(feelsAway(film3(back)).join(), /fox has their back/); assert.equal(feelsAway(film3(plan('wide', 'fox', [cue('fox', [0, 0, -3], { rotationY: 180 })]))).length, 0, 'to look at the river is fine');
  const beside = settle([plan('two-shot', 'fox', [cue('fox', [-0.5, 0, 0], { animation: 'laugh', lookAt: 'rabbit' }), cue('rabbit', [0.5, 0, 0], { animation: 'laugh', lookAt: 'fox' })])], 3, sizes)[0]; assert.deepEqual(beside.actors.map((a) => a.lookAt), ['rabbit', 'fox'], 'friends still look at each other');
  let k = 0; let bad = 0; const next = () => { k = (k * 16807 + 11) % 2147483647; return k / 2147483647; };
  for (let i = 0; i < 600; i++) {
    const who = (id: string, x: number) => cue(id, [x + next(), 0, next() * 5 - 3], { animation: ['sad', 'surprised', 'laugh', 'idle', 'cheer'][Math.floor(next() * 5)], ...(next() < 0.5 ? { lookAt: id === 'fox' ? 'rabbit' : 'butterfly' } : { rotationY: next() * 360 }) });
    const b = plan(['wide', 'medium', 'two-shot', 'close-up', 'low-angle'][i % 5], 'fox', [who('fox', -2), who('rabbit', 0.8)], [thing('butterfly', [next() * 6 - 3, 1, next() * 6 - 3], 'flutter')]); const [s] = settle([b], 3, sizes); bad += feelsAway(film3(s, i)).length;
  }
  assert.ok(bad <= 6, `${bad} of 600`);
});
