import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TimelineManager } from '../engine/TimelineManager.ts';
import { CameraManager } from '../engine/CameraManager.ts';
import { CharacterManager } from '../engine/CharacterManager.ts';
import { blinkAt, Face, feel, mouthAt, MOUTHS } from '../engine/Face.ts';
import { SHAPES } from '../../server/src/engines/speech/sounds.js';
import { LOOKS } from '../engine/LightingManager.ts';
import type { Asset } from '../engine/AssetLoader.ts';
import { LIGHTS, SceneConfig, type Movie, type Shot } from '../src/contracts.ts';

const colors = { ground: '#558844', foliage: '#337733', accent: '#ffcc66', water: '#4488aa' };
const shot = (o: Partial<Shot> & Pick<Shot, 'shotId' | 'start' | 'end'>): Shot => ({
  type: 'wide', movement: 'static', purpose: 'test', actors: [], props: [], transition: { type: 'cut', duration: 0 },
  camera: { position: [0, 1, 6], target: [0, 1, 0], toPosition: [0, 1, 6], toTarget: [0, 1, 0], focalLength: 35 }, ...o,
});
const scene = (sceneId: string, shots: Shot[]): SceneConfig => SceneConfig.parse({
  sceneId, title: sceneId, duration: shots.at(-1)!.end, environment: { id: 'set', model: 'set.glb', kind: 'meadow', colors },
  characters: [{ id: 'hero', model: 'hero.glb', scale: 1 }], props: [{ id: 'fly', model: 'fly.glb', scale: 1 }], lighting: { type: 'day', shadows: true }, shots,
});
const film = (scenes: SceneConfig[]): Movie => ({ title: 'T', fps: 24, width: 1600, height: 900, scenes, subtitles: [] });
const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not close to ${b}`);

const box = (h: number): Asset => {
  const root = new THREE.Group(); const body = new THREE.Mesh(new THREE.BoxGeometry(0.4, h, 0.4)); body.name = 'body'; body.position.y = h / 2; root.add(body);
  const clip = (name: string, a: number) => new THREE.AnimationClip(name, 1, [new THREE.NumberKeyframeTrack('body.position[x]', [0, 0.5, 1], [0, a, 0])]);
  return { root, clips: [clip('idle', 0.1), clip('walk', 1)], size: new THREE.Vector3(0.4, h, 0.4) };
};

test('the timeline finds shots across scenes and cuts exactly on frames', () => {
  const tl = new TimelineManager(film([scene('one', [shot({ shotId: 'a', start: 0, end: 1.01 }), shot({ shotId: 'b', start: 1.01, end: 2.5 })]), scene('two', [shot({ shotId: 'c', start: 0, end: 2 })])]));
  near(tl.duration, 4.5);
  assert.equal(tl.at(23 / 24).shot.shotId, 'a');
  assert.equal(tl.at(24 / 24).shot.shotId, 'b', 'a cut at 1.01 s lands on frame 24');
  const c = tl.at(60 / 24);
  assert.equal(c.shot.shotId, 'c'); near(c.t, 0);
  assert.equal(tl.at(99).shot.shotId, 'c');
});

test('camera easing, fades and dissolves are the same in any order', () => {
  const m = film([scene('one', [shot({ shotId: 'a', start: 0, end: 2, movement: 'dolly-in', transition: { type: 'fade', duration: 0.5 } }), shot({ shotId: 'b', start: 2, end: 4, transition: { type: 'dissolve', duration: 1 } }), shot({ shotId: 'c', start: 4, end: 6, transition: { type: 'fade', duration: 1 } })])]);
  const times = [0, 0.25, 1, 1.9, 2.25, 2.5, 3, 3.75, 4, 4.25, 5.9];
  const read = (tl: TimelineManager, t: number) => { const x = tl.at(t); return [x.shot.shotId, x.camera, x.from?.shot.shotId ?? null, x.mix, x.light]; };
  const tl = new TimelineManager(m);
  const forward = times.map((t) => read(tl, t));
  const back = [...times].reverse().map((t) => read(tl, t)).reverse();
  assert.deepEqual(back, forward);
  assert.equal(forward[0][4], 0, 'opens on black');
  near(tl.at(1).camera, 0.5, 1e-3);
  assert.equal(tl.at(2.5).from?.shot.shotId, 'a'); near(tl.at(2.5).mix, 0.5, 1e-3);
  assert.equal(tl.at(3.1).from, null);
  near(tl.at(4).light, 0); assert.ok(tl.at(3.75).light < 1 && tl.at(3.4).light === 1);
});

test('lenses are in millimetres, orbits keep their distance and tracking follows the subject', () => {
  const cams = new CameraManager(16 / 9);
  near(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(cams.fov(50)) / 2) * (16 / 9))), 39.6, 0.05);
  const orbit = shot({ shotId: 'o', start: 0, end: 1, movement: 'orbit', camera: { position: [0, 2, 5], target: [0, 1, 0], toPosition: [5, 2, 0], toTarget: [0, 1, 0], focalLength: 35 } });
  for (const p of [0, 0.3, 0.7, 1]) { cams.update(orbit, p, null); near(Math.hypot(cams.camera.position.x, cams.camera.position.z), 5); }
  const track = shot({ shotId: 't', start: 0, end: 1, movement: 'tracking', camera: { position: [0, 1, 4], target: [0, 1, 0], toPosition: [0, 1, 4], toTarget: [0, 1, 0], focalLength: 35, follow: 'hero' } });
  cams.update(track, 0.5, new THREE.Vector3(3, 0, -1));
  assert.deepEqual(cams.camera.position.toArray(), [3, 1, 3]);
  const zoom = shot({ shotId: 'z', start: 0, end: 1, movement: 'zoom-in', camera: { position: [0, 1, 4], target: [0, 1, 0], toPosition: [0, 1, 4], toTarget: [0, 1, 0], focalLength: 40, toFocalLength: 60 } });
  cams.update(zoom, 0.5, null); near(cams.camera.fov, cams.fov(50)); assert.deepEqual(cams.camera.position.toArray(), [0, 1, 4]);
});

test('characters walk at a steady pace, face where they go and take steps by distance', () => {
  const cue = (from: number[], to: number[], animation: string, extra = {}) => ({ id: 'hero', from, to, animation, ...extra }) as Shot['actors'][number];
  const s = scene('one', [
    shot({ shotId: 'a', start: 0, end: 2, actors: [cue([0, 0, 0], [4, 0, 0], 'walk')], props: [{ id: 'fly', from: [0, 2, 3], to: [0, 2, 3], motion: 'none' }] }),
    shot({ shotId: 'b', start: 2, end: 4, actors: [cue([4, 0, 0], [4, 0, 0], 'idle')] }),
    shot({ shotId: 'c', start: 4, end: 6, actors: [cue([0, 0, 0], [0, 0, 0], 'idle', { lookAt: 'fly' })] }),
  ]);
  const model = box(2);
  const cast = new CharacterManager(s, { characters: [model], props: [box(0.2)] });
  const holder = cast.group.children[0]; const body = model.root.getObjectByName('body')!;
  cast.update(0, 0.5);
  near(holder.position.x, 1); near(holder.rotation.y, Math.PI / 2);
  // 1 m walked by a 2 m character, whose clip covers its own height each second: half a second into the clip.
  near(body.position.x, 1, 1e-5);
  cast.update(1, 3.5);
  near(holder.position.x, 4); near(holder.rotation.y, Math.PI / 2); // keeps looking the way it came
  cast.update(2, 5);
  near(holder.rotation.y, 0);
  const pose = (i: number, t: number) => { cast.update(i, t); return [body.position.x, holder.position.x, holder.rotation.y]; };
  const first = pose(1, 2.1); pose(0, 1.7); pose(2, 5.5);
  assert.deepEqual(pose(1, 2.1), first);
});

test('there is a look for every kind of light', () => { for (const l of LIGHTS) assert.ok(LOOKS[l], l); });

test('mouths follow the line, close between lines and give the same answer in any order', () => {
  assert.deepEqual(Object.keys(MOUTHS).sort(), [...SHAPES].sort(), 'every shape of the sound analysis can be drawn');
  const lines = [{ id: 'hero', at: 1, sec: 1, mouth: [[0, 'rest'], [0.2, 'open'], [0.6, 'closed'], [0.8, 'pucker']] }] as NonNullable<SceneConfig['speech']>;
  near(mouthAt(lines, 0.5).open, 0); near(mouthAt(lines, 1.4).open, 1); near(mouthAt(lines, 1.67).open, 0); assert.ok(mouthAt(lines, 1.88).wide < 0.5); near(mouthAt(lines, 2.5).open, 0);
  const times = Array.from({ length: 120 }, (_, i) => i / 48); const read = () => times.map((t) => mouthAt(lines, t).open); const a = read(); assert.deepEqual([...times].reverse().map((t) => mouthAt(lines, t).open).reverse(), a);
  assert.ok(a.every((x, i) => !i || Math.abs(x - a[i - 1]) < 0.45), 'it moves instead of jumping');
  const b = Array.from({ length: 24 * 60 }, (_, i) => blinkAt(0.3, i / 24)); const shut = b.filter((x, i) => x > 0 && !b[i - 1]).length; assert.ok(shut >= 12 && shut <= 20, `${shut} blinks in a minute`); assert.equal(Math.max(...b), 1);
});

test('some movements have a face of their own, and a speaking mouth keeps to its words', () => {
  const quiet = mouthAt([], 5); const lines = [{ id: 'hero', at: 1, sec: 1, mouth: [[0, 'closed']] }] as NonNullable<SceneConfig['speech']>; const on = (clip: string, weight = 1) => [{ clip, weight }];
  assert.equal(feel(on('walk'), [], 5, quiet, 0.4).mouth, quiet, 'older movements change nothing'); assert.deepEqual(feel(on('sleep'), [], 5, quiet, 0), { mouth: quiet, blink: 1, asleep: true }); assert.equal(feel(on('idle'), [], 5, quiet, 1).asleep, false, 'a blink is not sleep');
  assert.ok(feel(on('surprised'), lines, 5, quiet, 0).mouth.open > 0.55); near(feel(on('surprised'), lines, 1.5, mouthAt(lines, 1.5), 0).mouth.open, 0); near(feel(on('surprised', 0.5), [], 5, quiet, 0).mouth.open, 0.3);
});

test('a face is drawn on the head where the maker says it is, and a model without marks is left alone', () => {
  const model = (marks: object | null) => {
    const root = new THREE.Group(); const head = new THREE.Bone(); head.name = 'head'; head.position.set(0, 1, 0); const jaw = new THREE.Bone(); jaw.name = 'jaw'; jaw.position.set(0, 0, 0.1); head.add(jaw);
    const g = new THREE.BoxGeometry(0.4, 0.4, 0.4); g.translate(0, 1.2, 0); const n = g.attributes.position.count;
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4)); const w = new Float32Array(n * 4); for (let i = 0; i < n; i++) w[i * 4] = 1; g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
    const mesh = new THREE.SkinnedMesh(g); root.add(mesh, head); root.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton([head, jaw])); if (marks) root.userData.landmarks = JSON.stringify(marks);
    return { root, head, jaw };
  };
  assert.equal(Face.of(model(null).root), null); assert.equal(Face.of(model({ hips: [0, 0, 0] }).root), null);
  const { root, head, jaw } = model({ mouth: [0, 1.1, 0.2], mouth_L: [0.05, 1.105, 0.2], eye_L: [0.08, 1.25, 0.18], eye_L_top: [0.08, 1.3, 0.18], jaw: [0, 1, 0.1], jaw_tip: [0, 1, 0.3] });
  const face = Face.of(root)!; const parts = () => { const l: THREE.Mesh[] = []; head.traverse((o) => { if ((o as THREE.Mesh).isMesh) l.push(o as THREE.Mesh); }); return l; }; assert.equal(parts().length, 2);
  face.update(MOUTHS.rest, 0); assert.ok(parts().every((m) => !m.visible));
  face.update(MOUTHS.open, 1); face.update(MOUTHS.open, 1); assert.ok(parts().every((m) => m.visible)); near(2 * Math.acos(jaw.quaternion.w), 0.5, 1e-6);
  root.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(parts()[0]); near(box.min.x, -0.0475, 1e-3); assert.ok(box.min.z > 0.2 && box.max.z < 0.21, 'on the surface'); assert.ok(box.max.y < 1.12 && box.min.y > 1.02);
  head.position.x = 2; root.updateMatrixWorld(true); near(new THREE.Box3().setFromObject(parts()[0]).getCenter(new THREE.Vector3()).x, 2, 1e-3);
  face.update(MOUTHS.rest, 0); near(jaw.quaternion.w, 1); face.dispose(); assert.equal(parts().length, 0);
});
