import * as THREE from 'three';
import type { SceneConfig } from '../src/contracts.ts';
import type { Asset } from './AssetLoader.ts';
import { cover, type Surfaces } from './Surfaces.ts';
import { LightingManager, LOOKS, type LightName, type Look } from './LightingManager.ts';

const SWAY = /leaf|leaves|foliage|grass|fern|flower|petal|bush|canopy|reed/i;
const WATER = /water/i;

const CARPET = /^(grass|(meadow_)?flowers)/i;
type Lane = { a: [number, number]; b: [number, number]; r: number };
/** Where plants would cover somebody: where they stand and walk, and a little of the way to the camera when it is near. */
export function lanes(scene: Pick<SceneConfig, 'shots'>): Lane[] {
  return scene.shots.flatMap((s) => s.actors.flatMap((a): Lane[] => {
    const from: [number, number] = [a.from[0], a.from[2]]; const to: [number, number] = [a.to[0], a.to[2]]; const own: Lane = { a: from, b: to, r: 0.45 };
    if (s.type === 'wide' || s.camera.follow) return [own];
    const d = [s.camera.position[0] - to[0], s.camera.position[2] - to[1]]; const n = Math.hypot(d[0], d[1]); if (n < 0.1) return [own]; const far = Math.min(1.6, n);
    return [own, { a: to, b: [to[0] + (d[0] / n) * far, to[1] + (d[1] / n) * far], r: 0.4 }];
  }));
}
/** How much of a plant is above the ground at a place: 0 nothing, 1 as it grew. */
export function grown(l: Lane[], x: number, z: number): number {
  let least = 1;
  for (const { a, b, r } of l) {
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]]; const n = dx * dx + dz * dz; const k = n ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / n)) : 0;
    const u = Math.min(1, Math.max(0, (Math.hypot(x - a[0] - dx * k, z - a[1] - dz * k) - r) / 0.35)); least = Math.min(least, u * u * (3 - 2 * u));
  }
  return least;
}

/** The pieces of a mesh that hang together, as a number for each point. Points at the same place belong together. */
export function pieces(pos: { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number }, index: ArrayLike<number> | null): Int32Array {
  const up = new Int32Array(pos.count); const root = (i: number) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; }; const join = (a: number, b: number) => { up[root(a)] = root(b); };
  const at = new Map<string, number>(); for (let i = 0; i < pos.count; i++) { up[i] = i; const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((x) => Math.round(x * 2000)).join(); const same = at.get(key); if (same === undefined) at.set(key, i); else join(i, same); }
  const n = index?.length ?? pos.count; const of = (k: number) => (index ? index[k] : k); for (let k = 0; k + 2 < n; k += 3) { join(of(k), of(k + 1)); join(of(k + 1), of(k + 2)); }
  return up.map((_, i) => root(i));
}

/** Same numbers on every machine and every run. */
function random(seed: number) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }

/** Tiling ripples: a few sine waves with whole periods, stored as a normal map. */
function ripples() {
  const n = 128; const data = new Uint8Array(n * n * 4); const r = random(5);
  const waves = Array.from({ length: 14 }, () => ({ x: Math.round(r() * 12 - 6), y: Math.round(r() * 12 - 6), p: r() * 6.28, a: 0.25 + r() * 0.5 }));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let dx = 0; let dy = 0;
    for (const w of waves) { const c = Math.cos(((w.x * x + w.y * y) / n) * Math.PI * 2 + w.p) * w.a; dx += c * w.x * 0.09; dy += c * w.y * 0.09; }
    const l = Math.hypot(dx, dy, 1); const i = (y * n + x) * 4;
    data.set([(-dx / l) * 127 + 128, (-dy / l) * 127 + 128, (1 / l) * 127 + 128, 255], i);
  }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

const SKY_FRAG = `
varying vec3 vDir; uniform vec3 zenith, horizon, glow, sunDir; uniform float stars, time;
float hash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(vec3(i,1.)),hash(vec3(i+vec2(1,0),1.)),f.x),mix(hash(vec3(i+vec2(0,1),1.)),hash(vec3(i+vec2(1,1),1.)),f.x),f.y); }
void main(){
  vec3 d = normalize(vDir); float h = clamp(d.y, 0., 1.);
  vec3 c = mix(horizon, zenith, pow(smoothstep(0., .6, h), .6));
  float s = max(dot(d, sunDir), 0.);
  c += glow * (pow(s, 6.) * .28 + pow(s, 60.) * .5 + smoothstep(.9985, .9995, s) * 2.5);
  if (h > .03) { // soft painted clouds
    vec2 q = d.xz / (h + .22) * 1.5 + time * .006; float n = noise(q) * .55 + noise(q * 2.1) * .3 + noise(q * 4.3) * .15;
    c = mix(c, mix(horizon, vec3(1.), .55), smoothstep(.52, .78, n) * .62 * smoothstep(.03, .22, h) * (1. - stars * .75));
  }
  if (stars > 0.) { vec3 g = floor(d * 130.); float k = hash(g); c += vec3(step(.9965, k)) * stars * smoothstep(.12, .5, h) * (.6 + .4 * sin(time * 2. + k * 900.)) * (1. - smoothstep(.15, .5, length(fract(d * 130.) - .5))) * 1.8; }
  gl_FragColor = vec4(c, 1.);
}`;

/** Sky, fog, water, drifting motes and swaying plants, around the scene's own model. */
export class EnvironmentManager {
  readonly group = new THREE.Group();
  readonly fog = new THREE.Fog(0xffffff, 20, 80);
  private sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private time = { value: 0 };
  private water: THREE.MeshStandardMaterial[] = [];
  private motes: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private maps = new Map<LightName, THREE.Texture>();
  private pmrem: THREE.PMREMGenerator;
  private ripple = ripples();
  private copies = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  private targets: THREE.WebGLRenderTarget[] = [];
  private pressed: THREE.BufferGeometry[] = [];

  constructor(config: SceneConfig, asset: Asset, renderer: THREE.WebGLRenderer, pixels: number, surfaces: Surfaces = new Map()) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.group.add(asset.root); asset.root.updateMatrixWorld(true); const ways = lanes(config);
    asset.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      // Own copies: loaded materials are shared between scenes, and each scene has its own clock.
      const mine = ([mesh.material].flat() as THREE.MeshStandardMaterial[]).map((m) => { let c = this.copies.get(m); if (!c) { c = m.clone(); this.copies.set(m, c); } return c; });
      mesh.material = Array.isArray(mesh.material) ? mine : mine[0];
      const mats = mine;
      if ([mesh.name, mesh.parent?.name ?? '', mesh.geometry.name].some((n) => CARPET.test(n))) this.press(mesh, ways);
      if (WATER.test(mesh.name) || mats.some((m) => WATER.test(m.name))) {
        mesh.material = this.makeWater(config.environment.colors.water);
        mesh.castShadow = false;
      } else for (const m of mats) { const s = surfaces.get(m.name); if (s) cover(m, s); else if (SWAY.test(m.name) || SWAY.test(mesh.name)) this.sway(m); }
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, fragmentShader: SKY_FRAG,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      uniforms: { zenith: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3() }, stars: { value: 0 }, time: this.time },
    }));
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1;
    this.motes = this.makeMotes(config, pixels);
    this.group.add(this.sky, this.motes);
  }

  /** Let the grass and the flowers in the lanes sink into the ground, each with its shape. An own copy, because other scenes use the same model. */
  private press(mesh: THREE.Mesh, ways: Lane[]) {
    const g = mesh.geometry.clone(); const pos = g.getAttribute('position'); const back = mesh.matrixWorld.clone().invert(); const p = new THREE.Vector3(); let any = false;
    const of = pieces(pos, g.index?.array ?? null); const mid = new Map<number, [number, number, number]>();
    for (let i = 0; i < pos.count; i++) { p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); const m = mid.get(of[i]) ?? [0, 0, 0]; m[0] += p.x; m[1] += p.z; m[2]++; mid.set(of[i], m); }
    const left = new Map([...mid].map(([id, [x, z, n]]) => [id, grown(ways, x / n, z / n)]));
    for (let i = 0; i < pos.count; i++) {
      const k = left.get(of[i])!; if (k === 1) continue;
      any = true; p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); p.y -= (1 - k) * 0.7; p.applyMatrix4(back); pos.setXYZ(i, p.x, p.y, p.z);
    }
    if (!any) { g.dispose(); return; }
    pos.needsUpdate = true; mesh.geometry = g; this.pressed.push(g);
  }

  private makeWater(color: string) {
    const m = new THREE.MeshStandardMaterial({ name: 'water', color, roughness: 0.24, metalness: 0.05, normalMap: this.ripple, normalScale: new THREE.Vector2(0.55, 0.55), transparent: true, opacity: 0.9 });
    m.onBeforeCompile = (s) => {
      s.uniforms.uTime = this.time;
      // World-space ripples, so the model's own UVs do not matter; two layers drift against each other downstream.
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld; uniform float uTime;').replace('#include <normal_fragment_maps>', `
        vec3 r1 = texture2D(normalMap, vWorld.xz * .31 + vec2(uTime * .075, uTime * .012)).xyz * 2. - 1.;
        vec3 r2 = texture2D(normalMap, vWorld.zx * .57 + vec2(-uTime * .02, uTime * .11)).xyz * 2. - 1.;
        vec2 rip = (r1.xy + r2.xy) * normalScale.x * .5;
        normal = normalize((viewMatrix * vec4(normalize(vec3(rip.x, 1., rip.y)), 0.)).xyz);
        diffuseColor.rgb *= .9 + .22 * smoothstep(.15, .6, length(rip));`);
    };
    m.customProgramCacheKey = () => 'studio-water';
    this.water.push(m);
    return m;
  }

  private sway(m: THREE.Material) {
    if (m.customProgramCacheKey() === 'studio-sway') return;
    m.onBeforeCompile = (s) => {
      s.uniforms.uTime = this.time;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 sw = modelMatrix * vec4(transformed, 1.);
        float bend = min(.09, max(0., sw.y) * .028);
        transformed.x += sin(uTime * 1.25 + sw.x * .55 + sw.z * .4) * bend + sin(uTime * 3.1 + sw.x * 2.) * bend * .22;`);
    };
    m.customProgramCacheKey = () => 'studio-sway';
  }

  private makeMotes(config: SceneConfig, pixels: number) {
    const r = random(11);
    const n = config.lighting.type === 'magic' || config.lighting.type === 'night' || config.shots.some((s) => s.lighting === 'magic' || s.lighting === 'night') ? 260 : 110;
    const pos = new Float32Array(n * 3); const rnd = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { pos.set([r() * 24 - 12, 0.15 + r() ** 1.6 * 5, r() * 18 - 11], i * 3); rnd.set([r(), r(), r(), r()], i * 4); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('rnd', new THREE.BufferAttribute(rnd, 4));
    const points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: this.time, color: { value: new THREE.Color() }, size: { value: pixels }, power: { value: 1 } },
      vertexShader: `attribute vec4 rnd; uniform float uTime, size; varying float vA;
        void main(){ vec3 p = position + vec3(sin(uTime * (.2 + rnd.x * .3) + rnd.y * 6.3), sin(uTime * (.3 + rnd.y * .4) + rnd.z * 6.3) * .5, cos(uTime * (.2 + rnd.z * .3) + rnd.x * 6.3)) * (.35 + rnd.w * .5);
          vec4 mv = modelViewMatrix * vec4(p, 1.); vA = pow(.5 + .5 * sin(uTime * (.9 + rnd.w * 1.6) + rnd.x * 6.3), 2.) * smoothstep(.5, 1.6, -mv.z);
          gl_PointSize = clamp(size * (.02 + rnd.w * .035) / -mv.z, 1., size * .03); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: 'varying float vA; uniform vec3 color; uniform float power; void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = exp(-d * d * 4.) - .018; if (a <= 0.) discard; gl_FragColor = vec4(color * power, a * vA); }',
    }));
    points.frustumCulled = false;
    return points;
  }

  /** Image-based light made from the sky itself, once per look. */
  private envMap(name: LightName) {
    let map = this.maps.get(name);
    if (!map) {
      const stage = new THREE.Scene();
      const sky = new THREE.Mesh(this.sky.geometry, this.sky.material);
      const floor = new THREE.Mesh(new THREE.CircleGeometry(150, 24), new THREE.MeshBasicMaterial({ color: LOOKS[name].ground }));
      floor.rotation.x = -Math.PI / 2; floor.position.y = -3;
      stage.add(sky, floor);
      const target = this.pmrem.fromScene(stage, 0.03, 0.1, 300);
      this.targets.push(target);
      map = target.texture;
      this.maps.set(name, map);
      floor.geometry.dispose(); (floor.material as THREE.Material).dispose();
    }
    return map;
  }

  update(scene: THREE.Scene, name: LightName, look: Look, camera: THREE.Camera, t: number) {
    const u = this.sky.material.uniforms;
    u.zenith.value.set(look.zenith); u.horizon.value.set(look.horizon); u.glow.value.set(look.glow); u.stars.value = look.stars;
    u.sunDir.value.copy(LightingManager.direction(look));
    if (!this.maps.has(name)) { this.time.value = 0; this.envMap(name); } // the light must not depend on which frame came first
    this.time.value = t;
    scene.environment = this.envMap(name);
    scene.environmentIntensity = look.env;
    this.sky.position.copy(camera.position);
    this.fog.color.set(look.horizon); [this.fog.near, this.fog.far] = look.fog;
    const m = this.motes.material.uniforms;
    m.color.value.set(look.motes); m.power.value = name === 'magic' || name === 'night' ? 4 : 0.9;
  }

  dispose() {
    this.targets.forEach((t) => t.dispose()); this.pmrem.dispose(); this.ripple.dispose(); this.water.forEach((m) => m.dispose()); this.copies.forEach((m) => m.dispose());
    this.pressed.forEach((g) => g.dispose());
    this.sky.geometry.dispose(); this.sky.material.dispose(); this.motes.geometry.dispose(); this.motes.material.dispose();
  }
}
