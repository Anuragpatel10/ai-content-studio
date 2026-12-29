#!/usr/bin/env python3
"""Check GLB files without 3D software: structure, buffers, textures, skeleton, clips and size.
   validate-glb.py model.glb [more.glb] [--require-rig] [--clips idle,walk] [--max-triangles 50000]
Prints JSON. Exit code 0 = all usable, 1 = a file has errors."""
import argparse
import json
import os
import struct
import sys

SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
PARTS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT2': 4, 'MAT3': 9, 'MAT4': 16}


def local(n):
    if 'matrix' in n:
        return n['matrix']
    x, y, z, w = n.get('rotation', (0, 0, 0, 1))
    a, b, c = n.get('scale', (1, 1, 1))
    t = n.get('translation', (0, 0, 0))
    return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0,
            2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, *t, 1]


def multiply(a, b):
    return [sum(a[k * 4 + r] * b[c * 4 + k] for k in range(4)) for c in range(4) for r in range(4)]


def inspect(path):
    r = {'file': path, 'ok': False, 'errors': [], 'warnings': [], 'bytes': 0, 'meshes': 0, 'triangles': 0, 'vertices': 0, 'materials': 0, 'textures': 0, 'joints': 0, 'clips': [], 'size': [0, 0, 0]}
    try:
        with open(path, 'rb') as f:
            data = f.read()
        r['bytes'] = len(data)
        check(data, r)
    except OSError as e:
        r['errors'].append(f'The file cannot be read: {e.strerror}')
    except (ValueError, KeyError, IndexError, TypeError, struct.error, RecursionError) as e:
        r['errors'].append(f'The file is damaged: {type(e).__name__} {e}')
    r['ok'] = not r['errors']
    return r


def check(b, r):
    err, warn = r['errors'].append, r['warnings'].append
    if len(b) < 20 or b[:4] != b'glTF':
        return err('This is not a GLB file')
    version, total = struct.unpack_from('<II', b, 4)
    if version != 2:
        err(f'glTF version {version} is not supported')
    if total != len(b):
        return err(f'The file should be {total} bytes long, but is {len(b)}')
    j, binary, at = None, b'', 12
    while at + 8 <= len(b):
        n, kind = struct.unpack_from('<II', b, at)
        chunk = b[at + 8:at + 8 + n]
        if kind == 0x4E4F534A:
            j = json.loads(chunk.decode('utf8'))
        elif kind == 0x004E4942:
            binary = chunk
        at += 8 + n + (-n % 4)
    if j is None:
        return err('The scene description is missing')
    get = lambda k: j.get(k, [])
    views, acc, nodes = get('bufferViews'), get('accessors'), get('nodes')
    embedded = bool(get('buffers')) and 'uri' not in get('buffers')[0]
    for i, x in enumerate(get('buffers')):
        if x.get('uri') and not x['uri'].startswith('data:'):
            err(f"Buffer {i} points to another file ({x['uri']})")
    for i, v in enumerate(views):
        if embedded and v.get('buffer', 0) == 0 and v.get('byteOffset', 0) + v['byteLength'] > len(binary):
            err(f'Buffer view {i} runs past the end of the data')
    for i, a in enumerate(acc):
        if 'bufferView' not in a:
            continue
        item = SIZE.get(a.get('componentType'), 0) * PARTS.get(a.get('type'), 0)
        if not item or a['bufferView'] >= len(views):
            err(f'Accessor {i} is invalid')
            continue
        v = views[a['bufferView']]
        if a['count'] and a.get('byteOffset', 0) + (v.get('byteStride') or item) * (a['count'] - 1) + item > v['byteLength']:
            err(f'Accessor {i} runs past its buffer view')
    for i, img in enumerate(get('images')):
        if 'bufferView' not in img and not img.get('uri', '').startswith('data:'):
            err(f"Texture image {i} is missing ({img.get('uri', 'no data')})")
    for i, t in enumerate(get('textures')):
        if 'source' not in t and 'extensions' not in t:
            err(f'Texture {i} has no image')
    for m in get('materials'):
        pbr = m.get('pbrMetallicRoughness', {})
        for t in (pbr.get('baseColorTexture'), pbr.get('metallicRoughnessTexture'), m.get('normalTexture'), m.get('occlusionTexture'), m.get('emissiveTexture')):
            if t and t['index'] >= len(get('textures')):
                err(f"Material \"{m.get('name')}\" uses a texture that is not in the file")
    lo, hi = [float('inf')] * 3, [float('-inf')] * 3

    def visit(i, above, depth):
        if i >= len(nodes) or depth > 200:
            return
        n = nodes[i]
        w = multiply(above, local(n))
        if 'mesh' in n:
            for p in j['meshes'][n['mesh']]['primitives']:
                at = p['attributes']
                if 'POSITION' not in at:
                    err('A mesh has no vertices')
                    continue
                pos = acc[at['POSITION']]
                r['vertices'] += pos['count']
                r['triangles'] += (acc[p['indices']]['count'] if 'indices' in p else pos['count']) // 3
                if 'NORMAL' not in at:
                    warn(f"\"{n.get('name', 'mesh')}\" has no normals")
                if 'skin' in n and ('JOINTS_0' not in at or 'WEIGHTS_0' not in at):
                    err(f"\"{n.get('name')}\" has a skeleton but no skin weights")
                if 'min' in pos and 'max' in pos:
                    for c in range(8):
                        v = [(pos['max'] if c >> k & 1 else pos['min'])[k] for k in range(3)]
                        for k in range(3):
                            x = w[k] * v[0] + w[k + 4] * v[1] + w[k + 8] * v[2] + w[k + 12]
                            lo[k], hi[k] = min(lo[k], x), max(hi[k], x)
        for c in n.get('children', []):
            visit(c, w, depth + 1)

    scenes = get('scenes')
    for i in (scenes[j.get('scene', 0)].get('nodes', []) if scenes else []):
        visit(i, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0)
    r['meshes'], r['materials'], r['textures'] = len(get('meshes')), len(get('materials')), len(get('textures'))
    skins = get('skins')
    r['joints'] = len(skins[0].get('joints', [])) if skins else 0
    if any(k >= len(nodes) for s in skins for k in s.get('joints', [])):
        err('The skeleton points to a joint that does not exist')
    for i, a in enumerate(get('animations')):
        sec = max([0.0] + [acc[s['input']].get('max', [0])[0] for s in a['samplers']])
        r['clips'].append({'name': a.get('name', f'clip{i}'), 'sec': round(sec, 4)})
        if sec <= 0:
            warn(f"Clip \"{a.get('name')}\" has no length")
    if not r['triangles']:
        err('There is nothing to draw in this file')
    elif hi[0] >= lo[0]:
        r['size'] = [round(hi[k] - lo[k], 3) for k in range(3)]
        if max(r['size']) < 1e-4:
            err('The model has no size')


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('files', nargs='+')
    p.add_argument('--require-rig', action='store_true', help='fail when there is no skeleton')
    p.add_argument('--clips', default='', help='comma-separated clips that must exist')
    p.add_argument('--max-triangles', type=int, default=0)
    o = p.parse_args()
    out = []
    for f in o.files:
        r = inspect(f)
        if not r['errors']:
            if o.require_rig and not r['joints']:
                r['errors'].append('There is no skeleton')
            have = {c['name'] for c in r['clips'] if c['sec'] > 0}
            r['errors'] += [f'The clip "{c}" is missing' for c in o.clips.split(',') if c and c not in have]
            if o.max_triangles and r['triangles'] > o.max_triangles:
                r['errors'].append(f"{r['triangles']} triangles, more than {o.max_triangles}")
            r['ok'] = not r['errors']
        out.append(r)
    print(json.dumps(out if len(out) > 1 else out[0], indent=2, ensure_ascii=False))
    sys.exit(0 if all(r['ok'] for r in out) else 1)


if __name__ == '__main__':
    main()
