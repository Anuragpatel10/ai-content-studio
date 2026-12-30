import * as THREE from 'three';
import type { SceneConfig } from '../src/contracts.ts';

type Wanted = NonNullable<SceneConfig['environment']['surfaces']>;
export interface Surface { color: THREE.Texture; normal: THREE.Texture; /** Its mean colour, so that only the differences from it are added. */ mean: THREE.Vector3; size: number; strength: number }
export type Surfaces = Map<string, Surface>;

/** Photographed surfaces by the name of the material they belong to, such as "bark". */
export async function loadSurfaces(list: Wanted | undefined, url: (file: string) => string): Promise<Surfaces> {
  const picture = async (file: string) => {
    const t = await new THREE.TextureLoader().loadAsync(url(file)).catch(() => { throw new Error(`The picture ${file} could not be loaded`); });
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  };
  return new Map(await Promise.all(Object.entries(list ?? {}).map(async ([name, s]): Promise<[string, Surface]> => {
    const [color, normal] = await Promise.all([picture(s.color), picture(s.normal)]); color.colorSpace = THREE.SRGBColorSpace;
    return [name, { color, normal, mean: mean(color), size: s.size, strength: s.strength }];
  })));
}
function mean(t: THREE.Texture) {
  const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(t.image as CanvasImageSource, 0, 0, 32, 32);
  const d = g.getImageData(0, 0, 32, 32).data; const v = new THREE.Vector3(); const k = new THREE.Color();
  for (let i = 0; i < d.length; i += 4) { k.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace); v.x += k.r; v.y += k.g; v.z += k.b; }
  return v.multiplyScalar(1 / 1024).max(new THREE.Vector3(0.01, 0.01, 0.01));
}

/**
 * Gives a painted material the grain and the bumps of a photograph. The painted colours stay. The models have no texture coordinates, so the
 * picture is laid on from three sides; a second, larger layer hides that it repeats, and far away it fades out.
 */
export function cover(m: THREE.Material, s: Surface) {
  m.onBeforeCompile = (p) => {
    Object.assign(p.uniforms, { sCol: { value: s.color }, sNor: { value: s.normal }, sMean: { value: s.mean }, sPer: { value: 1 / s.size }, sPower: { value: s.strength } });
    p.vertexShader = p.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 sPos, sWay, sWorld;').replace('#include <fog_vertex>', `#include <fog_vertex>
      vec3 sBig = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)); sPos = position * sBig; sWay = normal / sBig; sWorld = (modelMatrix * vec4(position, 1.)).xyz;`);
    p.fragmentShader = p.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 sPos, sWay, sWorld; uniform sampler2D sCol, sNor; uniform vec3 sMean; uniform float sPer, sPower;
      vec3 sBlend() { vec3 b = pow(abs(normalize(sWay)), vec3(4.)); return b / (b.x + b.y + b.z); }
      vec3 sSee(sampler2D t, vec3 q, vec3 b) { return texture2D(t, q.zy).rgb * b.x + texture2D(t, q.xz).rgb * b.y + texture2D(t, q.xy).rgb * b.z; }`).replace('#include <color_fragment>', `#include <color_fragment>
      vec3 sB = sBlend(); float sNear = 1. - smoothstep(10., 32., length(sWorld - cameraPosition));
      vec3 sT = mix(sSee(sCol, sPos * sPer, sB), sSee(sCol, sPos.zyx * sPer * .37 + .31, sB.zyx), .35) / sMean;
      diffuseColor.rgb *= mix(vec3(1.), clamp(mix(vec3(dot(sT, vec3(.3333))), sT, .3), .35, 1.8), sPower * sNear);`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec2 sN = (sSee(sNor, sPos * sPer, sB).xy * 2. - 1.) * sPower * sNear; vec3 sU = normalize(cross(normal, vec3(0., 0., 1.)) + vec3(1e-4, 0., 0.)); normal = normalize(normal + sU * sN.x + cross(normal, sU) * sN.y);`);
  };
  m.customProgramCacheKey = () => 'studio-surface';
}
/** The surfaces for the props of a scene. Own copies, because the loaded materials belong to every scene. */
export function coverAll(root: THREE.Object3D, surfaces: Surfaces): THREE.Material[] {
  const copies = new Map<THREE.Material, THREE.Material>();
  const of = (m: THREE.Material) => { const s = surfaces.get(m.name); if (!s) return m; let c = copies.get(m); if (!c) { c = m.clone(); cover(c, s); copies.set(m, c); } return c; };
  if (surfaces.size) root.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(of) : of(mesh.material); });
  return [...copies.values()];
}
export const dropSurfaces = (s: Surfaces) => { for (const x of s.values()) { x.color.dispose(); x.normal.dispose(); } };
