"""Poses of the crow and the places of the 3D stories."""
from style import *
from style import sky, stage, paint, ink, mesh, ball, tube, flat
from motion import *
from motion import Actor, Cam, Fill, K, hop, soft, FPS
from garden import *
from garden import garden, glass, pebble, pot, ground, far_hills, grass, spots, inner_radius, wall, OUT

# ---------- poses ----------
def up(**k): return {**dict(look=-38, head=-2, eyes=(-4, 0)), **k}                  # on the pot, looking at the children
PEEK = dict(lean=34, head=14, look=-6, tilt=-10, stretch=.5, lids=.30, brow=1, eyes=(4, -14))
REACH = dict(lean=62, head=15, tilt=-8, stretch=.55, lids=.45, brow=1, eyes=(0, -10))
DRINK = dict(lean=62, head=15, tilt=-8, stretch=.50, lids=.98, brow=-.2)
BEAK = dict(lean=20, head=10, tilt=-6, eyes=(6, -12), brow=-.2)                      # holds a pebble over the pot
FLY = dict(spread=1, lift=14, lean=34, head=-22, lids=.5, brow=1, mouth=.45, tuck=.8)
GLAD = dict(spread=1, lift=18, lean=-6, head=-8, mouth=.8, brow=-.4, tuck=.55)
POT = (.35, 0, 0)
STEP = .08                                                                            # how much one counted pebble lifts the water


# ---------- stages ----------
def at_rim(level, lying=0, near=False, wide=False):
    """The cut pot with the crow on its edge."""
    sky(); garden(loose=False); pot(POT, True, None)
    f = Fill(POT, lambda z: inner_radius(z) - .002, .065, .08, .86, level, spots(16, inner_radius, .07, POT, .082), .082, lying)
    a = Actor((-.06, .36, 1.0), 58, .92) if near else Actor((-.12, .16, 1.0), 50, .92)
    return a, f, Cam(42)

def on_ground(x=-.75, turn=18, pot_at=(.85, .1, 0), stones=True, tree_at=(3.6, 3.6, 0)):
    """The garden with the whole pot and the crow beside it."""
    sky(); garden(tree_at, False)
    if pot_at: pot(pot_at)
    if stones:
        for i, (px, y, r) in enumerate(((-1.75, -.45, .10), (-2.0, -.2, .085), (1.75, -.55, .10), (1.95, -.3, .08), (-1.5, -.75, .075), (.25, -.85, .07), (2.3, -.7, .09))): pebble((px, y, r * .6), r, i)
    return Actor((x, -.1, 0), turn), Cam(42)

def high(sun=(.34, .36), dry=True):
    """Open sky over the land."""
    sky(sun); ground(0 if dry else .6); far_hills(); return Actor((0, 0, 3.3), 30), Cam(38)

def table():
    sky(); garden((4.4, 5.0, 0), False); m = paint("Table", (.66, .36, .16), lambda t, c: t.mix(t.step(t.noise(t.obj(), 1.6, 3, (.7, 7, 1)), .55, .565), c, tuple(.80 * v for v in c)))
    box("Table", (-3.4, -1.5, .86), (3.4, 1.1, 1.0), m, .016); return Cam(46)

def box(name, a, b, m, w=.014):
    return ink(mesh(name, [(x, y, z) for x in (a[0], b[0]) for y in (a[1], b[1]) for z in (a[2], b[2])], [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)], m, False), w)

def group(make, at=(0, 0, 0)):
    """Everything that make() builds, moved by one handle."""
    old = set(bpy.data.objects); make(); new = [o for o in bpy.data.objects if o not in old]; e = empty("Group", at)
    for o in new:
        if not o.parent: o.parent = e
    return e


def dry_pond():
    sky((.34, .30)); ground(0, True); far_hills(); rnd = random.Random(2)
    grass([(rnd.choice((-1, 1)) * rnd.uniform(4.2, 8) + 1.3, rnd.uniform(-1, 6), 9) for _ in range(34)], (.58, .43, .13), .42, 3, "DryGrass"); return Actor((-1.15, -.9, 0), 34), Cam(38)


def dry_drain():
    sky(); ground(0); far_hills(); wall(6.5); rnd = random.Random(4); c = Cam(40)
    brick = paint("Curb", (.62, .36, .23), lambda t, k: t.mix(t.step(t.noise(t.obj(), 2, 3, (1, 3, 3)), .56, .575), k, tuple(.8 * v for v in k)))
    for y in (-.15, 1.25):
        for i in range(15): box("Curb", (-7 + i * .95, y, -.02), (-6.10 + i * .95, y + .30, .20), brick, .012)
    mesh("Bed", [(-9, .15, .012), (9, .15, .012), (9, 1.25, .012), (-9, 1.25, .012)], [(0, 1, 2, 3)], paint("Bed", (.43, .27, .17), lambda t, k: t.mix(t.step(t.n("TexVoronoi", {"Vector": t.obj(), "Scale": 2.6}, feature="DISTANCE_TO_EDGE").outputs["Distance"], .03, .05), (.13, .07, .045), k)), False)
    box("Head", (1.9, .05, -.02), (2.6, 1.65, 1.05), brick); ink(tube("Pipe", [(2.2, .68, .58), (1.45, .68, .58)], .27, paint("Pipe", (.50, .30, .20)), None, 28), .014); tube("Hole", [(1.47, .68, .58), (1.44, .68, .58)], .20, flat("Hole", (.045, .020, .018)), None, 28)
    grass([(rnd.uniform(-7, 7), rnd.uniform(2.2, 5), 8) for _ in range(26)], (.58, .43, .13), .36, 3, "DryGrass"); a = Actor((-.55, -.02, .20), 52, .92)
    return a, c


def tipping_pot(begin):
    """The pot falls over at `begin` and its water runs into the soil. Returns the crow, the camera and move(t)."""
    sky(); garden((3.6, 3.6, 0), False); px = .15; g = group(lambda: pot((-.34, 0, 0)), (px + .34, 0, 0)); a, c = Actor((-1.25, .1, 0), 48), Cam(42); ring = lambda n, k, col, z: mesh(n, [(0, 0, 0)] + [(r * math.cos(q), .62 * r * math.sin(q), 0) for q in (i * math.pi / 30 for i in range(60)) for r in [k * (1 + .22 * mnoise.noise(Vector((math.cos(q) * 1.4, math.sin(q) * 1.4, k))))]], [(0, i + 1, (i + 1) % 60 + 1) for i in range(60)], flat(n, col), False, None, (px + 1.75, -.15, z), fix=False)
    wet, pool, shine = ring("Wet", 1.25, (.40, .25, .14), .010), ring("Pool", 1.0, (.16, .62, .80), .016), ring("PoolShine", .62, (.42, .84, .93), .020); s = tube("Stream", [(0, 0, 0), (.10, 0, -.10), (.16, 0, -.30), (.18, 0, -.52)], [.11, .10, .09, .12], flat("Stream", (.30, .74, .88)))
    def move(t):
        t += 73.9 - begin
        q = K(t, (73.9, 0), (74.25, 14), (74.5, 8), (75.1, 100), (75.35, 94), (75.6, 97)); r = math.radians(q); low = max(0, max((x - .34) * math.sin(r) - z * math.cos(r) for x, z in OUT)); g.rotation_euler = (0, r, 0); g.location = (px + .34, 0, low)
        m = g.location + Vector((math.cos(r) * -.34 + math.sin(r) * 1.0, 0, math.sin(r) * .34 + math.cos(r) * 1.0)); on = soft((t - 74.95) / .15) * soft((76.5 - t) / .5); s.location = (m.x - .03, -.02, m.z - .22); s.scale = (1, max(.001, on), 1); s.hide_render = on < .02
        k = soft((t - 75.0) / 1.0); dry = 1 - .85 * soft((t - 76.2) / 1.5); wet.scale = (max(.001, k),) * 2 + (1,); pool.scale = (max(.001, k * dry),) * 2 + (1,); shine.scale = pool.scale
    return a, c, move


GLASS = (.72, 0, 1.0); GR = lambda z: .36 * (.84 + .16 * z / 1.05) - .018
def glass_set(level, lying=0, crow=(-.62, .1, 1.0), turn=30):
    c = table(); m = glass(GLASS, None, .5); f = Fill(GLASS, GR, .05, .05, .95, level, spots(12, lambda z: GR(z) + .008, .05, GLASS, .078), .078, lying)
    for i, (x, y) in enumerate(((1.45, -.35), (1.68, -.15), (1.60, -.55), (1.35, -.70), (1.85, -.45))): pebble((x, y, 1.05), .078, i)
    return Actor(crow, turn, .95), f, c, m
