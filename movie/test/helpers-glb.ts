/** A tiny GLB written by hand: boxes as named nodes, with optional clips that turn the first box. */
export function boxGlb(boxes: { name: string; size: [number, number, number]; at?: [number, number, number]; color: [number, number, number]; material?: string }[], clips: string[] = []) {
  const chunks: Buffer[] = []; const views: object[] = []; const accessors: object[] = []; let offset = 0;
  const add = (data: Float32Array | Uint16Array, type: string, extra: object = {}) => {
    const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength); const pad = Buffer.alloc((4 - (b.length % 4)) % 4);
    views.push({ buffer: 0, byteOffset: offset, byteLength: b.length }); chunks.push(b, pad); offset += b.length + pad.length;
    accessors.push({ bufferView: views.length - 1, componentType: data instanceof Float32Array ? 5126 : 5123, count: data.length / ({ SCALAR: 1, VEC3: 3, VEC4: 4 } as Record<string, number>)[type], type, ...extra });
    return accessors.length - 1;
  };
  const meshes: object[] = []; const nodes: object[] = []; const materials: object[] = [];
  for (const b of boxes) {
    const p: number[] = []; const n: number[] = []; const idx: number[] = [];
    for (const axis of [0, 1, 2]) for (const s of [-1, 1]) {
      const u = (axis + 1) % 3; const w = (axis + 2) % 3; const base = p.length / 3;
      for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const q = [0, 0, 0]; q[axis] = s; q[u] = a * s; q[w] = c; p.push(...q.map((x, i) => (x * b.size[i]) / 2)); const m = [0, 0, 0]; m[axis] = s; n.push(...m); }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const half = b.size.map((x) => x / 2);
    materials.push({ name: b.material ?? b.name, pbrMetallicRoughness: { baseColorFactor: [...b.color, 1], metallicFactor: 0, roughnessFactor: 0.8 } });
    meshes.push({ name: b.name, primitives: [{ attributes: { POSITION: add(new Float32Array(p), 'VEC3', { min: half.map((x) => -x), max: half }), NORMAL: add(new Float32Array(n), 'VEC3') }, indices: add(new Uint16Array(idx), 'SCALAR'), material: materials.length - 1 }] });
    nodes.push({ name: b.name, mesh: meshes.length - 1, translation: b.at ?? [0, 0, 0] });
  }
  const animations = clips.map((name, i) => {
    const a = 0.3 + i * 0.4;
    const input = add(new Float32Array([0, 0.5, 1]), 'SCALAR', { min: [0], max: [1] });
    const output = add(new Float32Array([0, 0, 0, 1, 0, 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1]), 'VEC4');
    return { name, samplers: [{ input, output, interpolation: 'LINEAR' }], channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }] };
  });
  const json: Record<string, unknown> = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, materials, accessors, bufferViews: views, buffers: [{ byteLength: offset }] };
  if (animations.length) json.animations = animations;
  let text = Buffer.from(JSON.stringify(json)); text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const head = (len: number, type: number) => { const h = Buffer.alloc(8); h.writeUInt32LE(len, 0); h.writeUInt32LE(type, 4); return h; };
  const top = Buffer.alloc(12); top.write('glTF'); top.writeUInt32LE(2, 4); top.writeUInt32LE(12 + 8 + text.length + 8 + offset, 8);
  return Buffer.concat([top, head(text.length, 0x4e4f534a), text, head(offset, 0x004e4942), ...chunks]);
}
