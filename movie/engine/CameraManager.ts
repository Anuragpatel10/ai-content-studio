import * as THREE from 'three';
import type { Shot } from '../src/contracts.ts';

const SENSOR = 36; // millimetres along the long side of the picture
const lerp = THREE.MathUtils.lerp;
const vec = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]);

/** Turns a shot's camera plan into a real camera. */
export class CameraManager {
  readonly camera: THREE.PerspectiveCamera;
  constructor(aspect: number) { this.camera = new THREE.PerspectiveCamera(35, aspect, 0.05, 400); }

  fov(focalLength: number) {
    const long = (2 * Math.atan(SENSOR / 2 / focalLength));
    const { aspect } = this.camera;
    return THREE.MathUtils.radToDeg(aspect >= 1 ? 2 * Math.atan(Math.tan(long / 2) / aspect) : long);
  }

  update(shot: Shot, p: number, subject: THREE.Vector3 | null) {
    const c = shot.camera;
    const target = vec(c.target).lerp(vec(c.toTarget), p);
    let position: THREE.Vector3;
    if (shot.movement === 'orbit') {
      // Swing around the subject at a steady distance, instead of cutting through the arc.
      const a = vec(c.position).sub(vec(c.target)); const b = vec(c.toPosition).sub(vec(c.toTarget));
      const [from, to] = [Math.atan2(a.x, a.z), Math.atan2(b.x, b.z)];
      const d = ((((to - from) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      const angle = from + d * p; const r = lerp(Math.hypot(a.x, a.z), Math.hypot(b.x, b.z), p);
      position = target.clone().add(new THREE.Vector3(Math.sin(angle) * r, lerp(a.y, b.y, p), Math.cos(angle) * r));
    } else position = vec(c.position).lerp(vec(c.toPosition), p);
    if (c.follow && subject) { position.add(subject); target.add(subject); }
    position.y = Math.max(0.08, position.y); // never under the ground
    this.camera.position.copy(position);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(target);
    this.camera.fov = this.fov(lerp(c.focalLength, c.toFocalLength ?? c.focalLength, p));
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
    return target;
  }
}
