/** Checks a GLB file without loading it in 3D: structure, buffers, textures, skeleton and animation clips. */
import fsp from 'node:fs/promises';
import path from 'node:path';

export interface GlbReport {
  ok: boolean; errors: string[]; warnings: string[]; bytes: number;
  meshes: number; triangles: number; vertices: number; materials: number; textures: number; joints: number; nodes: string[]; clips: { name: string; sec: number }[];
  size: [number, number, number]; extras: any;
}
const SIZE: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const PARTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

export async function inspectGlb(file: string): Promise<GlbReport> {
  const r: GlbReport = { ok: false, errors: [], warnings: [], bytes: 0, meshes: 0, triangles: 0, vertices: 0, materials: 0, textures: 0, joints: 0, nodes: [], clips: [], size: [0, 0, 0], extras: null };
  let b: Buffer;
  try { b = await fsp.readFile(file); } catch { r.errors.push(`${path.basename(file)} does not exist`); return r; }
  r.bytes = b.length;
  try { check(b, r); } catch (e) { r.errors.push(`The file is damaged: ${(e as Error).message}`); }
  r.ok = r.errors.length === 0;
  return r;
}

function check(b: Buffer, r: GlbReport) {
  if (b.length < 20 || b.toString('latin1', 0, 4) !== 'glTF') { r.errors.push('This is not a GLB file'); return; }
  if (b.readUInt32LE(4) !== 2) r.errors.push(`glTF version ${b.readUInt32LE(4)} is not supported`);
  if (b.readUInt32LE(8) !== b.length) { r.errors.push(`The file should be ${b.readUInt32LE(8)} bytes long, but is ${b.length}`); return; }
  let json: any = null; let bin: Buffer | null = null;
  for (let at = 12; at + 8 <= b.length;) {
    const n = b.readUInt32LE(at); const type = b.readUInt32LE(at + 4); const chunk = b.subarray(at + 8, at + 8 + n);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8')); else if (type === 0x004e4942) bin = chunk;
    at += 8 + n + ((4 - (n % 4)) % 4);
  }
  if (!json) { r.errors.push('The scene description is missing'); return; }
  const list = (k: string): any[] => json[k] ?? [];
  const views = list('bufferViews'); const accessors = list('accessors'); const nodes = list('nodes');
  for (const [i, x] of list('buffers').entries()) if (x.uri && !x.uri.startsWith('data:')) r.errors.push(`Buffer ${i} points to another file (${x.uri})`);
  for (const [i, v] of views.entries()) if (v.buffer === 0 && !list('buffers')[0]?.uri && (v.byteOffset ?? 0) + v.byteLength > (bin?.length ?? 0)) r.errors.push(`Buffer view ${i} runs past the end of the data`);
  for (const [i, a] of accessors.entries()) {
    if (a.bufferView === undefined) continue;
    const v = views[a.bufferView]; const item = SIZE[a.componentType] * PARTS[a.type];
    if (!v || !item) { r.errors.push(`Accessor ${i} is invalid`); continue; }
    if (a.count && (a.byteOffset ?? 0) + (v.byteStride || item) * (a.count - 1) + item > v.byteLength) r.errors.push(`Accessor ${i} runs past its buffer view`);
  }
  // Textures: an image must be embedded, because the project moves GLB files on their own.
  for (const [i, img] of list('images').entries()) if (img.bufferView === undefined && !img.uri?.startsWith('data:')) r.errors.push(`Texture image ${i} is missing (${img.uri ?? 'no data'})`);
  for (const [i, t] of list('textures').entries()) if (t.source === undefined && !t.extensions) r.errors.push(`Texture ${i} has no image`);
  for (const m of list('materials')) for (const t of [m.pbrMetallicRoughness?.baseColorTexture, m.pbrMetallicRoughness?.metallicRoughnessTexture, m.normalTexture, m.occlusionTexture, m.emissiveTexture]) {
    if (t && !json.textures?.[t.index]) r.errors.push(`Material "${m.name}" uses a texture that is not in the file`);
  }
  const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity];
  const visit = (i: number, m: number[], depth: number) => {
    const n = nodes[i]; if (!n || depth > 200) return;
    const w = multiply(m, local(n));
    if (n.mesh !== undefined) for (const p of json.meshes?.[n.mesh]?.primitives ?? []) {
      const pos = accessors[p.attributes?.POSITION];
      if (!pos) { r.errors.push('A mesh has no vertices'); continue; }
      r.vertices += pos.count; r.triangles += Math.floor((p.indices !== undefined ? accessors[p.indices]?.count ?? 0 : pos.count) / 3);
      if (!p.attributes.NORMAL) r.warnings.push(`"${n.name ?? 'mesh'}" has no normals`);
      if (n.skin !== undefined && (p.attributes.JOINTS_0 === undefined || p.attributes.WEIGHTS_0 === undefined)) r.errors.push(`"${n.name}" has a skeleton but no skin weights`);
      if (pos.min && pos.max) for (let c = 0; c < 8; c++) {
        const v = [0, 1, 2].map((k) => (c >> k & 1 ? pos.max[k] : pos.min[k]));
        for (let k = 0; k < 3; k++) { const x = w[k] * v[0] + w[k + 4] * v[1] + w[k + 8] * v[2] + w[k + 12]; lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); }
      }
    }
    for (const c of n.children ?? []) visit(c, w, depth + 1);
  };
  const roots: number[] = json.scenes?.[json.scene ?? 0]?.nodes ?? [];
  for (const i of roots) visit(i, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0);
  r.meshes = list('meshes').length; r.materials = list('materials').length; r.textures = list('textures').length;
  r.nodes = nodes.map((n) => n.name).filter(Boolean); r.joints = list('skins')[0]?.joints?.length ?? 0;
  for (const s of list('skins')) if ((s.joints ?? []).some((j: number) => !nodes[j])) r.errors.push('The skeleton points to a joint that does not exist');
  r.clips = list('animations').map((a, i) => ({ name: a.name ?? `clip${i}`, sec: Math.max(0, ...a.samplers.map((s: any) => accessors[s.input]?.max?.[0] ?? 0)) }));
  for (const c of r.clips) if (!(c.sec > 0)) r.warnings.push(`Clip "${c.name}" has no length`);
  if (!r.triangles) r.errors.push('There is nothing to draw in this file');
  if (Number.isFinite(lo[0])) r.size = [0, 1, 2].map((k) => Math.round((hi[k] - lo[k]) * 1000) / 1000) as [number, number, number];
  if (r.triangles && Math.max(...r.size) < 1e-4) r.errors.push('The model has no size');
  r.extras = nodes[roots[0]]?.extras ?? json.scenes?.[json.scene ?? 0]?.extras ?? null;
}
function local(n: any): number[] {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1]; const [a, b, c] = n.scale ?? [1, 1, 1]; const [p, q, s] = n.translation ?? [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0,
    2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, p, q, s, 1];
}
function multiply(a: number[], b: number[]) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
