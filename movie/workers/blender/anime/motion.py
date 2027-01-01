"""Movement for the 3D stories: poses with holds, flapping, blinking, talking, camera, rising water and falling pebbles.
Everything is a function of the time in the film, so any frame can be drawn alone and a stopped render can go on."""
import json, math, os, random
from style import *
from style import ball, flat, ink, mesh, tube
from crow import Crow
from garden import pebble

FPS = 24
REST = dict(spread=0., lift=0., lean=0., head=0., look=0., tilt=0., stretch=0., mouth=0., lids=0., brow=0., eyes=(0., 0.), tuck=0., wave=0., wag=0.)


def soft(x): x = min(1, max(0, x)); return x * x * (3 - 2 * x)
def lerp(a, b, k): return tuple(x + (y - x) * k for x, y in zip(a, b)) if isinstance(a, (tuple, list)) else a + (b - a) * k


def K(t, *keys):
    """Value at time t, moving softly from key to key: (time, value), ..."""
    if t <= keys[0][0]: return keys[0][1]
    for (a, x), (b, y) in zip(keys, keys[1:]):
        if t <= b: return lerp(x, y, soft((t - a) / (b - a)))
    return keys[-1][1]


def P(t, keys, d=.34):
    """Pose at time t. Each pose is reached at its time within d seconds, with a small overshoot, and then held."""
    now = {**REST, **keys[0][1]}
    for a, p in keys[1:]:
        q = {**REST, **p}; k = (t - a + d) / d
        if k <= 0: break
        if t < a + .30:
            e = 1 - (1 - min(1, k)) ** 3 if k < 1 else 1; e += .09 * math.sin(math.pi * min(1, max(0, (t - a + d * .35) / (.30 + d * .35)))) 
            now = {n: lerp(now[n], q[n], e) for n in now}; now["lids"] = min(1, max(0, now["lids"])); now["spread"] = min(1, max(0, now["spread"])); break
        now = q
    return now


class Actor:
    """A character on the stage (the crow, or another kind): call it with the time and its poses."""
    voice = []
    kind = None   # the leading character, when it is not the crow

    def __init__(s, at=(0, 0, 0), turn=0, scale=1.0, seed=0, kind=None): s.c, s.at, s.turn, s.seed, s.drops = (kind or s.kind or Crow)(at, turn, scale), at, turn, seed, []

    def __call__(s, t, keys, at=None, turn=None, flap=0.0, talk=(), shake=(), wave=(), calm=1.0):
        p = P(t, keys); w = 2 * math.pi * t
        p["lean"] += calm * .9 * math.sin(w * .42 + s.seed); p["head"] += calm * 1.2 * math.sin(w * .31 + 1); p["tilt"] += calm * 1.1 * math.sin(w * .23 + 2)
        b = (t + .9 * s.seed + .6) % 3.1
        if b < .17: p["lids"] = max(p["lids"], math.sin(math.pi * b / .17))
        for a, e in shake:
            if a < t < e: p["look"] += 24 * math.sin(2 * math.pi * 1.9 * (t - a)) * min(1, (e - t) / .3)
        for a, e in talk:
            if a <= t <= e: v = s.voice[min(len(s.voice) - 1, int(t * FPS))] if s.voice else 0; p["mouth"] = max(p["mouth"] * .2, v); p["head"] -= 5 * v
        for a, e in wave:
            if a < t < e: p["wave"] = soft((t - a) / .35) * soft((e - t) / .35); p["wag"] = math.sin(2 * math.pi * 1.7 * (t - a))
        z = 0
        if flap: q = math.sin(w * 3.0); p["lift"] += flap * 34 * q; z = -.055 * flap * math.sin(w * 3.0 - .7)
        if hasattr(s.c, "idle"): p["hold"] = 1 if s.c.held else 0; s.c.idle(t + 1.7 * s.seed)
        s.c.pose(**p)
        k = 1 + .010 * calm * math.sin(w * .42 + s.seed); s.c.body.scale = (2 - k, 2 - k, k)
        x = at or s.at; s.c.root.location = (x[0], x[1], x[2] + z); s.c.root.rotation_euler = (0, 0, math.radians(s.turn if turn is None else turn))
        return s

    def tip(s):
        """Where a pebble in the beak is."""
        bpy.context.view_layer.update(); return s.c.beak.matrix_world @ Vector((0, -.215, -.050))

    def drip(s, sides=((.335, -.10, .36),), r=.052):
        """Drops of sweat (or tears) that run down the head."""
        m = bpy.data.materials.get("Drip") or flat("Drip", (.42, .80, .95))
        for p in sides: s.drops.append((ink(ball("Drip", (r * .8, r * .8, r * 1.25), m, s.c.head, p, seg=14, rings=10), .007), p))

    def dripping(s, t, every=1.5, on=1, fall=.26):
        for i, (d, p) in enumerate(s.drops):
            q = (t / every + i * .47) % 1; k = on * min(1, q * 6) * min(1, (1 - q) * 5); d.scale = (max(.001, k),) * 3; d.location = (p[0], p[1], p[2] - fall * q * q)


def hop(t, a, b, high=.25): q = (t - a) / (b - a); return high * 4 * q * (1 - q) if 0 < q < 1 else 0


class Cam:
    def __init__(s, lens=42):
        c = bpy.data.cameras.new("Cam"); c.lens = lens; c.clip_end = 500; s.o = link(bpy.data.objects.new("Cam", c)); bpy.context.scene.camera = s.o
    def __call__(s, at, dist, pan=0, elev=3, lens=None, roll=0):
        a, e = math.radians(pan), math.radians(elev); d = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
        s.o.location = Vector(at) + d * dist; s.o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
        if lens: s.o.data.lens = lens


class Water:
    """Body of water cut in half. set(level, t, wave) moves the surface."""
    ROWS, COLS = 22, 30

    def __init__(s, at, radius_at, bottom, full):
        s.at, s.r, s.b = at, radius_at, bottom; n, c = s.ROWS, s.COLS; m, t = material("Water"); z = t.xyz(t.obj())[2]
        k = t.mix(t.step(z, bottom, full), (.045, .30, .52), (.16, .62, .80)); k = t.mix(t.step(t.noise(t.obj(), 5, 1, (1, 1, 3.4)), .64, .655), k, (.42, .84, .93))
        t.out(t.n("Emission", {"Color": k}).outputs[0]); quad = lambda w, h: [(j * (w + 1) + i, j * (w + 1) + i + 1, (j + 1) * (w + 1) + i + 1, (j + 1) * (w + 1) + i) for j in range(h) for i in range(w)]
        s.front = mesh("Water", [(0, 0, 0)] * ((n + 1) * (c + 1)), quad(c, n), m, False, None, at, fix=False)
        s.top = mesh("WaterTop", [(0, 0, 0)] * (2 * (c + 1)), quad(c, 1), flat("WaterTop", (.55, .90, .96)), False, None, at, fix=False)
        s.edge = mesh("WaterEdge", [(0, 0, 0)] * (2 * (c + 1)), quad(c, 1), flat("WaterEdge", (.93, 1, 1)), False, None, at, fix=False)
        s.parts = (s.front, s.top, s.edge)

    def set(s, level, t=0, wave=0.0, x0=0.0):
        n, c, r = s.ROWS, s.COLS, s.r(level); up = lambda x: (.0035 * math.sin(7 * x + 2.6 * t) + wave * math.cos(17 * abs(x - x0) - 15 * t)) * (1 - (x / max(r, .01)) ** 6)
        def put(o, V): o.data.vertices.foreach_set("co", [q for v in V for q in v]); o.data.update()
        V = []
        for j in range(n + 1):
            z = s.b + (level - s.b) * j / n; w = s.r(z)
            V += [(w * (2 * i / c - 1), 0, z + (j / n) ** 5 * up(r * (2 * i / c - 1))) for i in range(c + 1)]
        put(s.front, V); xs = [-r * math.cos(math.pi * i / c) for i in range(c + 1)]
        put(s.top, [(x, 0, level + up(x)) for x in xs] + [(x, math.sqrt(max(0, r * r - x * x)), level) for x in xs])
        xs = [r * (2 * i / c - 1) for i in range(c + 1)]; put(s.edge, [(x, -.008, level + up(x) + h) for h in (-.010, .010) for x in xs])


class Fill:
    """A pot or glass with water. Pebbles lie in it or fall at given times, and every pebble lifts the water."""
    def __init__(s, at, radius_at, bottom, zero, span, level, places, r=.082, lying=0, g=6.5):
        s.at, s.zero, s.span, s.level, s.g, s.r = at, zero, span, level, g, r; s.water = Water(at, radius_at, bottom, zero + span); s.places = places; s.n = lying; s.falls = []; s.pour = []
        for k in range(lying): pebble(places[k], r, k + 3)
        s.m = flat("Splash", (.72, .95, 1))

    def drop(s, hit, start, rise=.05, actor=None, pose=None, since=None):
        """A pebble meets the water at `hit`. start is a place, or the actor whose beak lets go (pose(t) puts it in place)."""
        k = s.n; s.n += 1; o = pebble((0, 0, -50), s.r, k + 3); z = s.surface(hit)
        if actor: pose(hit - .35); start = tuple(actor.tip())
        leave = hit - math.sqrt(max(.01, 2 * (start[2] - z) / s.g)); rnd = random.Random(k)
        bits = [(ball("Splash", (q, q, q * 1.2), s.m, None, (0, 0, -50), seg=10, rings=6), rnd.uniform(-.75, .75), rnd.uniform(.9, 1.9)) for q in (.022, .016, .026, .018, .014, .020, .016)]
        s.falls.append(dict(o=o, hit=hit, leave=leave, start=start, rest=s.places[k], rise=rise, actor=actor, since=since, bits=bits, z=z)); return leave

    def part(s, t): return s.level + sum(f["rise"] * soft((t - f["hit"] + .03) / .42) for f in s.falls) + sum(v * min(1, max(0, (t - a) / (b - a))) for a, b, v in s.pour)
    def surface(s, t): return s.at[2] + s.zero + s.span * s.part(t)

    def __call__(s, t):
        wave, x0 = 0, 0
        for f in s.falls:
            a = t - f["hit"]; o, p, q = f["o"], f["start"], f["rest"]; zs = f["z"]
            if t < f["leave"]: o.location = f["actor"].tip() if f["actor"] and t >= (f["since"] or 0) else (0, 0, -50)
            else:
                z = p[2] - .5 * s.g * (t - f["leave"]) ** 2 if a < 0 else zs - 1.25 * a - .35 * a * a; z = max(z, q[2]); top = s.at[2] + .80 * (s.zero + s.span)
                k = soft((top - z) / max(.05, top - q[2])) if q[2] < top else soft(a / .3); o.location = (p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * soft((p[2] - z) / .5), z)
                o.rotation_euler[1] = 5 * max(0, z - q[2])
            for b, vx, vz in f["bits"]: b.location = (p[0] + vx * a, s.at[1] - .05, zs + .01 + vz * a - 3.4 * a * a) if 0 <= a < .62 and vz * a - 3.4 * a * a > -.02 else (0, 0, -50)
            if a > 0 and .030 * math.exp(-3.2 * a) > wave: wave, x0 = .030 * math.exp(-3.2 * a), p[0] - s.at[0]
        s.water.set(s.zero + s.span * s.part(t), t, wave, x0)
