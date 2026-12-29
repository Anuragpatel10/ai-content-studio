"""
Cleans a generated model and writes two files: `processed` (full detail) and `optimized` (fewer triangles, smaller textures).
The input file is never changed. Objects keep their names and shared meshes stay shared, so places and winged props survive.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from common import WorkerError, bounds, coords, load, main, meshes, save, to_gltf, triangles
from mathutils import Matrix, Vector


def islands(bm):
    """Connected pieces, as lists of faces."""
    seen, out = set(), []
    for f in bm.faces:
        if f in seen:
            continue
        seen.add(f)
        stack, part = [f], []
        while stack:
            g = stack.pop()
            part.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h not in seen:
                        seen.add(h)
                        stack.append(h)
        out.append(part)
    return out


def flat_faces(me):
    """Which faces are shaded flat: their corner normals equal the face normal. Needed because glTF stores no such flag."""
    n = len(me.loops)
    cn = np.empty(n * 3, 'f')
    me.corner_normals.foreach_get('vector', cn)
    fn = np.empty(len(me.polygons) * 3, 'f')
    me.polygons.foreach_get('normal', fn)
    total = np.empty(len(me.polygons), 'i')
    me.polygons.foreach_get('loop_total', total)
    owner = np.repeat(np.arange(len(total)), total)
    dot = np.einsum('ij,ij->i', cn.reshape(-1, 3), fn.reshape(-1, 3)[owner])
    worst = np.ones(len(total))
    np.minimum.at(worst, owner, dot)
    return worst > 0.9998


def clean(me, size, debris):
    """Returns counts of what was repaired."""
    n = {'loose': 0, 'merged': 0, 'degenerate': 0, 'flipped': 0, 'debris': 0, 'open_edges': 0, 'non_manifold': 0}
    co = coords(me)
    if not np.isfinite(co).all():
        raise WorkerError('The model has broken coordinates')
    if len(me.polygons):
        me.polygons.foreach_set('use_smooth', ~flat_faces(me))
        if 'custom_normal' in me.attributes:
            me.attributes.remove(me.attributes['custom_normal'])
    bm = bmesh.new()
    bm.from_mesh(me)
    before = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=size * 1e-6)
    n['merged'] = before - len(bm.verts)
    faces = len(bm.faces)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=size * 1e-7)
    dead = [f for f in bm.faces if f.calc_area() < size * size * 1e-14]
    bmesh.ops.delete(bm, geom=dead, context='FACES_ONLY')
    seen, twins = set(), []
    for f in bm.faces:  # the same triangle twice flickers
        k = frozenset(v.index for v in f.verts)
        if k in seen:
            twins.append(f)
        seen.add(k)
    bmesh.ops.delete(bm, geom=twins, context='FACES_ONLY')
    n['degenerate'] = faces - len(bm.faces)
    wires = [e for e in bm.edges if not e.link_faces]
    bmesh.ops.delete(bm, geom=wires, context='EDGES')
    loose = [v for v in bm.verts if not v.link_faces]
    n['loose'] = len(loose) + len(wires)
    bmesh.ops.delete(bm, geom=loose, context='VERTS')

    parts = islands(bm)
    if debris and len(parts) > 1:
        total = len(bm.faces)
        junk = [p for p in parts if len(p) < max(4, total * 0.0005)]
        n['debris'] = len(junk)
        bmesh.ops.delete(bm, geom=[f for p in junk for f in p], context='FACES')
        junk_ids = {id(p) for p in junk}
        parts = [p for p in parts if id(p) not in junk_ids]
    # Normals: closed pieces point outwards; open ones (petals, ground) only change when their faces disagree.
    for p in parts:
        edges = {e for f in p for e in f.edges}
        opened = any(e.is_boundary for e in edges)
        mixed = any(len(e.link_faces) == 2 and not e.is_contiguous for e in edges)
        if not mixed and (opened or sum(f.calc_center_median().dot(f.normal) * f.calc_area() for f in p) > 0):
            continue
        old = {f: f.normal.copy() for f in p}
        bmesh.ops.recalc_face_normals(bm, faces=p)
        changed = [f for f in p if f.normal.dot(old[f]) < 0]
        if opened and len(changed) > len(p) / 2:
            bmesh.ops.reverse_faces(bm, faces=p)
            changed = [f for f in p if f.normal.dot(old[f]) < 0]
        n['flipped'] += len(changed)
    n['open_edges'] = sum(e.is_boundary for e in bm.edges)
    n['non_manifold'] = sum(len(e.link_faces) > 2 for e in bm.edges)
    bm.to_mesh(me)
    bm.free()
    me.update()
    return n


def unwrap(objs, place):
    """UVs for meshes without any. Places get flat ones in metres, which tile; single models get a real unwrap."""
    done = 0
    for me in {o.data for o in objs if not o.data.uv_layers and len(o.data.polygons)}:
        uv = me.uv_layers.new(name='UVMap')
        done += 1
        if place:
            idx = np.empty(len(me.loops), 'i')
            me.loops.foreach_get('vertex_index', idx)
            uv.data.foreach_set('uv', coords(me)[idx][:, :2].astype('f').ravel())
            continue
        o = next(o for o in objs if o.data == me)
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004)
        bpy.ops.object.mode_set(mode='OBJECT')
    return done


def only(o, keep):
    """Copy of an object with just the faces whose index is in `keep`."""
    c = o.copy()
    c.data = o.data.copy()
    bpy.context.scene.collection.objects.link(c)
    bm = bmesh.new()
    bm.from_mesh(c.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context='FACES')
    bm.to_mesh(c.data)
    bm.free()
    return c


def decimate(o, ratio):
    m = o.modifiers.new('fewer', 'DECIMATE')
    m.ratio = ratio
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()), preserve_all_data_layers=True, depsgraph=bpy.context.evaluated_depsgraph_get())
    o.modifiers.remove(m)
    return me


def replace(old, new):
    name = old.name
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.data == old:
            o.data = new
    bpy.data.meshes.remove(old)
    new.name = name


def reduce(objs, target):
    now = triangles(objs)
    if now <= target:
        return
    users = {}
    for o in objs:
        users.setdefault(o.data, []).append(o)
    fixed = sum(triangles([v[0]]) * len(v) for me, v in users.items() if triangles([v[0]]) < 200 or 'water' in v[0].name)
    single = len(users) == 1
    for me, who in users.items():
        o = who[0]
        n = triangles([o])
        if n < 200 or 'water' in o.name:
            continue
        ratio = max(0.02, (target - fixed) / max(1, now - fixed))
        if not single:
            replace(me, decimate(o, ratio))
            continue
        # One character: small separate parts (eyes, nose, buttons) carry the expression, so they keep their detail.
        bm = bmesh.new()
        bm.from_mesh(me)
        parts = islands(bm)
        size = [sum(len(f.verts) - 2 for f in p) for p in parts]
        small = {f.index for p, s in zip(parts, size) if s < n * 0.03 for f in p}
        kept = sum(s for s in size if s < n * 0.03)
        everything = set(range(len(bm.faces)))
        bm.free()
        if not small or kept > target * 0.5:
            replace(me, decimate(o, ratio))
            continue
        a, b = only(o, everything - small), only(o, small)
        a.data = decimate(a, max(0.02, (target - kept) / (n - kept)))
        bpy.ops.object.select_all(action='DESELECT')
        a.select_set(True)
        b.select_set(True)
        bpy.context.view_layer.objects.active = a
        bpy.ops.object.join()
        replace(me, a.data)
        bpy.data.objects.remove(a)


def textures(limit):
    out = []
    for im in bpy.data.images:
        w, h = im.size
        if w and max(w, h) > limit:
            k = limit / max(w, h)
            im.scale(max(1, round(w * k)), max(1, round(h * k)))
            im.pack()
        if w:
            out.append({'name': im.name, 'from': [w, h], 'to': list(im.size)})
    return out


def fit(objs, everything, height):
    """Scale to a height in metres, stand on the ground and centre over the origin."""
    lo, hi = bounds(objs)
    s = height / max(1e-9, float(hi[2] - lo[2]))
    M = Matrix.Scale(s, 4) @ Matrix.Translation(Vector((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])))
    rigged = any(o.type == 'ARMATURE' for o in everything)
    for o in [o for o in everything if o.parent is None]:
        o.matrix_world = M @ o.matrix_world
    bpy.context.view_layer.update()
    if not rigged and all(o.parent is None and o.data.users == 1 for o in objs):
        for o in objs:
            o.data.transform(o.matrix_world)
            o.matrix_world = Matrix.Identity(4)
    for o in everything:
        if o.get('landmarks'):
            marks = json.loads(o['landmarks'])
            o['landmarks'] = json.dumps({k: to_gltf(M @ Vector((p[0], -p[2], p[1]))) for k, p in marks.items()})
    return s


def extent(lo, hi):
    return [abs(x) for x in to_gltf(hi - lo)]


def run(req):
    everything = load(req['input'])
    objs = [o for o in meshes(everything) if len(o.data.polygons)]
    if not objs:
        raise WorkerError('The model has no surfaces')
    warnings = []
    lo, hi = bounds(objs)
    size = float(np.linalg.norm(hi - lo))
    before = {'triangles': triangles(objs), 'vertices': sum(len(o.data.vertices) for o in objs), 'objects': len(objs), 'size': extent(lo, hi)}
    place = len(objs) > 20
    procedural = any(o.get('procedural') for o in everything) or bool(bpy.context.scene.get('procedural'))
    fixed = {}
    for me in {o.data for o in objs}:
        for k, v in clean(me, size, debris=not procedural and not place).items():
            fixed[k] = fixed.get(k, 0) + v
    if req.get('height'):
        if place:
            warnings.append('A height was asked for a place, and ignored')
        else:
            fit(objs, everything, float(req['height']))
    fixed['unwrapped'] = 0 if procedural and place else unwrap(objs, place)
    if fixed['open_edges'] and not procedural:
        warnings.append(f"The surface has {fixed['open_edges']} open edges, so holes may show from some angles")
    if fixed['non_manifold']:
        warnings.append(f"{fixed['non_manifold']} edges are shared by more than two faces")
    save(req['processed'])
    clean_tris = triangles(objs)
    target = int(req.get('targetTriangles') or 0)
    if target:
        reduce(objs, target)
    objs = meshes()
    images = textures(int(req.get('textureSize') or 2048))
    save(req['optimized'])
    after = {'triangles': triangles(objs), 'vertices': sum(len(o.data.vertices) for o in objs), 'objects': len(objs)}
    if target and after['triangles'] > target * 1.15:
        warnings.append(f"Kept {after['triangles']} triangles; {target} would have damaged the shape")
    lo, hi = bounds(objs)
    return {'processed': req['processed'], 'optimized': req['optimized'], 'before': before, 'after': {**after, 'size': extent(lo, hi), 'cleanTriangles': clean_tris}, 'fixed': fixed,
            'textures': images, 'warnings': warnings, 'bytes': os.path.getsize(req['optimized'])}


main(run)
