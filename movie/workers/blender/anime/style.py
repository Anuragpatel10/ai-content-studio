"""The anime look: flat light bands, ink lines and sharp cartoon shadows. Shared by every 3D story."""
import sys, os, math, random
import bpy, bmesh
from mathutils import Vector, noise as mnoise

SUN = Vector((-.50, -.55, .72)).normalized()
SHADE, LIT = (.40, .45, .74), (1.08, 1.03, .93)
SKY = [(.76, .91, .95), (.34, .68, .92), (.11, .38, .78)]
HAZE = (.56, .78, .90)


class NT:
    """Small helper for shader nodes."""
    def __init__(s, tree): s.t = tree; tree.nodes.clear()
    def n(s, kind, inputs=None, **props):
        x = s.t.nodes.new("ShaderNode" + kind)
        for k, v in props.items(): setattr(x, k, v)
        for k, v in (inputs or {}).items():
            if isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, x.inputs[k])
            else: x.inputs[k].default_value = v
        return x
    def m(s, op, a, b=0.0, c=0.0): return s.n("Math", {0: a, 1: b, 2: c}, operation=op).outputs[0]
    def mix(s, f, a, b, blend="MIX"):
        x = s.n("Mix", data_type="RGBA", blend_type=blend)
        for i, v in ((0, f), (6, a), (7, b)):
            if isinstance(v, bpy.types.NodeSocket): s.t.links.new(v, x.inputs[i])
            else: x.inputs[i].default_value = (*v, 1) if isinstance(v, tuple) and len(v) == 3 else v
        return x.outputs[2]
    def step(s, v, lo, hi): return s.n("MapRange", {"Value": v, "From Min": lo, "From Max": hi}, interpolation_type="SMOOTHSTEP").outputs[0]
    def noise(s, vec, scale, detail=2, stretch=(1, 1, 1)):
        return s.n("TexNoise", {"Vector": s.n("Mapping", {"Vector": vec, "Scale": stretch}).outputs[0], "Scale": scale, "Detail": detail}).outputs["Fac"]
    def obj(s): return s.n("TexCoord").outputs["Object"]
    def xyz(s, v): return s.n("SeparateXYZ", {0: v}).outputs
    def dot(s, a, b): return s.n("VectorMath", {0: a, 1: b}, operation="DOT_PRODUCT").outputs["Value"]
    def out(s, sh, kind="OutputMaterial"): s.t.links.new(sh, s.n(kind).inputs["Surface"])


def material(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    return m, NT(m.node_tree)


def paint(name, color, pattern=None, haze=0.0, shadows=True, rim=None, shade=SHADE):
    """Flat colour in three light bands. pattern(t, color) may return a colour socket; rim lights the edges."""
    m, t = material(name); geo = t.n("NewGeometry")
    col = pattern(t, color) if pattern else (*color, 1)
    d = t.dot(geo.outputs["Normal"], SUN); lit = t.step(d, .10, .15)
    if shadows:
        p = t.n("VectorMath", {0: geo.outputs["Position"], 1: SUN * .045}, operation="ADD").outputs[0]
        lit = t.m("MULTIPLY", lit, t.m("SUBTRACT", 1, t.n("Raycast", {"Position": p, "Direction": SUN, "Length": 60}).outputs["Is Hit"]))
    band = t.mix(t.m("MULTIPLY", t.step(d, .70, .74), lit), t.mix(lit, shade, tuple(.87 * v for v in LIT)), LIT)
    c = t.mix(1.0, col, band, "MULTIPLY")
    if rim:
        edge = t.step(t.n("LayerWeight", {"Blend": .5}).outputs["Facing"], .70, .76)
        c = t.mix(t.m("MULTIPLY", edge, .75), c, rim)
    if haze: c = t.mix(haze, c, HAZE)
    t.out(t.n("Emission", {"Color": c}).outputs[0]); return m


def flat(name, color, alpha=1.0):
    m, t = material(name); e = t.n("Emission", {"Color": (*color, 1)}).outputs[0]
    t.out(e if alpha == 1 else t.n("MixShader", {0: alpha, 1: t.n("BsdfTransparent").outputs[0], 2: e}).outputs[0]); return m


def ink(ob, w=.012):
    """Ink outline: a slightly bigger inside-out shell of which only the far side is drawn."""
    m = bpy.data.materials.get("Ink")
    if not m:
        m, t = material("Ink")
        t.out(t.n("MixShader", {0: t.n("NewGeometry").outputs["Backfacing"], 1: t.n("Emission", {"Color": (.020, .012, .028, 1)}).outputs[0],
                                2: t.n("BsdfTransparent").outputs[0]}).outputs[0])
    ob.data.materials.append(m); s = ob.modifiers.new("Ink", "SOLIDIFY")
    s.thickness, s.offset, s.use_flip_normals, s.material_offset, s.use_rim = w, 1, True, len(ob.data.materials) - 1, False
    return ob


def mesh(name, V, F, m, smooth=True, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), fix=True):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in V], [], F); me.materials.append(m)
    if fix:
        b = bmesh.new(); b.from_mesh(me); bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-5); bmesh.ops.recalc_face_normals(b, faces=b.faces); b.to_mesh(me); b.free()
    for p in me.polygons: p.use_smooth = smooth
    ob = link(bpy.data.objects.new(name, me)); ob.parent = parent; ob.location, ob.rotation_euler = loc, rot
    return ob


def ball(name, r, m, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), seg=40, rings=24, shape=None):
    """Ellipsoid with radii r. shape(unit vector) may return a changed one."""
    V, F = [], []
    for j in range(rings + 1):
        for i in range(seg):
            a, b = 2 * math.pi * i / seg, math.pi * j / rings; p = Vector((math.sin(b) * math.cos(a), math.sin(b) * math.sin(a), math.cos(b)))
            p = shape(p) if shape else p; V.append((p.x * r[0], p.y * r[1], p.z * r[2]))
    for j in range(rings):
        for i in range(seg): k = (i + 1) % seg; F.append((j * seg + i, (j + 1) * seg + i, (j + 1) * seg + k, j * seg + k))
    return mesh(name, V, F, m, True, parent, loc, rot)


def tube(name, pts, r, m, parent=None, seg=10):
    """Round bar through the points. r is one radius or one for each point."""
    pts = [Vector(p) for p in pts]; n = len(pts); R = r if isinstance(r, (list, tuple)) else [r] * n; V, F = [], []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        a = d.cross(Vector((0, 0, 1)) if abs(d.z) < .9 else Vector((1, 0, 0))).normalized(); b = a.cross(d)
        V += [p + R[i] * (math.cos(q) * a + math.sin(q) * b) for q in (2 * math.pi * k / seg for k in range(seg))]
    for i in range(n - 1):
        for k in range(seg): j = (k + 1) % seg; F.append((i * seg + k, i * seg + j, (i + 1) * seg + j, (i + 1) * seg + k))
    return mesh(name, V, F + [tuple(range(seg))[::-1], tuple(range((n - 1) * seg, n * seg))], m, True, parent)


def turned(name, profile, m, parent=None, loc=(0, 0, 0), a0=0.0, a1=360.0, seg=72):
    """Shape turned on a potter's wheel from (radius, height) points. a0..a1 leaves a gap to look inside."""
    full = abs(a1 - a0) >= 360; n = seg if full else seg + 1; V, F = [], []
    for i in range(n):
        a = math.radians(a0 + (a1 - a0) * i / seg); V += [(r * math.cos(a), r * math.sin(a), z) for r, z in profile]
    k = len(profile)
    for i in range(seg):
        j = (i + 1) % n
        for q in range(k - 1): F.append((i * k + q, j * k + q, j * k + q + 1, i * k + q + 1))
    return mesh(name, V, F, m, True, parent, loc)


def leaf(name, length, width, m, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), thick=.018, tip=.62):
    """Feather or leaf along +X."""
    V, F, n = [], [], 14
    for i in range(n + 1):
        q = i / n; w = width * (math.sin(math.pi * min(1, q / (2 * tip))) if q < tip else math.cos(math.pi / 2 * (q - tip) / (1 - tip)) ** .8) * .5 + .004
        V += [(length * q, 0, w), (length * q, -thick, 0), (length * q, 0, -w), (length * q, thick, 0)]
    for i in range(n):
        for k in range(4): F.append((i * 4 + k, i * 4 + (k + 1) % 4, i * 4 + 4 + (k + 1) % 4, i * 4 + 4 + k))
    return mesh(name, V, F + [(0, 1, 2, 3), tuple(n * 4 + k for k in range(4))], m, True, parent, loc, rot)


def sky(sun=None):
    """Painted sky with drifting clouds. sun = (x, height) as seen from a camera that looks along +Y."""
    w = bpy.data.worlds.new("Sky"); bpy.context.scene.world = w; w.use_nodes = True; t = NT(w.node_tree)
    d = t.n("TexCoord").outputs["Generated"]; z = t.xyz(d)[2]
    c = t.mix(t.step(z, .18, .55), t.mix(t.step(z, 0, .22), SKY[0], SKY[1]), SKY[2])
    cl = t.n("TexNoise", {"Vector": t.n("Mapping", {"Vector": d, "Scale": (2.0, 2.0, 6.0), "Location": (.9, 0, .55)}).outputs[0], "Scale": 1.8, "Detail": 5, "Roughness": .5}).outputs["Fac"]
    up = t.step(z, .05, .14)
    c = t.mix(t.m("MULTIPLY", t.step(cl, .545, .56), up), c, (.72, .85, .95)); c = t.mix(t.m("MULTIPLY", t.step(cl, .59, .605), up), c, (.99, .99, 1))
    if sun:
        q = t.m("MAXIMUM", t.dot(d, Vector((sun[0], 1, sun[1])).normalized()), 0)
        c = t.mix(t.m("MULTIPLY", t.m("POWER", q, 60), .8), c, (1, .93, .62)); c = t.mix(t.step(q, .9950, .9953), c, (1.0, .90, .45)); c = t.mix(t.step(q, .9968, .9971), c, (1.5, 1.35, .9))
    t.out(t.n("Background", {"Color": c}).outputs[0], "OutputWorld")


def link(ob): bpy.context.scene.collection.objects.link(ob); return ob


def empty(name, loc=(0, 0, 0)): ob = bpy.data.objects.new(name, None); ob.location = loc; return link(ob)


def use_gpu(sc):
    """Cycles on the graphics card when there is one that it knows, otherwise on the processor."""
    prefs = bpy.context.preferences.addons["cycles"].preferences; sc.cycles.device = "CPU"
    for kind in ("METAL", "CUDA", "HIP", "ONEAPI"):
        try: prefs.compute_device_type = kind
        except TypeError: continue
        prefs.get_devices(); found = [d for d in prefs.devices if d.type == kind]
        if not found: continue
        for d in prefs.devices: d.use = d.type == kind
        sc.cycles.device = "GPU"; return kind
    return "CPU"


SIZE = [1920, 1080, 20]                                  # width, height, samples; set by the worker


def stage(o=None):
    """An empty scene with the settings of the anime look."""
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; r = sc.render; r.engine = "CYCLES"; use_gpu(sc); c = sc.cycles
    r.resolution_x, r.resolution_y, r.resolution_percentage = SIZE[0], SIZE[1], 100
    c.samples, c.use_adaptive_sampling, c.adaptive_threshold, c.use_denoising, c.max_bounces, c.transparent_max_bounces = SIZE[2], True, .07, True, 6, 32
    c.denoising_use_gpu = c.device == "GPU"   # on the processor this takes six times as long as the drawing
    sc.view_settings.view_transform, sc.view_settings.look, sc.view_settings.exposure = "Standard", "None", 0
    f = r.image_settings; f.file_format, f.color_mode, f.color_depth, f.compression = "PNG", "RGB", "8", 15; r.use_persistent_data = True
    return sc
