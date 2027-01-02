"""Birds made for one film, from the design in the script. A bird stands on its feet at (x, y, z) and looks along -Y; `turn` 90 makes it look to +X."""
from style import *
from style import NT, ball, flat, ink, leaf, material, mesh, paint, tube
from figure import adorn, light, mixed, rgb
import math
R = math.radians


def eye_material(name, iris):
    """Big brown eye, drawn on a ball that looks along -Y."""
    m, t = material(name); p = t.n("VectorMath", {0: t.obj()}, operation="NORMALIZE").outputs[0]
    at = lambda v: t.dot(p, Vector(v).normalized()); look = at((0, -1, 0))
    c = t.mix(t.step(look, .630, .645), (.96, .96, .94), (.030, .014, .012))
    c = t.mix(t.step(look, .672, .688), c, t.mix(t.step(t.xyz(p)[2], -.28, .20), iris, tuple(.32 * v for v in iris)))
    c = t.mix(t.step(look, .835, .850), c, (.010, .007, .010))
    c = t.mix(t.step(at((-.34, -1, .42)), .958, .964), c, (1, 1, 1)); c = t.mix(t.step(at((.30, -1, -.34)), .986, .990), c, (.95, .90, .82))
    t.out(t.n("Emission", {"Color": c}).outputs[0]); return m


class Bird:
    def __init__(s, d, name, at=(0, 0, 0), turn=0, scale=1.0):
        N = name + " "; s.d = d; col = {k: rgb(v) for k, v in d["colors"].items()}; main, second = col["main"], col["second"]; dim = light(main) < .05; rim = mixed(main, (.10, .30, .65), .7) if dim else None
        def sheen(t, color):
            z = t.xyz(t.obj()); wave = t.m("MULTIPLY", t.noise(t.obj(), 9), .10)
            return t.mix(t.step(t.m("ADD", z[2], wave), .262, .272), color, mixed(main, (.10, .25, .60), .45) if dim else mixed(main, (1, 1, 1), .18))
        def chest(t, color):
            q = t.xyz(t.obj()); wave = t.m("MULTIPLY", t.noise(t.obj(), 14), .10)
            return t.mix(t.step(t.m("SUBTRACT", t.m("ADD", t.m("MULTIPLY", q[1], -1), wave), t.m("MULTIPLY", t.m("ABSOLUTE", q[0]), .55)), .165, .175), color, second)
        sh = (.40, .45, .74) if dim else mixed((.62, .52, .62), (.64, .68, .90), min(1, light(main) * 1.3)); wing = mixed(main, (.06, .12, .35), .35) if dim else mixed(main, (.02, .01, .02), .22)
        H = paint(N + "Head", main, sheen, rim=rim, shade=sh); B = paint(N + "Body", main, chest, rim=rim, shade=sh)
        W = paint(N + "Wing", wing, rim=rim, shade=sh); W2 = paint(N + "WingTop", mixed(wing, (.10, .25, .60) if dim else (1, 1, 1), .25), shade=sh); K = paint(N + "Beak", col["nose"]); L = paint(N + "Leg", mixed(col["nose"], (.02, .02, .03), .35))
        s.root = empty(N + "Root", at); s.root.rotation_euler = (0, 0, R(turn)); s.root.scale = (scale * d["size"],) * 3
        s.body = empty(N + "Body", (0, 0, .16)); s.body.parent = s.root
        fluff = lambda k, a: (lambda p: p * (1 + a * max(0, mnoise.noise(p * k))))
        ink(ball("Body", (.335, .32, .335), B, s.body, (0, .01, .25), shape=fluff(5, .05)), .014)
        s.neck = empty(N + "Neck", (0, -.01, .42)); s.neck.parent = s.body
        s.throat = ball("Throat", (.17, .17, .20), H, s.neck, (0, 0, -.02))   # shows only when he stretches
        s.head = empty(N + "Head", (0, 0, .06)); s.head.parent = s.neck
        ink(ball("Head", (.375, .345, .335), H, s.head, (0, 0, .20), shape=fluff(4, .035)), .014)
        for i, (x, l, a) in enumerate(((.035, .13, 38), (.0, .19, 78), (-.035, .14, 124))):
            ink(leaf("Tuft", l, .052, H, s.head, (x, .01, .505), (0, R(-a), 0)), .009)
        # eyes, lids and brows
        E, D = eye_material(N + "Eye", col["eyes"]), flat(N + "Lid", mixed(main, (.10, .15, .35), .3) if dim else mixed(main, (0, 0, 0), .18)); s.eyes, s.lids, s.brows = [], [], []
        for sd in (-1, 1):
            g = empty("EyeSocket", (sd * .158, -.268, .225)); g.parent = s.head; g.rotation_euler = (R(4), 0, R(sd * 20))
            e = ink(ball("Eye", (.122, .116, .126), E, g), .010); s.eyes.append(e)
            V, F = [], []
            for j in range(13):
                for i in range(25):
                    a, b = math.pi * i / 24, math.pi * j / 12; V.append((.136 * math.cos(b), -.138 * math.sin(b) * math.cos(a), .138 * math.sin(b) * math.sin(a)))
            for j in range(12):
                for i in range(24): F.append((j * 25 + i, j * 25 + i + 1, (j + 1) * 25 + i + 1, (j + 1) * 25 + i))
            s.lids.append(mesh("Lid", V, F, D, True, g))
            b = tube("Brow", [(-.062, .008, .0), (-.024, -.020, .013), (.024, -.020, .013), (.062, .008, .0)], [.007, .015, .015, .007], flat(N + "Brow", (.018, .020, .045)), g); s.brows.append((b, sd))
        # beak
        def half(up):
            V, F, n, k = [], [], 10, 12
            for i in range(n + 1):
                q = i / n; w = .100 * (1 - q) ** .75 + .003; h = (.085 if up else .050) * (1 - q) ** .8 + .003; z = -.050 * q ** 2 if up else -.030 * q
                V += [(w * math.cos(math.pi * j / k), -.245 * q * (1 if up else .84), z + (h if up else -h) * math.sin(math.pi * j / k)) for j in range(k + 1)]
            m = k + 1
            for i in range(n):
                for j in range(m): F.append((i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j))
            return V, F + [tuple(range(m)), tuple(range(n * m, (n + 1) * m))]
        s.beak = empty(N + "Beak", (0, -.325, .130)); s.beak.parent = s.head
        ink(mesh("BeakTop", *half(True), K, True, s.beak), .009); s.jaw = ink(mesh("BeakLow", *half(False), K, True, s.beak), .009)
        s.mouth = ball("Mouth", (.070, .090, .048), flat(N + "Mouth", (.42, .060, .070)), s.beak, (0, -.045, -.018))
        s.held = None
        # wings: a fan of feathers that folds against the body
        s.wings = []
        for sd in (-1, 1):
            g = empty("Wing", (sd * .275, .03, .36)); g.parent = s.body; fs = []
            for i in range(8):
                fs.append(ink(leaf("Feather", .72 - .040 * i, .155, W, g, (0, .012 * i, 0), thick=.014), .009))
            tops = [ink(leaf("Cover", .40 - .035 * i, .15, W2, g, (0, -.030 + .008 * i, .015), thick=.022), .009) for i in range(4)]
            s.wings.append((g, sd, fs, tops))
        for i, a in enumerate((-16, 0, 16)): ink(leaf("Tail", .40, .15, W, s.body, (0, .25, .12), (R(90), R(14), R(90 + a)), thick=.016), .010)
        s.legs = []
        for sd in (-1, 1):
            g = empty("Leg", (sd * .12, 0, .16)); g.parent = s.root; s.legs.append(g)
            ink(tube("Shin", [(0, .01, .06), (0, .02, -.06), (0, 0, -.145)], .019, L, g), .007)
            for a in (-32, 0, 32, 180): ink(tube("Toe", [(0, 0, -.140), (.055 * math.sin(R(a)), -.055 * math.cos(R(a)), -.136), (.105 * math.sin(R(a)), -.105 * math.cos(R(a)), -.152)], [.016, .014, .006], L, g), .006)
        if "crest" in d["extras"]:
            C = paint(N + "Crest", col["hair"])
            for x, l, a in ((.10, .15, 50), (.0, .21, 85), (-.10, .16, 122)): ink(leaf("Crest", l, .11, C, s.head, (x * .5, -.06, .49), (0, R(-a), 0), .03), .009)
        adorn(s, d, N)
        s.pose()

    def pose(s, spread=0.0, lift=0.0, lean=0.0, head=0.0, look=0.0, tilt=0.0, stretch=0.0, mouth=0.0, lids=0.0, brow=0.0, eyes=(0, 0), tuck=0.0, wave=0.0, wag=0.0):
        """spread 0..1 opens the wings, lift raises them; lean and head bend forward (degrees); brow > 0 is sad, < 0 is bold; tuck lifts the feet in flight; wave lifts one wing and wag swings it."""
        s.body.rotation_euler = (R(lean), 0, 0); s.neck.rotation_euler = (R(head * .45), 0, 0); s.head.rotation_euler = (R(head * .55), R(tilt), R(look))
        s.head.location = (0, -.05 * stretch, .06 + .24 * stretch); s.throat.scale = (1, 1, 1 + 1.6 * stretch); s.throat.location.z = -.02 + .13 * stretch
        s.jaw.rotation_euler = (R(30 * mouth), 0, 0); s.mouth.scale = (1, 1, .25 + 1.0 * mouth); s.mouth.location.z = -.010 - .030 * mouth
        for e in s.eyes: e.rotation_euler = (R(-eyes[1]), 0, R(eyes[0]))
        for l in s.lids: l.rotation_euler = (R(-80 + 105 * lids), 0, 0)
        for b, sd in s.brows: b.location = (-sd * .022, -.030, .148 + .010 * abs(brow) - .020 * lids); b.rotation_euler = (0, R(sd * 24 * brow), 0)
        both, up = spread, lift
        for g, sd, fs, tops in s.wings:
            spread, lift = (max(both, wave), up + wave * (38 + 24 * wag)) if sd > 0 else (both, up)
            g.rotation_euler = (0, 0, R(sd * (1 - spread) * 74))
            for k, (group, a_open, a_shut) in enumerate(((fs, (24, -74), (-50, -72)), (tops, (14, -48), (-48, -72)))):
                for i, f in enumerate(group):
                    q = i / (len(group) - 1); a = (a_open[0] + (a_open[1] - a_open[0]) * q + lift) * spread + (a_shut[0] + (a_shut[1] - a_shut[0]) * q) * (1 - spread)
                    f.rotation_euler = (0, R(-a) if sd > 0 else R(180 + a), 0)
                    f.scale = (.80 + .20 * spread,) * 3
        for g in s.legs: g.rotation_euler = (R(-62 * tuck), 0, 0); g.location.z = .16 + .05 * tuck
        return s

    def hold(s, thing):
        """Put a thing in the beak."""
        thing.parent = s.beak; thing.location = (0, -.215, -.055); s.held = thing; return s
