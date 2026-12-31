import * as THREE from 'three';

type V = THREE.Vector3;
interface Arm { side: 1 | -1; upper: THREE.Object3D; lower: THREE.Object3D; hand: THREE.Object3D }

/**
 * Hands that hold something. Worked out while drawing and not from a clip, so that it fits every size of figure and thing, goes with every
 * movement of the body, and also works for characters that were made before.
 */
export class Hands {
  private arms: Arm[] = [];
  private bent: { node: THREE.Object3D; was: THREE.Quaternion }[] = [];
  private chest: THREE.Object3D;
  private toRest: THREE.Matrix4;
  private shoulder: V;
  private long: number;
  private front: number;

  /** `root` is in its resting pose at the origin, looking to +Z. */
  constructor(root: THREE.Object3D, height: number) {
    root.updateMatrixWorld(true);
    const bone = (n: string) => root.getObjectByName(n);
    for (const [s, side] of [['L', 1], ['R', -1]] as const) {
      const [upper, lower, hand] = [bone(`upper_arm_${s}`), bone(`lower_arm_${s}`), bone(`hand_${s}`)];
      if (upper && lower && hand) this.arms.push({ side, upper, lower, hand });
    }
    this.chest = bone('chest') ?? root; this.toRest = this.chest.matrixWorld.clone().invert();
    const a = this.arms[0]; this.shoulder = a ? at(a.upper) : new THREE.Vector3(0.15 * height, 0.5 * height, 0); this.shoulder.x = Math.abs(this.shoulder.x);
    this.long = a ? at(a.upper).distanceTo(at(a.lower)) + at(a.lower).distanceTo(at(a.hand)) : 0.25 * height;
    // How far the belly reaches forward at the height of the hands. What moves with the head, such as an elephant's trunk, is not the belly.
    const head = new Set<string>(); bone('head')?.traverse((o) => { head.add(o.name); });
    let front = 0; const p = new THREE.Vector3(); const y = this.shoulder.y - 0.5 * this.long;
    root.traverse((o) => {
      const m = o as THREE.SkinnedMesh; if (!m.isMesh) return; const n = m.geometry.getAttribute('position').count;
      const which = m.isSkinnedMesh ? m.geometry.getAttribute('skinIndex') : null; const much = m.geometry.getAttribute('skinWeight');
      const ofHead = (i: number) => { let w = 0; if (which) for (let k = 0; k < 4; k++) if (head.has(m.skeleton.bones[which.getComponent(i, k)]?.name)) w += much.getComponent(i, k); return w > 0.5; };
      for (let i = 0; i < n; i++) { if (ofHead(i)) continue; m.getVertexPosition(i, p).applyMatrix4(m.matrixWorld); if (Math.abs(p.x) < 0.12 * height && Math.abs(p.y - y) < 0.5 * this.long) front = Math.max(front, p.z); }
    });
    this.front = Math.min(front, 0.45 * height);
  }

  /** Before the next pose: give the clips their bones back. */
  free() { for (const b of this.bent) b.node.quaternion.copy(b.was); this.bent = []; }

  /** Bend the arms around a thing of this half size, and say where it is. `busy`: the arm that does something else, such as waving. */
  hold(half: V, busy: 1 | -1 | 0): THREE.Vector3 {
    const m = this.chest.matrixWorld.clone().multiply(this.toRest);
    const middle = new THREE.Vector3(-busy * 0.45 * this.shoulder.x, this.shoulder.y - 0.55 * this.long, this.front + half.z * 0.92);
    for (const a of this.arms) {
      if (a.side === busy) continue;
      // Both hands at its sides, or one below it.
      const to = busy ? new THREE.Vector3(middle.x + a.side * half.x * 0.35, middle.y - half.y * 0.85, middle.z) : new THREE.Vector3(a.side * half.x * 0.95, middle.y - half.y * 0.25, middle.z);
      this.reach(a, to.applyMatrix4(m), new THREE.Vector3(a.side * 0.8, -0.6, -0.35).transformDirection(m));
    }
    return middle.applyMatrix4(m);
  }

  private reach(arm: Arm, to: V, bend: V) {
    const s = at(arm.upper); const e = at(arm.lower); const w = at(arm.hand); const a = s.distanceTo(e); const b = e.distanceTo(w);
    const d = to.sub(s); const l = Math.max(Math.abs(a - b) * 1.02 + 1e-4, Math.min(d.length(), (a + b) * 0.985)); d.normalize();
    const out = bend.addScaledVector(d, -bend.dot(d)).normalize(); const c = Math.max(-1, Math.min(1, (a * a + l * l - b * b) / (2 * a * l)));
    const elbow = d.clone().multiplyScalar(a * c).addScaledVector(out, a * Math.sqrt(1 - c * c));
    this.aim(arm.upper, arm.lower, elbow); this.aim(arm.lower, arm.hand, d.multiplyScalar(l).sub(elbow));
  }
  /** Turn a bone so that its child lies in this direction. */
  private aim(node: THREE.Object3D, child: THREE.Object3D, dir: V) {
    this.bent.push({ node, was: node.quaternion.clone() });
    const turn = new THREE.Quaternion().setFromUnitVectors(at(child).sub(at(node)).normalize(), dir.clone().normalize());
    const parent = node.parent!.getWorldQuaternion(new THREE.Quaternion()); const now = node.getWorldQuaternion(new THREE.Quaternion());
    node.quaternion.copy(parent.invert().multiply(turn.multiply(now))); node.updateMatrixWorld(true);
  }
}
const at = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
