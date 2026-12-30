import * as THREE from 'three';
import type { Speech } from '../src/contracts.ts';

/** How far a mouth is open, how wide it is, and how much of the teeth and the tongue shows. */
export interface MouthPose { open: number; wide: number; teeth: number; tongue: number }
/** One pose for each shape of the sound analysis. */
export const MOUTHS: Record<string, MouthPose> = {
  rest: { open: 0, wide: 0.9, teeth: 0, tongue: 0 }, closed: { open: 0, wide: 0.9, teeth: 0, tongue: 0 },
  teeth: { open: 0.22, wide: 0.85, teeth: 1, tongue: 0 }, tongue: { open: 0.42, wide: 0.85, teeth: 0.6, tongue: 1 }, narrow: { open: 0.26, wide: 0.95, teeth: 1, tongue: 0 },
  open: { open: 1, wide: 0.95, teeth: 0.5, tongue: 0.8 }, mid: { open: 0.62, wide: 0.88, teeth: 0.5, tongue: 0.7 }, wide: { open: 0.42, wide: 1.1, teeth: 0.8, tongue: 0.5 },
  round: { open: 0.85, wide: 0.62, teeth: 0, tongue: 0.4 }, pucker: { open: 0.48, wide: 0.42, teeth: 0, tongue: 0 },
};
const SHUT = MOUTHS.rest;
const AROUND = [-0.05, -0.025, 0, 0.025, 0.05]; // a mouth needs about a tenth of a second from one shape to the next
const EARLY = 0.03; // lips move a little before the sound

const shapeAt = (mouth: Speech['mouth'], t: number) => { let i = -1; while (i + 1 < mouth.length && mouth[i + 1][0] <= t) i++; return i < 0 ? SHUT : MOUTHS[mouth[i][1]] ?? SHUT; };
/** The mouth at a moment of the scene. The same answer in any order of asking. */
export function mouthAt(lines: Speech[], t: number): MouthPose {
  const sum = { open: 0, wide: 0, teeth: 0, tongue: 0 };
  for (const d of AROUND) {
    const u = t + d + EARLY; const l = lines.find((x) => u >= x.at && u < x.at + x.sec); const p = l ? shapeAt(l.mouth, u - l.at) : SHUT;
    for (const k of ['open', 'wide', 'teeth', 'tongue'] as const) sum[k] += p[k] / AROUND.length;
  }
  return sum;
}
/** Faces that belong to a movement: the mouth, and how far the eyes are shut. Other movements leave the face alone. */
const FEEL: Record<string, { mouth?: MouthPose; shake?: number; shut?: number }> = {
  laugh: { mouth: { open: 0.62, wide: 1.1, teeth: 0.8, tongue: 0.6 }, shake: 0.18, shut: 0.35 }, cheer: { mouth: { open: 0.7, wide: 1.05, teeth: 0.7, tongue: 0.6 } },
  surprised: { mouth: { open: 0.6, wide: 0.6, teeth: 0, tongue: 0.2 } }, sad: { shut: 0.3 }, sleep: { shut: 1 },
};
/** Adds the faces of the movements in play to what the mouth and the eyes do already. A mouth that speaks, or is about to, keeps to its words. */
export function feel(layers: { clip: string; weight: number }[], lines: Speech[], t: number, mouth: MouthPose, blink: number): { mouth: MouthPose; blink: number; asleep: boolean } {
  const on = layers.filter((l) => FEEL[l.clip] && l.weight > 0); if (!on.length) return { mouth, blink, asleep: false };
  const away = Math.min(1, ...lines.map((l) => Math.max(0, l.at - t, t - l.at - l.sec) / 0.2)); const m = { ...mouth }; let shut = 0;
  for (const { clip, weight } of on) {
    const f = FEEL[clip]; shut += weight * (f.shut ?? 0); if (!f.mouth) continue;
    for (const k of ['open', 'wide', 'teeth', 'tongue'] as const) m[k] += (f.mouth[k] + (k === 'open' ? (f.shake ?? 0) * Math.sin(t * 23) : 0) - mouth[k]) * weight * away;
  }
  return { mouth: m, blink: Math.max(blink, Math.min(1, shut)), asleep: shut > 0.98 };
}
const chance = (a: number, b: number) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
/** 0 = eyes open, 1 = shut. Everybody blinks in a rhythm of their own, about every four seconds. */
export function blinkAt(who: number, t: number): number {
  const every = 3.4 + who * 1.2;
  for (const n of [Math.floor(t / every), Math.floor(t / every) - 1]) {
    const k = (t - (n + 0.25 + chance(who, n) * 0.6) * every) / 0.22;
    if (k > 0 && k < 1) return Math.min(1, Math.sin(k * Math.PI) * 1.35);
  }
  return 0;
}

const SHUT_ROW = 7; // a sleeping head hangs, so the line is a little above the edge of the lid
const COLS = 25; const ROWS = 13; const GRID = 41;
const DARK = new THREE.Color(0.055, 0.008, 0.012); const TONGUE = new THREE.Color(0.5, 0.075, 0.085); const TEETH = new THREE.Color(0.86, 0.84, 0.78); const LIP = new THREE.Color(0.03, 0.008, 0.01);
const step = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
type Marks = Record<string, [number, number, number]>;

function sheet(cols: number, rows: number) {
  const g = new THREE.BufferGeometry(); const index: number[] = [];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cols * rows * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cols * rows * 3), 3).setUsage(THREE.DynamicDrawUsage));
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) { const a = r * cols + c; index.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1); }
  g.setIndex(index);
  return g;
}

/**
 * The moving parts of a face, drawn over the painted one and held by the head bone. The character maker says where mouth, eyes and beak are.
 * A model without these marks, such as one made from a picture, keeps its face as it is.
 */
export class Face {
  private group = new THREE.Group();
  private mouth: { mesh: THREE.Mesh; at: THREE.Vector3; w: number; /** How far it opens. */ gape: number; corner: number; human: boolean; depth: (x: number, y: number) => number } | null = null;
  private lids: { mesh: THREE.Mesh; at: THREE.Vector3; r: number; high: number; turn: THREE.Matrix4; skin: THREE.Color; lash: THREE.Color }[] = [];
  private jaw: THREE.Object3D | null = null;
  private jawRest = new THREE.Quaternion();
  private jawTurn = new THREE.Quaternion();
  private jawAxis = new THREE.Vector3(1, 0, 0);

  static of(root: THREE.Object3D): Face | null {
    let marks: Marks | null = null; let skin: THREE.SkinnedMesh | null = null; const skins: THREE.SkinnedMesh[] = [];
    root.traverse((o) => {
      if (typeof o.userData.landmarks === 'string' && !marks) try { marks = JSON.parse(o.userData.landmarks); } catch { /* no face */ }
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) { skins.push(o as THREE.SkinnedMesh); skin ??= o as THREE.SkinnedMesh; }
    });
    const m = marks as Marks | null; const s = skin as THREE.SkinnedMesh | null;
    if (!m || !s || !(m.mouth || m.eye_L || m.jaw)) return null;
    const i = s.skeleton.bones.findIndex((b) => b.name === 'head');
    return i < 0 ? null : new Face(m, skins, s, i);
  }

  private constructor(m: Marks, skins: THREE.SkinnedMesh[], skin: THREE.SkinnedMesh, head: number) {
    // Inside this group, places are those of the resting model.
    this.group.matrixAutoUpdate = false;
    this.group.matrix.multiplyMatrices(skin.skeleton.boneInverses[head], skin.bindMatrix);
    skin.skeleton.bones[head].add(this.group);
    const v = (k: string) => new THREE.Vector3(...m[k]);
    if (m.mouth && m.mouth_L) {
      const at = v('mouth'); const w = Math.abs(m.mouth_L[0] - at.x);
      const mesh = new THREE.Mesh(sheet(COLS, ROWS), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }));
      const eye = m.eye_L && m.eye_L_top ? m.eye_L_top[1] - m.eye_L[1] : w;
      this.mouth = { mesh, at, w, gape: Math.min(w, eye * 0.75), corner: (m.mouth_L[1] - at.y) / w, human: !!m.chin, depth: relief(skins, at, w) }; this.add(mesh);
    }
    for (const k of ['eye_L', 'eye_R']) {
      if (!m[k] || !m[`${k}_top`]) continue;
      const at = v(k); const high = m[`${k}_top`][1] - at.y; const side = Math.sign(at.x) || 1;
      const z = new THREE.Vector3(0.2 * side, 0.02, 1).normalize(); const x = new THREE.Vector3(0, 1, 0).cross(z).normalize();
      const g = sheet(17, 11); const skinColor = colorNear(skins, new THREE.Vector3(at.x, at.y + high, at.z + high * 0.35)); const lash = skinColor.clone().multiplyScalar(0.22);
      for (let n = 0; n < 17 * 11; n++) { const c = n >= 17 * 10 ? lash : skinColor; g.attributes.color.setXYZ(n, c.r, c.g, c.b); }
      const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
      this.lids.push({ mesh, at, r: high / 1.16, high, turn: new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z), skin: skinColor, lash }); this.add(mesh);
    }
    const jaw = skin.skeleton.bones.findIndex((b) => b.name === 'jaw');
    if (jaw >= 0 && m.jaw && m.jaw_tip) {
      this.jaw = skin.skeleton.bones[jaw]; this.jawRest.copy(this.jaw.quaternion); // no clip moves it
      // The opening turn goes around the line from ear to ear, seen from the bone.
      const q = new THREE.Quaternion(); new THREE.Matrix4().multiplyMatrices(skin.skeleton.boneInverses[jaw], skin.bindMatrix).decompose(new THREE.Vector3(), q, new THREE.Vector3());
      this.jawAxis.applyQuaternion(q).normalize();
    }
  }
  private add(mesh: THREE.Mesh) { mesh.visible = false; mesh.frustumCulled = false; mesh.receiveShadow = true; this.group.add(mesh); }

  /** Call after the clips have posed the skeleton. `asleep` draws the line of a closed eye on the lid. */
  update(pose: MouthPose, blink: number, asleep = false) {
    if (this.mouth) { this.mouth.mesh.visible = pose.open > 0.04; if (this.mouth.mesh.visible) this.shapeMouth(pose); }
    if (this.jaw) this.jaw.quaternion.copy(this.jawRest).multiply(this.jawTurn.setFromAxisAngle(this.jawAxis, pose.open * 0.5));
    for (const l of this.lids) { l.mesh.visible = blink > 0.02; if (l.mesh.visible) this.shapeLid(l, blink, asleep); }
  }

  private shapeMouth(p: MouthPose) {
    const { mesh, at, w, gape, corner, human, depth } = this.mouth!; const pos = mesh.geometry.attributes.position as THREE.BufferAttribute; const col = mesh.geometry.attributes.color as THREE.BufferAttribute;
    const c = new THREE.Color(); const half = w * p.wide; const grow = step(0.04, 0.2, p.open); const ring = step(0.8, 0.62, p.wide);
    // The painted line: a smile hangs down in the middle, the two arcs of an animal hang on both sides of it.
    const line = human ? 0.42 : 0.24; const drop = (0.12 + p.open * (human ? 0.85 : 1.05)) * gape;
    for (let r = 0; r < ROWS; r++) for (let k = 0; k < COLS; k++) {
      const u = (k / (COLS - 1)) * 2 - 1; const s = r / (ROWS - 1); const round = Math.sqrt(Math.max(0, 1 - u * u));
      const edge = Math.abs(u) ** 1.5 * corner * w * Math.min(1, p.wide);
      // An "o" is a ring around the middle of the mouth; the others hang from the upper lip.
      const mid = -(line * 0.5 + p.open * 0.35) * w; const tallO = (0.1 + p.open * 0.56) * gape;
      const top = mix(edge + 0.07 * w * round * grow, mid + tallO * round, ring); const low = mix(edge - (line * w * grow + drop) * round, mid - tallO * round, ring);
      const x = at.x + u * half; const y = at.y + top + (low - top) * s; const i = r * COLS + k;
      pos.setXYZ(i, x, y, depth(x, y) + 0.03 * w);
      const tall = Math.max(1e-6, top - low); const down = (tall * s) / gape;
      c.copy(DARK);
      const tongue = p.tongue * step(0.42, 0.18, Math.hypot(u * 0.62, (1 - s) * 0.75)); c.lerp(TONGUE, tongue);
      const teeth = p.teeth * step(0.34, 0.26, down) * step(0.03, 0.07, down) * step(0.86, 0.74, Math.abs(u)); c.lerp(TEETH, teeth);
      if (r === 0 || r === ROWS - 1 || k === 0 || k === COLS - 1) c.copy(LIP);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    pos.needsUpdate = true; col.needsUpdate = true; mesh.geometry.computeVertexNormals();
  }

  private shapeLid({ mesh, at, r, high, turn, skin, lash }: Face['lids'][number], blink: number, asleep: boolean) {
    const col = mesh.geometry.attributes.color as THREE.BufferAttribute; const c = asleep ? lash : skin;
    if (Math.abs(col.getX(SHUT_ROW * 17) - c.r) > 1e-4) { for (let k = 0; k < 17; k++) col.setXYZ(SHUT_ROW * 17 + k, c.r, c.g, c.b); col.needsUpdate = true; }
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute; const p = new THREE.Vector3(); const from = 2.1; const to = 0.9 - blink * 1.95; const over = 1.24; // clear of the painted highlights
    for (let j = 0; j < 11; j++) for (let k = 0; k < 17; k++) {
      const el = from + ((to - from) * j) / 10; const az = (Math.PI * k) / 16;
      p.set(Math.cos(az), Math.sin(az) * Math.sin(el), Math.sin(az) * Math.cos(el)).applyMatrix4(turn);
      pos.setXYZ(j * 17 + k, at.x + p.x * r * 1.1, at.y + p.y * high * 1.1, at.z + p.z * r * over);
    }
    pos.needsUpdate = true; mesh.geometry.computeVertexNormals();
  }

  dispose() { this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }); this.group.removeFromParent(); }
}

/** How far the surface around the mouth comes forward, read from the finished mesh, so that the mouth lies on any muzzle. */
function relief(skins: THREE.SkinnedMesh[], at: THREE.Vector3, w: number) {
  const far = at.z + 0.35 * w; // what hangs in front of a mouth, such as a trunk, hides it
  const x0 = at.x - 1.5 * w; const y0 = at.y - 2.2 * w; const size = 3 * w; const cell = size / (GRID - 1); const z = new Float32Array(GRID * GRID).fill(-Infinity);
  const a = new THREE.Vector3(); const b = new THREE.Vector3(); const c = new THREE.Vector3();
  for (const m of skins) {
    const p = m.geometry.attributes.position; const ix = m.geometry.index; const n = ix ? ix.count : p.count;
    for (let i = 0; i < n; i += 3) {
      const id = (k: number) => (ix ? ix.getX(i + k) : i + k);
      a.fromBufferAttribute(p, id(0)); b.fromBufferAttribute(p, id(1)); c.fromBufferAttribute(p, id(2));
      if (Math.max(a.z, b.z, c.z) < at.z - 3 * w || Math.min(a.x, b.x, c.x) > x0 + size || Math.max(a.x, b.x, c.x) < x0 || Math.min(a.y, b.y, c.y) > y0 + size || Math.max(a.y, b.y, c.y) < y0) continue;
      const det = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y); if (Math.abs(det) < 1e-14) continue;
      const k0 = Math.max(0, Math.ceil((Math.min(a.x, b.x, c.x) - x0) / cell)); const k1 = Math.min(GRID - 1, Math.floor((Math.max(a.x, b.x, c.x) - x0) / cell));
      const r0 = Math.max(0, Math.ceil((Math.min(a.y, b.y, c.y) - y0) / cell)); const r1 = Math.min(GRID - 1, Math.floor((Math.max(a.y, b.y, c.y) - y0) / cell));
      for (let r = r0; r <= r1; r++) for (let k = k0; k <= k1; k++) {
        const x = x0 + k * cell - c.x; const y = y0 + r * cell - c.y; const u = ((b.y - c.y) * x + (c.x - b.x) * y) / det; const v = ((c.y - a.y) * x + (a.x - c.x) * y) / det;
        if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
        const d = u * a.z + v * b.z + (1 - u - v) * c.z; if (d < far) z[r * GRID + k] = Math.max(z[r * GRID + k], d);
      }
    }
  }
  for (let i = 0; i < z.length; i++) if (z[i] < at.z - 2 * w) z[i] = -Infinity;
  // Behind a trunk there is no surface at all: carry on from the edges.
  for (let n = 0; n < GRID && z.includes(-Infinity); n++) {
    const old = z.slice(); if (!old.some(Number.isFinite)) { z.fill(at.z); break; }
    for (let i = 0; i < z.length; i++) if (old[i] === -Infinity) { const l = [i % GRID ? old[i - 1] : -Infinity, i % GRID < GRID - 1 ? old[i + 1] : -Infinity, old[i - GRID] ?? -Infinity, old[i + GRID] ?? -Infinity].filter(Number.isFinite); if (l.length) z[i] = l.reduce((a, b) => a + b, 0) / l.length; }
  }
  // Thin painted lines and teeth stand out a little: take the highest place around each point, then smooth.
  const around = (from: Float32Array, f: (l: number[]) => number) => from.map((_, i) => { const l: number[] = []; const r = Math.floor(i / GRID); const k = i % GRID; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (r + a >= 0 && r + a < GRID && k + b >= 0 && k + b < GRID) l.push(from[(r + a) * GRID + k + b]); return f(l); });
  z.set(around(around(z, (l) => Math.max(...l)), (l) => l.reduce((a, b) => a + b, 0) / l.length));
  return (x: number, y: number) => {
    const fx = Math.min(GRID - 1.001, Math.max(0, (x - x0) / cell)); const fy = Math.min(GRID - 1.001, Math.max(0, (y - y0) / cell)); const k = Math.floor(fx); const r = Math.floor(fy); const u = fx - k; const v = fy - r;
    return (z[r * GRID + k] * (1 - u) + z[r * GRID + k + 1] * u) * (1 - v) + (z[(r + 1) * GRID + k] * (1 - u) + z[(r + 1) * GRID + k + 1] * u) * v;
  };
}
/** The colour painted nearest to a place. */
function colorNear(skins: THREE.SkinnedMesh[], at: THREE.Vector3) {
  let best = Infinity; const out = new THREE.Color(0.5, 0.4, 0.35); const p = new THREE.Vector3();
  for (const m of skins) {
    const pos = m.geometry.attributes.position; const col = m.geometry.attributes.color; if (!col) continue;
    for (let i = 0; i < pos.count; i++) { const d = p.fromBufferAttribute(pos, i).distanceToSquared(at); if (d < best) { best = d; out.setRGB(col.getX(i), col.getY(i), col.getZ(i)); } }
  }
  return out;
}
