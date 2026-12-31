"""
Gives a standing character a skeleton. A usable skeleton in the file is kept; otherwise one is built from landmarks (or estimated
from the shape) and every vertex is weighted by distance, limb by limb, so nothing leaks from one limb to another.
"""
import heapq
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from common import WorkerError, bounds, from_gltf, load, main, meshes, save, smooth, to_gltf, world_coords
from mathutils import Matrix, Vector

# bone: (parent, start landmark, end landmark)
BONES = {
    'hips': (None, 'hips', 'spine'), 'spine': ('hips', 'spine', 'chest'), 'chest': ('spine', 'chest', 'neck'), 'neck': ('chest', 'neck', 'head'), 'head': ('neck', 'head', 'head_top'),
    'tail': ('hips', 'tail', 'tail_tip'), 'jaw': ('head', 'jaw', 'jaw_tip'),
}
for S in 'LR':
    BONES |= {f'ear_{S}': ('head', f'ear_{S}', f'ear_{S}_tip'), f'upper_arm_{S}': ('chest', f'upper_arm_{S}', f'lower_arm_{S}'), f'lower_arm_{S}': (f'upper_arm_{S}', f'lower_arm_{S}', f'hand_{S}'),
              f'hand_{S}': (f'lower_arm_{S}', f'hand_{S}', f'hand_{S}_tip'), f'upper_leg_{S}': ('hips', f'upper_leg_{S}', f'lower_leg_{S}'),
              f'lower_leg_{S}': (f'upper_leg_{S}', f'lower_leg_{S}', f'foot_{S}'), f'foot_{S}': (f'lower_leg_{S}', f'foot_{S}', f'toe_{S}')}
CORE = ['hips', 'spine', 'chest', 'neck', 'head'] + [f'{b}_{s}' for b in ('upper_arm', 'lower_arm', 'upper_leg', 'lower_leg', 'foot') for s in 'LR']


def canonical(name):
    """Our name for a bone from another tool (Mixamo, Rigify, VRM-like names), or None."""
    n = re.sub(r'^(mixamorig\d*:?|def-|bip\d*[_ ])', '', name.lower())
    side = 'L' if re.search(r'left|(^|[._ -])l($|[._ -])|_l\d*$|\.l', n) else 'R' if re.search(r'right|(^|[._ -])r($|[._ -])|_r\d*$|\.r', n) else ''
    b = re.sub(r'left|right|[^a-z0-9]', '', n)
    if side:
        b = re.sub(r'(^[lr](?=(upper|lower|fore|hand|foot|thigh|shin|arm|leg|ear|toe))|[lr]$)', '', b) if not re.search(r'left|right', n) else b
        for pat, to in ((r'^(upperarm|uparm|arm)\d*$', 'upper_arm'), (r'^(forearm|lowerarm)\d*$', 'lower_arm'), (r'^(hand|wrist)$', 'hand'), (r'^(upleg|upperleg|thigh)\d*$', 'upper_leg'),
                        (r'^(leg|lowerleg|shin|calf)\d*$', 'lower_leg'), (r'^(foot|ankle)$', 'foot'), (r'^ear\d*$', 'ear')):
            if re.match(pat, b):
                return f'{to}_{side}'
        return None
    for pat, to in ((r'^(hips?|pelvis)$', 'hips'), (r'^spine$|^spine0*1?$', 'spine'), (r'^(chest|spine0*2|upperchest)$', 'chest'), (r'^neck\d*$', 'neck'), (r'^head$', 'head'), (r'^tail\d*$', 'tail')):
        if re.match(pat, b):
            return to
    return None


def existing(everything, objs):
    """(armature, missing bones) when the file has a skeleton that really moves the mesh."""
    arm = next((o for o in everything if o.type == 'ARMATURE'), None)
    if not arm or len(arm.data.bones) < 5:
        return None
    names = {b.name for b in arm.data.bones}
    for o in objs:
        groups = {g.index for g in o.vertex_groups if g.name in names}
        held = sum(any(g.group in groups and g.weight > 1e-4 for g in v.groups) for v in o.data.vertices)
        if held < len(o.data.vertices) * 0.98:
            return None
    for b in arm.data.bones:
        to = b.name if b.name in BONES else canonical(b.name)
        if to and to not in arm.data.bones:
            old = b.name
            b.name = to  # vertex groups follow
            for o in objs:
                if old in o.vertex_groups:
                    o.vertex_groups[old].name = to
    return arm, [b for b in CORE if b not in arm.data.bones]


def estimate(p):
    """Landmarks from the silhouette of an upright model in an A- or T-pose. In Blender axes."""
    lo, hi = p.min(0), p.max(0)
    H = hi[2] - lo[2]
    mid = np.median(p[(p[:, 2] - lo[2]) / H > 0.6][:, 0])  # of the head: a tail at one side would move the middle
    p = p - [mid, 0, lo[2]]
    # A tail reaches further than a hand and lies low, so it would be taken for an arm or a foot. It is what sticks out behind the back.
    back = p[(np.abs(p[:, 0]) < 0.1 * H) & (np.abs(p[:, 2] / H - 0.45) < 0.08)][:, 1]
    behind = (p[:, 1] > (np.percentile(back, 95) if len(back) else p[:, 1].max()) + 0.03 * H) & (p[:, 2] < 0.6 * H)
    tail = p[behind] if behind.sum() > 0.01 * len(p) and np.ptp(p[behind][:, 1]) > 0.08 * H else None
    if tail is not None:
        p = p[~behind]
    z, ax = p[:, 2] / H, np.abs(p[:, 0]) / H

    def width(a, b, q=98):
        s = (z >= a) & (z < b)
        return np.percentile(ax[s], q) if s.sum() > 5 else 0
    # crotch: lowest slice with material on the centre line, above the feet
    crotch = next((a for a in np.arange(0.06, 0.6, 0.01) if ((z >= a) & (z < a + 0.015) & (ax < 0.012)).sum() > 2), 0.3)
    crotch = float(np.clip(crotch, 0.12, 0.52))
    levels = np.arange(crotch + 0.18, 0.90, 0.01)
    neck = float(levels[np.argmin([width(a - 0.015, a + 0.025) or 9 for a in levels])]) if len(levels) else 0.75
    neck = max(neck, crotch + 0.25)
    leg = p[(z > crotch * 0.3) & (z < crotch * 0.7)]
    lx = float(np.median(np.abs(leg[:, 0]))) if len(leg) else 0.08 * H
    y = lambda a: float(np.median(p[np.abs(z - a) < 0.03][:, 1])) if (np.abs(z - a) < 0.03).any() else 0.0
    arm = (z > crotch) & (z < neck + 0.06)
    reach = ax[arm].max()
    far = p[arm & (ax > reach * 0.93)]
    tip = np.array([np.abs(far[:, 0]).mean(), far[:, 1].mean(), far[:, 2].mean()])
    body = (z > crotch + 0.05) & (z < crotch + 0.12)
    sx = float(np.clip(np.percentile(ax[body], 70) * 0.85 if body.any() else 0.1, 0.05, 0.16)) * H
    beside = (np.abs(z - neck + 0.09) < 0.04) & (ax > 0.75 * width(neck - 0.13, neck - 0.05))  # the outside of the shoulder: a chin or a belly would pull the middle forward
    sh = np.array([sx, float(np.median(p[beside][:, 1])) if beside.any() else y(neck - 0.06), (neck - 0.055) * H])
    c = lambda q: np.array([0, y(q), q * H])
    J = {'hips': c(crotch + 0.03), 'spine': c(crotch + 0.35 * (neck - crotch)), 'chest': c(crotch + 0.65 * (neck - crotch)), 'neck': c(neck - 0.01), 'head': c(neck + 0.035), 'head_top': np.array([0, y(0.9), H]),
         'upper_arm_L': sh, 'lower_arm_L': sh + (tip - sh) * 0.46, 'hand_L': sh + (tip - sh) * 0.84, 'hand_L_tip': tip,
         'upper_leg_L': np.array([lx, y(crotch), crotch * H]), 'lower_leg_L': np.array([lx, y(crotch * 0.5), crotch * 0.52 * H]), 'foot_L': np.array([lx, y(0.05), 0.05 * H])}
    J['toe_L'] = np.array([lx, float(p[z < 0.05][:, 1].min()) * 0.8, 0.02 * H])
    for k in [k for k in J if '_L' in k]:
        J[k.replace('_L', '_R')] = J[k] * [-1, 1, 1]
    if tail is not None:
        root = tail[tail[:, 1] < np.percentile(tail[:, 1], 12)]
        J['tail'] = np.array([np.median(root[:, 0]), root[:, 1].min(), np.median(root[:, 2])])
        J['tail_tip'] = tail[np.argmax(np.linalg.norm(tail - J['tail'], axis=1))]
    return {k: v + [mid, 0, lo[2]] for k, v in J.items()}, bool(reach > 0.22)


def along(p, pts):
    """Distance to a polyline and the position on it (in points, 0…n-1)."""
    best, pos = np.full(len(p), np.inf), np.zeros(len(p))
    for i in range(len(pts) - 1):
        a, ab = pts[i], pts[i + 1] - pts[i]
        t = np.clip((p - a) @ ab / (ab @ ab), 0, 1)
        d = np.linalg.norm(p - a - t[:, None] * ab, axis=1)
        m = d < best
        best[m], pos[m] = d[m], (i + t)[m]
    return best, pos


def ramp(pos, at, w=0.18):
    return smooth(at - w, at + w, pos)


def over_skin(p, e, start):
    """Distance of every vertex from one of them, along the surface."""
    n = len(p)
    ends, to = np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]]
    order = np.argsort(ends, kind='stable')
    at, to = np.searchsorted(ends[order], np.arange(n + 1)).tolist(), to[order]
    far = np.linalg.norm(p[ends[order]] - p[to], axis=1).tolist()
    to = to.tolist()
    d = [np.inf] * n
    d[start] = 0.0
    todo = [(0.0, start)]
    while todo:
        x, i = heapq.heappop(todo)
        if x > d[i]:
            continue
        for k in range(at[i], at[i + 1]):
            y = x + far[k]
            if y < d[to[k]]:
                d[to[k]] = y
                heapq.heappush(todo, (y, to[k]))
    return np.array(d)


def reaches(p, e, J):
    """For arms, legs and tail: 1 where the skin belongs to it, 0 where it is only near, as a hip is to a hanging hand. For models in one piece."""
    near = lambda q: int(np.argmin(np.linalg.norm(p - q, axis=1)))
    out = {}
    H = np.ptp(p[:, 2])
    for S in 'LR':  # cut the figure below the armpit: the piece with the hand is the arm
        hand, shoulder = near(J[f'hand_{S}_tip']), J[f'upper_arm_{S}'][2]
        for cut in np.arange(shoulder, p[hand][2] + 0.03 * H, -0.01 * H):
            low = p[:, 2] < cut
            lab = pieces(e[low[e].all(1)], len(p))
            arm = lab == lab[hand]
            if np.abs(p[arm][:, 0] - J['hips'][0]).min() > 0.25 * abs(J[f'hand_{S}_tip'][0] - J['hips'][0]):  # it does not reach the middle of the body
                out[f'piece_{S}'] = arm
                out[f'arm_{S}'] = np.where(arm, 1.0, smooth(cut - 0.01 * H, cut + 0.07 * H, p[:, 2]))
                break
    for name, tip, root, a, b in [*((f'leg_{S}', f'toe_{S}', f'upper_leg_{S}', 1.0, 1.5) for S in 'LR'), ('tail', 'tail_tip', 'tail', 0.80, 1.10)]:
        if tip in J:
            d = over_skin(p, e, near(J[tip]))
            L = d[near(J[root])]
            if np.isfinite(L):
                out[name] = 1 - smooth(a * L, b * L, d)
    return out


def weigh(p, J, lab, skin={}):
    """Weights for every vertex: {bone: array}. `skin` comes from reaches()."""
    H = max(v[2] for v in J.values()) - min(v[2] for v in J.values())
    W = {b: np.zeros(len(p)) for b in BONES if b in J or b in ('hips',)}
    z = p[:, 2]
    # The trunk of the body, by height
    mids = [J['hips'][2] + 0.5 * (J['spine'][2] - J['hips'][2]), J['spine'][2] + 0.5 * (J['chest'][2] - J['spine'][2]), J['chest'][2] + 0.75 * (J['neck'][2] - J['chest'][2]), J['neck'][2] + 0.55 * (J['head'][2] - J['neck'][2])]
    s = [smooth(m - r * H, m + r * H, z) for m, r in zip(mids, (0.045, 0.045, 0.028, 0.020))]
    trunk = {'hips': 1 - s[0], 'spine': s[0] - s[0] * s[1], 'chest': s[0] * s[1] * (1 - s[2]), 'neck': s[0] * s[1] * s[2] * (1 - s[3]), 'head': s[0] * s[1] * s[2] * s[3]}
    left = np.ones(len(p))  # what the limbs leave for the trunk
    head = trunk['head']

    def limb(names, points, radius, gate, far=1.9, own=False, whole=None):
        nonlocal left
        pts = [J[k] for k in points]
        d, pos = along(p, pts)
        r = radius * (1 + 1.1 * smooth(1.1, 1.8, pos)) if own else radius  # hands are wider than arms: thumbs, wings
        w = (1 - smooth(r * 1.25, r * far, d)) * gate * left
        if whole is not None:  # known to be the limb, however thick it is
            w = np.where(whole, left, w)
        if own and 'normal' in skin:  # the skin of an arm faces away from its middle; the flank beside it faces towards it. Fingers face every way.
            a, b = pts[0], pts[-1]
            u = (b - a) / np.linalg.norm(b - a)
            q = p - a - np.outer((p - a) @ u, u)
            away = smooth(-0.25, 0.25, (q * skin['normal']).sum(1) / np.maximum(np.linalg.norm(q, axis=1), 1e-6))
            inner = (np.abs(p[:, 0] - J['hips'][0]) < np.abs((a + np.outer((p - a) @ u, u))[:, 0] - J['hips'][0])) & (pos < 1.7) & (whole is None or ~whole)
            w = np.where(inner, w * away, w)
        if own:  # a separate piece that ends at the shoulder, such as a waistcoat, stays with the body; a sleeve follows the arm
            reach = np.zeros(lab.max() + 1)
            np.maximum.at(reach, lab, np.where(w > 0.5, pos, 0))
            w = w * smooth(0.40, 0.65, reach[lab])
        for i, n in enumerate(names):
            up = 1.0 if i == 0 else ramp(pos, i)
            down = 1.0 if i == len(names) - 1 else 1 - ramp(pos, i + 1)
            W[n] += w * up * down
        left = left - w

    def girth(points, lo, hi, gate):
        """Typical distance from the limb axis to its surface."""
        d, pos = along(p, [J[k] for k in points])
        m = (pos > lo) & (pos < hi) & gate & (d < 0.09 * H)
        return float(np.clip(np.percentile(d[m], 75), 0.015 * H, 0.075 * H)) if m.sum() > 8 else 0.035 * H

    low_head = 1 - head
    if 'tail' in skin:  # first, or its tip on the ground would become a foot
        W['tail'] += skin['tail'] * left
        left = left * (1 - skin['tail'])
    # An elephant's trunk hangs before the chest, but it goes with the head.
    nose = [J[k] for k in sorted(J) if k.startswith('nose_')]
    if nose:
        d, pos = along(p, nose)
        r = (0.185 - 0.019 * pos) * sum(np.linalg.norm(b - a) for a, b in zip(nose, nose[1:]))  # it gets thinner to the tip
        w = 1 - smooth(1.2 * r, 1.6 * r, d)
        W['head'] += w
        left = left - w
    if 'shell' in J:  # a tortoise's shell is hard: all of it moves as one, and an arm that swings past does not bend it
        c = J['shell']
        e = np.hypot((p[:, 0] - c[0]) / np.linalg.norm(J['shell_side'] - c), (z - c[2]) / np.linalg.norm(J['shell_top'] - c))
        w = smooth(-0.004 * H, 0.022 * H, p[:, 1] - c[1]) * (1 - smooth(1.02, 1.10, e)) * left
        W['chest'] += 0.35 * w  # the same mixture everywhere, so that it stays hard and still follows a bent back
        W['spine'] += 0.40 * w
        W['hips'] += 0.25 * w
        left = left - w
    for S, sg in (('L', 1), ('R', -1)):
        side = sg * p[:, 0]
        if f'ear_{S}' in J:
            a, b = J[f'ear_{S}'], J[f'ear_{S}_tip']
            L = np.linalg.norm(b - a)
            t = (p - a) @ (b - a) / L
            lat = np.linalg.norm(p - a - np.outer(t / L, b - a), axis=1)
            m = (t > 0.3 * L) & (t < L) & (lat < 0.5 * L) & (side > 0)
            r = float(np.percentile(lat[m], 98)) if m.sum() > 8 else 0.3 * L
            # It ends at the tip: below a hanging ear there is an arm.
            w = smooth(-0.02 * L, 0.24 * L, t) * (1 - smooth(1.10 * L, 1.25 * L, t)) * (1 - smooth(r * 1.25, r * 1.7, lat)) * (side > 0) * left
            if a[2] - b[2] > 0.5 * L:  # a hanging ear lies on the cheek, which must stay where it is
                w = w * smooth(-0.16 * L, -0.02 * L, side - sg * (a + np.outer(t / L, b - a))[:, 0])
            W[f'ear_{S}'] += w
            left = left - w
        arm = [f'upper_arm_{S}', f'lower_arm_{S}', f'hand_{S}', f'hand_{S}_tip']
        ax = J[arm[1]] - J[arm[0]]
        t = (p - J[arm[0]]) @ ax / np.linalg.norm(ax)
        r = 1.1 * girth(arm, 1.2, 1.9, side > J[arm[1]][0] * sg)  # measured past the elbow, clear of the body
        limb(arm[:3], arm, r, smooth(-0.2 * r, 1.3 * r, t) * low_head * skin.get(f'arm_{S}', 1), 1.55, own=True, whole=skin.get(f'piece_{S}'))
        leg = [f'upper_leg_{S}', f'lower_leg_{S}', f'foot_{S}', f'toe_{S}']
        r = girth(leg, 0.6, 1.7, side > 0)
        hz = J[leg[0]][2]
        gate = (1 - smooth(hz - 0.8 * r, hz + 0.35 * r, z)) * smooth(-0.25 * r, 0.25 * r, side) * low_head * skin.get(f'leg_{S}', 1)
        # Everything low belongs to a leg, however wide the foot or the trouser is.
        ankle = 1 - smooth(J[f'foot_{S}'][2] + 0.01 * H, J[f'foot_{S}'][2] + 0.05 * H, z)
        before = left.copy()
        limb(leg[:3], leg, r, gate)
        rest = left * ankle * (side > 0) * low_head * skin.get(f'leg_{S}', 1)  # not a tail that reaches the ground
        W[f'foot_{S}'] += rest
        left = np.minimum(left - rest, before)
    if 'tail' in J and 'tail' not in skin:
        a, b = J['tail'], J['tail_tip']
        L = np.linalg.norm(b - a)
        d, _ = along(p, [a, b])
        t = p[:, 1] - a[1]
        w = smooth(-0.10 * L, 0.45 * L, t) * (1 - smooth(0.9 * L, 1.6 * L, d)) * left * low_head * (z < J['chest'][2])
        W['tail'] += w
        left = left - w
    for k, v in trunk.items():
        W[k] += v * left
    return W


def weld(me, p, size):
    """One id per position, and the edges between them. glTF doubles vertices along texture seams; both copies must move together."""
    _, first, ids = np.unique(np.round(p / (size * 2e-6)).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    e = np.empty(len(me.edges) * 2, 'i')
    me.edges.foreach_get('vertices', e)
    e = np.unique(np.sort(ids.ravel()[e].reshape(-1, 2), 1), axis=0)
    return first, ids.ravel(), e[e[:, 0] != e[:, 1]]


def relax(W, e, steps=5):
    """Smooth weights over the surface. Separate pieces (eyes, buttons) cannot pick up weights from the body."""
    n = np.maximum(np.bincount(e.ravel(), minlength=len(W)), 1)[:, None]
    for _ in range(steps):
        s = np.zeros_like(W)
        np.add.at(s, e[:, 0], W[e[:, 1]])
        np.add.at(s, e[:, 1], W[e[:, 0]])
        W = 0.5 * W + 0.5 * s / n
    return W


def pieces(e, count):
    """Label of the connected piece of each vertex."""
    lab = np.arange(count)
    while True:
        m = np.minimum(lab[e[:, 0]], lab[e[:, 1]])
        new = lab.copy()
        np.minimum.at(new, e[:, 0], m)
        np.minimum.at(new, e[:, 1], m)
        new = new[new]
        if (new == lab).all():
            return lab
        lab = new


def build(J):
    arm = bpy.data.objects.new('rig', bpy.data.armatures.new('rig'))
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    for name, (parent, a, b) in BONES.items():
        if a not in J or b not in J:
            continue
        eb = arm.data.edit_bones.new(name)
        eb.head, eb.tail = Vector(J[a]), Vector(J[b])
        if eb.length < 1e-4:
            eb.tail = eb.head + Vector((0, 0, 0.01))
        if parent:
            eb.parent = arm.data.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm


def run(req):
    everything = load(req['input'])
    objs = [o for o in meshes(everything) if len(o.data.polygons)]
    if not objs:
        raise WorkerError('The model has no surfaces')
    warnings = []
    kept = existing(everything, objs)
    if kept:
        arm, missing = kept
        if missing:
            warnings.append(f"The model's own skeleton has no {', '.join(missing)}; some movements will be simpler")
        save(req['out'], animations=True)
        return {'out': req['out'], 'existingSkeleton': True, 'bones': [b.name for b in arm.data.bones], 'missing': missing, 'unweighted': 0, 'warnings': warnings}

    if any(o.type == 'ARMATURE' for o in everything):
        warnings.append('The skeleton in the file does not move the whole model, so a new one was built')
    marks = req.get('landmarks') or next((json.loads(o['landmarks']) for o in everything if o.get('landmarks')), None)
    procedural = any(o.get('procedural') for o in everything)
    # One mesh in world space, without old skinning
    for o in objs:
        M = o.matrix_world.copy()
        if o.data.users > 1:
            o.data = o.data.copy()
        o.modifiers.clear()
        o.vertex_groups.clear()
        o.parent = None
        o.data.transform(M)
        o.matrix_world = Matrix.Identity(4)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    o = objs[0]
    for x in list(bpy.data.objects):
        if x != o:
            bpy.data.objects.remove(x)
    p = world_coords(o)
    lo, hi = bounds([o])
    guessed = False
    if marks:
        J = {k: from_gltf(v) for k, v in marks.items()}
        H = hi[2] - lo[2]
        if any((v < lo - 0.1 * H).any() or (v > hi + 0.1 * H).any() for v in J.values()):
            raise WorkerError('The landmarks do not fit this model')
    else:
        J, spread = estimate(p)
        guessed = True
        warnings.append('Joints were estimated from the shape. Check the animation preview')
        if not spread:
            warnings.append('The arms are close to the body, so they may pull on it when they move')

    first, copy_of, edges = weld(o.data, p, float(hi[2] - lo[2]))
    p = p[first]
    ids, lab = np.unique(pieces(edges, len(p)), return_inverse=True)
    skin = {}
    if guessed:
        n = np.empty(len(o.data.vertices) * 3, 'f')
        o.data.vertices.foreach_get('normal', n)
        n = n.reshape(-1, 3)[first] @ np.array(o.matrix_world.to_3x3().inverted_safe())  # normals turn with the inverse transpose
        skin = {**reaches(p, edges, J), 'normal': n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)}
    W = weigh(p, J, lab, skin)
    names = [n for n in BONES if n in W and BONES[n][1] in J and BONES[n][2] in J]
    A = np.stack([W[n] for n in names], 1)
    # A generated model has a fine, uneven skin: smooth over a fixed part of its height, not a fixed number of steps
    A = relax(A, edges, int(np.clip((0.035 * (hi[2] - lo[2]) / np.linalg.norm(p[edges[:, 0]] - p[edges[:, 1]], axis=1).mean()) ** 2 * 2, 5, 60)) if guessed else 5)
    if 'jaw' in names and 'beak' in J:  # the lower half of a beak is a piece of its own
        of = lambda a, b: np.linalg.norm(center - (J[a] + J[b]) / 2, axis=1)
        center = np.stack([np.bincount(lab, p[:, i]) for i in range(3)], 1) / np.bincount(lab)[:, None]
        A[(of('jaw', 'jaw_tip') < 0.04 * float(hi[2] - lo[2]))[lab] & (of('jaw', 'jaw_tip') < of('beak', 'beak_tip'))[lab]] = np.eye(len(names))[names.index('jaw')]
    # Small hard parts such as eyes and buttons move as one.
    inv, count = lab, np.bincount(lab)
    mean = np.zeros((len(ids), A.shape[1]))
    np.add.at(mean, inv, A)
    mean /= count[:, None]
    ext = np.zeros(len(ids))
    for a in range(3):
        mx, mn = np.full(len(ids), -np.inf), np.full(len(ids), np.inf)
        np.maximum.at(mx, inv, p[:, a])
        np.minimum.at(mn, inv, p[:, a])
        ext = np.maximum(ext, mx - mn)
    rigid = (ext < 0.12 * (hi[2] - lo[2])) & (len(ids) > 1)
    A = np.where(rigid[inv][:, None], mean[inv], A)
    # At most four bones per vertex, adding up to one
    drop = np.argsort(A, 1)[:, :-4]
    np.put_along_axis(A, drop, 0, 1)
    A[A < 0.01] = 0
    total = A.sum(1)
    unweighted = int((total < 1e-6).sum())
    if unweighted:
        A[total < 1e-6, names.index('hips')] = 1
        total = A.sum(1)
    A = (A / total[:, None])[copy_of]

    arm = build(J)
    for i, n in enumerate(names):
        g = o.vertex_groups.new(name=n)
        q = np.round(A[:, i], 3)
        for val in np.unique(q[q > 0]):
            g.add(np.nonzero(q == val)[0].tolist(), float(val), 'REPLACE')
    o.parent = arm
    m = o.modifiers.new('rig', 'ARMATURE')
    m.object = arm
    arm['landmarks'] = json.dumps({k: to_gltf(v) for k, v in J.items()})
    arm['procedural'] = procedural
    save(req['out'])
    share = {n: int((A[:, i] > 0.5).sum()) for i, n in enumerate(names)}
    empty = [n for n, c in share.items() if not c and n not in ('neck', 'spine')]
    if empty:
        warnings.append(f"These bones move almost nothing: {', '.join(empty)}")
    return {'out': req['out'], 'existingSkeleton': False, 'estimated': guessed, 'bones': names, 'missing': [b for b in CORE if b not in names], 'unweighted': unweighted, 'maxInfluences': int((A > 0).sum(1).max()),
            'vertices': len(A), 'share': share, 'landmarks': {k: to_gltf(v) for k, v in J.items()}, 'warnings': warnings}


main(run)
