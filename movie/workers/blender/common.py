"""Shared helpers for the Blender workers: request/result files, glTF import/export, colours and mesh building."""
import json
import math
import os
import sys
import traceback

import bpy
import numpy as np


class WorkerError(Exception):
    """A failure whose message is fit to show in the studio."""


def main(run):
    """Run `run(request) -> dict` and always write the result file."""
    req_path, res_path = sys.argv[sys.argv.index('--') + 1:][:2]
    res = {'ok': False, 'error': None, 'warnings': []}
    try:
        with open(req_path, encoding='utf8') as f:
            req = json.load(f)
        reset()
        res.update(run(req) or {})
        res['ok'] = True
    except WorkerError as e:
        res['error'] = str(e)
    except Exception as e:  # reported to the caller, never swallowed
        traceback.print_exc()
        res['error'] = f'{type(e).__name__}: {e}'
    with open(res_path + '.part', 'w', encoding='utf8') as f:
        json.dump(res, f)
    os.replace(res_path + '.part', res_path)
    if not res['ok']:
        print('[worker]', res['error'], file=sys.stderr)
        sys.exit(1)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 24


def load(path):
    """Import a GLB and return the new objects."""
    if not os.path.isfile(path):
        raise WorkerError(f'The model file is missing: {os.path.basename(path)}')
    before = set(bpy.data.objects)
    try:
        bpy.ops.import_scene.gltf(filepath=path, bone_heuristic='TEMPERANCE')
    except RuntimeError as e:
        raise WorkerError(f'The model could not be read: {str(e).strip().splitlines()[-1][:200]}') from e
    # The importer adds an icosphere that only serves as the display shape of bones.
    shapes = {b.custom_shape for o in bpy.data.objects if o.type == 'ARMATURE' for b in o.pose.bones if b.custom_shape}
    for o in bpy.data.objects:
        if o.type == 'ARMATURE':
            for b in o.pose.bones:
                b.custom_shape = None
    for o in shapes:
        bpy.data.objects.remove(o)
    return [o for o in bpy.data.objects if o not in before]


def save(path, animations=False):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    part = path[:-4] + '.part.glb'
    bpy.ops.export_scene.gltf(
        filepath=part, export_format='GLB', export_yup=True, export_apply=False, export_extras=True, export_vertex_color='ACTIVE',
        export_all_vertex_colors=False, export_animations=animations, export_animation_mode='NLA_TRACKS', export_skins=True,
        export_influence_nb=4, export_all_influences=False, export_optimize_animation_size=True, export_def_bones=False, export_lights=False, export_cameras=False)
    os.replace(part, path)


def meshes(objects=None):
    return [o for o in (objects if objects is not None else bpy.data.objects) if o.type == 'MESH']


def coords(me):
    a = np.empty(len(me.vertices) * 3, 'f')
    me.vertices.foreach_get('co', a)
    return a.reshape(-1, 3).astype('d')


def world_coords(o):
    m = np.array(o.matrix_world)
    return coords(o.data) @ m[:3, :3].T + m[:3, 3]


def bounds(objs):
    bpy.context.view_layer.update()
    pts = [world_coords(o) for o in objs if len(o.data.vertices)]
    if not pts:
        raise WorkerError('The model has no geometry')
    return np.min([p.min(0) for p in pts], 0), np.max([p.max(0) for p in pts], 0)


def triangles(objs):
    total = 0
    for o in objs:
        n = np.empty(len(o.data.polygons), 'i')
        o.data.polygons.foreach_get('loop_total', n)
        total += int((n - 2).sum())
    return total


def to_gltf(p):
    return [round(float(p[0]), 5), round(float(p[2]), 5), round(float(-p[1]), 5)]


def from_gltf(p):
    return np.array([p[0], -p[2], p[1]], 'd')


# --- Colours: vertex colours are linear, as glTF wants them ------------------------------------------------------
def rgb(h):
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def mix(a, b, t):
    t = np.clip(np.asarray(t, 'd'), 0, 1)
    return np.asarray(a) * (1 - t[..., None]) + np.asarray(b) * t[..., None]


def shade(c, k):
    """k > 0 lightens, k < 0 darkens."""
    c = np.asarray(c, 'd')
    return c + (1 - c) * k if k > 0 else c * (1 + k)


def smooth(a, b, x):
    t = np.clip((np.asarray(x, 'd') - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


MATERIALS = {  # name: roughness, metallic, emission, alpha
    'fur': (0.85, 0, 0, 1), 'skin': (0.6, 0, 0, 1), 'cloth': (0.9, 0, 0, 1), 'eye': (0.12, 0, 0, 1), 'glow_white': (0.3, 0, 0.35, 1), 'gloss': (0.35, 0, 0, 1),
    'ground': (0.95, 0, 0, 1), 'foliage': (0.8, 0, 0, 1), 'bark': (0.9, 0, 0, 1), 'rock': (0.85, 0, 0, 1), 'petal': (0.6, 0, 0, 1), 'wall': (0.9, 0, 0, 1),
    'wood': (0.75, 0, 0, 1), 'water': (0.08, 0, 0, 0.86), 'glow': (0.4, 0, 0.9, 1), 'gold': (0.3, 0.9, 0, 1), 'snow': (0.7, 0, 0, 1),
}


def material(name):
    """A material that takes its colour from the vertex colours."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    rough, metal, glow, alpha = MATERIALS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = name not in ('petal', 'foliage')
    b = m.node_tree.nodes['Principled BSDF']
    col = m.node_tree.nodes.new('ShaderNodeVertexColor')
    col.layer_name = 'Color'
    m.node_tree.links.new(col.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if glow:
        b.inputs['Emission Color'].default_value = (1, 0.8, 0.45, 1) if name == 'glow' else (1, 1, 1, 1)
        b.inputs['Emission Strength'].default_value = glow
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    return m


# --- Mesh building -----------------------------------------------------------------------------------------------
def rot(rx=0, ry=0, rz=0):
    """Rotation matrix from degrees, applied x then y then z."""
    a, b, c = (math.radians(v) for v in (rx, ry, rz))
    X = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])
    Y = np.array([[math.cos(b), 0, math.sin(b)], [0, 1, 0], [-math.sin(b), 0, math.cos(b)]])
    Z = np.array([[math.cos(c), -math.sin(c), 0], [math.sin(c), math.cos(c), 0], [0, 0, 1]])
    return Z @ Y @ X


def align(d):
    """Rotation that takes +Z to direction d."""
    d = np.asarray(d, 'd') / (np.linalg.norm(d) or 1)
    up = np.array([0, 1.0, 0]) if abs(d[2]) > 0.95 else np.array([0, 0, 1.0])
    x = np.cross(up, d)
    x /= np.linalg.norm(x)
    return np.stack([x, np.cross(d, x), d], 1)


_ICO = {}


def ico(sub):
    if sub not in _ICO:
        import bmesh
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1)
        _ICO[sub] = (np.array([v.co[:] for v in bm.verts]), np.array([[v.index for v in f.verts] for f in bm.faces]))
        bm.free()
    return _ICO[sub]


class Mesh:
    """Collects coloured parts, then becomes one Blender object with one material per part kind."""

    def __init__(self):
        self.v, self.c, self.f, self.m, self.flat = [], [], [], [], []
        self.n = 0
        self.mats = []

    def add(self, v, f, color, mat, flat=False):
        v = np.asarray(v, 'd')
        color = np.broadcast_to(np.asarray(color, 'd'), v.shape)
        if mat not in self.mats:
            self.mats.append(mat)
        self.v.append(v)
        self.c.append(color)
        for face in (f.tolist() if isinstance(f, np.ndarray) else f):
            self.f.append([i + self.n for i in face])
            self.m.append(self.mats.index(mat))
            self.flat.append(flat)
        self.n += len(v)
        return self

    def ball(self, at, r, color, mat, sub=2, R=None, noise=0, seed=0, top=None):
        """Ellipsoid. `noise` makes it lumpy; `top` is the colour of its upper side."""
        v, f = ico(sub)
        p = v * (1 + noise * lumps(v * 2.1, seed))[:, None] if noise else v
        c = mix(color, top, smooth(-0.5, 0.8, v[:, 2])) if top is not None else color
        p = p * np.broadcast_to(r, 3)
        return self.add((p @ R.T if R is not None else p) + at, f, c, mat)

    def tube(self, pts, radii, color, mat, seg=8, caps=True, end=None, flat=False):
        """Tapered tube along points; `end` is the colour at the far end."""
        pts = np.asarray(pts, 'd')
        radii = np.broadcast_to(np.asarray(radii, 'd'), len(pts))
        a = np.linspace(0, 2 * math.pi, seg, endpoint=False)
        ring = np.stack([np.cos(a), np.sin(a), 0 * a], 1)
        tan = np.gradient(pts, axis=0) if len(pts) > 2 else np.repeat((pts[-1] - pts[0])[None], len(pts), 0)
        v = np.concatenate([p + ring * r @ align(t).T for p, r, t in zip(pts, radii, tan)])
        f = [[i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j] for i in range(len(pts) - 1) for j in range(seg)]
        if caps:
            f += [list(range(seg))[::-1], [(len(pts) - 1) * seg + j for j in range(seg)]]
        c = mix(color, end, np.repeat(np.linspace(0, 1, len(pts)), seg)) if end is not None else color
        return self.add(v, f, c, mat, flat)

    def box(self, at, size, color, mat, R=None, bevel=0.0):
        s = np.asarray(size, 'd') / 2
        if bevel:
            # each corner becomes three points, which gives chamfered edges
            v, idx = [], {}
            for x in (-1, 1):
                for y in (-1, 1):
                    for z in (-1, 1):
                        for k in range(3):
                            p = np.array([x, y, z]) * s
                            for j in range(3):
                                if j != k:
                                    p[j] -= bevel * [x, y, z][j]
                            idx[x, y, z, k] = len(v)
                            v.append(p)
            f = []
            for k in range(3):
                a, b = [i for i in range(3) if i != k]
                for sgn in (-1, 1):
                    q = []
                    for u, w in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                        c = [0, 0, 0]
                        c[k], c[a], c[b] = sgn, u, w
                        q.append(idx[*c, k])
                    f.append(q)
                for u in (-1, 1):
                    for w in (-1, 1):
                        c, d = [0, 0, 0], [0, 0, 0]
                        c[k], c[a], c[b] = -1, u, w
                        d[k], d[a], d[b] = 1, u, w
                        f.append([idx[*c, a], idx[*d, a], idx[*d, b], idx[*c, b]])
            f += [[idx[x, y, z, k] for k in range(3)] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
            v = np.array(v)
            f = [q if np.dot(np.cross(v[q[1]] - v[q[0]], v[q[2]] - v[q[0]]), v[q].mean(0)) > 0 else q[::-1] for q in f]
        else:
            v = np.array([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]) * s
            f = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]
        return self.add((v @ R.T if R is not None else v) + at, f, color, mat, True)

    def build(self, name, link=True):
        me = bpy.data.meshes.new(name)
        v = np.concatenate(self.v)
        me.from_pydata(v.tolist(), [], self.f)
        me.polygons.foreach_set('material_index', self.m)
        me.polygons.foreach_set('use_smooth', [not x for x in self.flat])
        for m in self.mats:
            me.materials.append(material(m))
        a = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
        a.data.foreach_set('color', np.concatenate([np.concatenate(self.c), np.ones((len(v), 1))], 1).astype('f').ravel())
        me.color_attributes.active_color = a
        me.update()
        return place(me, name) if link else me


def place(me, name, at=(0, 0, 0), rz=0.0, scale=1.0, parent=None):
    o = bpy.data.objects.new(name, me)
    o.location = at
    o.rotation_euler = (0, 0, rz)
    o.scale = (scale,) * 3 if np.isscalar(scale) else scale
    o.parent = parent
    bpy.context.scene.collection.objects.link(o)
    return o


def lumps(p, seed=0):
    """Cheap smooth noise in -1…1 from a few sine waves. Same input, same output."""
    r = np.random.default_rng(seed + 11)
    out = np.zeros(len(p))
    for i in range(5):
        k = r.normal(size=3) * (1 + i * 0.35)
        out += np.sin(p @ k + r.uniform(0, 6.3)) / (1 + i * 0.4)
    return out / 2.6
