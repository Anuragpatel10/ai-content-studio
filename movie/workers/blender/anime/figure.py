"""Characters made for one film: figure(design, name) builds an animal or a person from the design in the script; birds are in bird.py.
All take the same pose(): spread and lift move the arms, tuck folds the legs for a jump."""
from style import *
from style import NT, ball, empty, flat, ink, leaf, material, mesh, paint, tube, turned
import math
R = math.radians
LINE = (.020, .012, .028)


def rgb(h):
    """Linear colour from #rrggbb."""
    return tuple((v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for v in (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)))
def mixed(a, b, k): return tuple(x + (y - x) * k for x, y in zip(a, b))
def light(c): return .21 * c[0] + .72 * c[1] + .07 * c[2]
def skin(name, color, pattern=None):
    """Paint whose shadow suits the colour: pale ones turn blue, others stay warm, and dark ones get a light edge."""
    k = min(1, light(color) * 1.3); return paint(name, color, pattern, shade=mixed((.62, .52, .62), (.64, .68, .90), k), rim=mixed(color, (.35, .45, .75), .22) if light(color) < .05 else None)


def eye(name, brown):
    """Big dark eye with a thin white edge and two lights, drawn on a ball that looks along -Y."""
    m, t = material(name); p = t.n("VectorMath", {0: t.obj()}, operation="NORMALIZE").outputs[0]
    at = lambda v: t.dot(p, Vector(v).normalized()); look = at((0, -1, 0))
    c = t.mix(t.step(look, .48, .50), (.96, .96, .94), (.030, .014, .012)); c = t.mix(t.step(look, .53, .55), c, t.mix(t.step(t.xyz(p)[2], -.34, .16), brown, tuple(.30 * v for v in brown)))
    c = t.mix(t.step(look, .80, .815), c, (.010, .007, .010))
    c = t.mix(t.step(at((-.36, -1, .46)), .950, .957), c, (1, 1, 1)); c = t.mix(t.step(at((.34, -1, -.36)), .984, .988), c, (.95, .90, .82))
    t.out(t.n("Emission", {"Color": c}).outputs[0]); return m


def near(t, q, at, r, wide=1.0):
    """1 inside an ellipsoid around `at`, in the space of the object."""
    d = [t.m("DIVIDE", t.m("SUBTRACT", q[i], at[i]), r * (wide if i == 0 else 1)) for i in range(3)]; s = t.m("ADD", t.m("ADD", t.m("MULTIPLY", d[0], d[0]), t.m("MULTIPLY", d[1], d[1])), t.m("MULTIPLY", d[2], d[2]))
    return t.m("SUBTRACT", 1, t.step(s, .96, 1.04))


def marked(t, c, marks, dark):
    """Stripes or spots over the colour c."""
    if marks == "stripes": return t.mix(t.step(t.m("SINE", t.m("ADD", t.m("MULTIPLY", t.xyz(t.obj())[2], 42), t.m("MULTIPLY", t.noise(t.obj(), 5), 9))), .45, .55), c, dark)
    if marks == "spots": return t.mix(t.step(t.noise(t.obj(), 7, 1), .60, .615), c, dark)
    return c


def lump(k, a): return lambda p: p * (1 + a * max(0, mnoise.noise(p * k)))
def ring(name, r, w, m, parent, z=0, flat_=1.0, seg=28): return tube(name, [(r * math.cos(2 * math.pi * i / seg), r * flat_ * math.sin(2 * math.pi * i / seg), z) for i in range(seg + 1)], w, m, parent, 10)


def adorn(s, d, N, extra_y=0.0):
    """Hair, hats and other things on the head and neck. The head is a ball around (0, 0, .22) of s.head."""
    has = lambda x: x in d["extras"]; col = d["colors"]; hair = rgb(col["hair"]); H = skin(N + "Hair", hair); K = flat(N + "Line2", LINE); cloth = rgb(col["clothes"]); h = d["hair"]; top = s.head
    if h != "none":
        def cap(p):   # no hair in the face: there the ball goes inside the head
            line = .40 - .25 * abs(p.x) + .06 * math.sin(p.x * 17)
            return p * (.80 if p.y < -.12 and p.z < line else 1) * (1 + (.16 if h == "curly" else .03) * abs(mnoise.noise(p * (5 if h == "curly" else 3))))
        ink(ball("Hair", (.405, .365, .345), H, top, (0, .018, .235), seg=64, rings=44, shape=cap), .012)
        if h == "long": ink(ball("HairBack", (.37, .17, .40), H, top, (0, .20, .04), shape=lump(4, .06)), .012)
        if h == "bun": ink(ball("Bun", (.15, .14, .14), H, top, (0, .16, .60), shape=lump(6, .08)), .011)
        if h == "ponytail": ink(tube("Pony", [(0, .30, .42), (0, .46, .40), (0, .52, .22), (0, .48, .02)], [.06, .11, .10, .02], H, top, 16), .011)
        if h == "braids":
            for sd in (-1, 1):
                for i in range(4): ink(ball("Braid", (.068 - .006 * i,) * 3, H, top, (sd * (.37 + .012 * i), .03, .10 - .095 * i), seg=18, rings=12), .008)
                ink(ball("Ribbon", (.055, .045, .04), flat(N + "Ribbon", cloth), top, (sd * .415, .03, -.27), seg=14, rings=10), .007)
    if has("mane"): ink(ball("Mane", (.54, .22, .50), H, top, (0, .14, .20), seg=72, rings=40, shape=lambda p: p * (1 + .13 * math.sin(9 * math.atan2(p.x, p.z)))), .014)
    if has("horns"):
        for sd in (-1, 1): ink(tube("Horn", [(sd * .17, 0, .46), (sd * .27, 0, .58), (sd * .25, -.02, .72)], [.055, .042, .008], paint(N + "Horn", (.78, .68, .50)), top, 14), .010)
    if has("antlers"):
        A = paint(N + "Antler", (.42, .25, .12))
        for sd in (-1, 1):
            ink(tube("Antler", [(sd * .13, .02, .48), (sd * .22, .02, .66), (sd * .34, .02, .78), (sd * .33, .02, .92)], [.032, .028, .022, .008], A, top, 10), .008); ink(tube("Tine", [(sd * .22, .02, .66), (sd * .14, .02, .80)], [.022, .007], A, top, 10), .007)
    if has("glasses"):
        G = flat(N + "Glasses", (.05, .04, .06))
        for sd in (-1, 1):
            g = empty("Glass", (sd * .152, -.385 + extra_y, .240)); g.parent = top; g.rotation_euler = (R(94), 0, R(sd * 14)); ring("Rim", .118, .010, G, g)
        tube("Bridge", [(-.036, -.402 + extra_y, .25), (0, -.412 + extra_y, .258), (.036, -.402 + extra_y, .25)], .009, G, top, 8)
    if has("hat"):
        C = skin(N + "Hat", cloth); ink(turned("Hat", [(.52, .425), (.50, .445), (.30, .46), (.275, .68), (.20, .73), (.0, .735)], C, top), .012); ring("Band", .296, .022, flat(N + "Band", rgb(col["second"])), top, .485)
    if has("cap"): C = skin(N + "Cap", cloth); ink(ball("Cap", (.395, .36, .24), C, top, (0, .01, .36), shape=lambda p: Vector((p.x, p.y, max(p.z, .05)))), .012); ink(ball("Peak", (.24, .20, .022), C, top, (0, -.40, .385)), .009)
    if has("turban"):
        C = skin(N + "Turban", cloth)
        for i, (r, z) in enumerate(((.325, .42), (.30, .485), (.23, .545))): ink(ring("Wrap", r, .058, C, top, z, .93), .010)
        ink(ball("TurbanTop", (.22, .20, .10), C, top, (0, 0, .565)), .010)
    if has("crown"):
        C = paint(N + "Crown", (.92, .58, .06)); ink(turned("Crown", [(.235, .47), (.255, .60), (.235, .60), (.215, .47)], C, top), .009)
        for i in range(7): a = 2 * math.pi * i / 7; ink(ball("Point", (.034, .034, .060), C, top, (.245 * math.cos(a), .245 * math.sin(a), .625), seg=12, rings=8), .007)
    if has("bow"):
        C = skin(N + "Bow", cloth)
        for sd in (-1, 1): ink(ball("Bow", (.085, .04, .06), C, top, (.20 + sd * .075, -.10, .53), (0, R(20 - sd * 20), 0), 20, 14), .008)
        ink(ball("Knot", (.032, .04, .032), C, top, (.20, -.12, .53), seg=12, rings=8), .006)
    if has("beard"): ink(ball("Beard", (.235, .125, .20), H, top, (0, -.185 + extra_y, -.075), shape=lambda p: Vector((p.x * (1 - .35 * max(0, -p.z)), p.y, p.z)) * (1 + .08 * abs(mnoise.noise(p * 5)))), .010)
    if has("moustache"):
        for sd in (-1, 1): ink(ball("Moustache", (.085, .030, .026), H, top, (sd * .068, -.325 + extra_y, .128), (0, R(sd * 14), 0), 18, 10), .006)
    if has("scarf"): C = skin(N + "Scarf", cloth); ink(ring("Scarf", .205, .062, C, s.body, .50, .95), .010); ink(tube("ScarfEnd", [(.10, -.21, .49), (.13, -.29, .36), (.12, -.29, .24)], [.045, .055, .050], C, s.body, 12), .009)


class Figure:
    def __init__(s, d, name, at=(0, 0, 0), turn=0, scale=1.0):
        N = name + " "; s.d = d; col = {k: rgb(v) for k, v in d["colors"].items()}; person = d["kind"] == "person"; main, second = col["main"], col["second"]; dark = mixed(main, (.02, .01, .01), .72) if light(main) > .03 else mixed(main, (1, 1, 1), .35)
        marks, snout, outfit = d["marks"], d["snout"], d["outfit"]; belly = marks == "belly" and not person; wide = dict(slim=.86, normal=1.0, round=1.20)[d["body"]]; has = lambda x: x in d["extras"]; s.ear = dict(pointed=15, long=8, floppy=0, round=14, large=0, human=0, none=0)[d["ears"]]
        blush = mixed(main, (.95, .25, .22), .30); gown = outfit in ("dress", "kurta", "robe", "sari")
        def face(t, color):
            c = marked(t, color, marks, dark); q = t.xyz(t.obj()); ax = t.n("CombineXYZ", {0: t.m("ABSOLUTE", q[0]), 1: q[1], 2: t.m("ADD", q[2], t.m("MULTIPLY", t.m("SUBTRACT", t.noise(t.obj(), 16), .5), .05))}).outputs[0]; q = t.xyz(ax)
            if not person and (belly or marks != "none"):
                for p, r, w in (((0, -.30, -.17), .17, 1.25), ((.17, -.20, -.23), .15, 1.1), ((.148, -.27, .030), .165, .92)): c = t.mix(near(t, q, p, r, w), c, second)
            return t.mix(near(t, q, (.255, -.215, -.085), .075, 1.0), c, blush)
        def front(t, color):
            c = marked(t, color, marks, dark); q = t.xyz(t.obj())
            if not person and marks != "none": wave = t.m("MULTIPLY", t.noise(t.obj(), 14), .05); c = t.mix(t.step(t.m("SUBTRACT", t.m("ADD", t.m("MULTIPLY", q[1], -1), wave), t.m("MULTIPLY", t.m("ABSOLUTE", q[0]), .80)), .100, .108), c, second)
            if outfit != "none":
                c = t.mix(t.step(q[2], .27, .28), col["clothes"], c)
                if outfit == "shirt": c = t.mix(t.step(q[2], -.135, -.125), col["clothes2"], c)
                if outfit == "sari": c = t.mix(t.m("SUBTRACT", 1, t.step(t.m("ABSOLUTE", t.m("SUBTRACT", t.m("ADD", q[2], t.m("MULTIPLY", q[0], .9)), .03)), .085, .095)), c, col["clothes2"])
            return c
        def sleeve(t, color): return t.mix(t.step(t.xyz(t.obj())[2], -.135, -.125), marked(t, color, marks, dark), col["clothes"]) if outfit != "none" else marked(t, color, marks, dark)
        H, B, F = skin(N + "Head", main, face), skin(N + "Body", main, front), skin(N + "Fur", main, lambda t, c: marked(t, c, marks, dark)); P = skin(N + "Plain", main); C = skin(N + "Cream", second if marks != "none" and not person else main); A = skin(N + "Arm", main, sleeve); K = flat(N + "Line", LINE)
        s.root = empty(N + "Root", at); s.root.rotation_euler = (0, 0, R(turn)); s.root.scale = (scale * d["size"],) * 3; s.body = empty(N + "Trunk", (0, 0, .14)); s.body.parent = s.root
        ink(ball("Torso", (.265 * wide, .24 * wide, .345), B, s.body, (0, .01, .29), shape=lambda p: Vector((p.x * (1.10 - .22 * p.z), p.y * (1.08 - .18 * p.z), p.z)) * (1 + .03 * max(0, mnoise.noise(p * 5)))), .014)
        if gown:
            low, out_ = dict(dress=(.05, .37), kurta=(.10, .33), robe=(-.06, .36), sari=(-.06, .35))[outfit]; G = skin(N + "Skirt", col["clothes"], lambda t, c: t.mix(t.step(t.xyz(t.obj())[2], low + .045, low + .050), col["clothes2"], c))
            o = ink(turned("Skirt", [(.255 * wide, .36), (.29 * wide, .24), (out_ * wide, low), ((out_ - .02) * wide, low), (.24 * wide, .24)], G, s.body), .012); o.scale = (1, .94, 1)
        s.neck = empty(N + "Neck", (0, -.01, .52)); s.neck.parent = s.body; s.head = empty(N + "HeadJoint", (0, 0, .04)); s.head.parent = s.neck
        ink(ball("Head", (.375, .330, .315), H, s.head, (0, 0, .22), shape=lambda p: Vector((p.x * (1.03 - .10 * p.z), p.y, p.z)) * (1 if person else 1 + .03 * max(0, mnoise.noise(p * 4)))), .014)
        # eyes, lids and brows
        E, D = eye(N + "Eye", col["eyes"]), flat(N + "Lid", mixed(main, (0, 0, 0), .18)); s.eyes, s.lids, s.brows = [], [], []; BR = flat(N + "Brow", mixed(col["hair"] if person else main, (.02, .01, .01), .3 if person else .75))
        for sd in (-1, 1):
            g = empty("EyeSocket", (sd * .152, -.262, .245)); g.parent = s.head; g.rotation_euler = (R(4), 0, R(sd * 22)); s.eyes.append(ink(ball("Eye", (.094, .090, .112), E, g), .010)); V, Q = [], []
            for j in range(13):
                for i in range(25): a, b = math.pi * i / 24, math.pi * j / 12; V.append((.108 * math.cos(b), -.114 * math.sin(b) * math.cos(a), .124 * math.sin(b) * math.sin(a)))
            for j in range(12):
                for i in range(24): Q.append((j * 25 + i, j * 25 + i + 1, (j + 1) * 25 + i + 1, (j + 1) * 25 + i))
            s.lids.append(mesh("Lid", V, Q, D, True, g)); s.brows.append((tube("Brow", [(-.060, .014, -.012), (-.034, -.006, .010), (0, -.016, .019), (.034, -.006, .010), (.060, .014, -.012)], [.005, .011, .013, .011, .005], BR, g), sd))
            if has("lashes"):
                for k in (0, 1): tube("Lash", [(sd * .075, -.045, .055 - .035 * k), (sd * .125, -.050, .085 - .045 * k)], [.009, .003], K, g, 6)
            if has("whiskers"):
                for k in (-1, 0, 1): tube("Whisker", [(sd * .10, -.365, .118 + k * .012), (sd * .24, -.385, .125 + k * .045), (sd * .36, -.350, .115 + k * .085)], [.0035, .0028, .0015], K, s.head, 6)
        # nose and mouth. dy moves the mouth to the surface of this snout
        dy = dict(short=0, long=-.052, trunk=.078, pig=.078, human=.078)[snout]; NO = flat(N + "Nose", col["nose"])
        if snout == "short":
            for sd in (-1, 1): ink(ball("Puff", (.082, .070, .062), C, s.head, (sd * .052, -.318, .118)), .007)
            ball("Chin", (.085, .060, .050), C, s.head, (0, -.305, .070)); ink(ball("Nose", (.036, .026, .025), NO, s.head, (0, -.392, .160)), .006); tube("Lip", [(0, -.396, .138), (0, -.388, .104)], .005, K, s.head, 6)
        elif snout == "long":
            ink(ball("Snout", (.140, .150, .092), C, s.head, (0, -.315, .112)), .009); ink(ball("Nose", (.050, .034, .034), NO, s.head, (0, -.452, .165)), .007); tube("Lip", [(0, -.468, .135), (0, -.455, .100)], .005, K, s.head, 6)
        elif snout == "pig":
            ink(ball("Snout", (.095, .060, .070), C, s.head, (0, -.335, .175)), .008)
            for sd in (-1, 1): ball("Nostril", (.014, .010, .022), K, s.head, (sd * .034, -.393, .175), seg=12, rings=8)
        elif snout == "trunk":
            ink(tube("Trunk", [(0, -.27, .17), (0, -.385, .13), (0, -.43, .02), (.01, -.44, -.10), (.05, -.47, -.19), (.11, -.51, -.20), (.15, -.53, -.15)], [.088, .082, .070, .060, .052, .046, .042], P, s.head, 20), .011)
            for z in (.06, -.01, -.08): tube("Fold", [(-.05, -.468 - .1 * (.06 - z), z), (0, -.50 - .07 * (.06 - z), z - .008), (.05, -.468 - .1 * (.06 - z), z)], .004, K, s.head, 6)
        else: ink(ball("Nose", (.036, .040, .032), P if person else NO, s.head, (0, -.335, .165)), .007)
        s.smile = empty("Smile", (0, dy, .104)); s.smile.parent = s.head
        for sd in (-1, 1): tube("SmileLine", [(0, -.392, -.002), (sd * .034, -.396, -.026), (sd * .076, -.392, -.020), (sd * .114, -.374, .014), (sd * .134, -.352, .048)], [.007, .0075, .0075, .006, .003], K, s.smile, 6)
        s.mouth = empty("Mouth", (0, -.352 + dy, .092)); s.mouth.parent = s.head; ink(ball("MouthIn", (.052, .036, .070), flat(N + "Mouth", (.30, .030, .040)), s.mouth, (0, 0, -.045)), .006); ball("Tongue", (.034, .030, .030), flat(N + "Tongue", (.86, .24, .26)), s.mouth, (0, -.014, -.080))
        mesh("Teeth", [(-.024, -.040, .004), (.024, -.040, .004), (.022, -.040, -.030), (-.022, -.040, -.030)], [(0, 1, 2, 3)], flat(N + "Teeth", (.98, .97, .93)), False, s.mouth)
        I, s.ears = flat(N + "EarIn", mixed(main, (.90, .40, .42), .6)), []
        if d["ears"] != "none":
            for sd in (-1, 1): g = empty("Ear", (sd * .205, .02, .440)); g.parent = s.head; s.ears.append((g, sd)); s.make_ear(d["ears"], g, sd, F, P, I, dark)
        # arms
        s.arms = []; hand = P if person else F
        for sd in (-1, 1):
            g = empty("Arm", (sd * .215 * (1 + .6 * (wide - 1)), -.05, .470)); g.parent = s.body; s.arms.append((g, sd)); ink(tube("ArmTube", [(0, 0, .02), (sd * .015, -.005, -.08), (sd * .010, -.030, -.17), (0, -.065, -.235)], [.060, .074, .060, .050], A, g, 14), .010)
            ink(ball("Paw", (.058, .062, .058), hand, g, (0, -.080, -.255), seg=20, rings=14), .009)
            for k in (-1, 1): tube("Finger", [(k * .018, -.138, -.250), (k * .020, -.132, -.282)], .0045, K, g, 6)
        # legs
        s.legs = []; foot = (.082, .140, .062); shoe = skin(N + "Shoe", mixed(col["clothes2"], (.02, .01, .01), .45)) if person else F
        for sd in (-1, 1):
            g = empty("Leg", (sd * .145, 0, .15)); g.parent = s.root; s.legs.append(g); ink(ball("Foot", foot, shoe, g, (sd * .015, -.085, -.085), seg=24, rings=16), .010)
            if not person:
                for k in (-1, 1): tube("Toe", [(sd * .015 + k * .030, -.085 - foot[1] * .93, -.070), (sd * .015 + k * .032, -.085 - foot[1] * .90, -.112)], .005, K, g, 6)
            if person: ink(tube("Shin", [(0, .01, .10), (0, 0, -.05)], [.088, .070], skin(N + "Trousers", col["clothes2"]) if outfit == "shirt" else P, g, 16), .010)
            elif not gown: ink(ball("Haunch", (.120, .165, .165), skin(N + "Shorts", col["clothes2"]) if outfit == "shirt" else F, s.body, (sd * .175 * wide, .035, .125)), .012)
        s.tail = None; s.make_tail(d["tail"], F, C, P, N)
        if has("shell"):
            ink(ball("Shell", (.34, .22, .38), skin(N + "Shell", col["clothes2"], lambda t, c: t.mix(t.step(t.n("TexVoronoi", {"Vector": t.obj(), "Scale": 5.5}, feature="DISTANCE_TO_EDGE").outputs["Distance"], .035, .05), tuple(.45 * v for v in c), c)), s.body, (0, .19, .31)), .014)
        adorn(s, d, N, .03 if person else 0)
        s.beak = empty("Hold", (0, -.085, .422)); s.beak.parent = s.body; s.throat = None; s.held = None; s.pose()

    def make_ear(s, kind, g, sd, F, P, I, dark):
        cut = lambda p: Vector((p.x * (1 - .55 * max(0, p.z) ** 1.5), p.y, p.z))
        if kind == "pointed": ink(ball("EarOut", (.112, .050, .165), F, g, (0, 0, .075), seg=24, rings=16, shape=cut), .011); ball("EarIn", (.066, .016, .108), I, g, (0, -.042, .062), seg=20, rings=14, shape=cut)
        elif kind == "round": ink(ball("EarOut", (.120, .050, .120), F, g, (sd * .03, 0, .045), seg=24, rings=16), .011); ball("EarIn", (.074, .016, .074), I, g, (sd * .03, -.042, .045), seg=20, rings=14)
        elif kind == "long": ink(ball("EarOut", (.100, .050, .300), F, g, (0, 0, .215), seg=24, rings=20, shape=lambda p: Vector((p.x * (1 + .12 * p.z - .25 * max(0, p.z) ** 3), p.y, p.z))), .012); ball("EarIn", (.055, .016, .215), I, g, (0, -.043, .215), seg=20, rings=16)
        elif kind == "floppy": ink(ball("EarOut", (.060, .105, .205), skin("Floppy", dark), g, (sd * .165, -.01, -.165), (0, R(-sd * 10), 0), 24, 18), .011)
        elif kind == "large": ink(ball("EarOut", (.235, .040, .265), P, g, (sd * .30, .05, -.17), (0, 0, R(sd * 14)), 32, 22), .012); ball("EarIn", (.170, .012, .195), I, g, (sd * .295, .008, -.17), (0, 0, R(sd * 14)), 28, 18)
        elif kind == "human": ink(ball("EarOut", (.045, .055, .075), P, g, (sd * .165, .0, -.235), seg=18, rings=14), .009)

    def make_tail(s, kind, F, C, P, N):
        if kind == "none": return
        s.tail = empty("Tail", (0, .20, .06) if kind != "puff" else (0, .27, .14)); s.tail.parent = s.body; end = skin(N + "TailEnd", rgb(s.d["colors"]["hair"]))
        if kind == "puff": ink(ball("TailPuff", (.115, .105, .110), F, s.tail, shape=lambda p: p * (1 + .14 * abs(mnoise.noise(p * 5)))), .012)
        elif kind == "curly": ink(tube("TailCurl", [(.05 * math.cos(a) , .03 + .012 * a, .10 + .05 * math.sin(a)) for a in (i * .5 for i in range(20))], .016, P, s.tail, 10), .007)
        elif kind == "bushy":
            pts = [(0, -.02, 0), (-.12, .14, .04), (-.29, .20, .16), (-.41, .22, .36), (-.47, .22, .56), (-.50, .24, .74), (-.47, .28, .88)]; r = [.05, .11, .16, .175, .155, .10, .012]
            o = ink(tube("TailFur", smooth(pts), smooth([(x, 0, 0) for x in r], True), F, s.tail, 24), .013); ink(ball("TailTip", (.085, .085, .10), C, s.tail, (-.485, .262, .81), shape=lump(5, .15)), .010)
        else:
            ink(tube("TailLong", smooth([(0, -.02, 0), (-.08, .16, .0), (-.20, .25, .10), (-.30, .26, .28), (-.33, .24, .46), (-.42, .24, .56)]), .034, F, s.tail, 14), .010)
            if kind == "tuft": ink(ball("Tuft", (.070, .065, .085), end, s.tail, (-.44, .24, .58), (0, R(-45), 0), shape=lump(5, .2)), .010)

    def pose(s, spread=0.0, lift=0.0, lean=0.0, head=0.0, look=0.0, tilt=0.0, stretch=0.0, mouth=0.0, lids=0.0, brow=0.0, eyes=(0, 0), tuck=0.0, wave=0.0, wag=0.0, hold=0.0):
        s.body.rotation_euler = (R(lean * .8), 0, 0); s.neck.rotation_euler = (R(head * .45), 0, 0); s.head.rotation_euler = (R(head * .55), R(tilt), R(look)); s.head.location = (0, -.03 * stretch, .04 + .10 * stretch)
        s.mouth.scale = (.75 + .25 * mouth, 1, max(.02, mouth)); s.mouth.hide_render = mouth < .03
        for o in s.mouth.children: o.hide_render = mouth < .06
        s.smile.scale = (1, 1, 1 if brow < .6 else -.8)
        for e in s.eyes: e.rotation_euler = (R(-eyes[1]), 0, R(eyes[0]))
        for l in s.lids: l.rotation_euler = (R(-82 + 107 * lids), 0, 0)
        for b, sd in s.brows: b.location = (-sd * .010, -.020, .142 + (.012 if brow > 0 else .030) * abs(brow) - .018 * lids); b.rotation_euler = (0, R(sd * (22 if brow > 0 else -7) * brow), 0)
        move = 0 if s.d["ears"] in ("human", "large", "floppy") else 1
        for g, sd in s.ears: g.rotation_euler = (R(move * (-6 + (26 if brow > 0 else 8) * min(1, abs(brow)) * (1 if brow > 0 else -1))), R(sd * (s.ear + (20 * move * min(1, brow) if brow > 0 else 0))), 0)
        for g, sd in s.arms:
            h = hold * (1 - wave) if sd > 0 else hold; up = max(spread * .78 * (1 - h), .76 * wave if sd > 0 else 0); out = 8 + 128 * up + (.45 * lift * spread if sd < 0 or not wave else 24 * wag * wave); fore = -38 * (1 - up) - 26 * h
            g.rotation_euler = (R(fore), R(-sd * out * (1 - .9 * h)), R(-sd * 20 * h))
        for g in s.legs: g.rotation_euler = (R(38 * tuck), 0, 0); g.location.z = .15 + .05 * tuck
        return s

    def hold(s, thing): thing.parent = s.beak; thing.location = (0, -.215, -.050); s.held = thing; return s
    def idle(s, t):
        if s.d["ears"] in ("long", "pointed"):
            for (g, sd), k in zip(s.ears, (0, 1.4)): g.rotation_euler[0] += R(3 * math.sin(1.6 * t + k) + 9 * max(0, math.sin(.9 * t + 3 * k)) ** 24)
        if s.tail: s.tail.rotation_euler = (R(3 * math.sin(2.1 * t)), R(5 * math.sin(2.4 * t + 1)), R(6 * math.sin(1.7 * t)))


def smooth(pts, one=False):
    """Smooth curve through the points; with `one`, the first number of each."""
    out = []
    for i in range(len(pts) - 1):
        a, b, c, d = (Vector(pts[max(0, min(len(pts) - 1, i + k))]) for k in (-1, 0, 1, 2))
        for j in range(4): q = j / 4; out.append(.5 * (2 * b + (c - a) * q + (2 * a - 5 * b + 4 * c - d) * q ** 2 + (3 * b - a - 3 * c + d) * q ** 3))
    out.append(Vector(pts[-1])); return [max(.004, v.x) for v in out] if one else out


def figure(design, name):
    """What an Actor needs: make(at, turn, scale) for the character with this design."""
    from bird import Bird
    kind = Bird if design["kind"] == "bird" else Figure
    return lambda at, turn, scale: kind(design, name, at, turn, scale)
