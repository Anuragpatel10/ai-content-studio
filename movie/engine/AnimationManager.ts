import * as THREE from 'three';

export interface Layer { clip: string; time: number; weight: number }
const NEAR: Record<string, string[]> = { run: ['walk'], walk: ['run'], talk: ['idle'], look: ['idle'], dance: ['jump', 'idle'], jump: ['idle'], sit: ['idle'] };

/** Poses one model from clips at exact times, instead of playing them forward. */
export class AnimationManager {
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  constructor(root: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const c of clips) {
      const action = this.mixer.clipAction(c);
      action.play();
      action.setEffectiveWeight(0);
      this.actions.set(c.name.toLowerCase(), action);
    }
  }

  private find(name: string) {
    for (const n of [name, ...(NEAR[name] ?? []), 'idle']) {
      const hit = this.actions.get(n);
      if (hit) return hit;
    }
    return undefined;
  }
  has(name: string) { return this.actions.has(name); }

  pose(layers: Layer[]) {
    if (!this.actions.size) return;
    const wanted = new Map<THREE.AnimationAction, Layer>();
    for (const l of layers) {
      const a = this.find(l.clip);
      if (!a || l.weight <= 0) continue;
      const same = wanted.get(a);
      wanted.set(a, same ? { ...l, weight: same.weight + l.weight } : l);
    }
    for (const a of this.actions.values()) {
      const l = wanted.get(a);
      const d = a.getClip().duration || 1;
      a.time = l ? ((l.time % d) + d) % d : 0;
      a.setEffectiveWeight(l?.weight ?? 0);
    }
    this.mixer.update(0);
  }

  dispose() { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.mixer.getRoot() as THREE.Object3D); }
}
