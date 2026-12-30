// Small helpers shared by the world and the actors
import { THREE, lerp } from './lib/stage.js';
export const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const std = (color, roughness = 0.85, o = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...o });
export const flat = (color, o = {}) => new THREE.MeshLambertMaterial({ color, ...o }); // cheap: for the ground and the distance
export const mesh = (geo, mat, parent, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
export const ball = (r, w = 28, h = 20) => new THREE.SphereGeometry(r, w, h);
export const painted = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
const UP = V3(0, 1, 0);
/** Stretches a cylinder (1 high) from a to b. */
export const link = (m, a, b) => { m.position.copy(a).add(b).multiplyScalar(0.5); const d = b.clone().sub(a), l = Math.max(1e-4, d.length()); m.scale.set(1, l, 1); m.quaternion.setFromUnitVectors(UP, d.divideScalar(l)); };
/** Blends two poses: numbers and arrays of numbers. Missing values come from `rest`. */
export const mixer = (rest) => (a, b, k) => { const o = {}; for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) { const x = a[n] ?? rest[n], y = b[n] ?? rest[n]; o[n] = typeof x === 'number' && typeof y === 'number' ? lerp(x, y, k) : Array.isArray(x) && Array.isArray(y) ? x.map((v, i) => lerp(v, y[i], k)) : k < 0.5 ? x : y; } return o; };
/** A tube that bends from a to b (a neck). */
export function bendTube(rings, sides, material, parent, r0, r1) {
  const geo = new THREE.CylinderGeometry(1, 1, 1, sides, rings, true), m = mesh(geo, material, parent); m.frustumCulled = false;
  return (a, dir, b) => { const c = new THREE.QuadraticBezierCurve3(a, a.clone().addScaledVector(dir, a.distanceTo(b) * 0.55), b), pos = geo.attributes.position;
    for (let j = 0; j <= rings; j++) { const u = j / rings, q = c.getPoint(u), t = c.getTangent(u), up = V3(0, 0, 1).cross(t).normalize(), r = lerp(r0, r1, u);
      for (let i = 0; i <= sides; i++) { const th = (i / sides) * Math.PI * 2; pos.setXYZ(j * (sides + 1) + i, q.x + up.x * Math.cos(th) * r, q.y + up.y * Math.cos(th) * r, q.z + Math.sin(th) * r); } }
    pos.needsUpdate = true; geo.computeVertexNormals(); };
}
/** An eye whose +x looks outwards; returns { e, p, lid }. */
export function makeEye(parent, r, irisColor, lidMat, x, y, z, turn) {
  const e = new THREE.Group(); e.position.set(x, y, z); e.rotation.y = turn; parent.add(e);
  mesh(ball(r, 24, 18), std(0xfffaf0, 0.25, { emissive: 0xfff4e0, emissiveIntensity: 0.15 }), e).castShadow = false;
  const p = new THREE.Group(); e.add(p);
  const iris = mesh(ball(r * 0.66, 18, 14), std(irisColor, 0.2), p, r * 0.43, 0, 0), pupil = mesh(ball(r * 0.46, 16, 12), std(0x0a0708, 0.1), p, r * 0.69, 0, 0), spark = mesh(ball(r * 0.14, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), p, r * 1.02, r * 0.24, r * 0.13);
  for (const m of [iris, pupil, spark]) m.castShadow = m.receiveShadow = false;
  const lid = mesh(new THREE.SphereGeometry(r * 1.21, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), lidMat, e); lid.castShadow = false;
  return { e, p, lid };
}
/** lid: 0 open ... 1 closed */
export const setEyes = (eyes, wide, look, lid) => { for (const q of eyes) { q.e.scale.setScalar(wide); q.p.rotation.set(0, look[0], look[1]); q.lid.rotation.z = lerp(1.15, -1.35, lid); } };
