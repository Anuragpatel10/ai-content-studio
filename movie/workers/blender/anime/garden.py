"""Things and places of the story: pot, water, pebbles, glass, garden and dry pond."""
from style import *
from style import NT, ball, flat, ink, leaf, material, mesh, paint, tube, turned
import math, random

CLAY, STONES = (.60, .215, .085), [(.33, .34, .40), (.44, .40, .38), (.25, .29, .36), (.50, .47, .46)]


def pebble(at=(0, 0, 0), r=.085, seed=0, parent=None):
    rnd = random.Random(seed); m = bpy.data.materials.get(f"Stone{seed % 4}") or paint(f"Stone{seed % 4}", STONES[seed % 4])
    k = (r * rnd.uniform(.95, 1.25), r * rnd.uniform(.8, 1.0), r * rnd.uniform(.62, .80))
    return ink(ball("Pebble", k, m, parent, at, (rnd.uniform(-.3, .3), rnd.uniform(-.3, .3), rnd.uniform(0, 6)), 20, 12, lambda p: p * (1 + .12 * mnoise.noise(p * 1.6 + Vector((seed, 0, 0))))), .008)


OUT = [(.0, .0), (.26, .0), (.34, .03), (.50, .16), (.60, .34), (.615, .48), (.57, .64), (.46, .77), (.385, .83), (.375, .875), (.415, .92), (.455, .945), (.455, .985), (.425, 1.0)]
IN = [(.345, .99), (.325, .90), (.335, .83), (.41, .74), (.515, .62), (.555, .48), (.54, .34), (.45, .19), (.31, .08), (.0, .06)]
def inner_radius(z):
    P = sorted((b, a) for a, b in IN)
    for (z0, r0), (z1, r1) in zip(P, P[1:]):
        if z0 <= z <= z1: return r0 + (r1 - r0) * (z - z0) / (z1 - z0)
    return P[-1][1]


def smooth(P, n=5):
    """Round off a profile."""
    out = []
    for i in range(len(P) - 1):
        a, b, c, d = (Vector((*P[max(0, min(len(P) - 1, i + k))], 0)) for k in (-1, 0, 1, 2))
        for j in range(n):
            t = j / n; p = .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3); out.append((max(0, p.x), p.y))
    return out + [P[-1]]


def water_fill(name, level, radius_at, bottom, at, parent=None):
    """Body of water cut in half, so that the flat side shows the level."""
    n = 26; zs = [bottom + (level - bottom) * i / n for i in range(n + 1)]
    m, t = material(name); z = t.xyz(t.obj())[2]
    c = t.mix(t.step(z, bottom, level), (.045, .30, .52), (.16, .62, .80)); c = t.mix(t.step(t.noise(t.obj(), 5, 1, (1, 1, 3.4)), .64, .655), c, (.42, .84, .93))
    t.out(t.n("Emission", {"Color": c}).outputs[0])
    V = [(s * radius_at(zz), 0, zz) for zz in zs for s in (-1, 1)]; F = [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(n)]
    mesh(name, V, F, m, False, parent, at)
    r, k = radius_at(level), 40; top = [(r * math.cos(math.pi * i / k), r * math.sin(math.pi * i / k), level) for i in range(k + 1)]
    mesh(name + "Top", top, [tuple(range(k + 1))], flat(name + "Top", (.55, .90, .96)), False, parent, at)
    tube(name + "Edge", [(-r, -.004, level), (r, -.004, level)], .009, flat(name + "Edge", (.93, 1, 1)), parent).location = at


def spots(count, radius_at, bottom, at, r=.085):
    """Places of pebbles lying on the bottom behind the cut, row by row."""
    z, k, row, out = bottom + r * .72, 0, 0, []
    while k < count:
        w = radius_at(z) - r * 1.25; n = max(1, int(2 * w / (r * 2.15)) + 1)
        xs = [0] if n == 1 else [-w + 2 * w * i / (n - 1) for i in range(n)]
        for x in sorted(xs, key=abs):
            if k >= count: break
            out.append((at[0] + x + (.03 if row % 2 else 0), at[1] - .035, at[2] + z)); k += 1
        z += r * 1.36; row += 1
    return out


def pile(count, radius_at, bottom, at, r=.085):
    for k, p in enumerate(spots(count, radius_at, bottom, at, r)): pebble(p, r, k + 3)


def pot(at=(0, 0, 0), cut=False, water=.24, pebbles=0):
    """Clay pot, 1 unit high. cut=True opens the front half; water is the level from 0 to 1."""
    def clay(t, color):
        z = t.xyz(t.obj())[2]; c = t.mix(t.step(t.noise(t.obj(), 3, 3, (1, 1, 5)), .57, .59), color, tuple(.84 * v for v in color))
        for lo, hi in ((.555, .585), (.610, .622)): c = t.mix(t.m("MULTIPLY", t.step(z, lo, lo + .004), t.m("SUBTRACT", 1, t.step(z, hi, hi + .004))), c, (.88, .66, .42))
        return c
    M = bpy.data.materials.get("Clay") or paint("Clay", CLAY, clay); prof = smooth(OUT) + smooth(IN)
    if not cut:
        ink(turned("Pot", prof, M, None, at), .014); mesh("PotDark", [(.33 * math.cos(a * .2618), .33 * math.sin(a * .2618), .86) for a in range(24)], [tuple(range(24))], flat("PotDark", (.06, .022, .018)), False, None, at); return
    turned("PotBack", smooth(OUT), M, None, at, 0, 180)
    turned("PotIn", smooth(IN), flat("PotIn", (.155, .052, .030)), None, at, 0, 180)
    P = smooth(OUT); Q = smooth(IN); rim = [(r, 0, z) for r, z in P] + [(r, 0, z) for r, z in Q]
    for s in (1, -1):   # the cut edge of the clay
        k = len(P); q = len(Q); V = [(s * r, 0, z) for r, z in P] + [(s * r, 0, z) for r, z in Q[::-1]]; n = min(k, q); F = []
        for i in range(max(k, q) - 1):
            a, b = min(i * (k - 1) // (max(k, q) - 1), k - 1), min((i + 1) * (k - 1) // (max(k, q) - 1), k - 1); c, d = k + i * (q - 1) // (max(k, q) - 1), k + (i + 1) * (q - 1) // (max(k, q) - 1)
            f = [a, b, d, c]; f = [v for j, v in enumerate(f) if v not in f[:j]]
            if len(f) > 2: F.append(tuple(f))
        mesh("PotEdge", V, F, flat("PotEdge", (.80, .36, .17)), False, None, at, fix=False)
        for line in (P, Q): tube("PotLine", [(s * r, -.004, z) for r, z in line], .0085, flat("Line", (.020, .012, .028)), None, 6).location = at
    if water is None: return
    level = .08 + .86 * water; water_fill("Water", level, lambda z: inner_radius(z) - .002, .065, at)
    if pebbles: pile(pebbles, inner_radius, .07, at, .082)


def glass(at=(0, 0, 0), water=.5, mark=.5, pebbles=0, h=1.05, r=.36):
    rad = lambda z: r * (.84 + .16 * z / h); line = flat("GlassLine", (.10, .22, .32)); shine = flat("Shine", (1, 1, 1), .55)
    if water is not None: water_fill("GlassWater", .05 + (h - .1) * water, lambda z: rad(z) - .018, .05, at); pile(pebbles, lambda z: rad(z) - .01, .05, at, .078)
    V = [(s * rad(z), .02, z) for z in (0, h) for s in (-1, 1)]; mesh("GlassBack", V, [(0, 1, 3, 2)], flat("GlassBack", (.84, .95, .98), .45), False, None, at)
    for z in (0.012, h):
        k = 48; tube("GlassRing", [(rad(z) * math.cos(6.2832 * i / k), rad(z) * math.sin(6.2832 * i / k), z) for i in range(k + 1)], .011, line, None, 6).location = at
    for s in (-1, 1): tube("GlassSide", [(s * rad(0), 0, 0.012), (s * rad(h), 0, h)], .011, line, None, 6).location = at
    tube("GlassShine", [(-rad(.3) * .74, -.16, .22), (-rad(h) * .74, -.16, h * .86)], .020, shine).location = at
    zm = .05 + (h - .1) * mark; m = tube("Mark", [(rad(zm) * -.30, -.06, zm), (rad(zm) * 1.0, -.06, zm)], .016, flat("Mark", (.86, .07, .07))); m.location = at; return m


def tree(at, height=5.2, seed=3, haze=0.0, lean=.25):
    rnd = random.Random(seed); T = paint(f"Bark{seed}", (.30, .165, .090), lambda t, c: t.mix(t.step(t.noise(t.obj(), 2.4, 3, (5, 5, .7)), .56, .575), c, tuple(.62 * v for v in c)), haze)
    G = paint(f"Leaves{seed}", (.115, .36, .085), lambda t, c: t.mix(t.step(t.noise(t.obj(), 3.2, 3), .57, .585), c, (.20, .48, .10)), haze)
    x, y, z = at; top = Vector((x + lean, y, z + height * .60))
    ink(tube("Trunk", [(x, y, z - .1), (x - .02, y, z + .35), (x + .08, y, z + height * .32), top], [.62, .36, .29, .21], T, None, 14), .020)
    for dx, dz, r in ((-1.5, .9, .13), (1.35, 1.0, .13), (-.4, 1.3, .12), (.7, 1.5, .10)): ink(tube("Bough", [top - Vector((0, 0, .55)), top + Vector((dx * .5, -.1, dz * .45)), top + Vector((dx, -.1, dz))], [.20, r, .07], T), .016)
    V, F = [], []; blobs = [(0, 0, 1.55, 1.25), (-1.45, 0, 1.05, 1.0), (1.45, 0, 1.15, 1.05), (-.75, -.35, 1.95, .95), (.80, -.3, 2.0, 1.0), (0, -.7, 1.05, .95), (-2.2, .1, .65, .70), (2.25, .1, .75, .75), (-.9, -.8, .75, .70), (1.0, -.8, .80, .72), (.1, .1, 2.55, .85)]
    for bx, by, bz, r in blobs:
        c = top + Vector((bx, by, bz - .35))
        ball("Crown", (r, r * .9, r * .82), G, None, c, (0, 0, rnd.uniform(0, 6)), 36, 22, lambda p: p * (1 + .20 * mnoise.noise(p * 2.6 + c) + .10 * abs(mnoise.noise(p * 7 + c))))
        for _ in range(int(150 * r)):   # loose leaves give a lively edge
            p = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1))).normalized(); q = c + Vector((p.x * r, p.y * r * .9, p.z * r * .82)) * rnd.uniform(.98, 1.10)
            a = (p * .5 + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, .4)))).normalized(); b = a.cross(p).normalized(); l, k = rnd.uniform(.14, .24), len(V)
            V += [q - a * l * .5, q + b * l * .28, q + a * l * .6, q - b * l * .28]; F.append((k, k + 1, k + 2, k + 3))
    mesh("LooseLeaves", V, F, G, False, fix=False)


def nut(r=.10):
    """A hazelnut, held or on the ground."""
    g = empty("Nut", (0, 0, 0)); N = paint("Nut", (.50, .235, .085), lambda t, c: t.mix(t.step(t.noise(t.obj(), 9, 2, (3, 3, .6)), .56, .58), c, tuple(.72 * v for v in c))); C = paint("NutCap", (.27, .125, .050))
    ink(ball("NutBody", (r, r, r * 1.12), N, g, (0, 0, 0), seg=24, rings=16, shape=lambda p: p * (1 + .10 * min(0, p.z) ** 2)), .009); ink(ball("NutCap", (r * 1.10, r * 1.10, r * .55), C, g, (0, 0, r * .68), seg=24, rings=12), .008); tube("NutStem", [(0, 0, r * 1.1), (r * .15, 0, r * 1.5)], r * .12, C, g, 8); return g


def carrot(l=.34):
    """A carrot with its leaves, lying along X."""
    g = empty("Carrot", (0, 0, 0)); O, G = paint("Carrot", (.86, .27, .035)), paint("CarrotLeaf", (.17, .46, .09)); n = 9
    ink(tube("Root", [(l * (i / n - .5), 0, 0) for i in range(n + 1)], [.012 + .055 * (i / n) ** .7 * (1 if i < n else .5) for i in range(n + 1)], O, g, 18), .009)
    for i in (2, 4, 6): tube("Ring", [(l * (i / n - .5), .050 * math.cos(a), .050 * (i / n) ** .6 + .004) for a in (1.2, 1.57, 1.94)], .004, flat("CarrotLine", (.45, .11, .01)), g, 6)
    for a in (-28, 0, 28): ink(leaf("CarrotLeaf", .17, .055, G, g, (l * .48, 0, 0), (0, math.radians(a), 0), .012), .008)
    return g


def grass(spots, color=(.27, .50, .10), h=.28, seed=1, name="Grass"):
    rnd = random.Random(seed); V, F = [], []
    for x, y, n in spots:
        for _ in range(n):
            px, py = x + rnd.gauss(0, .17), y + rnd.gauss(0, .10); a, l, w = rnd.uniform(-.5, .5), h * rnd.uniform(.55, 1.2), .022; k = len(V)
            V += [(px - w, py, 0), (px + w, py, 0), (px + a * l * .5 + w * .5, py, l * .6), (px + a * l, py, l), (px + a * l * .5 - w * .5, py, l * .6)]; F.append((k, k + 1, k + 2, k + 3, k + 4))
    return mesh(name, V, F, paint(name, color, shadows=False), False, fix=False)


def ground(green=.5, cracks=False):
    def f(t, color):
        p = t.n("NewGeometry").outputs["Position"]; n = t.noise(p, .55, 4, (1, 1.5, 1))
        c = t.mix(t.step(t.noise(p, 3.1, 3, (1, 1.8, 1)), .60, .615), color, tuple(.86 * v for v in color))
        if green: c = t.mix(t.step(t.m("ADD", n, t.m("MULTIPLY", t.step(t.xyz(p)[1], 1, 9), .30)), .66 - .2 * green, .675 - .2 * green), c, t.mix(t.step(t.noise(p, 2.2, 3, (1, 2, 1)), .55, .565), (.30, .50, .12), (.23, .42, .10)))
        if cracks:
            e = t.n("TexVoronoi", {"Vector": p, "Scale": 1.55, "Randomness": .9}, feature="DISTANCE_TO_EDGE").outputs["Distance"]
            inside = t.m("SUBTRACT", 1, t.step(t.n("VectorMath", {0: t.n("Mapping", {"Vector": p, "Location": (-.38, -.75, 0), "Scale": (.28, .50, 0)}).outputs[0]}, operation="LENGTH").outputs["Value"], .93, .95))
            c = t.mix(inside, c, t.mix(t.step(e, .022, .040), (.17, .085, .050), (.60, .41, .25)))
        return c
    return mesh("Ground", [(-60, -12, 0), (60, -12, 0), (60, 60, 0), (-60, 60, 0)], [(0, 1, 2, 3)], paint("Ground", (.76, .55, .32), f), False)


def far_hills():
    for i, (y, h, col, hz, sd) in enumerate(((46, 7.5, (.24, .42, .36), .52, 4.2), (34, 4.2, (.24, .46, .22), .32, 1.7))):
        n = 90; V = [(x, y, z) for q in range(n + 1) for x in [(q / n - .5) * 130] for z in (-1, h * (.55 + .55 * mnoise.noise(Vector((x / 13, sd, 0))) + .10 * mnoise.noise(Vector((x / 2.5, sd, 3)))))]
        mesh("Hills", V, [(k * 2, k * 2 + 2, k * 2 + 3, k * 2 + 1) for k in range(n)], flat(f"Hill{i}", tuple(c * (1 - hz) + s * hz for c, s in zip(col, HAZE))), False, fix=False)


def wall(y=8.5, h=1.55, x0=-22, x1=22):
    """Low brick wall behind the garden."""
    def f(t, color):
        b = t.n("TexBrick", {"Vector": t.n("CombineXYZ", {0: t.xyz(t.obj())[0], 1: t.xyz(t.obj())[2]}).outputs[0], "Color1": (.80, .50, .30, 1), "Color2": (.70, .41, .25, 1), "Mortar": (.48, .29, .20, 1), "Scale": 1.0, "Mortar Size": .018, "Brick Width": .85, "Row Height": .34})
        return b.outputs["Color"]
    rb = lambda a, b, c, d, e, g, m: ink(mesh("Wall", [(X, Y, Z) for X in (a, b) for Y in (c, d) for Z in (e, g)], [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)], m, False), .02)
    rb(x0, x1, y, y + .4, -.1, h, paint("Brick", (.7, .4, .25), f, .10)); rb(x0, x1, y - .07, y + .47, h, h + .14, paint("Cap", (.86, .62, .42), None, .10))


def bushes(y=7.6, seed=5):
    rnd = random.Random(seed); G = paint("Bush", (.15, .41, .12), lambda t, c: t.mix(t.step(t.noise(t.obj(), 5, 3), .56, .575), c, (.25, .52, .14)), .06)
    for x in (-9.6, -8.3, -5.1, -4.0, 1.2, 2.1, 8.6, 9.8, 11):
        r = rnd.uniform(.50, .85); ball("Bush", (r * 1.15, r * .8, r), G, None, (x + rnd.uniform(-.3, .3), y, r * .62), (0, 0, x), 32, 18, lambda p: p * (1 + .28 * mnoise.noise(p * 2.5 + Vector((x, 0, 0))) + .10 * abs(mnoise.noise(p * 8))))


def garden(tree_at=(3.6, 3.6, 0), loose=True):
    ground(.5); far_hills(); wall(); bushes(); tree(tree_at); rnd = random.Random(8)
    grass([(rnd.uniform(-9, 9), rnd.uniform(1.8, 7), rnd.randint(7, 14)) for _ in range(75)] + [(x, y, 12) for x, y in ((-3.4, -.6), (3.3, -.9), (-4.4, .8), (4.6, .2), (2.4, 2.4))])
    if loose:
        for i in range(17):
            x, y = rnd.uniform(-3.6, 3.6), rnd.uniform(-1.6, 1.5)
            if abs(x) > .95 or y < -.95: pebble((x, y, .045), rnd.uniform(.05, .09), i)
