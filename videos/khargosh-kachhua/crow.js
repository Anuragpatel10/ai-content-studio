// Kalu the crow from "प्यासा कौआ", unchanged, as a guest: makeCrow(scene) -> { root, pose }
import { THREE, ease, lerp } from './lib/stage.js';
import { V3, std, mesh } from './kit.js';
export function makeCrow(scene) {
// ---- Kalu the crow: a house crow, black with a grey collar. Faces +x; the root is where he stands -----------------
const black = std(0x16161f, 0.42, { side: THREE.DoubleSide }), blue = std(0x232842, 0.38, { side: THREE.DoubleSide }), grey = std(0x5d5a66, 0.75, { side: THREE.DoubleSide }), horn = std(0x2b2a30, 0.35), skin = std(0x3c3940, 0.6);
const crow = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group(); scene.add(crow); crow.add(body, head);
mesh(new THREE.SphereGeometry(1, 32, 24), black, body).scale.set(0.54, 0.37, 0.34);
mesh(new THREE.SphereGeometry(1, 24, 16), black, body, 0.2, 0.05, 0).scale.set(0.34, 0.33, 0.31);
const plume = (len, w) => { const g = new THREE.SphereGeometry(1, 14, 8), a = g.attributes.position; for (let i = 0; i < a.count; i++) { const u = (a.getX(i) + 1) / 2; a.setXYZ(i, u * len, a.getY(i) * 0.022, a.getZ(i) * w * (0.55 + 0.6 * u)); } g.computeVertexNormals(); return g; };
for (let i = 0; i < 5; i++) mesh(plume(0.62, 0.075), i % 2 ? blue : black, body, -0.36, 0.02 + 0.012 * Math.abs(i - 2), (i - 2) * 0.05).rotation.set(0, Math.PI + (i - 2) * 0.13, -0.1, 'YXZ');
const NF = 9, wings = [1, -1].map((side) => { const g = new THREE.Group(); g.position.set(0.16, 0.12, 0.27 * side); g.scale.z = side; body.add(g);
  return { g, cover: mesh(new THREE.SphereGeometry(1, 20, 14), blue, g), f: Array.from({ length: NF }, (_, i) => mesh(plume(0.5 + 0.2 * Math.sin((i / 8) * 2.6), 0.075), i % 2 ? blue : black, g)) }; });
const neckGeo = new THREE.CylinderGeometry(1, 1, 1, 18, 14, true), neck = mesh(neckGeo, grey, crow); neck.frustumCulled = false;
mesh(new THREE.SphereGeometry(0.27, 32, 24), black, head).scale.set(1.06, 1, 0.98);
for (let i = 0; i < 4; i++) mesh(new THREE.ConeGeometry(0.045, 0.24, 8).translate(0, 0.1, 0), black, head, -0.05 - i * 0.05, 0.23 - i * 0.025, (i % 2 - 0.5) * 0.06).rotation.z = 0.7 + i * 0.22;
const beakGeo = (len, r, bend) => { const g = new THREE.ConeGeometry(r, len, 18, 10).rotateZ(-Math.PI / 2).translate(len / 2, 0, 0), a = g.attributes.position; for (let i = 0; i < a.count; i++) { const u = a.getX(i) / len; a.setXYZ(i, a.getX(i), a.getY(i) * 1.1 - bend * u * u, a.getZ(i) * 0.8); } g.computeVertexNormals(); return g; };
mesh(beakGeo(0.5, 0.125, 0.09), horn, head, 0.2, 0.0, 0);
const jaw = new THREE.Group(); jaw.position.set(0.2, -0.055, 0); head.add(jaw); mesh(beakGeo(0.4, 0.085, 0), horn, jaw);
mesh(new THREE.SphereGeometry(1, 12, 8), std(0xc8505a, 0.6), jaw, 0.13, 0.03, 0).scale.set(0.13, 0.02, 0.035);
const lidMat = std(0x34323e, 0.6, { side: THREE.DoubleSide }), white = std(0xfffaf0, 0.25, { emissive: 0xfff4e0, emissiveIntensity: 0.18 }), iris = std(0x0a0708, 0.1), spark = new THREE.MeshBasicMaterial({ color: 0xffffff });
const eyes = [1, -1].map((s) => { const e = new THREE.Group(); e.position.set(0.135, 0.085, 0.168 * s); e.rotation.y = -s * 0.85; head.add(e); // e's +x looks outwards and forwards
  mesh(new THREE.SphereGeometry(0.118, 24, 18), white, e); const p = new THREE.Group(); e.add(p);
  mesh(new THREE.SphereGeometry(0.066, 18, 14), iris, p, 0.068, 0, 0); mesh(new THREE.SphereGeometry(0.018, 8, 6), spark, p, 0.117, 0.03, 0.012);
  const lid = mesh(new THREE.SphereGeometry(0.142, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), lidMat, e); return { e, p, lid }; });
const thigh = new THREE.CylinderGeometry(0.035, 0.085, 1, 12), shank = new THREE.CylinderGeometry(0.024, 0.024, 1, 8), UP = V3(0, 1, 0);
const legs = [1, -1].map((s) => { const foot = new THREE.Group(); crow.add(foot); for (const a of [-0.5, 0, 0.5, Math.PI]) mesh(new THREE.CapsuleGeometry(0.018, 0.13, 4, 8).rotateZ(Math.PI / 2).translate(0.075, 0.02, 0), skin, foot).rotation.y = a; return { s, foot, a: mesh(thigh, black, crow), b: mesh(shank, skin, crow) }; });
const link = (m, a, b) => { m.position.copy(a).add(b).multiplyScalar(0.5); const d = b.clone().sub(a), l = d.length(); m.scale.set(1, l, 1); m.quaternion.setFromUnitVectors(UP, d.divideScalar(l)); };
const ndir = V3(0, 0, 0), nn = V3(0, 0, 0), nx = V3(0, 0, 0), mat4 = new THREE.Matrix4();
const REST = { x: 0, y: 0, z: 0, yaw: 0, by: 0.62, bx: 0, pitch: 0.35, head: [0.5, 1.13, 0], hp: 0, hy: 0, hr: 0, open: 0, lid: 0.12, wide: 1, look: [0, 0], spread: 0, flap: 0, feet: null };
function pose(p) {
  p = { ...REST, ...p };
  crow.position.set(p.x, p.y, p.z); crow.rotation.y = p.yaw;
  body.position.set(p.bx, p.by, 0); body.rotation.z = p.pitch; body.updateMatrix();
  head.position.set(...p.head); head.rotation.set(p.hr, p.hy, p.hp, 'YZX'); head.updateMatrix();
  jaw.rotation.z = -p.open;
  for (const { e, p: pupil, lid } of eyes) { e.scale.setScalar(p.wide); pupil.rotation.set(0, p.look[0], p.look[1]); lid.rotation.z = lerp(0.55, -1.25, p.lid); }
  // neck: a tube from the shoulders to the head
  const a = V3(0.3, 0.1, 0).applyMatrix4(body.matrix), b = V3(-0.05, -0.05, 0).applyMatrix4(head.matrix), dir = V3(1, 0.35, 0).transformDirection(body.matrix);
  const c = new THREE.QuadraticBezierCurve3(a, a.clone().addScaledVector(dir, a.distanceTo(b) * 0.5), b), pos = neckGeo.attributes.position;
  for (let j = 0; j <= 14; j++) { const u = j / 14, q = c.getPoint(u), t = c.getTangent(u), side = V3(0, 0, 1), up = side.clone().cross(t).normalize(), r = lerp(0.29, 0.215, ease.inOutSine(u));
    for (let i = 0; i <= 18; i++) { const th = (i / 18) * Math.PI * 2; pos.setXYZ(j * 19 + i, q.x + up.x * Math.cos(th) * r, q.y + up.y * Math.cos(th) * r, q.z + Math.sin(th) * r); } }
  pos.needsUpdate = true; neckGeo.computeVertexNormals();
  const s = p.spread;
  for (const w of wings) { w.g.rotation.x = -p.flap * s * w.g.scale.z; w.cover.position.set(lerp(-0.1, 0.02, s), lerp(-0.02, 0.02, s), lerp(0.05, 0.3, s)); w.cover.scale.set(lerp(0.3, 0.15, s), lerp(0.2, 0.05, s), lerp(0.08, 0.36, s));
    w.f.forEach((f, i) => { const u = i / (NF - 1), an = lerp(0.12, 1.75, u);
      ndir.set(lerp(-1, -Math.cos(an), s), lerp(-0.28 + 0.34 * u, 0, s), lerp(-0.06, Math.sin(an), s)).normalize(); nn.set(0, s, 1 - s + 0.001).normalize(); nx.copy(ndir).cross(nn).normalize(); nn.copy(nx).cross(ndir).normalize();
      f.quaternion.setFromRotationMatrix(mat4.makeBasis(ndir, nn, nx)); f.position.set(lerp(-0.06 - 0.02 * u, 0.02, s), lerp(-0.13 + 0.2 * u, 0, s), lerp(0.1 - 0.02 * Math.abs(u - 0.5), 0.05 + 0.5 * u, s)); }); }
  for (const l of legs) { const hip = V3(-0.03, -0.24, 0.13 * l.s).applyMatrix4(body.matrix), ft = p.feet ? V3(...p.feet(l.s)) : V3(0, 0, 0.14 * l.s), knee = hip.clone().lerp(ft, 0.42); knee.x -= 0.07; l.foot.position.copy(ft); link(l.a, knee, hip); link(l.b, knee, ft); }
  crow.updateMatrixWorld(true);
}
return { root: crow, pose };
}
