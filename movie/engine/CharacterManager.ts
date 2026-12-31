import * as THREE from 'three';
import type { SceneConfig, Shot, Vec3 } from '../src/contracts.ts';
import { coverAll, type Surfaces } from './Surfaces.ts';
import { Hands } from './Hold.ts';
import type { Asset } from './AssetLoader.ts';
import { AnimationManager, type Layer } from './AnimationManager.ts';
import { RIGHT_ARM, rightIsNear } from '../src/clips.ts';
import { blinkAt, Face, feel, mouthAt } from './Face.ts';

type ActorCue = Shot['actors'][number];
type PropCue = Shot['props'][number];
const BLEND = 0.28; // seconds between two clips
const WAKE = 0.7; // seconds to open the eyes and to get up
const TAU = Math.PI * 2;
/** Movements of one arm: 1 the left, -1 the right. The other one can hold something meanwhile. */
const ONE_ARM: Record<string, 1 | -1> = { wave: 1, wave_r: -1, point: 1 };
const v = (a: Vec3) => new THREE.Vector3(...a);
const dist = (c: { from: Vec3; to: Vec3 }) => Math.hypot(c.to[0] - c.from[0], c.to[2] - c.from[2]);
/** A fixed number from 0 to 1 for a name, so two characters never move in step. */
const seed = (s: string) => ([...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7) % 997) / 997;
const turn = (from: number, to: number, k: number) => { const d = ((((to - from) % TAU) + TAU * 1.5) % TAU) - Math.PI; return from + d * k; };
const smooth = (x: number) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

interface Actor { id: string; holder: THREE.Group; height: number; hands: Hands; anim: AnimationManager; face: Face | null; lines: NonNullable<SceneConfig['speech']> }
interface Prop { id: string; holder: THREE.Group; wings: { node: THREE.Object3D; base: THREE.Euler; side: number }[]; size: number; box: THREE.Box3 }

/** Places and poses characters and props for a moment of a shot. */
export class CharacterManager {
  readonly group = new THREE.Group();
  private actors = new Map<string, Actor>();
  private props = new Map<string, Prop>();
  private scene: SceneConfig;
  private covered: THREE.Material[] = [];

  constructor(scene: SceneConfig, assets: { characters: Asset[]; props: Asset[] }, surfaces: Surfaces = new Map()) {
    this.scene = scene;
    scene.characters.forEach((c, i) => {
      const { root, clips, size } = assets.characters[i];
      const holder = new THREE.Group();
      root.scale.multiplyScalar(c.scale);
      holder.add(root);
      this.group.add(holder);
      const height = Math.max(0.05, size.y * c.scale);
      this.actors.set(c.id, { id: c.id, holder, height, hands: new Hands(root, height), anim: new AnimationManager(root, clips), face: Face.of(root), lines: (scene.speech ?? []).filter((l) => l.id === c.id) });
    });
    scene.props.forEach((p, i) => {
      const { root, size } = assets.props[i];
      const holder = new THREE.Group();
      root.scale.multiplyScalar(p.scale);
      this.covered.push(...coverAll(root, surfaces)); // a tree of the story has the same bark as the trees of the set
      holder.add(root);
      this.group.add(holder);
      root.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(root);
      const wings = ['wing_L', 'wing_R'].flatMap((name) => {
        const node = root.getObjectByName(name);
        if (!node) return [];
        const c = new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3());
        return [{ node, base: node.rotation.clone(), side: Math.sign(c.x) || 1 }];
      });
      this.props.set(p.id, { id: p.id, holder, wings, size: Math.max(size.x, size.y, size.z) * p.scale, box });
    });
  }

  private cue(id: string, shotIndex: number): { cue: ActorCue; index: number } | null {
    for (let i = shotIndex; i >= 0; i--) { const cue = this.scene.shots[i].actors.find((c) => c.id === id); if (cue) return { cue, index: i }; }
    return null;
  }

  /** Where someone is at `t`. Out of shot, they wait where they were last seen. */
  position(id: string, shotIndex: number, t: number): THREE.Vector3 | null {
    for (let i = shotIndex; i >= 0; i--) {
      const shot = this.scene.shots[i];
      const c = shot.actors.find((x) => x.id === id) ?? shot.props.find((x) => x.id === id);
      if (!c) continue;
      const k = i < shotIndex ? 1 : (t - shot.start) / (shot.end - shot.start);
      const p = v(c.from).lerp(v(c.to), Math.min(1, Math.max(0, k)));
      if ('motion' in c && c.motion !== 'none') p.y += this.wobble(c as PropCue, t).y;
      return p;
    }
    return null;
  }

  private facing(id: string, shotIndex: number, t: number): number {
    const found = this.cue(id, shotIndex);
    if (!found) return 0;
    const { cue, index } = found;
    if (cue.rotationY !== undefined) return THREE.MathUtils.degToRad(cue.rotationY);
    if (dist(cue) > 0.05) return Math.atan2(cue.to[0] - cue.from[0], cue.to[2] - cue.from[2]);
    if (cue.lookAt && cue.lookAt !== id) {
      const me = this.position(id, shotIndex, t); const other = this.position(cue.lookAt, shotIndex, t);
      if (me && other && Math.hypot(other.x - me.x, other.z - me.z) > 0.02) return Math.atan2(other.x - me.x, other.z - me.z);
    }
    return index > 0 ? this.facing(id, index - 1, this.scene.shots[index - 1].end) : 0;
  }

  /** Clip time. Steps are counted by distance covered, so feet stay planted at any speed; other clips follow the clock. */
  private clipTime(actor: Actor, shotIndex: number, t: number) {
    const cue = this.cue(actor.id, shotIndex);
    if (!cue) return t;
    const shot = this.scene.shots[cue.index];
    const pace = { walk: 1, run: 2.2 }[cue.cue.animation as string];
    const far = dist(cue.cue);
    if (!pace || far < 0.05 || cue.index !== shotIndex) return t + seed(actor.id) * 3;
    let before = 0;
    for (let i = 0; i < cue.index; i++) { const c = this.scene.shots[i].actors.find((x) => x.id === actor.id); if (c?.animation === cue.cue.animation) before += dist(c); }
    const k = Math.min(1, Math.max(0, (t - shot.start) / (shot.end - shot.start)));
    return (before + far * k) / (actor.height * pace);
  }

  /** The clip to play for a cue: with the right arm when the left one would be hidden behind the body. The same for the whole shot. */
  private clipOf(actor: Actor, name: string, shotIndex: number): string {
    const right = RIGHT_ARM[name]; if (!right || !actor.anim.has(right)) return name;
    const shot = this.scene.shots[shotIndex]; const t = (shot.start + shot.end) / 2; const p = this.position(actor.id, shotIndex, t); if (!p) return name;
    const eye = v(shot.camera.position).lerp(v(shot.camera.toPosition), 0.5); const base = shot.camera.follow && this.position(shot.camera.follow, shotIndex, t); if (base) eye.add(base);
    return rightIsNear(this.facing(actor.id, shotIndex, t), eye.x - p.x, eye.z - p.z) ? right : name;
  }

  private wobble(c: PropCue, t: number) {
    const s = seed(c.id) * TAU;
    if (c.motion === 'flutter') return new THREE.Vector3(Math.sin(t * 1.9 + s) * 0.09, Math.sin(t * 3.1 + s) * 0.07 + Math.sin(t * 7.3 + s) * 0.025, Math.cos(t * 1.4 + s) * 0.07);
    if (c.motion === 'bob') return new THREE.Vector3(0, Math.sin(t * 1.8 + s) * 0.05, 0);
    return new THREE.Vector3();
  }

  update(shotIndex: number, t: number) {
    const shot = this.scene.shots[shotIndex];
    for (const a of this.actors.values()) {
      const found = this.cue(a.id, shotIndex);
      const p = this.position(a.id, shotIndex, t);
      a.holder.visible = !!(found && p);
      if (!found || !p) continue;
      a.holder.position.copy(p);
      const wakes = found.index === shotIndex ? found.cue.wakesAt : undefined;
      const up = wakes === undefined ? 1 : smooth((t - shot.start - wakes * (shot.end - shot.start)) / WAKE); // 0 asleep, 1 awake
      const awake = found.index === shotIndex ? this.clipOf(a, found.cue.animation, shotIndex) : 'idle'; const now = up > 0 ? awake : 'sleep';
      const layers: Layer[] = [{ clip: now, time: this.clipTime(a, shotIndex, t), weight: 1 }];
      let yaw = this.facing(a.id, shotIndex, t);
      if (up < 1) {
        yaw = turn(shotIndex > 0 ? this.facing(a.id, shotIndex - 1, shot.start) : 0, yaw, up);
        if (up > 0) { layers[0].weight = up; layers.push({ clip: 'sleep', time: this.clipTime(a, shotIndex, t), weight: 1 - up }); }
      }
      // Carry the pose over a cut only when the character really continues from the same spot.
      const last = shotIndex > 0 && this.scene.shots[shotIndex - 1].actors.find((c) => c.id === a.id);
      if (last) {
        const here = this.position(a.id, shotIndex, shot.start)!;
        const k = smooth((t - shot.start) / BLEND);
        if (here.distanceTo(v(last.to)) < 0.1 && k < 1 && (up === 0 || up === 1)) {
          const was = this.clipOf(a, last.animation, shotIndex - 1);
          if (was !== now) { layers[0].weight = k; layers.push({ clip: was, time: this.clipTime(a, shotIndex - 1, t), weight: 1 - k }); }
          yaw = turn(this.facing(a.id, shotIndex - 1, shot.start), yaw, k);
        }
      }
      a.holder.rotation.set(0, yaw, 0);
      a.hands.free();
      a.anim.pose(layers);
      if (a.face) { const f = feel(layers, a.lines, t, mouthAt(a.lines, t), blinkAt(seed(a.id), t)); a.face.update(f.mouth, f.blink, f.asleep); }
    }
    for (const p of this.props.values()) {
      const i = this.scene.shots.findLastIndex((s, n) => n <= shotIndex && s.props.some((c) => c.id === p.id));
      p.holder.visible = i >= 0;
      if (i < 0) continue;
      const cue = this.scene.shots[i].props.find((c) => c.id === p.id)!;
      const s = this.scene.shots[i];
      const k = i < shotIndex ? 1 : Math.min(1, Math.max(0, (t - s.start) / (s.end - s.start)));
      p.holder.position.copy(v(cue.from).lerp(v(cue.to), k)).add(this.wobble(cue, t));
      const by = cue.heldBy ? this.actors.get(cue.heldBy) : undefined;
      if (by?.holder.visible) { this.carry(p, by, shotIndex); continue; }
      const away = dist(cue) > 0.05 ? Math.atan2(cue.to[0] - cue.from[0], cue.to[2] - cue.from[2]) : 0;
      if (cue.motion === 'spin') p.holder.rotation.set(0, t * 0.9, 0);
      else if (cue.motion === 'flutter') p.holder.rotation.set(-0.25 + Math.sin(t * 2.3) * 0.12, away + Math.sin(t * 1.1 + seed(p.id) * 6) * 0.35, Math.sin(t * 1.9) * 0.15);
      else p.holder.rotation.set(0, away, 0);
      // About five beats a second, held open a little at the top.
      const flap = cue.motion === 'flutter' ? 0.35 + 0.85 * Math.sin(t * TAU * 4.6 + seed(p.id) * 6) : 0.25;
      for (const w of p.wings) w.node.rotation.set(w.base.x, w.base.y, w.base.z + w.side * flap);
    }
    this.group.updateMatrixWorld(true);
  }

  /** A thing in somebody's hands: before the chest, upright, and turned with them. */
  private carry(p: Prop, a: Actor, shotIndex: number) {
    const now = this.cue(a.id, shotIndex)!; const clip = now.index === shotIndex ? this.clipOf(a, now.cue.animation, shotIndex) : 'idle';
    const half = p.box.getSize(new THREE.Vector3()).multiplyScalar(0.5); const middle = p.box.getCenter(new THREE.Vector3());
    a.holder.updateMatrixWorld(true);
    const hands = a.hands.hold(half, ONE_ARM[clip] ?? 0); p.holder.rotation.set(0, a.holder.rotation.y, 0);
    p.holder.position.copy(hands.sub(middle.applyEuler(p.holder.rotation)));
  }

  /** The point a camera should treat as this subject's centre: its feet for characters, itself for props. */
  height(id: string) { return this.actors.get(id)?.height ?? this.props.get(id)?.size ?? 1; }
  dispose() { for (const a of this.actors.values()) { a.anim.dispose(); a.face?.dispose(); } this.covered.forEach((m) => m.dispose()); }
}
