"""
Places. The ground is flat in the play area (x -6…6, y -4…4 here) and foliage stays out of it and out of the camera side (-Y near the
centre). Repeated objects share one mesh, so the file stays small. Blender axes: +Y is away from the camera, so glTF z = -y.
"""
import math

import numpy as np

from common import Mesh, WorkerError, lumps, material, mix, place, rgb, rot, shade, smooth

RIVER_Y, RIVER_HALF, WATER_Z = 5.5, 1.6, -0.07


class Place:
    def __init__(self, d, seed):
        self.d, self.kind = d, d['kind']
        self.r = np.random.default_rng(seed)
        self.seed = seed
        self.col = {k: rgb(v) for k, v in d['colors'].items()}
        self.density = float(d['density'])
        self.river = self.kind == 'river'
        self.taken = []  # (x, y, radius)
        self.wild = {'mountains': 1.6, 'village': 0.6, 'market': 0.4, 'meadow': 0.8}.get(self.kind, 1.0)

    # --- Ground
    def river_mid(self, x):
        x = np.asarray(x, 'd')
        far = np.maximum(np.abs(x) - 9, 0)
        return RIVER_Y + 0.9 * np.sin(x * 0.22) * np.minimum(far / 6, 1) + 0.012 * far ** 2

    def height(self, x, y):
        x, y = np.asarray(x, 'd'), np.asarray(y, 'd')
        out = np.maximum(np.maximum(np.abs(x) - 7.5, 0), np.maximum(np.where(y > 0, y - (8.5 if self.river else 5.0), -y - 12), 0))
        r = np.hypot(np.maximum(np.abs(x) - 7.5, 0), np.maximum(np.where(y > 0, y - (8.5 if self.river else 5.0), -y - 12), 0))
        roll = lumps(np.stack([x * 0.10, y * 0.10, 0 * x], -1).reshape(-1, 3), self.seed).reshape(x.shape)
        h = smooth(0, 14, out) * (1.1 + 1.3 * roll) * self.wild + 0.0022 * np.maximum(r - 10, 0) ** 2 * self.wild
        h = h + 0.02 * smooth(0, 3, out) * np.sin(x * 1.7) * np.cos(y * 1.3)
        if self.river:
            e = np.abs(y - self.river_mid(x))
            h = h * smooth(RIVER_HALF, RIVER_HALF + 5, e)
            h = h - 0.62 * (1 - smooth(RIVER_HALF - 0.75, RIVER_HALF + 0.35, e))
        return h

    def ground(self, trail=True, base=None):
        g = self.col['ground'] if base is None else base
        # finer in the middle, where the camera looks
        s = np.linspace(-1, 1, 99)
        ax = np.sign(s) * (10 * np.abs(s) + 38 * np.abs(s) ** 3.2)
        X, Y = np.meshgrid(ax, ax, indexing='ij')
        Z = self.height(X, Y)
        n = len(ax)
        P = np.stack([X, Y, Z], -1).reshape(-1, 3)
        x, y = P[:, 0], P[:, 1]
        a = lumps(np.c_[x * 0.55, y * 0.55, 0 * x], 3)
        b = lumps(np.c_[x * 1.9, y * 1.9, 0 * x], 4)
        c = mix(shade(g, -0.16), shade(g, 0.10), 0.5 + 0.38 * a + 0.2 * b)
        c = mix(c, self.col['foliage'], 0.35 * smooth(6, 16, np.hypot(x, y)))
        if trail:
            dirt = mix(rgb('#b98d5b'), g, np.array(0.25))
            e = np.abs(y - 0.35 * np.sin(x * 0.45)) / (0.95 + 0.16 * b + 0.10 * a)
            c = mix(c, mix(dirt, shade(dirt, 0.18), 0.5 + 0.5 * b), (1 - smooth(0.72, 1.12, e)) * 0.85)
        if self.river:
            e = np.abs(y - self.river_mid(x)) + 0.10 * b
            sand = rgb('#cdb380')
            c = mix(c, sand, 1 - smooth(RIVER_HALF + 0.10, RIVER_HALF + 0.75, e))
            c = mix(c, shade(sand, -0.45), 1 - smooth(RIVER_HALF - 0.8, RIVER_HALF - 0.1, e))
        if self.kind == 'mountains':
            c = mix(c, rgb('#8f8a83'), smooth(0.15, 0.6, b * 0.5 + a * 0.5) * 0.5)
        i = np.arange((n - 1) * n).reshape(n - 1, n)[:, :-1].ravel()
        M = Mesh()
        M.add(P, np.c_[i, i + n, i + n + 1, i + 1], np.clip(c, 0, 1), 'ground')
        M.build('ground')

    def water(self):
        xs = np.linspace(-44, 44, 89)
        across = np.linspace(-1, 1, 13)
        half = RIVER_HALF + 0.25
        P = np.array([[x, self.river_mid(x) + a * half, WATER_Z] for x in xs for a in across])
        w = self.col['water']
        edge = np.abs(np.tile(across, len(xs)))
        c = mix(shade(w, -0.12), mix(w, np.ones(3), np.array(0.55)), smooth(0.55, 1.0, edge))
        m = len(across)
        i = np.arange((len(xs) - 1) * m).reshape(-1, m)[:, :-1].ravel()
        M = Mesh()
        M.add(P, np.c_[i, i + m, i + m + 1, i + 1], c, 'water')
        M.build('water')

    # --- Scattering
    def free(self, x, y, r, camera=True):
        if abs(x) < 6 + r and abs(y) < 4 + r:
            return False
        if camera and y < 0 and y > -15 and abs(x) < 7.5 + r + max(0, (-y - 4)) * 0.45:
            return False  # keep the view open
        if self.river and abs(y - self.river_mid(x)) < RIVER_HALF + 0.35 + r:
            return False
        return all((x - a) ** 2 + (y - b) ** 2 > (r + c) ** 2 for a, b, c in self.taken)

    def scatter(self, name, data, count, spots, r, scale=(0.8, 1.25), take=True, sink=0.0):
        """Place `count` copies picked from the meshes in `data`. `spots()` proposes positions."""
        done = 0
        for _ in range(count * 14):
            if done >= count:
                break
            x, y = spots()
            s = self.r.uniform(*scale)
            if not self.free(x, y, r * s):
                continue
            me = data[self.r.integers(len(data))]
            place(me, f'{name}_{done:03d}', (x, y, float(self.height(x, y)) - sink * s), self.r.uniform(0, 6.28), s)
            if take:
                self.taken.append((x, y, r * s))
            done += 1
        return done

    def ring(self, a, b):
        """Points around the play area, more of them behind it than beside it."""
        def f():
            t = self.r.uniform(-0.25, math.pi + 0.25) if self.r.random() < 0.8 else self.r.uniform(math.pi, 2 * math.pi)
            q = a + (b - a) * self.r.random() ** 1.25
            return math.cos(t) * (q + 2.2), math.sin(t) * q
        return f

    def band(self, y0, y1, half=13):
        return lambda: (self.r.uniform(-half, half), self.r.uniform(y0, y1))

    def carpet(self, name, make, count, spots, clear=0.0, chunk=9.0):
        """Small plants merged into a few large meshes: thousands of blades, few draw calls."""
        cells = {}
        for _ in range(count):
            x, y = spots()
            if clear and abs(x) < 6 and abs(y) < clear or y < -4 and abs(x) < 7 and self.r.random() < 0.25:
                continue
            if self.river and abs(y - self.river_mid(x)) < RIVER_HALF + 0.12:
                continue
            cells.setdefault((int(x // chunk), int(y // chunk)), []).append((x, y))
        for i, pts in enumerate(cells.values()):
            M = Mesh()
            for x, y in pts:
                make(M, np.array([x, y, float(self.height(x, y))]))
            M.build(f'{name}_{i:02d}')


# --- Plants -------------------------------------------------------------------------------------------------------
def crown(M, blobs, leaf, sub=3, seed=0, noise=0.16):
    """Leafy blobs, darker below and inside, sunlit on top."""
    lo, hi = min(b[0][2] - b[1] for b in blobs), max(b[0][2] + b[1] for b in blobs)
    for i, (at, r) in enumerate(blobs):
        M.ball(at, [r, r, r * 0.86], leaf, 'foliage', sub, noise=noise, seed=seed + i)
        v = M.v[-1]
        t = (v[:, 2] - lo) / (hi - lo)
        up = (v[:, 2] - at[2]) / r
        speck = lumps(v * 5.5, seed + 31)
        c = mix(shade(leaf, -0.48), leaf, smooth(-0.1, 0.55, t * 0.5 + (up + 1) * 0.28))
        M.c[-1] = np.clip(mix(c, mix(leaf, rgb('#f3ee8a'), np.array(0.42)), smooth(0.45, 1.25, t * 0.6 + up * 0.45 + speck * 0.22)), 0, 1)


def leaves(M, blobs, leaf, n, size, seed):
    """Small leaves standing off the crown, so its outline looks leafy instead of like a balloon."""
    r = np.random.default_rng(seed)
    lo, hi = min(b[0][2] - b[1] for b in blobs), max(b[0][2] + b[1] for b in blobs)
    v, f, c = [], [], []
    w = np.array([b[1] ** 2 for b in blobs])
    for i in r.choice(len(blobs), n * 2, p=w / w.sum()):
        at, q = blobs[i]
        d = r.normal(size=3)
        d /= np.linalg.norm(d)
        p = at + d * q * [0.99, 0.99, 0.85]
        if d[2] < -0.35 or len(v) >= n * 4 or any(np.linalg.norm((p - a) / [1, 1, 0.86]) < b * 0.94 for k, (a, b) in enumerate(blobs) if k != i):
            continue
        s = np.cross(d, r.normal(size=3))
        s /= np.linalg.norm(s)
        u = np.cross(s, d) * 0.8 + d * 0.55
        L = size * r.uniform(0.7, 1.3)
        o = len(v)
        v += [p - u * L * 0.25, p + s * L * 0.34 + u * L * 0.35, p + u * L, p - s * L * 0.34 + u * L * 0.35]
        f.append([o, o + 1, o + 2, o + 3])
        t = (p[2] - lo) / (hi - lo)
        k = mix(shade(leaf, -0.30), mix(leaf, rgb('#eef08a'), np.array(0.45)), np.array(t * 0.85 + r.uniform(-0.15, 0.25)))
        c += [shade(k, -0.15), k, shade(k, 0.12), k]
    if v:
        M.add(np.array(v), f, np.clip(c, 0, 1), 'foliage')


def trunk(M, pts, radii, color, seg=9):
    M.tube(pts, radii, shade(color, -0.25), 'bark', seg, end=shade(color, 0.08))
    v, c = M.v[-1], M.c[-1]
    M.c[-1] = np.clip(c * (1 + 0.22 * np.sin(np.arctan2(v[:, 1], v[:, 0]) * 5 + v[:, 2] * 3))[:, None], 0, 1)


BARK = '#7a5638'


def broadleaf(r, leaf, h=5.0, w=2.0, sub=3):
    M = Mesh()
    bark = rgb(BARK)
    lean = r.uniform(-0.25, 0.25, 2)
    t = h * 0.55
    trunk(M, [[0, 0, -0.2], [0, 0, 0.15], [lean[0] * 0.3, lean[1] * 0.3, t * 0.5], [lean[0], lean[1], t], [lean[0] * 1.2, lean[1] * 1.2, t * 1.25]],
          np.array([0.105, 0.070, 0.048, 0.038, 0.018]) * h, bark)
    for a in range(5):  # roots
        q = a * 1.256 + r.uniform(0, 0.6)
        d = np.array([math.cos(q), math.sin(q), 0])
        M.tube([d * 0.03 * h + [0, 0, 0.07 * h], d * 0.085 * h + [0, 0, 0.015 * h], d * 0.14 * h + [0, 0, -0.02 * h]], np.array([0.030, 0.022, 0.008]) * h, shade(bark, -0.2), 'bark', 6)
    blobs = [(np.array([lean[0], lean[1], h * 0.80]), w * 0.62)]
    for i in range(6):
        a = i / 6 * 6.283 + r.uniform(-0.3, 0.3)
        d = np.array([math.cos(a), math.sin(a), 0]) * w * r.uniform(0.48, 0.62)
        blobs.append((np.array([lean[0], lean[1], h * r.uniform(0.60, 0.74)]) + d, w * r.uniform(0.40, 0.52)))
        if i < 3:
            M.tube([[lean[0] * 0.7, lean[1] * 0.7, t * 0.75], blobs[-1][0] - [0, 0, 0.1]], np.array([0.022, 0.010]) * h, bark, 'bark', 6)
    blobs.append((np.array([lean[0], lean[1], h * 0.95]), w * 0.44))
    crown(M, blobs, leaf, sub if h > 3 else 3, int(r.integers(99)))
    leaves(M, blobs, leaf, 190, 0.075 * h ** 0.8, int(r.integers(99)))
    return M.build('broadleaf', link=False)


def pine(r, leaf, h=6.0, w=1.5, snow=False):
    M = Mesh()
    trunk(M, [[0, 0, -0.2], [0, 0, h * 0.15], [0, 0, h * 0.8]], np.array([0.05, 0.035, 0.012]) * h, rgb('#6b4a33'), 8)
    tiers, seg = 6, 22
    for i in range(tiers):
        k = i / (tiers - 1)
        z0, R = h * (0.15 + 0.62 * k), w * (1 - 0.80 * k)
        H = h * (0.30 - 0.06 * k)
        a = np.linspace(0, 2 * math.pi, seg, endpoint=False) + i
        jag = 1 + 0.13 * np.sin(a * seg / 2) + 0.06 * np.sin(a * 3 + i)
        ring = lambda rr, z, j: np.c_[np.cos(a) * rr * j, np.sin(a) * rr * j, z - 0.10 * rr * (j - 1) * 6]
        v = np.concatenate([ring(R * 0.45, np.full(seg, z0 + H * 0.12), np.ones(seg)), ring(R, np.full(seg, z0), jag), ring(R * 0.55, np.full(seg, z0 + H * 0.45), (jag + 1) / 2), ring(R * 0.03, np.full(seg, z0 + H), np.ones(seg))])
        f = [[u * seg + j, u * seg + (j + 1) % seg, (u + 1) * seg + (j + 1) % seg, (u + 1) * seg + j] for u in range(3) for j in range(seg)]
        t = np.repeat([0, 0.45, 0.8, 1.0], seg)
        c = mix(shade(leaf, -0.55), shade(leaf, 0.10), t * (0.75 + 0.25 * k))
        if snow:
            c = mix(c, np.full(3, 0.93), smooth(0.6, 0.95, t))
        M.add(v, f, c, 'foliage')
    return M.build('pine', link=False)


def birch(r, leaf, h=5.5, w=1.2):
    M = Mesh()
    pts = np.array([[0.10 * math.sin(i * 0.35), 0.05 * math.cos(i * 0.5), z] for i, z in enumerate(np.linspace(-0.2, h * 0.86, 15))])
    M.tube(pts, np.linspace(0.034, 0.012, 15) * h, np.array([0.80, 0.77, 0.70]), 'bark', 10)
    v = M.v[-1]
    M.c[-1] = np.where((lumps(v * [2, 2, 7], 8) > 0.52)[:, None], np.array([0.06, 0.05, 0.05]), M.c[-1])
    blobs = [(np.array([math.cos(a) * w * o, math.sin(a) * w * o, h * z]), w * q) for a, o, z, q in ((0.3, 0.38, 0.52, 0.50), (2.5, 0.42, 0.57, 0.52), (4.6, 0.40, 0.62, 0.52), (1.2, 0.26, 0.72, 0.62), (3.6, 0.22, 0.82, 0.56), (0, 0.05, 0.95, 0.42))]
    tint = mix(leaf, rgb('#d6d95a'), np.array(0.35))
    crown(M, blobs, tint, 2, int(r.integers(99)), 0.2)
    leaves(M, blobs, tint, 190, 0.24, int(r.integers(99)))
    return M.build('birch', link=False)


def bush(r, leaf, berries=None):
    M = Mesh()
    blobs = [(np.array([0, 0, 0.36]), 0.46)] + [(np.array([math.cos(a) * 0.42, math.sin(a) * 0.36, r.uniform(0.18, 0.30)]), r.uniform(0.28, 0.38)) for a in np.linspace(0, 6.283, 5)[:4] + r.uniform(0, 1)]
    crown(M, blobs, leaf, 2, int(r.integers(99)), 0.2)
    leaves(M, blobs, leaf, 90, 0.13, int(r.integers(99)))
    if berries is not None:
        for _ in range(12):
            at, q = blobs[r.integers(len(blobs))]
            d = r.normal(size=3)
            d[2] = abs(d[2])
            M.ball(at + d / np.linalg.norm(d) * q * 0.98, 0.040, berries, 'petal', 0)
    return M.build('bush', link=False)


def fern(r, leaf):
    M = Mesh()
    for i in range(9):
        a = i * 0.698 + r.uniform(-0.2, 0.2)
        L = r.uniform(0.42, 0.62)
        d = np.array([math.cos(a), math.sin(a), 0])
        s = np.array([-d[1], d[0], 0])
        t = np.linspace(0, 1, 7)
        mid = np.outer(t * L, d) + np.outer(np.sin(t * 2.1) * L * 0.62, [0, 0, 1])
        w = np.sin(np.pi * (0.12 + 0.86 * t)) * 0.085
        v = np.concatenate([mid - s * w[:, None], mid + [0, 0, 0.012], mid + s * w[:, None]])
        n = len(t)
        f = [[k * n + j, (k + 1) * n + j, (k + 1) * n + j + 1, k * n + j + 1] for k in range(2) for j in range(n - 1)]
        M.add(v, f, mix(shade(leaf, -0.45), shade(leaf, 0.22), np.tile(t, 3)), 'foliage')
    return M.build('fern', link=False)


def rock_mesh(seed, color, moss=False):
    M = Mesh()
    M.ball([0, 0, 0.28], [0.62, 0.52, 0.44], color, 'rock', 3, noise=0.30, seed=seed)
    v = M.v[0]
    v[:, 2] = np.maximum(v[:, 2], -0.12)
    M.v[0] = v
    c = mix(shade(color, -0.35), shade(color, 0.18), smooth(-0.1, 0.75, v[:, 2]) + 0.15 * lumps(v * 6, seed))
    if moss:
        c = mix(c, rgb('#6f9a3f'), smooth(0.40, 0.62, v[:, 2] + 0.10 * lumps(v * 5, seed + 1)) * 0.85)
    M.c[0] = np.clip(c, 0, 1)
    return M.build('rock', link=False)


def tuft(r, leaf):
    """Grass clump maker for carpets."""
    def f(M, at, big=1.0):
        n = int(r.integers(4, 7))
        k = r.uniform(0.8, 1.25) * big
        tint = mix(leaf, rgb('#d9dc62'), np.array(r.uniform(0, 0.35)))
        v, c, q = [], [], []
        for i in range(n):
            a = r.uniform(0, 6.283)
            d = np.array([math.cos(a), math.sin(a), 0])
            s = np.array([-d[1], d[0], 0]) * 0.016 * k
            b = at + d * r.uniform(0, 0.05) - [0, 0, 0.02]
            h = r.uniform(0.13, 0.26) * k
            m = b + d * h * 0.18 + [0, 0, h * 0.55]
            t = b + d * h * 0.52 + [0, 0, h]
            o = len(v)
            v += [b - s, b + s, m - s * 0.8, m + s * 0.8, t]
            c += [shade(tint, -0.45)] * 2 + [tint] * 2 + [shade(tint, 0.25)]
            q += [[o, o + 1, o + 3, o + 2], [o + 2, o + 3, o + 4]]
        M.add(np.array(v), q, np.array(c), 'foliage')
    return f


def bloom(r, colors, leaf):
    def f(M, at):
        c = colors[r.integers(len(colors))]
        h, s = r.uniform(0.14, 0.27), r.uniform(0.050, 0.080)
        top = at + [r.uniform(-0.03, 0.03), r.uniform(-0.03, 0.03), h]
        M.tube([at, top], [0.006, 0.005], shade(leaf, -0.2), 'foliage', 3, caps=False)
        R = rot(r.uniform(-28, 8), r.uniform(-20, 20), r.uniform(0, 72))
        a = np.linspace(0, 2 * math.pi, 11)[:10]
        rr = np.where(np.arange(10) % 2 == 0, s, s * 0.55)
        v = np.concatenate([[[0, 0, 0]], np.c_[np.cos(a) * rr, np.sin(a) * rr, np.where(np.arange(10) % 2 == 0, 0.018, 0.012)]])
        M.add(v @ R.T + top, [[0, 1 + i, 1 + (i + 1) % 10] for i in range(10)], np.array([shade(c, -0.25)] + [c] * 10), 'petal')
        b = np.linspace(0, 2 * math.pi, 7)[:6]
        w = np.concatenate([np.c_[np.cos(b), np.sin(b), 0 * b] * s * 0.36 + [0, 0, 0.012], [[0, 0, 0.012 + s * 0.24]]])
        M.add(w @ R.T + top, [[i, (i + 1) % 6, 6] for i in range(6)], rgb('#f8cf4a'), 'petal')
    return f


def toadstools(P, count, spots):
    from make_prop import mushroom_part
    data = []
    for c in ('#d8433b', '#c98a4b'):
        M = Mesh()
        mushroom_part(M, [0, 0, 0], 1.0, rgb(c))
        mushroom_part(M, [0.14, 0.04, 0], 0.6, rgb(c), rot(0, 12, 0))
        data.append(M.build('toadstools', link=False))
    P.scatter('mushroom', data, count, spots, 0.18, (0.7, 1.35), sink=0.01)


# --- Places -------------------------------------------------------------------------------------------------------
def woodland(P, trees, kinds, flowers=1.0, bushes=1.0, near=6.2):
    r, leaf, k = P.r, P.col['foliage'], 0.55 + 0.75 * P.density
    acc = P.col['accent']
    alt = [shade(leaf, 0.10), mix(leaf, rgb('#9fbf3c'), np.array(0.35)), mix(leaf, rgb('#2f7d5a'), np.array(0.40))]
    make = {'broad': lambda i: broadleaf(r, alt[i % 3], r.uniform(4.6, 6.4), r.uniform(1.7, 2.3), 2), 'pine': lambda i: pine(r, mix(leaf, rgb('#1f5f49'), np.array(0.55)), r.uniform(5.5, 7.5), r.uniform(1.3, 1.7), P.kind == 'mountains'),
            'birch': lambda i: birch(r, alt[i % 3], r.uniform(4.8, 6.2))}
    data = [make[n](i) for i, n in enumerate(kinds)]
    y0 = 7.6 if P.river else near
    n = int(trees * k)
    P.scatter('tree', data, int(n * 0.35), P.band(y0, y0 + 5, 14), 1.0, (0.8, 1.15), sink=0.02)
    P.scatter('tree', data, int(n * 0.58), P.ring(9.5, 27), 1.15, (0.9, 1.6), sink=0.02)
    berries = [None, acc, None]
    data = [bush(r, alt[i], berries[i]) for i in range(3)]
    P.scatter('bush', data, int(17 * bushes * k), P.ring(5.4, 13), 0.45, (0.7, 1.5), sink=0.05)
    P.scatter('fern', [fern(r, alt[2]), fern(r, alt[1])], int(26 * bushes * k), P.ring(5.0, 12), 0.25, (0.8, 1.5))
    P.scatter('rock', [rock_mesh(i, rgb('#8d8a86'), i % 2 == 0) for i in range(3)], int(14 * k), P.ring(5.2, 15), 0.45, (0.4, 1.3), sink=0.08)
    if P.kind in ('forest', 'river', 'mountains'):
        toadstools(P, int(12 * k), P.ring(4.8, 9))
    grass(P, int(1800 * (0.5 + 0.7 * P.density) * (0.22 if P.kind == 'market' else 1)))  # many feet walk over a market
    fl = [acc, rgb('#f7f3e8'), mix(acc, rgb('#b78cf0'), np.array(0.7)), rgb('#f4b6c8')]
    P.carpet('flowers', bloom(r, fl, leaf), int(330 * flowers * k), flower_spots(P), clear=1.5)


def grass(P, n):
    r = P.r
    g = mix(P.col['ground'], P.col['foliage'], np.array(0.55))
    def spots():
        if r.random() < 0.80:
            return r.uniform(-9, 9), r.uniform(-7, 7)
        return r.uniform(-17, 17), r.uniform(-9, 17)
    P.carpet('grass', tuft(r, g), n, spots, clear=1.1)


def flower_spots(P):
    r = P.r
    beds = [(r.uniform(-9, 9), r.choice([-4.6, -3.4, -2.6, 2.2, 3.0, 3.6, 4.6, 8.4])) for _ in range(22)]
    def f():
        x, y = beds[r.integers(len(beds))]
        return x + r.normal() * 0.65, y + r.normal() * 0.42
    return f


def forest(P):
    P.ground()
    # a fallen log and a mossy stump frame the clearing
    M = Mesh()
    bark = rgb(BARK)
    trunk(M, [[-1.1, 0, 0.22], [0, 0.05, 0.24], [1.15, 0, 0.21]], [0.25, 0.23, 0.22], bark, 12)
    v = M.v[-1]
    M.c[-1] = np.clip(mix(M.c[-1], rgb('#6f9a3f'), smooth(0.34, 0.44, v[:, 2] + 0.06 * lumps(v * 4, 2))), 0, 1)
    for x in (-1.105, 1.155):
        M.tube([[x - 0.004, 0, 0.215], [x + 0.004, 0, 0.215]], 0.19, rgb('#d9b27c'), 'wood', 12)
    M.build('log').location = (-4.6, 5.0, 0)
    P.taken.append((-4.6, 5.0, 1.3))
    woodland(P, 46, ['broad', 'broad', 'pine', 'birch', 'broad'], 1.1, 1.1)


def river(P):
    P.ground()
    P.water()
    r, leaf = P.r, P.col['foliage']
    M = Mesh()  # reeds
    for _ in range(80):
        x = r.uniform(-15, 15)
        side = r.choice([-1, 1], p=[0.35, 0.65])
        y = float(P.river_mid(x)) + side * (RIVER_HALF - r.uniform(0.05, 0.25))
        x += r.normal() * 0.2
        if side < 0 and abs(x) < 4:
            continue
        h = r.uniform(0.55, 1.0)
        top = np.array([x + r.uniform(-0.12, 0.12), y, h - 0.25])
        M.tube([[x, y, -0.4], top], [0.011, 0.007], leaf, 'foliage', 4, caps=False)
        if r.random() < 0.5:
            M.tube([top - [0, 0, 0.13], top - [0, 0, 0.11], top - [0, 0, 0.01], top + [0, 0, 0.01]], [0.008, 0.024, 0.024, 0.006], rgb('#7a4a2a'), 'bark', 7)
    M.build('reeds')
    pad = Mesh()
    a = np.linspace(0.25, 6.03, 17)
    pad.add(np.concatenate([[[0, 0, 0.012]], np.c_[np.cos(a) * 0.24, np.sin(a) * 0.24, 0.004 + 0 * a]]), [[0, i + 1, i + 2] for i in range(16)], np.array([shade(leaf, -0.1)] + [shade(leaf, 0.12)] * 17), 'foliage')
    lily = Mesh()
    lily.add(pad.v[0], pad.f, pad.c[0], 'foliage')
    from make_prop import petals
    petals(lily, [0, 0, 0.03], P.col['accent'], 8, 0.10, 0.030, 38)
    data = [pad.build('lilypad', link=False), lily.build('lilyflower', link=False)]
    for i in range(16):
        x = r.uniform(-11, 11)
        place(data[i % 3 == 0], f'lily_{i:02d}', (x, float(P.river_mid(x)) + r.uniform(-0.9, 1.0), WATER_Z), r.uniform(0, 6), r.uniform(0.7, 1.3))
    stones = [rock_mesh(i + 5, rgb('#9a958c'), i == 1) for i in range(3)]
    for i in range(34):  # stones along both banks and a few in the stream
        x = r.uniform(-15, 15)
        off = r.choice([-1, 1]) * (RIVER_HALF + r.uniform(-0.1, 0.35)) if i > 5 else r.uniform(-0.7, 1.0)
        s = r.uniform(0.18, 0.5) if i > 5 else r.uniform(0.45, 0.7)
        y = float(P.river_mid(x)) + off
        place(stones[i % 3], f'bank_{i:02d}', (x, y, float(P.height(x, y)) - 0.02 if i > 5 else -0.42), r.uniform(0, 6), s)
    woodland(P, 37, ['broad', 'broad', 'birch', 'pine'], 1.3, 0.9)


def meadow(P):
    P.ground()
    woodland(P, 13, ['broad', 'birch'], 3.4, 0.6, near=10)
    r = P.r
    P.carpet('meadow_flowers', bloom(r, [P.col['accent'], rgb('#fff6e0'), rgb('#e9729b'), rgb('#7fa9ef')], P.col['foliage']), 420, lambda: (r.uniform(-14, 14), r.uniform(-5, 16)), clear=1.5)


def peak(r, color, h, w):
    M = Mesh()
    seg, rings = 40, 16
    a = np.linspace(0, 2 * math.pi, seg, endpoint=False)
    ridge = 1 + 0.20 * np.sin(a * 3 + r.uniform(0, 6)) + 0.13 * np.sin(a * 7 + r.uniform(0, 6)) + 0.05 * np.sin(a * 13)
    v = []
    for t in np.linspace(0, 1, rings):
        R = w * (1 - t) ** 0.85 * (1 + (ridge - 1) * (1 - 0.5 * t))
        v.append(np.c_[np.cos(a) * R, np.sin(a) * R, np.full(seg, h * t) + 0.05 * h * np.sin(a * 5 + t * 9) * t * (1 - t) * 3])
    v = np.concatenate(v)
    f = [[i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j] for i in range(rings - 1) for j in range(seg)]
    t = v[:, 2] / h + 0.06 * np.sin(np.arctan2(v[:, 1], v[:, 0]) * 9) + 0.04 * lumps(v / w * 9, 1)
    c = mix(shade(color, -0.35), shade(color, 0.08), t * 1.4)
    c = mix(c, np.array([0.90, 0.93, 0.97]), smooth(0.56, 0.62, t))
    M.add(v, f, np.clip(c, 0, 1), 'rock')
    return M.build('peak', link=False)


def mountains(P):
    P.ground()
    r = P.r
    data = [peak(r, rgb('#7d8296'), 17, 12), peak(r, rgb('#8a8794'), 13, 11)]
    for i, (x, y, s) in enumerate(((-24, 38, 1.25), (-6, 44, 1.5), (13, 40, 1.2), (29, 33, 1.0), (-38, 24, 1.0), (40, 18, 0.9))):
        place(data[i % 2], f'peak_{i}', (x, y, -1), r.uniform(0, 6), s)
    P.scatter('boulder', [rock_mesh(i, rgb('#8f8b88'), i == 0) for i in range(3)], 18, P.ring(6, 16), 0.8, (1.0, 2.4), sink=0.12)
    woodland(P, 34, ['pine', 'pine', 'pine'], 0.7, 0.4)


# --- Buildings ----------------------------------------------------------------------------------------------------
def cottage(r, wall, roof, w=3.4, d=2.8, h=2.1, chimney=True):
    """Door on the -Y side."""
    M = Mesh()
    wood, cream = rgb('#7a5233'), np.array([0.90, 0.86, 0.76])
    M.box([0, 0, h / 2], [w, d, h], wall, 'wall', bevel=0.05).box([0, 0, 0.12], [w + 0.12, d + 0.12, 0.34], rgb('#9b9288'), 'rock', bevel=0.05)
    rh = d * 0.62
    for s in (1, -1):  # gables
        v = np.array([[s * (w / 2 - 0.02), -d / 2, h - 0.05], [s * (w / 2 - 0.02), d / 2, h - 0.05], [s * (w / 2 - 0.02), 0, h + rh - 0.08]])
        M.add(v, [[0, 1, 2] if s > 0 else [0, 2, 1]], wall, 'wall', True)
    L, over = math.hypot(d / 2, rh), 0.42
    ang = math.degrees(math.atan2(rh, d / 2))
    rows = 6
    for s in (1, -1):  # overlapping rows of shingles
        R = rot(s * -ang, 0, 0)
        for i in range(rows):
            k = (i + 0.5) / rows
            c = np.array([0, s * (d / 2 * k - over * 0.32 * (1 - k)) * -1, 0])
            y = -s * ((d / 2 + 0.26) * (1 - k))
            z = h + rh - rh / (d / 2) * abs(y) + 0.05
            M.box([0, y, z], [w + 0.5, (L + over) / rows * 1.22, 0.085], shade(roof, (-0.18, 0.04)[i % 2]), 'wood', rot(-s * -ang + s * 4, 0, 0), 0.02)
    M.box([0, 0, h + rh + 0.07], [w + 0.56, 0.22, 0.13], shade(roof, -0.3), 'wood', bevel=0.03)
    f = -d / 2
    M.box([0, f - 0.03, 0.80], [0.86, 0.10, 1.52], wood, 'wood', bevel=0.02).box([0, f - 0.08, 0.77], [0.70, 0.08, 1.40], roof * 0.75, 'wood', bevel=0.02)
    M.ball([0.24, f - 0.14, 0.78], 0.036, rgb('#f0b93a'), 'gold', 2).box([0, f - 0.32, 0.07], [1.1, 0.5, 0.14], rgb('#9b9288'), 'rock', bevel=0.03)
    for x in (-w * 0.32, w * 0.32):
        M.box([x, f - 0.03, 1.22], [0.72, 0.10, 0.78], cream, 'wood', bevel=0.02).box([x, f - 0.06, 1.22], [0.58, 0.08, 0.64], rgb('#ffd98a'), 'glow')
        M.box([x, f - 0.10, 1.22], [0.045, 0.04, 0.64], cream, 'wood').box([x, f - 0.10, 1.22], [0.58, 0.04, 0.045], cream, 'wood')
        M.box([x, f - 0.18, 0.76], [0.80, 0.22, 0.16], wood, 'wood', bevel=0.02)
        for i in range(7):
            M.ball([x - 0.33 + i * 0.11, f - 0.20, 0.90 + 0.03 * (i % 2)], 0.062, [rgb('#e9566f'), rgb('#f7e7a0'), rgb('#5f9e4a')][i % 3], 'petal', 1)
    if chimney:
        M.box([w * 0.28, d * 0.18, h + rh * 0.95], [0.42, 0.42, 1.0], rgb('#a5664c'), 'wall', bevel=0.02).box([w * 0.28, d * 0.18, h + rh * 0.95 + 0.52], [0.52, 0.52, 0.12], rgb('#7f4c39'), 'wall', bevel=0.02)
    return M.build('cottage', link=False)


def fence(P, a, b):
    a, b = np.array(a, 'd'), np.array(b, 'd')
    n = max(2, int(np.linalg.norm(b - a) / 0.34))
    M = Mesh()
    c = np.array([0.86, 0.80, 0.68])
    yaw = math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
    for i in range(n + 1):
        p = a + (b - a) * i / n
        z = float(P.height(*p))
        M.box([*p, z + 0.36], [0.15, 0.05, 0.72], shade(c, -0.06 * (i % 3)), 'wood', rot(0, 0, yaw), 0.015)
    mid = (a + b) / 2
    for z in (0.24, 0.52):
        M.box([*mid, float(P.height(*mid)) + z], [np.linalg.norm(b - a), 0.04, 0.08], shade(c, -0.15), 'wood', rot(0, 0, yaw), 0.01)
    M.build('fence')
    for t in np.linspace(0, 1, 4):
        P.taken.append((*(a + (b - a) * t), 0.5))


def village(P):
    P.ground()
    r = P.r
    acc = P.col['accent']
    walls = ['#f1e2c4', '#e9c9a2', '#dfe3d2', '#f0d2c4']
    data = [cottage(r, rgb(walls[i]), c, r.uniform(3.0, 3.8), 2.8, r.uniform(1.9, 2.3)) for i, c in enumerate((acc, rgb('#b5533c'), mix(acc, rgb('#5b7f95'), np.array(0.7)), rgb('#c08a45')))]
    for i, (x, y, a, s) in enumerate(((-7.6, 7.4, 0.35, 1), (-2.2, 8.6, 0.06, 1.05), (3.4, 8.2, -0.12, 1), (8.6, 6.6, -0.5, 1), (-11.8, 2.2, 1.15, 1), (12.2, 1.4, -1.2, 1.05), (-6, 14.5, 0.2, 1.1), (1, 15.5, 0, 1.15), (8, 14, -0.3, 1.1))):
        place(data[i % 4], f'house_{i}', (x, y, float(P.height(x, y)) - 0.06), a, s)
        P.taken.append((x, y, 2.5))
    W = Mesh()  # well
    stone = rgb('#a39b90')
    for j in range(3):
        for i in range(12):
            a = (i + j % 2 / 2) / 12 * 6.283
            W.box([math.cos(a) * 0.62, math.sin(a) * 0.62, 0.13 + j * 0.24], [0.22, 0.33, 0.23], shade(stone, 0.08 * ((i * 7 + j) % 3) - 0.1), 'rock', rot(0, 0, math.degrees(a)), 0.03)
    W.tube([[0, 0, 0.42], [0, 0, 0.44]], 0.55, rgb('#3f7f9c'), 'gloss', 16)
    for s in (1, -1):
        W.box([s * 0.66, 0, 1.0], [0.11, 0.11, 1.6], rgb('#7a5233'), 'wood', bevel=0.015)
        W.box([0, s * 0.33, 1.92], [1.75, 0.84, 0.07], acc, 'wood', rot(-s * 33), 0.015)
    W.tube([[-0.66, 0, 1.45], [0.66, 0, 1.45]], 0.05, rgb('#8d6240'), 'wood', 8)
    W.build('well').location = (5.6, 5.0, 0)
    P.taken.append((5.6, 5.0, 1.1))
    fence(P, (-6.2, 5.0), (-3.0, 5.4))
    fence(P, (0.4, 5.6), (3.6, 5.3))
    woodland(P, 20, ['broad', 'broad', 'birch'], 1.2, 0.8, near=11)


def house(P):
    P.ground()
    me = cottage(P.r, rgb('#f3e4c6'), P.col['accent'], 5.0, 3.6, 2.5)
    place(me, 'house_0', (0, 7.4, -0.04), 0, 1.15)
    P.taken.append((0, 7.4, 3.8))
    M = Mesh()  # stepping stones to the door
    for i in range(5):
        M.ball([0.12 * math.sin(i * 2), 1.5 + i * 0.75, 0.0], [0.34, 0.26, 0.05], rgb('#b3aba0'), 'rock', 2, noise=0.08, seed=i)
    M.build('steps')
    fence(P, (-7.5, 5.0), (-1.4, 5.0))
    fence(P, (1.4, 5.0), (7.5, 5.0))
    woodland(P, 26, ['broad', 'broad', 'birch'], 2.0, 1.0, near=11)


def interior(P):
    """A cosy room, open towards the camera."""
    r = P.r
    wood, acc, fol = rgb('#a8764a'), P.col['accent'], P.col['foliage']
    wall = mix(P.col['ground'], rgb('#f3e3c8'), np.array(0.72))
    F = Mesh()
    F.box([0, -6.25, -0.08], [18, 27.5, 0.08], shade(wood, -0.55), 'wood')
    for i in range(30):  # floor boards
        F.box([-8.7 + i * 0.6, -7.2, -0.03], [0.585, 25.6, 0.06], shade(wood, r.uniform(-0.18, 0.08)), 'wood', bevel=0.008)
    F.build('floor')
    W = Mesh()
    yb = 5.4
    for x0, x1, z0, z1 in ((-9, 1.6, 0, 4.4), (4.4, 9, 0, 4.4), (1.6, 4.4, 0, 1.2), (1.6, 4.4, 3.1, 4.4)):  # back wall around the window
        W.box([(x0 + x1) / 2, yb, (z0 + z1) / 2], [x1 - x0, 0.2, z1 - z0], wall, 'wall')
    for s in (1, -1):  # they go on far past the camera, or a look to the side would show where they end
        W.box([s * 9, -7.25, 2.2], [0.2, 25.5, 4.4], shade(wall, -0.06), 'wall')
    W.box([0, yb - 0.13, 0.55], [18, 0.07, 1.1], mix(wall, wood, np.array(0.45)), 'wood').box([0, yb - 0.17, 1.12], [18, 0.12, 0.09], wood, 'wood', bevel=0.02).box([0, yb - 0.17, 0.09], [18, 0.12, 0.18], shade(wood, -0.2), 'wood', bevel=0.02)
    W.box([0, 1.5, 4.5], [18, 8, 0.1], shade(wall, -0.12), 'wall')  # ceiling, short of the camera
    for x in (-6.5, -2.2, 6.6):
        W.box([x, 1.5, 4.3], [0.28, 7.8, 0.3], shade(wood, -0.35), 'wood', bevel=0.03)
    W.build('walls')
    N = Mesh()  # window with a bright garden behind it
    N.box([3, yb + 0.6, 2.15], [4.2, 0.04, 3.0], rgb('#bfe6ff'), 'glow_white')
    for x, z, sx, sz in ((1.6, 2.15, 0.14, 2.1), (4.4, 2.15, 0.14, 2.1), (3, 1.2, 2.94, 0.14), (3, 3.1, 2.94, 0.14), (3, 2.15, 0.07, 1.9), (3, 2.15, 2.8, 0.07)):
        N.box([x, yb - 0.06, z], [sx, 0.16, sz], np.array([0.92, 0.88, 0.80]), 'wood', bevel=0.015)
    for s in (1, -1):  # curtains
        x = np.linspace(-0.45, 0.45, 25)
        v = np.array([[3 + s * 1.72 + a * (0.75 if z == 1.9 else 1), yb - 0.30 + 0.06 * math.sin(a * 32), z] for z in (0.85, 1.9, 3.35) for a in x])
        N.add(v, [[i * 25 + j, i * 25 + j + 1, (i + 1) * 25 + j + 1, (i + 1) * 25 + j] for i in range(2) for j in range(24)], acc, 'petal')
    N.tube([[0.7, yb - 0.30, 3.38], [5.3, yb - 0.30, 3.38]], 0.035, shade(wood, -0.3), 'wood', 8)
    N.build('window')
    B = Mesh()  # bed
    B.box([-6.4, 4.0, 0.36], [2.1, 2.5, 0.32], wood, 'wood', bevel=0.04).box([-6.4, 5.18, 0.85], [2.2, 0.14, 1.5], wood, 'wood', bevel=0.06).box([-6.4, 2.75, 0.50], [2.2, 0.14, 0.8], wood, 'wood', bevel=0.05)
    B.box([-6.4, 3.95, 0.62], [1.95, 2.3, 0.30], np.array([0.92, 0.90, 0.84]), 'cloth', bevel=0.09).box([-6.4, 3.55, 0.74], [2.06, 1.6, 0.22], fol, 'cloth', bevel=0.09)
    B.ball([-6.4, 4.78, 0.90], [0.62, 0.30, 0.17], np.array([0.95, 0.94, 0.90]), 'cloth', 3)
    B.build('bed')
    T = Mesh()  # table, stools, lamp
    T.tube([[6.6, 3.6, 0.92], [6.6, 3.6, 1.0]], 0.85, wood, 'wood', 28).tube([[6.6, 3.6, 0], [6.6, 3.6, 0.12], [6.6, 3.6, 0.5], [6.6, 3.6, 0.92]], [0.38, 0.14, 0.09, 0.16], shade(wood, -0.2), 'wood', 14)
    for x, y in ((5.4, 2.9), (7.5, 2.6)):
        T.tube([[x, y, 0.50], [x, y, 0.57]], 0.27, wood, 'wood', 18).tube([[x, y, 0.57], [x, y, 0.62]], [0.26, 0.22], acc, 'cloth', 18)
        for a in (0.5, 2.6, 4.7):
            T.tube([[x + math.cos(a) * 0.17, y + math.sin(a) * 0.17, 0.5], [x + math.cos(a) * 0.24, y + math.sin(a) * 0.24, 0]], 0.03, shade(wood, -0.25), 'wood', 7)
    T.tube([[6.6, 3.6, 1.0], [6.6, 3.6, 1.05], [6.6, 3.6, 1.35]], [0.14, 0.05, 0.03], rgb('#d9a441'), 'gold', 12).tube([[6.6, 3.6, 1.30], [6.6, 3.6, 1.66]], [0.27, 0.15], rgb('#ffe0a0'), 'glow', 20)
    T.build('table')
    S = Mesh()  # bookshelf
    S.box([-1.6, 5.05, 1.1], [2.0, 0.42, 2.2], shade(wood, -0.35), 'wood', bevel=0.02)
    for z in (0.15, 0.78, 1.42):
        S.box([-1.6, 4.86, z + 0.27], [1.82, 0.10, 0.52], shade(wood, -0.7), 'wood')
        x = -2.44
        while x < -0.86:
            w, h = r.uniform(0.06, 0.12), r.uniform(0.32, 0.46)
            S.box([x + w / 2, 4.80, z + 0.03 + h / 2], [w * 0.94, 0.2, h], [acc, fol, rgb('#c9503f'), rgb('#e8c25a'), rgb('#4a6fa5'), rgb('#efe3cc')][r.integers(6)], 'cloth', bevel=0.008)
            x += w
    S.box([-1.6, 5.0, 2.24], [2.12, 0.52, 0.08], wood, 'wood', bevel=0.02)
    from make_prop import leaf as leaf_
    S.tube([[-1.1, 5.0, 2.28], [-1.1, 5.0, 2.50]], [0.10, 0.14], rgb('#c8714a'), 'wall', 14)
    for i in range(9):
        leaf_(S, [-1.1, 5.0, 2.50], 0.34, 0.06, rot(0, -50 + 12 * (i % 3), i * 40), fol)
    S.build('bookshelf')
    R = Mesh()  # rug. Never bright: in the light of the window it would glow and wash out whoever stands on it
    calm = lambda c, top: np.asarray(c) * min(1, top / float(np.dot(c, [0.2126, 0.7152, 0.0722])))
    middle, ring, band = calm(mix(acc, rgb('#f3e3c8'), np.array(0.35)), 0.30), calm(acc, 0.20), calm(rgb('#f3e3c8'), 0.36)
    a = np.linspace(0, 2 * math.pi, 49)[:48]
    rings = [0, 1.0, 1.05, 1.7, 1.75, 2.25, 2.3, 2.6]
    cols = [middle, middle, ring, ring, band, band, shade(ring, -0.3), shade(ring, -0.3)]
    v = np.concatenate([np.c_[np.cos(a) * q * 1.35, np.sin(a) * q * 0.85, np.full(48, 0.022 if q < 2.55 else 0.004)] for q in rings])
    R.add(v, [[i * 48 + j, (i + 1) * 48 + j, (i + 1) * 48 + (j + 1) % 48, i * 48 + (j + 1) % 48] for i in range(7) for j in range(48)], np.repeat(cols, 48, 0), 'cloth')
    R.build('rug')
    Q = Mesh()  # framed pictures
    for x, z, w, h, c in ((-4.0, 2.4, 0.9, 1.1, fol), (7.2, 2.6, 1.1, 0.8, rgb('#7fb4d8'))):
        Q.box([x, yb - 0.14, z], [w, 0.07, h], shade(wood, -0.2), 'wood', bevel=0.02).box([x, yb - 0.18, z], [w - 0.16, 0.04, h - 0.16], rgb('#f5ecd8'), 'wall')
        Q.ball([x, yb - 0.20, z - 0.05], [w * 0.24, 0.02, h * 0.24], c, 'petal', 2).ball([x + w * 0.18, yb - 0.20, z + h * 0.2], [0.07, 0.02, 0.07], rgb('#f4c03d'), 'petal', 2)
    Q.build('pictures')


def school(P):
    """A classroom, open towards the camera: blackboard, the teacher's table, benches along the sides."""
    r = P.r
    wood, acc, fol = rgb('#9c6b41'), P.col['accent'], P.col['foliage']
    wall, low = rgb('#ead9b4'), rgb('#7d9f95')
    cream, dark = np.array([0.88, 0.84, 0.74]), shade(wood, -0.35)
    yb = 5.4
    F = Mesh()  # stone tiles, never bright
    F.box([0, -6.25, -0.08], [18, 27.5, 0.08], rgb('#7d6a55'), 'wall')
    for i in range(15):
        for j in range(18):
            F.box([-8.4 + i * 1.2, -15.0 + j * 1.2, -0.03], [1.185, 1.185, 0.06], shade(rgb('#b08a66' if (i + j) % 2 else '#a27c5a'), r.uniform(-0.10, 0.04)), 'wall', bevel=0.008)
    more = np.random.default_rng(1)  # tiles behind the camera; with chance of their own, so that the books keep their colours
    for i in range(15):
        for j in range(-4, 0):
            F.box([-8.4 + i * 1.2, -15.0 + j * 1.2, -0.03], [1.185, 1.185, 0.06], shade(rgb('#b08a66' if (i + j) % 2 else '#a27c5a'), more.uniform(-0.10, 0.04)), 'wall', bevel=0.008)
    F.build('floor')
    W = Mesh()
    W.box([0, yb, 2.2], [18, 0.2, 4.4], wall, 'wall')
    for s in (1, -1):  # side walls, each with a window; they go on past the camera, or a look to the side would show where they end
        for y0, y1, z0, z1 in ((-20, 0.6, 0, 4.4), (3.4, 5.5, 0, 4.4), (0.6, 3.4, 0, 1.3), (0.6, 3.4, 3.2, 4.4)):
            W.box([s * 9, (y0 + y1) / 2, (z0 + z1) / 2], [0.2, y1 - y0, z1 - z0], shade(wall, -0.06), 'wall')
        W.box([s * 8.88, -7.25, 0.55], [0.06, 25.5, 1.1], shade(low, -0.06), 'wall').box([s * 8.85, -7.25, 1.13], [0.10, 25.5, 0.07], dark, 'wood')
        W.box([s * 9.5, 2.0, 2.25], [0.04, 3.6, 2.6], rgb('#bfe6ff'), 'glow_white')
        for y, z, sy, sz in ((0.6, 2.25, 0.12, 2.0), (3.4, 2.25, 0.12, 2.0), (2.0, 1.3, 2.9, 0.12), (2.0, 3.2, 2.9, 0.12), *((0.6 + k * 0.56, 2.25, 0.04, 1.9) for k in range(1, 5))):
            W.box([s * 8.95, y, z], [0.16, sy, sz], cream, 'wood', bevel=0.012)
    W.box([0, yb - 0.12, 0.55], [18, 0.06, 1.1], low, 'wall').box([0, yb - 0.15, 1.13], [18, 0.10, 0.07], dark, 'wood')
    W.box([0, 1.5, 4.5], [18, 8, 0.1], shade(wall, -0.12), 'wall')
    W.build('walls')
    B = Mesh()  # blackboard with a chalk drawing: sun, house, hill and rows of writing
    zc, chalk, y = 2.12, np.array([0.80, 0.82, 0.78]), yb - 0.215
    B.box([0, yb - 0.15, zc], [5.2, 0.10, 1.9], wood, 'wood', bevel=0.03).box([0, yb - 0.19, zc], [4.9, 0.05, 1.62], rgb('#24483c'), 'cloth')
    B.box([0, yb - 0.26, zc - 0.98], [4.9, 0.20, 0.05], wood, 'wood', bevel=0.01)
    draw = lambda pts, c=chalk, w=0.013: B.tube([[a, y, b] for a, b in pts], w, c, 'cloth', 5)
    ring = lambda cx, cz, q, n=20: [(cx + q * math.cos(k / n * 6.2832), cz + q * math.sin(k / n * 6.2832)) for k in range(n + 1)]
    draw(ring(-1.75, zc + 0.42, 0.17), rgb('#f3cf5a'))
    for k in range(8):
        a = k * math.pi / 4
        draw([(-1.75 + math.cos(a) * 0.23, zc + 0.42 + math.sin(a) * 0.23), (-1.75 + math.cos(a) * 0.33, zc + 0.42 + math.sin(a) * 0.33)], rgb('#f3cf5a'))
    draw([(-1.2, zc - 0.5), (-1.2, zc), (-0.45, zc), (-0.45, zc - 0.5), (-1.2, zc - 0.5)])
    draw([(-1.32, zc), (-0.825, zc + 0.36), (-0.33, zc)], rgb('#ef9a8a'))
    draw([(-0.93, zc - 0.5), (-0.93, zc - 0.2), (-0.72, zc - 0.2), (-0.72, zc - 0.5)])
    draw([(-2.3 + k * 0.12, zc - 0.5 + 0.05 * math.sin(k * 0.8)) for k in range(9)], rgb('#9fd08a'))
    for i in range(4):  # lines under which letters hang, as in Hindi
        z = zc + 0.52 - i * 0.32
        x = 0.35
        while x < 2.0:
            w = r.uniform(0.22, 0.46)
            draw([(x, z), (x + w, z)], w=0.010)
            for q in np.arange(x + 0.05, x + w, 0.11):
                h = r.uniform(0.07, 0.13)
                draw([(q, z), (q, z - h)], w=0.009)
                if r.random() < 0.6:
                    draw([(q, z - h * 0.45), (q - 0.045, z - h * 0.75), (q - 0.01, z - h)], w=0.008)
            x += w + 0.10
    for i, c in enumerate((chalk, rgb('#ef9a8a'), rgb('#f3cf5a'))):
        B.box([1.2 + i * 0.14, yb - 0.28, zc - 0.94], [0.09, 0.025, 0.025], c, 'cloth')
    B.box([-1.4, yb - 0.28, zc - 0.92], [0.26, 0.09, 0.07], wood, 'wood', bevel=0.01)
    B.build('blackboard')
    T = Mesh()  # the teacher's table with books, a globe and flowers, and a chair
    tx, ty = 4.6, 4.45
    T.box([tx, ty, 0.86], [1.9, 0.85, 0.07], wood, 'wood', bevel=0.02).box([tx, ty - 0.30, 0.55], [1.7, 0.04, 0.55], shade(wood, -0.15), 'wood')
    for sx in (-0.85, 0.85):
        for sy in (-0.34, 0.34):
            T.box([tx + sx, ty + sy, 0.41], [0.08, 0.08, 0.83], dark, 'wood')
    for i, c in enumerate((acc, rgb('#4a6fa5'), rgb('#c9503f'))):
        T.box([tx - 0.55, ty, 0.92 + i * 0.065], [0.40 - i * 0.04, 0.28, 0.06], c, 'cloth', rot(0, 0, 8 * i - 6), 0.01)
    T.tube([[tx + 0.45, ty, 0.90], [tx + 0.45, ty, 0.93], [tx + 0.45, ty, 1.02]], [0.13, 0.11, 0.025], dark, 'wood', 14).ball([tx + 0.45, ty, 1.21], 0.19, rgb('#4b93bd'), 'gloss', 3)
    for a, z, q in ((0.3, 0.05, 0.09), (-0.5, -0.05, 0.07), (0.9, -0.03, 0.06)):  # land on the globe
        T.ball([tx + 0.45 + 0.145 * math.sin(a), ty - 0.145 * math.cos(a), 1.21 + z], [q, q * 0.5, q], rgb('#7fb15a'), 'gloss', 2)
    T.box([tx - 0.1, yb - 0.42, 0.46], [0.5, 0.42, 0.05], wood, 'wood', bevel=0.01).box([tx - 0.1, yb - 0.24, 0.92], [0.5, 0.05, 0.50], wood, 'wood', bevel=0.02)
    T.build('teacher_table')
    D = Mesh()  # a bench with a desk, for two
    D.box([0, 0, 0.62], [1.35, 0.46, 0.05], wood, 'wood', rot(6, 0, 0), 0.012).box([0, -0.18, 0.50], [1.25, 0.03, 0.22], shade(wood, -0.12), 'wood').box([0, 0.52, 0.36], [1.35, 0.30, 0.05], wood, 'wood', bevel=0.012)
    for sx in (-0.6, 0.6):
        D.box([sx, 0, 0.30], [0.06, 0.40, 0.60], dark, 'wood').box([sx, 0.52, 0.17], [0.06, 0.24, 0.34], dark, 'wood').box([sx, 0.27, 0.06], [0.05, 0.6, 0.05], dark, 'wood')
    D.box([-0.3, -0.02, 0.665], [0.26, 0.19, 0.035], acc, 'cloth', rot(6, 0, 8), 0.006).box([0.32, 0.0, 0.665], [0.26, 0.19, 0.03], rgb('#4a6fa5'), 'cloth', rot(6, 0, -10), 0.006)
    desk = D.build('desk', link=False)
    for i, (x, y) in enumerate(((-7.6, 3.6), (-7.6, 1.9), (-7.6, 0.2), (7.6, 2.6), (7.6, 0.9), (7.6, -0.8))):
        place(desk, f'desk_{i}', (x, y, 0), (1 if x > 0 else -1) * -math.pi / 2, 1.0)
    S = Mesh()  # shelf with books and school bags
    S.box([-5.0, 5.05, 0.55], [2.2, 0.42, 1.1], dark, 'wood', bevel=0.02)
    for z in (0.10, 0.58):
        S.box([-5.0, 4.86, z + 0.22], [2.04, 0.10, 0.42], shade(wood, -0.7), 'wood')
        x = -5.95
        while x < -4.15:
            w, h = r.uniform(0.06, 0.12), r.uniform(0.26, 0.38)
            S.box([x + w / 2, 4.80, z + 0.02 + h / 2], [w * 0.94, 0.2, h], [acc, fol, rgb('#c9503f'), rgb('#e8c25a'), rgb('#4a6fa5'), rgb('#d9ccb0')][r.integers(6)], 'cloth', bevel=0.008)
            x += w
    for x, c in ((-5.55, rgb('#c9503f')), (-4.85, rgb('#4a6fa5'))):
        S.box([x, 5.02, 1.33], [0.44, 0.24, 0.44], c, 'cloth', bevel=0.07).box([x, 4.88, 1.25], [0.32, 0.08, 0.20], shade(c, -0.2), 'cloth', bevel=0.03)
    S.tube([[-4.25, 5.02, 1.10], [-4.25, 5.02, 1.30]], [0.09, 0.13], rgb('#c8714a'), 'wall', 14)
    from make_prop import leaf as leaf_
    for i in range(9):
        leaf_(S, [-4.25, 5.02, 1.30], 0.32, 0.06, rot(0, -50 + 12 * (i % 3), i * 40), fol)
    S.build('shelf')
    C = Mesh()  # charts on the wall and a clock
    for x, kind in ((-4.0, 'count'), (-5.9, 'fruit')):
        C.box([x, yb - 0.13, 2.45], [1.35, 0.03, 1.5], np.array([0.80, 0.76, 0.64]), 'cloth').box([x, yb - 0.14, 3.21], [1.45, 0.05, 0.06], dark, 'wood').box([x, yb - 0.14, 1.69], [1.45, 0.05, 0.06], dark, 'wood')
        for i in range(3):
            for j in range(3):
                c = [acc, rgb('#c9503f'), fol, rgb('#4a6fa5')][(i * 2 + j) % 4]
                px, pz = x - 0.42 + j * 0.42, 2.92 - i * 0.46
                if kind == 'fruit':
                    C.ball([px, yb - 0.15, pz], [0.13, 0.02, 0.14], c, 'cloth', 2).ball([px + 0.04, yb - 0.155, pz + 0.16], [0.05, 0.012, 0.025], fol, 'cloth', 1)
                else:
                    for k in range(1 + (i * 3 + j) % 4):
                        C.ball([px - 0.09 + 0.09 * (k % 3), yb - 0.15, pz + 0.06 - 0.11 * (k // 3)], [0.036, 0.015, 0.036], c, 'cloth', 1)
    C.tube([[3.6, yb - 0.10, 3.75], [3.6, yb - 0.18, 3.75]], 0.34, dark, 'wood', 28).tube([[3.6, yb - 0.18, 3.75], [3.6, yb - 0.19, 3.75]], 0.29, cream, 'wall', 28)
    C.box([3.6, yb - 0.21, 3.85], [0.03, 0.01, 0.20], dark * 0.3, 'wood').box([3.67, yb - 0.21, 3.75], [0.16, 0.01, 0.03], dark * 0.3, 'wood')
    C.build('charts')


def stall(r, kind, cloth, w=2.9, d=1.5):
    """A market stall that looks to -Y: a striped roof on four poles, a table, and what is sold."""
    M = Mesh()
    wood, pale = rgb('#8d6240'), rgb('#e6d8b8')
    for sx in (-1, 1):
        for y, h in ((-d / 2, 2.05), (d / 2, 2.55)):
            M.tube([[sx * w / 2, y, 0], [sx * w / 2, y, h]], 0.045, shade(wood, -0.15), 'wood', 8)
    n = 9
    for i in range(n):  # the roof hangs over in front, with a scalloped edge
        x0 = -w / 2 - 0.2 + (w + 0.4) * i / n
        c = cloth if i % 2 == 0 else pale
        s = (w + 0.4) / n
        a = np.linspace(0, math.pi, 7)
        top = [[x0, d / 2 + 0.15, 2.62], [x0 + s, d / 2 + 0.15, 2.62], [x0 + s, 0, 2.38], [x0, 0, 2.38], [x0 + s, -d / 2 - 0.4, 2.02], [x0, -d / 2 - 0.4, 2.02], [x0 + s, -d / 2 - 0.42, 1.88], [x0, -d / 2 - 0.42, 1.88]]
        edge = [[x0 + s / 2 + s / 2 * math.cos(q), -d / 2 - 0.42, 1.88 - 0.12 * math.sin(q)] for q in a]
        f = [[0, 3, 2, 1], [3, 5, 4, 2], [5, 7, 6, 4], [14 - k for k in range(7)]]
        M.add(np.array(top + edge), f, c, 'cloth')
    M.box([0, 0, 0.74], [w - 0.15, d - 0.25, 0.07], wood, 'wood', bevel=0.015)
    M.box([0, -d / 2 + 0.12, 0.40], [w - 0.2, 0.05, 0.66], shade(cloth, -0.25), 'cloth')
    if kind in ('fruit', 'greens'):
        goods = [('#d8452f', 0.085, 1), ('#f0912b', 0.085, 1), ('#e9c53a', 0.075, 1.25), ('#7ba83c', 0.085, 1)] if kind == 'fruit' else [('#5d9440', 0.13, 0.85), ('#d9553a', 0.075, 0.9), ('#6d3f7c', 0.075, 1.5), ('#c79a5c', 0.075, 0.9)]
        for k, (c, q, tall) in enumerate(goods):  # baskets that lean to the viewer, each heaped with one thing
            x = -w / 2 + 0.42 + k * (w - 0.84) / 3
            M.tube([[x, -0.12, 0.77], [x, -0.12, 0.95]], [0.25, 0.32], rgb('#b98a4e'), 'wood', 14)
            for i in range(16):
                a, m = i * 2.4, 0.075 * math.sqrt(i)
                M.ball([x + math.cos(a) * m, -0.12 + math.sin(a) * m, 0.98 + 0.13 * (1 - (m / 0.30) ** 2)], [q, q, q * tall], shade(rgb(c), r.uniform(-0.16, 0.06)), 'gloss', 1)
        for k in range(2):  # sacks before the table
            x = -0.8 + k * 1.6
            M.ball([x, -d / 2 - 0.12, 0.24], [0.30, 0.26, 0.30], rgb('#b89a6a'), 'cloth', 2).ball([x, -d / 2 - 0.12, 0.47], [0.23, 0.20, 0.09], rgb(('#c9a13a', '#a8452f')[k]), 'gloss', 2, noise=0.12, seed=k)
    elif kind == 'pots':
        clay = rgb('#b8623c')
        for k in range(6):
            x, y, s = -1.05 + (k % 3) * 1.05, -0.28 if k < 3 else 0.30, (1.0, 0.8, 1.15)[k % 3]
            z = 0.775
            M.tube([[x, y, z], [x, y, z + 0.03 * s], [x, y, z + 0.17 * s], [x, y, z + 0.30 * s], [x, y, z + 0.35 * s], [x, y, z + 0.41 * s]], np.array([0.09, 0.13, 0.21, 0.13, 0.085, 0.125]) * s, shade(clay, (-0.15, 0.05, -0.05)[k % 3]), 'cloth', 18)
            M.tube([[x, y, z + 0.155 * s], [x, y, z + 0.185 * s]], 0.214 * s, pale, 'cloth', 18, caps=False)
        for x in (-0.75, 0.0, 0.8):
            M.tube([[x, -d / 2 - 0.15, 0], [x, -d / 2 - 0.15, 0.05], [x, -d / 2 - 0.15, 0.24], [x, -d / 2 - 0.15, 0.42], [x, -d / 2 - 0.15, 0.50], [x, -d / 2 - 0.15, 0.57]], [0.13, 0.18, 0.28, 0.17, 0.11, 0.16], shade(clay, -0.08), 'cloth', 18)
    else:  # cloth: rolls on the table and lengths that hang from the roof
        cols = ['#c0397b', '#2f8f8a', '#e8a62e', '#4a5fb0', '#d2502f', '#7a9e3a']
        for k in range(6):
            x = -1.1 + k * 0.44
            M.tube([[x, -0.45, 0.88], [x, 0.35, 0.88]], 0.105, rgb(cols[k]), 'cloth', 12)
            if k < 5:
                M.tube([[x + 0.22, -0.45, 1.06], [x + 0.22, 0.35, 1.06]], 0.105, rgb(cols[(k + 3) % 6]), 'cloth', 12)
        for k in range(4):
            x = -1.0 + k * 0.67
            u = np.linspace(-0.24, 0.24, 13)
            v = np.array([[x + a, d / 2 - 0.12 + 0.035 * math.sin(a * 38 + k), z] for z in (1.15, 2.42) for a in u])
            f = [[j, j + 1, 14 + j, 13 + j] for j in range(12)]
            M.add(v, f, rgb(cols[(k * 2 + 1) % 6]), 'cloth')
    return M.build(f'stall_{kind}', link=False)


def market(P):
    """A village market: stalls behind the stage and at its sides, bunting above, houses at the back."""
    r, acc = P.r, P.col['accent']
    P.ground(trail=False, base=mix(P.col['ground'], rgb('#b08a5c'), np.array(0.82)))
    colours = [rgb('#c0432f'), rgb('#2f7f8c'), rgb('#d98a1f'), rgb('#4f8a3f')]
    data = {k: stall(r, k, c) for k, c in zip(('fruit', 'cloth', 'greens', 'pots'), colours)}
    for i, (k, x, y, a) in enumerate((('greens', -5.4, 5.6, 0.12), ('fruit', -1.7, 6.0, 0.03), ('cloth', 2.0, 6.0, -0.03), ('pots', 5.7, 5.6, -0.12), ('pots', -9.0, 2.4, 1.05), ('fruit', 9.2, 2.2, -1.05), ('cloth', -10.2, -1.6, 1.4), ('greens', 10.4, -1.8, -1.4))):
        place(data[k], f'stall_{i}', (x, y, float(P.height(x, y)) - 0.01), a, 1.0)
        P.taken.append((x, y, 1.9))
    walls = ['#f1e2c4', '#e9c9a2', '#dfe3d2', '#f0d2c4']
    homes = [cottage(r, rgb(walls[i]), c, r.uniform(3.2, 3.9), 2.8, r.uniform(2.2, 2.7)) for i, c in enumerate((rgb('#b5533c'), mix(acc, rgb('#8a5a3a'), np.array(0.5)), rgb('#5b7f95')))]
    for i, (x, y, a) in enumerate(((-9.2, 10.5, 0.25), (-4.4, 11.6, 0.08), (0.4, 11.9, 0.0), (5.2, 11.5, -0.08), (10.0, 10.2, -0.3), (-14.5, 5.0, 1.1), (14.8, 4.6, -1.1))):
        place(homes[i % 3], f'house_{i}', (x, y, float(P.height(x, y)) - 0.06), a, 1.12)
        P.taken.append((x, y, 2.7))
    B = Mesh()  # bunting on tall poles
    posts = [(-7.4, 4.9), (-3.55, 5.2), (0.15, 5.3), (3.85, 5.2), (7.6, 4.9)]
    for x, y in posts:
        B.tube([[x, y, 0], [x, y, 3.55]], 0.05, rgb('#7a5233'), 'wood', 8).ball([x, y, 3.58], 0.075, acc, 'gloss', 2)
    flags = [rgb('#d2502f'), rgb('#e8b02e'), rgb('#2f8f8a'), rgb('#c0397b')]
    for (x0, y0), (x1, y1) in zip(posts, posts[1:]):
        at = lambda t: np.array([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 3.45 - 1.4 * t * (1 - t)])
        B.tube([at(t) for t in np.linspace(0, 1, 13)], 0.012, rgb('#e6d8b8'), 'cloth', 5)
        for k in range(9):
            a, b = at((k + 0.62) / 9.5), at((k + 1.28) / 9.5)
            tri = np.array([a, b, (a + b) / 2 - [0, 0, 0.30]])
            B.add(np.concatenate([tri, tri + [0, 0.006, 0]]), [[0, 2, 1], [3, 4, 5]], flags[k % 4], 'cloth')  # seen from both sides
    B.build('bunting')
    C = Mesh()  # empty crates and a few baskets beside the stalls
    wood = rgb('#a87c4c')
    for x, y, z, a in ((-7.3, 5.9, 0, 10), (-7.3, 5.9, 0.42, -14), (7.8, 6.0, 0, 20), (-3.5, 6.5, 0, 5), (3.9, 6.6, 0, -12)):
        for k in range(3):
            for s in (-1, 1):
                C.box(np.array([x, y, z + 0.08 + k * 0.14]) + rot(0, 0, a) @ np.array([0, s * 0.24, 0]), [0.62, 0.03, 0.10], shade(wood, -0.06 * k), 'wood', rot(0, 0, a))
                C.box(np.array([x, y, z + 0.08 + k * 0.14]) + rot(0, 0, a) @ np.array([s * 0.30, 0, 0]), [0.03, 0.48, 0.10], shade(wood, -0.06 * k), 'wood', rot(0, 0, a))
        C.box([x, y, z + 0.03], [0.58, 0.46, 0.03], shade(wood, -0.2), 'wood', rot(0, 0, a))
    C.build('crates')
    woodland(P, 12, ['broad', 'broad'], 0.3, 0.2, near=13)


KINDS = {'forest': forest, 'river': river, 'meadow': meadow, 'mountains': mountains, 'village': village, 'house': house, 'interior': interior, 'school': school, 'market': market}


def environment(d, seed):
    if d['kind'] not in KINDS:
        raise WorkerError(f'Unknown place "{d["kind"]}"')
    P = Place(d, seed)
    KINDS[d['kind']](P)
    import bpy
    bpy.context.scene['procedural'] = True
    return {'kind': d['kind'], 'materials': sorted(m.name for m in bpy.data.materials), 'water': P.river}
