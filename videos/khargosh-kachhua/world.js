// The forest and the race track. The path runs along x: start at 0, the napping tree at NAP, the banyan and the finish at FIN.
import { THREE, lerp, rng, clamp01 } from './lib/stage.js';
import { V3, std, flat, mesh, ball, painted } from './kit.js';
export const NAP = 30, FIN = 60;
const R = rng(23), o3 = new THREE.Object3D(), C = (h) => new THREE.Color(h);
const place = (m, i, x, y, z, sx, sy, sz, ry = 0, rx = 0, rz = 0) => { o3.position.set(x, y, z); o3.rotation.set(rx, ry, rz); o3.scale.set(sx, sy, sz); o3.updateMatrix(); m.setMatrixAt(i, o3.matrix); };

export function makeWorld(scene) {
  // ---- sky: three times of day, blended by `tod` (0 morning, 1 noon, 2 evening)
  const SKY = [ // horizon, middle, top, glow colour, sun direction, key colour + strength, sky light, ground light, fill, fog
    { a: [0.62, 0.90, 0.92], b: [0.20, 0.58, 0.95], c: [0.05, 0.28, 0.74], g: [1.0, 0.80, 0.42], sun: [-0.8, 0.45, 0.6], key: 0xffe6bd, k: 3.5, pos: [-4.5, 8, 6], sky: 0xcfeaff, gr: 0x7c9a4c, h: 1.35, fog: 0xa9dfe6 },
    { a: [0.88, 0.92, 0.70], b: [0.34, 0.66, 0.90], c: [0.10, 0.38, 0.76], g: [1.0, 0.92, 0.62], sun: [-0.4, 0.9, 0.6], key: 0xfff2d6, k: 4.3, pos: [-1.5, 11, 4], sky: 0xe6f2ff, gr: 0xa8a24e, h: 1.35, fog: 0xdce6c0 },
    { a: [1.15, 0.52, 0.16], b: [0.86, 0.36, 0.22], c: [0.13, 0.14, 0.38], g: [1.2, 0.55, 0.16], sun: [0.16, 0.13, -1], key: 0xffb06a, k: 3.6, pos: [-5.5, 4.6, 6], sky: 0xc9b2e0, gr: 0x9a6a3c, h: 1.15, fog: 0xe09a68 },
  ];
  const u = { a: { value: V3(0, 0, 0) }, b: { value: V3(0, 0, 0) }, c: { value: V3(0, 0, 0) }, g: { value: V3(0, 0, 0) }, sun: { value: V3(0, 1, 0) }, time: { value: 0 } };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(150, 32, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: u,
    vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 d; uniform vec3 a, b, c, g, sun; uniform float time;
      void main() { vec3 n = normalize(d); float up = max(n.y, 0.0), s = max(dot(n, sun), 0.0);
        vec3 k = mix(a, b, smoothstep(0.0, 0.22, up)); k = mix(k, c, smoothstep(0.14, 0.75, up));
        k += g * (0.20 * pow(s, 10.0) + 0.45 * pow(s, 80.0));
        vec3 q = n - sun * dot(n, sun); k += g * 0.10 * pow(s, 22.0) * (0.5 + 0.5 * sin(atan(q.y, q.x) * 14.0 + time * 0.3));
        k = mix(k, g * 3.0, smoothstep(0.9979, 0.9985, s)); gl_FragColor = vec4(k, 1.0); }` }));
  dome.renderOrder = 1; dome.frustumCulled = false; scene.add(dome);
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), clouds = new THREE.Group(); scene.add(clouds);
  for (const [x, y, z, s] of [[-24, 30, -80, 1], [10, 40, -88, 1.3], [34, 27, -78, 0.9], [-50, 38, -84, 1.2], [60, 36, -84, 1.1]]) for (const [dx, dy, r] of [[-4, 0, 2.6], [0, 0.8, 3.6], [4.2, 0, 2.8], [7, -0.4, 1.7], [-6.6, -0.5, 1.6]]) { const m = mesh(ball(1, 20, 14), cloudMat, clouds, x + dx * s, y + dy * s, z); m.scale.set(r * s * 1.25, r * s * 0.72, 1.5); m.castShadow = m.receiveShadow = false; }

  // ---- ground
  const grassMap = painted(1024, 1024, (g, w, h) => { g.fillStyle = '#7fae45'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1100; i++) { g.fillStyle = ['rgba(60,110,30,.10)', 'rgba(190,215,90,.10)', 'rgba(90,150,50,.12)'][i % 3]; g.beginPath(); g.ellipse(R() * w, R() * h, 12 + R() * 60, 6 + R() * 26, R() * 3, 0, 7); g.fill(); }
    for (let i = 0; i < 5200; i++) { const x = R() * w, y = R() * h; g.strokeStyle = R() < 0.5 ? 'rgba(60,105,28,.35)' : 'rgba(200,225,110,.32)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 6, y - 5 - R() * 8); g.stroke(); } }); grassMap.repeat.set(34, 34);
  const ground = mesh(new THREE.CircleGeometry(170, 64).rotateX(-Math.PI / 2), flat(0xffffff, { map: grassMap }), scene, 30); ground.castShadow = false;
  const dirt = painted(2048, 512, (g, w, h) => { g.clearRect(0, 0, w, h); const edge = (s) => { const y0 = s < 0 ? h * 0.1 : h * 0.9; g.lineTo(s < 0 ? 0 : w, y0); for (let i = 0; i <= 64; i++) { const k = s < 0 ? i / 64 : 1 - i / 64; g.lineTo(k * w, y0 + (Math.sin(k * 6.283 * 5) * 9 + Math.sin(k * 6.283 * 13 + s) * 8 + Math.sin(k * 6.283 * 29) * 4)); } };
    g.fillStyle = 'rgba(150,118,62,.55)'; g.save(); g.translate(0, -h * 0.03); g.scale(1, 1.06); g.beginPath(); edge(-1); edge(1); g.fill(); g.restore(); g.fillStyle = '#d3a567'; g.beginPath(); edge(-1); edge(1); g.fill(); g.globalCompositeOperation = 'source-atop';
    for (let i = 0; i < 700; i++) { g.fillStyle = R() < 0.5 ? 'rgba(150,95,48,.09)' : 'rgba(255,228,170,.10)'; g.beginPath(); g.ellipse(R() * w, R() * h, 20 + R() * 90, 5 + R() * 18, 0, 0, 7); g.fill(); }
    for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(100,62,30,${0.12 + R() * 0.25})`; g.beginPath(); g.ellipse(R() * w, R() * h, 1.5 + R() * 4, 1 + R() * 2.4, 0, 0, 7); g.fill(); } });
  dirt.repeat.set(9, 1); dirt.wrapT = THREE.ClampToEdgeWrapping;
  const path = mesh(new THREE.PlaneGeometry(130, 4.4).rotateX(-Math.PI / 2), flat(0xffffff, { map: dirt, transparent: true }), scene, 28, 0.015, 0); path.castShadow = false;
  for (const [x, z, r, c] of [[-40, -75, 24, 0x7fae6a], [0, -88, 32, 0x6f9f66], [38, -80, 26, 0x86b26c], [80, -84, 31, 0x74a468], [118, -70, 24, 0x82ae6c], [140, -10, 26, 0x7fae6a], [150, 30, 30, 0x74a468], [135, -46, 24, 0x86b26c]]) { const m = mesh(ball(r, 32, 16), flat(c), scene, x, -r * 0.48, z); m.scale.y = 0.75; m.castShadow = m.receiveShadow = false; }

  // ---- trees: round cartoon trees, in blocks so what is off screen costs nothing
  const trunkG = new THREE.CylinderGeometry(0.17, 0.28, 2.4, 9).translate(0, 1.2, 0), leafG = new THREE.IcosahedronGeometry(1, 2), trunkM = flat(0x7a5130), leafM = flat(0xffffff), GREENS = [0x5f9a3a, 0x74ab3f, 0x4d8a3c, 0x8dbb48, 0x3f7d3c].map(C);
  const forest = (list, parent) => { const n = list.length, a = new THREE.InstancedMesh(trunkG, trunkM, n), b = new THREE.InstancedMesh(leafG, leafM, n * 4), c = C(0);
    list.forEach(([x, z, s, g], i) => { place(a, i, x, 0, z, s, s, s, i); [[-0.75, 2.75, 0.15, 0.95], [0.8, 2.85, -0.1, 0.9], [0, 3.6, 0, 1.15], [0.1, 2.7, 0.55, 0.9]].forEach(([dx, dy, dz, r], j) => { place(b, i * 4 + j, x + dx * s, dy * s, z + dz * s, r * s, r * s * 0.86, r * s, i + j); b.setColorAt(i * 4 + j, c.copy(GREENS[g]).multiplyScalar(j === 2 ? 1.12 : j === 3 ? 0.96 : 0.88)); }); });
    a.computeBoundingSphere(); b.computeBoundingSphere(); parent.add(a, b); };
  const near = new THREE.Group(); scene.add(near); // trees on the camera's side of the path: only for shots that look along it
  for (let x0 = -30; x0 < 110; x0 += 14) { const back = [], front = [];
    for (let i = 0; i < 13; i++) { const x = x0 + R() * 14, z = -(i < 3 ? 6.2 + R() * 3.5 : 10 + R() * R() * 34); if ((Math.abs(x - NAP) < 5 || Math.abs(x - FIN - 4) < 8) && z > -11) continue; back.push([x, z, 0.95 + R() * 0.85, (R() * 5) | 0]); }
    for (let i = 0; i < 6; i++) { const x = x0 + R() * 14; if (Math.abs(x - FIN - 4) < 8) continue; front.push([x, 5.4 + R() * 16, 0.95 + R() * 0.8, (R() * 5) | 0]); }
    forest(back, scene); forest(front, near); }
  // grass tufts, flowers, bushes, stones
  const bladeG = new THREE.ConeGeometry(0.035, 0.42, 4).translate(0, 0.2, 0), petalG = new THREE.IcosahedronGeometry(0.075, 1), bushG = new THREE.IcosahedronGeometry(0.5, 2), stoneG = new THREE.IcosahedronGeometry(0.2, 1), blades = flat(0x86b13c), petalsM = flat(0xffffff), bushM = flat(0xffffff), stoneM = flat(0xb9b2a4), PET = [0xffffff, 0xffd23a, 0xff7aa2, 0xb78cff, 0xff8a3a].map(C);
  const tufts = (side, parent) => { for (let x0 = -30; x0 < 100; x0 += 13) { const a = new THREE.InstancedMesh(bladeG, blades, 150), f = new THREE.InstancedMesh(petalG, petalsM, 26), b = new THREE.InstancedMesh(bushG, bushM, 12), s = new THREE.InstancedMesh(stoneG, stoneM, 9);
    for (let k = 0; k < 25; k++) { const cx = x0 + R() * 13, cz = side * (2.45 + (k < 10 ? R() * 0.7 : R() * 6)); for (let j = 0; j < 6; j++) place(a, k * 6 + j, cx + (R() - 0.5) * 0.36, 0, cz + (R() - 0.5) * 0.26, 1, 0.6 + R() * 0.8, 1, 0, (R() - 0.5) * 0.7, (R() - 0.5) * 0.9); }
    for (let k = 0; k < 26; k++) { const z = side * (2.7 + R() * 4.5); place(f, k, x0 + R() * 13, 0.2 + R() * 0.16, z, 1, 0.7, 1); f.setColorAt(k, PET[(R() * 5) | 0]); }
    for (let k = 0; k < 4; k++) { const x = x0 + R() * 13, z = side * (4 + R() * 4.5), q = Math.abs(x - NAP) < 3.6 || Math.abs(x - FIN - 4) < 7 ? 0.001 : 0.7 + R() * 0.7; for (let j = 0; j < 3; j++) { place(b, k * 3 + j, x + (j - 1) * 0.5 * q, 0.22 * q, z + (j === 1 ? 0.12 : 0), q * (j === 1 ? 1.25 : 0.95), q * (j === 1 ? 1.2 : 0.9), q); b.setColorAt(k * 3 + j, GREENS[(k + j) % 5]); } }
    for (let k = 0; k < 9; k++) { const z = R() * 0.24; place(s, k, x0 + R() * 13, 0.04, side * (1.9 + R() * 1.6), 0.6 + R() * 0.8, 0.5 + z, 0.7 + R() * 0.4, R() * 6); }
    for (const m of [a, f, b, s]) { m.computeBoundingSphere(); parent.add(m); } } };
  tufts(-1, scene); const nearTufts = new THREE.Group(); scene.add(nearTufts); tufts(1, nearTufts);

  // ---- the tree of the nap, with a thick trunk to lean on
  const bark = std(0x7c5230, 0.95), leafS = [0x5d9a38, 0x71a93c, 0x4c8a38].map((c) => std(c, 0.9));
  const nap = new THREE.Group(); nap.position.set(NAP, 0, -2.75); scene.add(nap);
  mesh(new THREE.CylinderGeometry(0.42, 0.72, 3.6, 18), bark, nap, 0, 1.8, 0); for (const [x, z, a] of [[0.55, 0.3, -0.5], [-0.6, 0.25, 0.55], [0.1, -0.6, 0]]) mesh(new THREE.CapsuleGeometry(0.17, 0.7, 4, 10), bark, nap, x, 0.12, z).rotation.z = 1.15 * Math.sign(-x || 1) + a * 0;
  [[-1.5, 4.3, 0.2, 1.35], [1.5, 4.4, 0, 1.4], [0, 5.4, -0.2, 1.75], [0.2, 4.1, 0.9, 1.3], [-0.6, 4.9, 0.8, 1.2], [0.9, 5.1, 0.7, 1.2]].forEach(([x, y, z, r], i) => mesh(new THREE.IcosahedronGeometry(r, 3), leafS[i % 3], nap, x, y, z).scale.y = 0.82);

  // ---- the old banyan behind the finish
  const ban = new THREE.Group(); ban.position.set(FIN + 5, 0, -3.6); scene.add(ban); const bb = std(0x82604a, 0.95);
  const root = (x, z, y, r, lean = 0) => { const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V3(x, 0, z), V3(x + lean * 0.4 + 0.08, y * 0.45, z), V3(x + lean, y, z * 0.7)]), 12, r, 8); mesh(g, bb, ban); };
  mesh(new THREE.CylinderGeometry(0.95, 1.7, 5, 20), bb, ban, 0, 2.5, 0); for (let i = 0; i < 9; i++) { const a = i * 0.7; root(Math.cos(a) * 1.35, Math.sin(a) * 1.25, 4.8, 0.24, -Math.cos(a) * 0.55); }
  for (const [x, z] of [[-3.1, 0.6], [-2.3, -1.2], [2.6, 0.8], [3.6, -0.5], [-4.3, -0.6], [1.9, -1.8], [4.6, 0.5]]) root(x, z, 5.6, 0.085 + 0.05 * Math.abs(Math.sin(x)));
  [[-3.6, 6.3, 0, 2.2], [3.6, 6.4, 0, 2.3], [0, 7.4, 0, 3.0], [-1.6, 6.1, 1.5, 1.9], [1.9, 6.1, 1.5, 1.9], [-5.4, 5.8, -0.5, 1.6], [5.6, 5.9, -0.4, 1.7], [0, 6.2, -1.6, 2.4]].forEach(([x, y, z, r], i) => mesh(new THREE.IcosahedronGeometry(r, 3), leafS[(i + 1) % 3], ban, x, y, z).scale.y = 0.72);

  // ---- start and finish: bamboo poles with bunting; the ribbon at the finish breaks
  const bamboo = std(0xd9b85a, 0.6), FL = [0xe5402a, 0xffc21a, 0x2f9e7a, 0xff8a2a, 0x3b7bd4].map((c) => std(c, 0.8, { side: THREE.DoubleSide })), flags = [];
  const gate = (x) => { const g = new THREE.Group(); g.position.x = x; scene.add(g); for (const z of [-2.35, 2.35]) { mesh(new THREE.CylinderGeometry(0.065, 0.075, 3.9, 12), bamboo, g, 0, 1.95, z); for (const y of [0.8, 1.7, 2.6, 3.4]) mesh(new THREE.TorusGeometry(0.073, 0.014, 6, 14).rotateX(Math.PI / 2), bamboo, g, 0, y, z); }
    const line = (k) => V3(0, 3.75 - 0.5 * (1 - (2 * k - 1) ** 2), lerp(-2.35, 2.35, k)); mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0, 0.25, 0.5, 0.75, 1].map(line)), 24, 0.014, 6), std(0x6b4a2a), g);
    const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.19, 0, 0, 0.19, 0, -0.46, 0], 3)); tri.computeVertexNormals(); for (let i = 0; i < 10; i++) { const m = mesh(tri, FL[i % 5], g); m.position.copy(line((i + 0.5) / 10)); flags.push(m); }
    const chalk = mesh(new THREE.PlaneGeometry(0.28, 4).rotateX(-Math.PI / 2), flat(0xffffff), g, 0, 0.022, 0); chalk.castShadow = false; return g; };
  const startGate = gate(0.9), finGate = gate(FIN);
  const ribbonMat = std(0xe5261c, 0.55, { side: THREE.DoubleSide, emissive: 0x5a0500, emissiveIntensity: 0.4 }), ribbon = [1, -1].map((s) => { const m = mesh(new THREE.PlaneGeometry(1, 0.2, 18, 1), ribbonMat, scene); m.frustumCulled = false; return { m, s }; });
  const setRibbon = (k, t) => ribbon.forEach(({ m, s }) => { const p = m.geometry.attributes.position; for (let j = 0; j < 2; j++) for (let i = 0; i <= 18; i++) { const q = i / 18, ln = q * 2.35; // q: 0 at the pole, 1 in the middle of the path
      const z = s * (2.35 - ln * lerp(1, 0.8, k)), y = 1.0 - 0.05 * Math.sin(q * 1.57) - k * ln * 0.4 + (j ? -0.1 : 0.1) + 0.05 * k * Math.sin(t * 9 + q * 7), x = FIN + k * ln * 0.2 + 0.1 * (0.3 + k) * Math.sin(t * 5 + q * 5) * q; p.setXYZ(j * 19 + i, x, y, z); } p.needsUpdate = true; m.geometry.computeVertexNormals(); });

  // ---- light
  const key = new THREE.DirectionalLight(0xffffff, 3); key.castShadow = true; key.shadow.mapSize.set(1536, 1536); Object.assign(key.shadow.camera, { left: -7, right: 7, top: 7, bottom: -5, near: 1, far: 34 }); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.035;
  const rim = new THREE.DirectionalLight(0xffffff, 1.6), hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1); scene.add(key, key.target, rim, rim.target, hemi); scene.fog = new THREE.Fog(0xffffff, 34, 135);
  const c1 = C(0), c2 = C(0), mixC = (out, a, b, k) => out.copy(c1.set(a).lerp(c2.set(b), k)), v3 = (out, a, b, k) => out.set(...a.map((x, i) => lerp(x, b[i], k)));
  /** Sets the time of day, and moves light, sky and distant things with the place the shot looks at. */
  function set(tod, focus, camera, t, o = {}) {
    const i = Math.min(1, Math.floor(tod)), k = clamp01(tod - i), A = SKY[i], B = SKY[i + 1];
    v3(u.a.value, A.a, B.a, k); v3(u.b.value, A.b, B.b, k); v3(u.c.value, A.c, B.c, k); v3(u.g.value, A.g, B.g, k); v3(u.sun.value, o.sun ?? A.sun, o.sun ?? B.sun, k).normalize(); u.time.value = t;
    mixC(key.color, A.key, B.key, k); key.intensity = lerp(A.k, B.k, k); v3(key.position, A.pos, B.pos, k).multiplyScalar(1.5); if (o.key) key.position.set(...o.key).multiplyScalar(1.5); key.position.add(focus); key.target.position.copy(focus);
    mixC(hemi.color, A.sky, B.sky, k); mixC(hemi.groundColor, A.gr, B.gr, k); hemi.intensity = lerp(A.h, B.h, k); mixC(scene.fog.color, A.fog, B.fog, k);
    mixC(rim.color, 0xbfe6ff, tod > 1 ? 0xff9a50 : 0xfff0c0, k); rim.position.copy(focus).add(V3(5, 5, -7)); rim.target.position.copy(focus);
    cloudMat.color.setRGB(...(tod <= 1 ? [1.6, 1.6, 1.6] : [lerp(1.6, 1.0, k), lerp(1.6, 0.55, k), lerp(1.6, 0.42, k)]));
    dome.position.copy(camera.position); clouds.position.set(camera.position.x + t * 0.12, 0, camera.position.z); near.visible = nearTufts.visible = Boolean(o.along); if (o.tufts) nearTufts.visible = true;
    flags.forEach((m, j) => { m.rotation.z = 0.28 * Math.sin(t * 3.2 + j * 0.9); });
    startGate.visible = o.start !== false; finGate.visible = true;
  }
  return { set, setRibbon, nap, ban };
}
