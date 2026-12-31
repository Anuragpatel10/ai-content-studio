"""Small props. Butterflies and birds get wing nodes, pivoted at the body, that the scene engine can flap."""
import math

import bpy
import numpy as np

from common import Mesh, lumps, mix, place, rgb, rot, shade

GREEN = '#5f9e4a'


def prop(p, color):
    c = rgb(color)
    root = bpy.data.objects.new(p['id'], None)
    bpy.context.scene.collection.objects.link(root)
    root['procedural'] = True
    KINDS[p['kind']](root, c)
    return {'kind': p['kind'], 'nodes': sorted(o.name for o in root.children_recursive)}


def part(M, name, root, at=(0, 0, 0)):
    o = M.build(name)
    o.parent = root
    o.location = at
    return o


def sheet(M, outline, color_fn, mat='petal', thick=0.0, dome=0.0):
    """A flat shape in the XY plane, filled as rings around its centre. Two-sided."""
    o = np.asarray(outline, 'd')
    mid = o.mean(0)
    rings = np.linspace(0.08, 1, 9)
    n = len(o)
    v = np.concatenate([mid + (o - mid) * r for r in rings])
    k = np.repeat(rings, n)
    f = [[i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j] for i in range(len(rings) - 1) for j in range(n)] + [list(range(n))[::-1]]
    f = [q[::-1] for q in f] if _area(o) < 0 else f
    z = dome * (1 - k * k)
    M.add(np.c_[v, z], f, color_fn(v, k), mat)


def _area(o):
    x, y = o[:, 0], o[:, 1]
    return np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y)


def wing_shape(a0, a1, r, bumps=0.0, n=40):
    """Teardrop from the origin between two angles (degrees)."""
    t = np.linspace(0, 1, n)
    a = np.radians(a0 + (a1 - a0) * t)
    rad = r * np.sin(np.pi * t) ** 0.42 * (1 + bumps * np.sin(t * 9 * math.pi))
    return np.c_[np.cos(a) * rad, np.sin(a) * rad]


def butterfly(root, c):
    B = Mesh()
    dark = rgb('#3a2a24')
    B.ball([0, 0.012, 0], [0.012, 0.045, 0.012], dark, 'fur', 3).ball([0, -0.026, 0.003], [0.015, 0.020, 0.015], shade(dark, 0.12), 'fur', 3)
    B.ball([0, -0.052, 0.006], 0.015, dark, 'fur', 3)
    for s in (1, -1):
        B.ball([0.009 * s, -0.062, 0.010], 0.0062, np.ones(3) * 0.95, 'gloss', 2).ball([0.0105 * s, -0.0672, 0.0105], 0.0034, np.zeros(3) + 0.01, 'gloss', 2)
        B.tube([[0.005 * s, -0.060, 0.018], [0.014 * s, -0.080, 0.040], [0.026 * s, -0.092, 0.052]], [0.0014, 0.0012, 0.001], dark, 'fur', 5).ball([0.026 * s, -0.092, 0.053], 0.0032, dark, 'fur', 1)
    part(B, 'body', root)
    edge, light = shade(c, -0.82), mix(c, np.ones(3), np.array(0.62))
    for s, name in ((1, 'wing_L'), (-1, 'wing_R')):
        W = Mesh()
        for a0, a1, r, spots, z in ((-88, 28, 0.165, [(-52, 0.128, 0.016), (-20, 0.128, 0.012), (-38, 0.085, 0.022)], 0.002), (4, 92, 0.118, [(44, 0.078, 0.019), (22, 0.094, 0.009), (68, 0.094, 0.009)], 0)):
            o = wing_shape(a0, a1, r, 0.02)

            def col(v, k, spots=spots):
                q = mix(light, c, k * 1.35)
                q = mix(q, edge, (k > 0.86) * 1.0)
                for a, d, rr in spots:
                    q = mix(q, light, 1.0 * (np.hypot(v[:, 0] - math.cos(math.radians(a)) * d, v[:, 1] - math.sin(math.radians(a)) * d) < rr))
                return q
            sheet(W, o, col)
            W.v[-1][:, 2] += z
        W.v = [v * [s, 1, 1] for v in W.v]
        if s < 0:
            W.f = [q[::-1] for q in W.f]
        part(W, name, root, (0.008 * s, -0.005, 0.010))


def bird(root, c):
    B = Mesh()
    B.ball([0, 0, 0.085], [0.055, 0.078, 0.056], c, 'fur', 4)
    v = B.v[0]
    B.c[0] = mix(c, mix(c, np.ones(3), np.array(0.8)), 1.0 * (v[:, 2] - 0.085 + 0.5 * (v[:, 1] + 0.03) < -0.004))
    B.ball([0, -0.062, 0.145], 0.042, c, 'fur', 3)
    B.tube([[0, -0.098, 0.145], [0, -0.118, 0.142], [0, -0.132, 0.137]], [0.013, 0.008, 0.001], rgb('#f2a02e'), 'gloss', 10)
    B.box([0, 0.105, 0.090], [0.045, 0.085, 0.010], shade(c, -0.3), 'fur', rot(18), 0.003)
    for s in (1, -1):
        B.ball([0.030 * s, -0.090, 0.156], 0.0085, np.zeros(3) + 0.01, 'eye', 2).ball([0.032 * s, -0.0975, 0.160], 0.0028, np.ones(3), 'glow_white', 1)
        B.tube([[0.018 * s, 0, 0.04], [0.018 * s, -0.004, 0.004]], 0.004, rgb('#f2a02e'), 'gloss', 6)
        for a in (-0.5, 0, 0.5):
            B.tube([[0.018 * s, -0.004, 0.004], [0.018 * s + 0.022 * math.sin(a), -0.004 - 0.022 * math.cos(a), 0.003]], 0.003, rgb('#f2a02e'), 'gloss', 5)
    part(B, 'body', root)
    for s, name in ((1, 'wing_L'), (-1, 'wing_R')):
        W = Mesh()
        W.ball([0.060 * s, 0.018, 0], [0.068, 0.040, 0.008], shade(c, -0.18), 'fur', 3, rot(0, 0, 12 * s)).ball([0.105 * s, 0.040, 0], [0.050, 0.022, 0.006], shade(c, -0.42), 'fur', 2, rot(0, 0, 28 * s))
        part(W, name, root, (0.045 * s, -0.005, 0.105))


def petals(M, at, c, n=6, r=0.05, w=0.026, tilt=22, center='#f6c945', R=None):
    R = np.eye(3) if R is None else R
    for i in range(n):
        Q = R @ rot(0, 0, 360 / n * i) @ rot(0, -tilt, 0)
        M.ball(np.asarray(at) + Q @ np.array([r * 0.62, 0, 0]), [r * 0.62, w, 0.006], c, 'petal', 2, Q, top=mix(c, np.ones(3), np.array(0.25)))
    M.ball(np.asarray(at) + R @ np.array([0, 0, 0.004]), [0.019, 0.019, 0.013], rgb(center), 'petal', 2, R)


def leaf(M, at, L, w, R, c):
    M.ball(np.asarray(at) + R @ np.array([L / 2, 0, 0]), [L / 2, w, 0.005], c, 'foliage', 2, R, top=shade(c, 0.15))


def flower(root, c):
    M = Mesh()
    g = rgb(GREEN)
    M.tube([[0, 0, 0], [0.012, -0.004, 0.10], [0.004, -0.010, 0.21], [0, -0.022, 0.30]], [0.008, 0.007, 0.006, 0.006], g, 'foliage', 8)
    leaf(M, [0.008, 0, 0.07], 0.11, 0.026, rot(0, -38, 20), g)
    leaf(M, [0.008, 0, 0.12], 0.09, 0.022, rot(0, -40, 200), g)
    petals(M, [0, -0.026, 0.305], c, 7, 0.075, 0.030, 14, R=rot(38))
    part(M, 'flower', root)


def lantern(root, c):
    M = Mesh()
    metal = rgb('#6b4a2c')
    M.tube([[0, 0, 0], [0, 0, 0.018], [0, 0, 0.030]], [0.085, 0.085, 0.066], metal, 'wood', 6, flat=True)
    M.tube([[0, 0, 0.21], [0, 0, 0.225], [0, 0, 0.285], [0, 0, 0.30]], [0.088, 0.088, 0.030, 0.014], metal, 'wood', 6, flat=True)
    for i in range(6):
        a = math.radians(60 * i)
        M.tube([[0.070 * math.cos(a), 0.070 * math.sin(a), 0.028], [0.070 * math.cos(a), 0.070 * math.sin(a), 0.212]], 0.006, metal, 'wood', 6)
    t = np.linspace(0, math.pi, 12)
    M.tube(np.c_[np.cos(t) * 0.05, 0 * t, 0.285 + np.sin(t) * 0.075], 0.005, metal, 'wood', 6)
    M.ball([0, 0, 0.115], [0.046, 0.046, 0.070], mix(c, rgb('#ffe9a8'), np.array(0.6)), 'glow', 3)
    part(M, 'lantern', root)


def treasure(root, c):
    M = Mesh()
    wood, gold = mix(rgb('#8a5630'), c, np.array(0.15)), rgb('#f0b93a')
    M.box([0, 0, 0.09], [0.36, 0.22, 0.18], wood, 'wood', bevel=0.012)
    R = rot(-52)
    n = 9
    a = np.linspace(0, math.pi, n)
    prof = np.c_[-np.cos(a) * 0.11 + 0.11, np.sin(a) * 0.085]
    v = np.array([[x, -y, z] for x in (-0.18, 0.18) for y, z in prof])
    f = [[i, i + 1, n + i + 1, n + i] for i in range(n - 1)] + [list(range(n))[::-1], [n + i for i in range(n)], [0, n, 2 * n - 1, n - 1]]
    M.add(v @ R.T + [0, 0.11, 0.185], f, wood, 'wood', True)
    for x in (-0.12, 0.12):
        M.box([x, 0, 0.09], [0.028, 0.232, 0.19], gold, 'gold', bevel=0.004)
    M.box([0, -0.114, 0.135], [0.05, 0.016, 0.06], gold, 'gold', bevel=0.005)
    r = np.random.default_rng(3)
    M.ball([0, 0, 0.165], [0.16, 0.09, 0.045], shade(gold, -0.15), 'gold', 3, noise=0.1)
    for _ in range(38):
        x, y = r.uniform(-0.14, 0.14), r.uniform(-0.075, 0.075)
        z = 0.172 + 0.040 * (1 - (x / 0.16) ** 2) * (1 - (y / 0.09) ** 2)
        d = rot(r.uniform(-50, 50), r.uniform(-50, 50), 0) @ np.array([0, 0, 0.004])
        M.tube([np.array([x, y, z]) - d, np.array([x, y, z]) + d], 0.020, gold, 'gold', 12)
    for x, y, h in ((-0.07, -0.03, '#e0475b'), (0.06, 0.02, '#3fb6a8'), (0.01, -0.05, '#7d6bf0')):
        M.ball([x, y, 0.222], [0.020, 0.020, 0.018], rgb(h), 'gloss', 1)
    part(M, 'chest', root)


def tree(root, c):
    from make_environment import broadleaf
    o = broadleaf(np.random.default_rng(5), mix(rgb('#5c9a45'), c, np.array(0.35)), 2.6, 1.15)
    o = place(o, 'tree')
    o.parent = root


def rock(root, c):
    from make_environment import rock_mesh
    o = place(rock_mesh(2, mix(rgb('#8d8a86'), c, np.array(0.15)), moss=True), 'rock', scale=0.4)
    o.parent = root


def mushroom_part(M, at, s, c, R=None):
    R = np.eye(3) if R is None else R
    at = np.asarray(at, 'd')
    q = lambda *p: at + R @ (np.array(p) * s)
    M.tube([q(0, 0, 0), q(0, 0, 0.05), q(0.004, 0, 0.13), q(0.004, 0, 0.17)], np.array([0.046, 0.038, 0.031, 0.034]) * s, rgb('#f6ead6'), 'petal', 12)
    seg, prof = 22, [(0.0, 0.255), (0.045, 0.250), (0.085, 0.232), (0.115, 0.200), (0.128, 0.166), (0.118, 0.150), (0.08, 0.156), (0.03, 0.162)]
    a = np.linspace(0, 2 * math.pi, seg, endpoint=False)
    v = np.array([q(r * math.cos(t), r * math.sin(t), z) for r, z in prof for t in a])
    f = [[i * seg + j, (i + 1) * seg + j, (i + 1) * seg + (j + 1) % seg, i * seg + (j + 1) % seg] for i in range(len(prof) - 1) for j in range(seg)]
    k = np.repeat(np.arange(len(prof)), seg)
    M.add(v, f, np.where((k >= 5)[:, None], rgb('#f3dfc4'), mix(shade(c, 0.12), shade(c, -0.12), k / 4)), 'petal')
    for t, r, z, d in ((0.2, 0.0, 0.254, 0.022), (0.5, 0.066, 0.240, 0.018), (2.4, 0.075, 0.236, 0.022), (4.1, 0.070, 0.238, 0.019), (5.3, 0.105, 0.212, 0.014), (1.5, 0.106, 0.212, 0.015), (3.3, 0.108, 0.209, 0.014)):
        n = np.array([r * math.cos(t), r * math.sin(t), 0.06])
        M.ball(q(r * math.cos(t), r * math.sin(t), z), np.array([d, d, 0.007]) * s, np.array([0.95, 0.93, 0.88]), 'petal', 2, R @ _z_to(n))


def _z_to(d):
    from common import align
    return align(d)


def mushroom(root, c):
    M = Mesh()
    mushroom_part(M, [0, 0, 0], 1, c)
    mushroom_part(M, [0.13, 0.03, 0], 0.62, c, rot(0, 12, 0))
    mushroom_part(M, [-0.10, -0.05, 0], 0.45, c, rot(8, -12, 0))
    part(M, 'mushroom', root)


def ball(root, c):
    M = Mesh()
    M.ball([0, 0, 0.12], 0.12, c, 'gloss', 5)
    v = M.v[0] - [0, 0, 0.12]
    a = np.degrees(np.arctan2(v[:, 0], v[:, 1])) % 360
    p = np.where(((a // 60) % 2 == 0)[:, None], c, np.array([0.93, 0.92, 0.88]))
    M.c[0] = np.where((np.abs(v[:, 2]) > 0.112)[:, None], rgb('#f4c95d'), p)
    part(M, 'ball', root)


def star(root, c):
    M = Mesh()
    n, a = 10, np.linspace(0, 2 * math.pi, 11)[:10]
    r = np.where(np.arange(10) % 2 == 0, 0.15, 0.072)
    rim = np.c_[np.sin(a) * r, 0 * a, np.cos(a) * r + 0.16]
    v = np.concatenate([rim * [1, 1, 1] + [0, -0.012, 0], rim + [0, 0.012, 0], [[0, -0.05, 0.16], [0, 0.05, 0.16]]])
    f = [[2 * n, i, (i + 1) % n] for i in range(n)] + [[2 * n + 1, n + (i + 1) % n, n + i] for i in range(n)] + [[i, n + i, n + (i + 1) % n, (i + 1) % n] for i in range(n)]
    M.add(v, [q[::-1] for q in f], mix(c, rgb('#ffe27a'), np.array(0.6)), 'glow', True)
    for s in (1, -1):
        M.ball([0.026 * s, -0.044, 0.175], [0.010, 0.006, 0.015], np.zeros(3) + 0.01, 'eye', 2)
    part(M, 'star', root)


def finish_line(root, c):
    """A chequered strip across the way, two poles and a banner. The way goes along x, so people pass between the poles; the flags face the viewer."""
    M = Mesh()
    dark, light = rgb('#24242c'), rgb('#f6f3ea')
    wide, tall, cell = 1.2, 2.3, 0.2
    for i in range(3):
        for j in range(12):
            M.box([(i - 1) * cell, -wide + cell * (j + 0.5), 0.012], [cell, cell, 0.024], dark if (i + j) % 2 else light, 'cloth')
    for s in (1, -1):
        y = s * (wide + 0.06)
        M.tube([[0, y, 0], [0, y, tall]], 0.035, c, 'gloss', 14)
        M.ball([0, y, tall + 0.03], 0.065, rgb('#f4c95d'), 'gloss', 3)
        M.tube([[0, y, 0], [0, y, 0.05]], [0.13, 0.10], shade(c, -0.2), 'gloss', 16)
        # a flag that waves a little
        n, m = 6, 4
        w = lambda u: 0.035 * math.sin(u * 5.2) * u
        for i in range(n):
            for j in range(m):
                a, b = i / n, (i + 1) / n
                x0, x1, z0, z1 = 0.035 + 0.6 * a, 0.035 + 0.6 * b, tall - 0.42 + 0.1 * j, tall - 0.32 + 0.1 * j
                for t, turn in ((-0.006, 1), (0.006, -1)):
                    v = [[x0, y + w(a) + t, z0], [x1, y + w(b) + t, z0], [x1, y + w(b) + t, z1], [x0, y + w(a) + t, z1]]
                    M.add(v, [[0, 1, 2, 3][::turn]], dark if (i + j) % 2 else light, 'cloth')
    for i in range(3):
        for j in range(20):
            M.box([0, -wide + 0.12 * (j + 0.5), tall - 0.36 + 0.1 * i], [0.03, 0.12, 0.1], dark if (i + j) % 2 else light, 'cloth')
    part(M, 'finish', root)


KINDS = {'butterfly': butterfly, 'bird': bird, 'flower': flower, 'lantern': lantern, 'treasure': treasure, 'tree': tree, 'rock': rock, 'mushroom': mushroom, 'ball': ball, 'star': star, 'finish-line': finish_line}
