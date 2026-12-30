// The two runners. Both face +x and stand on their root. A pose is a plain object; missing values come from REST.
import { THREE, lerp } from './lib/stage.js';
import { V3, std, mesh, ball, link, mixer, makeEye, setEyes, painted } from './kit.js';

// ---- Chiku the rabbit ---------------------------------------------------------------------------------------------
export function makeRabbit(scene) {
  const fur = std(0xa67c58, 0.9), light = std(0xfff3e4, 0.92), pink = std(0xf08a90, 0.75), red = std(0xd8331f, 0.7), nose = std(0xe0606c, 0.4), dark = std(0x4a1216, 0.8), brow = std(0x4a2f1e, 0.9), white = std(0xffffff, 0.4);
  const REST = { x: 0, y: 0, z: 0, yaw: 0, tilt: 0, by: 0.62, bx: 0, lean: 0, twist: 0, squash: 1, head: [0.04, 1.16], hp: 0, hy: 0, hr: 0, earR: [0.12, 0.1, 0.1], earL: [0.12, 0.1, 0.1], armR: [0.1, 0.25, 0.3], armL: [0.1, 0.25, 0.3], footR: [0, 0, 0], footL: [0, 0, 0], feetZ: 0.17, lid: 0.12, wide: 1, look: [0, 0], open: 0, smile: 1, brow: [0, 0], flutter: 0 };
  const root = new THREE.Group(), hip = new THREE.Group(), head = new THREE.Group(); scene.add(root); root.add(hip); hip.add(head); root.rotation.order = 'YXZ';
  mesh(ball(1), fur, hip, 0, 0.38, 0).scale.set(0.37, 0.48, 0.36);
  mesh(ball(1), light, hip, 0.12, 0.34, 0).scale.set(0.285, 0.39, 0.28);
  mesh(ball(1), fur, hip, -0.02, 0.08, 0).scale.set(0.36, 0.28, 0.37);
  mesh(ball(0.15), light, hip, -0.4, 0.1, 0);
  mesh(new THREE.TorusGeometry(0.225, 0.075, 12, 28).rotateX(Math.PI / 2), red, hip, 0.01, 0.8, 0);
  const scarf = [0, 1].map((i) => { const g = new THREE.Group(); g.position.set(-0.2, 0.8, 0.07 - i * 0.14); hip.add(g); mesh(ball(1, 14, 10), red, g, -0.22, 0, 0).scale.set(0.26, 0.035, 0.08); return g; });
  // head
  mesh(ball(1, 32, 24), fur, head).scale.set(0.42, 0.4, 0.4);
  for (const s of [1, -1]) { mesh(ball(0.165), light, head, 0.27, -0.12, 0.105 * s); mesh(ball(0.11), pink, head, 0.2, -0.13, 0.285 * s).scale.set(0.8, 0.7, 0.5); }
  mesh(ball(0.12), light, head, 0.25, -0.25, 0);
  mesh(ball(0.058), nose, head, 0.43, -0.035, 0).scale.set(0.8, 0.8, 1.2);
  const mouth = mesh(ball(1, 18, 12), dark, head, 0.325, -0.235, 0), teeth = mesh(new THREE.BoxGeometry(0.035, 0.085, 0.12), white, head, 0.405, -0.215, 0); mouth.castShadow = teeth.castShadow = false;
  const eyes = [1, -1].map((s) => makeEye(head, 0.125, 0x6b3a1c, fur, 0.255, 0.1, 0.17 * s, -0.42 * s));
  const brows = [1, -1].map((s) => { const m = mesh(new THREE.CapsuleGeometry(0.022, 0.13, 4, 10).rotateX(Math.PI / 2), brow, head, 0.345, 0.255, 0.165 * s); m.castShadow = false; return m; });
  const ears = [1, -1].map((s) => { const g = new THREE.Group(); g.position.set(-0.06, 0.32, 0.15 * s); head.add(g); g.rotation.order = 'XZY';
    mesh(ball(1), fur, g, 0, 0.26, 0).scale.set(0.085, 0.33, 0.13); mesh(ball(1), pink, g, 0.035, 0.27, 0).scale.set(0.06, 0.27, 0.085);
    const tip = new THREE.Group(); tip.position.y = 0.48; g.add(tip); mesh(ball(1), fur, tip, 0, 0.2, 0).scale.set(0.075, 0.3, 0.115); mesh(ball(1), pink, tip, 0.032, 0.17, 0).scale.set(0.055, 0.23, 0.075); return { g, tip, s }; });
  // limbs
  const limb = (r0, r1) => new THREE.CylinderGeometry(r1, r0, 1, 16);
  const arms = [1, -1].map((s) => { const g = new THREE.Group(); g.position.set(0.02, 0.66, 0.3 * s); g.rotation.order = 'XZY'; hip.add(g); mesh(ball(0.105), fur, g); const u = mesh(limb(0.085, 0.1), fur, g, 0, -0.17, 0); u.scale.y = 0.34;
    const el = new THREE.Group(); el.position.y = -0.34; g.add(el); mesh(ball(0.088), fur, el); mesh(limb(0.08, 0.088), fur, el, 0, -0.14, 0).scale.y = 0.28; mesh(ball(0.115), light, el, 0, -0.32, 0); return { g, el, s }; });
  const legs = [1, -1].map((s) => { const foot = new THREE.Group(); root.add(foot); mesh(ball(1, 20, 14), light, foot, 0.12, 0.075, 0).scale.set(0.27, 0.085, 0.125);
    return { s, foot, a: mesh(limb(0.1, 0.17), fur, root), b: mesh(limb(0.075, 0.095), fur, root), k: mesh(ball(0.105), fur, root) }; });
  function pose(q) {
    const p = { ...REST, ...q };
    root.position.set(p.x, p.y, p.z); root.rotation.set(0, p.yaw, p.tilt);
    hip.position.set(p.bx, p.by, 0); hip.rotation.set(0, p.twist, -p.lean); hip.scale.set(1 / Math.sqrt(p.squash), p.squash, 1 / Math.sqrt(p.squash)); hip.updateMatrix();
    head.position.set(p.head[0], p.head[1], 0); head.rotation.set(p.hr, p.hy, p.hp, 'YZX');
    ears.forEach((e, i) => { const [a, b, o] = i ? p.earL : p.earR; e.g.rotation.set(o * e.s, 0, a); e.tip.rotation.z = b; });
    arms.forEach((m, i) => { const [a, o, b] = i ? p.armL : p.armR; m.g.rotation.set(-o * m.s, 0, a); m.el.rotation.z = b; });
    setEyes(eyes, p.wide, p.look, p.lid);
    brows.forEach((b, i) => { b.position.y = 0.255 + p.brow[0] * 0.05; b.rotation.x = (i ? -1 : 1) * p.brow[1] * 0.5; }); // brow[1] > 0: worried, < 0: cheeky
    mouth.scale.set(0.09, 0.022 + 0.105 * p.open, 0.05 + 0.055 * p.smile + 0.02 * p.open); mouth.position.y = -0.235 - 0.05 * p.open;
    scarf.forEach((g, i) => { g.rotation.set(0, (i ? -1 : 1) * 0.2, 0.9 * (1 - Math.min(1, p.flutter)) + 0.12 * p.flutter * Math.sin(p.flutterT * 21 + i * 1.3)); });
    for (const l of legs) { const f = l.s > 0 ? p.footR : p.footL, h = V3(-0.02, 0.02, 0.17 * l.s).applyMatrix4(hip.matrix), z = p.feetZ * l.s, ank = V3(f[0] - 0.03, f[1] + 0.1, z), kn = h.clone().lerp(ank, 0.5), gap = h.distanceTo(ank); kn.x += Math.max(0.03, 0.62 - gap) * 0.75; kn.y += Math.max(0, 0.45 - gap) * 0.4;
      l.foot.position.set(f[0], f[1], z); l.foot.rotation.z = f[2]; l.k.position.copy(kn); link(l.a, kn, h); link(l.b, ank, kn); }
  }
  pose({ flutterT: 0 });
  return { root, head, hip, pose: (q) => pose({ flutterT: 0, ...q }), mix: mixer(REST), REST };
}

// ---- Dhiru the tortoise -------------------------------------------------------------------------------------------
export function makeTortoise(scene) {
  const skin = std(0x7fae4a, 0.8), skin2 = std(0x6a9a3c, 0.85), belly = std(0xf0dc9a, 0.8), rimMat = std(0xa8702c, 0.6), dark = std(0x4a1a14, 0.8), blush = std(0xe8a05c, 0.9), brow = std(0x3f5c22, 0.9);
  const REST = { x: 0, y: 0, z: 0, yaw: 0, by: 0.52, pitch: 0, roll: 0, head: [1.2, 1.12], hp: 0, hy: 0, hr: 0, lid: 0.14, wide: 1, look: [0, 0], open: 0, brow: [0.3, 0], walk: 0, step: 1, garland: 0 };
  const shellMap = painted(1024, 512, (g, w, h) => { // u: around, v: from the rim (bottom) to the top
    g.fillStyle = '#5a3412'; g.fillRect(0, 0, w, h);
    const cell = (pts, tone) => { const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cy = pts.reduce((a, q) => a + q[1], 0) / pts.length; ['#8a5a22', '#b27a2e', '#cf9a40', '#e2b659'].forEach((c, i) => { const k = 0.92 - i * 0.21; g.fillStyle = c; g.globalAlpha = i ? 0.9 : 1; g.beginPath(); pts.forEach(([x, y], j) => { const X = cx + (x - cx) * k, Y = cy + (y - cy) * k; j ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.closePath(); g.fill(); }); g.globalAlpha = 1; };
    for (let o = -1; o <= 1; o++) {
      for (let i = 0; i < 20; i++) { const a = (i / 20) * w + o * w, b = ((i + 1) / 20) * w + o * w; cell([[a, h * 0.84], [b, h * 0.84], [b, h], [a, h]]); }
      for (let i = 0; i < 9; i++) { const a = (i / 9) * w + o * w, b = ((i + 1) / 9) * w + o * w, m = (a + b) / 2; cell([[a, h * 0.83], [b, h * 0.83], [b, h * 0.52], [m, h * 0.42], [a, h * 0.52]]); }
      for (let i = 0; i < 9; i++) { const a = ((i + 0.5) / 9) * w + o * w, b = ((i + 1.5) / 9) * w + o * w, m = (a + b) / 2; cell([[a, h * 0.42], [m, h * 0.52], [b, h * 0.42], [b, h * 0.2], [a, h * 0.2]]); }
      for (let i = 0; i < 3; i++) { const a = (i / 3) * w + o * w, b = ((i + 1) / 3) * w + o * w; cell([[a, h * 0.195], [b, h * 0.195], [b, -h * 0.05], [a, -h * 0.05]]); }
    } });
  const root = new THREE.Group(), sh = new THREE.Group(), head = new THREE.Group(); scene.add(root); root.add(sh, head);
  const dome = mesh(new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ map: shellMap, roughness: 0.6, clearcoat: 0.12, clearcoatRoughness: 0.5 }), sh); dome.scale.set(0.92, 0.72, 0.74);
  mesh(new THREE.TorusGeometry(1, 0.085, 12, 48).rotateX(Math.PI / 2), rimMat, sh, 0, 0.0, 0).scale.set(0.93, 1, 0.75);
  mesh(ball(1), belly, sh, 0, -0.02, 0).scale.set(0.86, 0.2, 0.68);
  mesh(new THREE.ConeGeometry(0.09, 0.34, 12).rotateZ(Math.PI / 2 + 0.35), skin, sh, -1.0, -0.06, 0);
  const neck = mesh(new THREE.CylinderGeometry(0.2, 0.245, 1, 24), skin2, root), throat = mesh(ball(0.245), skin2, root);
  mesh(ball(1, 32, 24), skin, head, 0.02, 0, 0).scale.set(0.36, 0.31, 0.32);
  mesh(ball(1, 24, 18), skin, head, 0.19, -0.075, 0).scale.set(0.21, 0.18, 0.24);
  for (const s of [1, -1]) { mesh(ball(0.075), blush, head, 0.17, -0.07, 0.235 * s).scale.set(1, 0.75, 0.5); mesh(ball(0.014, 8, 6), dark, head, 0.392, -0.03, 0.05 * s); }
  const mouth = mesh(ball(1, 18, 12), dark, head, 0.31, -0.14, 0); mouth.castShadow = false;
  const smile = mesh(new THREE.TorusGeometry(0.225, 0.014, 6, 26, Math.PI * 0.94).rotateX(Math.PI / 2).rotateY(Math.PI * 0.47), dark, head, 0.18, -0.06, 0); smile.rotation.z = -0.5; smile.scale.z = 1.05; smile.castShadow = false;
  const eyes = [1, -1].map((s) => makeEye(head, 0.112, 0x4a6b1c, skin2, 0.15, 0.125, 0.185 * s, -0.5 * s));
  const brows = [1, -1].map((s) => { const m = mesh(new THREE.CapsuleGeometry(0.02, 0.11, 4, 10).rotateX(Math.PI / 2), brow, head, 0.225, 0.24, 0.185 * s); m.castShadow = false; return m; });
  const thigh = new THREE.CylinderGeometry(0.17, 0.155, 1, 18);
  const legs = [[0.55, 0.42, 0], [-0.52, 0.42, 0.5], [0.55, -0.42, 0.5], [-0.52, -0.42, 0]].map(([x, z, ph]) => { const foot = mesh(ball(1, 20, 14), skin, root); foot.scale.set(0.21, 0.12, 0.18); return { x, z, ph, foot, leg: mesh(thigh, skin2, root) }; });
  // marigold garland
  const garland = new THREE.Group(); root.add(garland); const petal = [std(0xff8a00, 0.8, { emissive: 0x7a2c00, emissiveIntensity: 0.35 }), std(0xffc21a, 0.8, { emissive: 0x7a4a00, emissiveIntensity: 0.35 })], fl = new THREE.IcosahedronGeometry(0.075, 1);
  for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; mesh(fl, petal[i % 2], garland, 0.04 * Math.cos(a), Math.cos(a) * 0.33, Math.sin(a) * 0.3); }
  function pose(q) {
    const p = { ...REST, ...q };
    root.position.set(p.x, p.y, p.z); root.rotation.set(0, p.yaw, 0);
    const c = p.walk, bob = 0.022 * Math.sin(c * Math.PI * 4) * p.step; sh.position.set(0, p.by + bob, 0); sh.rotation.set(p.roll + 0.035 * Math.sin(c * Math.PI * 2) * p.step, 0, p.pitch); sh.updateMatrix();
    head.position.set(p.head[0], p.head[1] + bob * 1.4, 0); head.rotation.set(p.hr, p.hy, p.hp, 'YZX'); head.updateMatrix();
    const nb = V3(0.7, 0.1, 0).applyMatrix4(sh.matrix); throat.position.copy(nb); link(neck, nb, V3(-0.04, -0.06, 0).applyMatrix4(head.matrix));
    setEyes(eyes, p.wide, p.look, p.lid);
    brows.forEach((b, i) => { b.position.y = 0.24 + p.brow[0] * 0.03; b.rotation.x = (i ? -1 : 1) * p.brow[1] * 0.5; });
    mouth.scale.set(0.09, 0.001 + 0.085 * p.open, 0.12); mouth.visible = p.open > 0.03;
    for (const l of legs) { const f = (((c + l.ph) % 1) + 1) % 1, dx = (f < 0.7 ? lerp(0.2, -0.2, f / 0.7) : lerp(-0.2, 0.2, (f - 0.7) / 0.3)) * p.step, up = f < 0.7 ? 0 : 0.15 * Math.sin(((f - 0.7) / 0.3) * Math.PI) * p.step;
      l.foot.position.set(l.x + dx + 0.03, 0.1 + up, l.z); link(l.leg, V3(l.x + dx, 0.14 + up, l.z), V3(l.x * 0.94, -0.0, l.z * 0.92).applyMatrix4(sh.matrix)); }
    garland.visible = p.garland > 0; garland.position.set(lerp(1.05, 0.86, p.garland), lerp(2.2, 0.6, p.garland), 0); garland.rotation.z = -0.32; garland.scale.setScalar(1.05);
  }
  pose({});
  return { root, head, pose, mix: mixer(REST), REST };
}
/** Distance the tortoise covers in one walk cycle without sliding. */
export const STRIDE = 0.4 / 0.7;
