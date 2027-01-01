"""Gilahri the squirrel and Khargosh the rabbit. They take the same pose() as the crow: spread and lift move the arms, tuck folds the legs for a jump."""
from style import *
from style import NT, ball, flat, ink, leaf, material, mesh, paint, tube
import math
R = math.radians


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


class Critter:
    fur, belly, lid, browc, brown, blush, inner = (.72, .22, .045), (.92, .76, .54), (.60, .175, .036), (.17, .050, .018), (.20, .075, .028), (.86, .30, .085), (.80, .42, .34)
    name, ear, cream, shade = "Critter", 0, True, (.70, .60, .70)

    def __init__(s, at=(0, 0, 0), turn=0, scale=1.0):
        N, fluff = s.name, lambda k, a: (lambda p: p * (1 + a * max(0, mnoise.noise(p * k))))
        def face(t, color):
            q = t.xyz(t.obj()); ax = t.n("CombineXYZ", {0: t.m("ABSOLUTE", q[0]), 1: q[1], 2: t.m("ADD", q[2], t.m("MULTIPLY", t.m("SUBTRACT", t.noise(t.obj(), 16), .5), .05))}).outputs[0]; q = t.xyz(ax); c = color
            if s.cream:
                for p, r, w in (((0, -.30, -.17), .17, 1.25), ((.17, -.20, -.23), .15, 1.1), ((.148, -.27, .030), .165, .92)): c = t.mix(near(t, q, p, r, w), c, s.belly)
            return t.mix(near(t, q, (.255, -.215, -.085), .075, 1.0), c, s.blush)
        def front(t, color):
            if not s.cream: return color + (1,)
            q = t.xyz(t.obj()); wave = t.m("MULTIPLY", t.noise(t.obj(), 14), .05); return t.mix(t.step(t.m("SUBTRACT", t.m("ADD", t.m("MULTIPLY", q[1], -1), wave), t.m("MULTIPLY", t.m("ABSOLUTE", q[0]), .80)), .100, .108), color, s.belly)
        H, B, F = paint(N + "Head", s.fur, face, shade=s.shade), paint(N + "Body", s.fur, front, shade=s.shade), paint(N + "Fur", s.fur, shade=s.shade); C = paint(N + "Cream", s.belly if s.cream else s.fur, shade=s.shade)
        s.root = empty(N, at); s.root.rotation_euler = (0, 0, R(turn)); s.root.scale = (scale,) * 3; s.body = empty(N + "Body", (0, 0, .14)); s.body.parent = s.root
        ink(ball("Torso", (.265, .24, .345), B, s.body, (0, .01, .29), shape=lambda p: Vector((p.x * (1.10 - .22 * p.z), p.y * (1.08 - .18 * p.z), p.z)) * (1 + .03 * max(0, mnoise.noise(p * 5)))), .014)
        s.neck = empty(N + "Neck", (0, -.01, .52)); s.neck.parent = s.body; s.head = empty(N + "Head", (0, 0, .04)); s.head.parent = s.neck
        ink(ball("Head", (.375, .330, .315), H, s.head, (0, 0, .22), shape=lambda p: Vector((p.x * (1.03 - .10 * p.z), p.y, p.z)) * (1 + .03 * max(0, mnoise.noise(p * 4)))), .014)
        # face
        E, D = eye(N + "Eye", s.brown), flat(N + "Lid", s.lid); s.eyes, s.lids, s.brows = [], [], []; K = flat(N + "Line", (.020, .012, .028)); BR = flat(N + "Brow", s.browc)
        for sd in (-1, 1):
            g = empty("EyeSocket", (sd * .152, -.262, .245)); g.parent = s.head; g.rotation_euler = (R(4), 0, R(sd * 22)); s.eyes.append(ink(ball("Eye", (.094, .090, .112), E, g), .010)); V, Q = [], []
            for j in range(13):
                for i in range(25): a, b = math.pi * i / 24, math.pi * j / 12; V.append((.108 * math.cos(b), -.114 * math.sin(b) * math.cos(a), .124 * math.sin(b) * math.sin(a)))
            for j in range(12):
                for i in range(24): Q.append((j * 25 + i, j * 25 + i + 1, (j + 1) * 25 + i + 1, (j + 1) * 25 + i))
            s.lids.append(mesh("Lid", V, Q, D, True, g)); s.brows.append((tube("Brow", [(-.060, .014, -.012), (-.034, -.006, .010), (0, -.016, .019), (.034, -.006, .010), (.060, .014, -.012)], [.005, .011, .013, .011, .005], BR, g), sd))
            ink(ball("Puff", (.082, .070, .062), C, s.head, (sd * .052, -.318, .118)), .007)
            for k in (-1, 0, 1): tube("Whisker", [(sd * .10, -.365, .118 + k * .012), (sd * .24, -.385, .125 + k * .045), (sd * .36, -.350, .115 + k * .085)], [.0035, .0028, .0015], K, s.head, 6)
        ball("Chin", (.085, .060, .050), C, s.head, (0, -.305, .070)); ink(ball("Nose", (.036, .026, .025), flat(N + "Nose", (.86, .30, .32)), s.head, (0, -.392, .160)), .006); tube("Lip", [(0, -.396, .138), (0, -.388, .104)], .005, K, s.head, 6)
        s.smile = empty("Smile", (0, 0, .104)); s.smile.parent = s.head
        for sd in (-1, 1): tube("SmileLine", [(0, -.392, -.002), (sd * .034, -.396, -.026), (sd * .076, -.392, -.020), (sd * .114, -.374, .014), (sd * .134, -.352, .048)], [.007, .0075, .0075, .006, .003], K, s.smile, 6)
        s.mouth = empty("Mouth", (0, -.352, .092)); s.mouth.parent = s.head; ink(ball("MouthIn", (.052, .036, .070), flat(N + "Mouth", (.30, .030, .040)), s.mouth, (0, 0, -.045)), .006); ball("Tongue", (.034, .030, .030), flat(N + "Tongue", (.86, .24, .26)), s.mouth, (0, -.014, -.080))
        mesh("Teeth", [(-.024, -.040, .004), (.024, -.040, .004), (.022, -.040, -.030), (-.022, -.040, -.030)], [(0, 1, 2, 3)], flat(N + "Teeth", (.98, .97, .93)), False, s.mouth)
        # ears
        I, s.ears = flat(N + "EarIn", s.inner), []
        for sd in (-1, 1): g = empty("Ear", (sd * .205, .02, .440)); g.parent = s.head; s.ears.append((g, sd)); s.make_ear(g, sd, F, I)
        # arms
        s.arms = []
        for sd in (-1, 1):
            g = empty("Arm", (sd * .215, -.05, .470)); g.parent = s.body; s.arms.append((g, sd)); ink(tube("ArmTube", [(0, 0, .02), (sd * .015, -.005, -.08), (sd * .010, -.030, -.17), (0, -.065, -.235)], [.060, .074, .060, .050], F, g, 14), .010)
            ink(ball("Paw", (.058, .062, .058), F, g, (0, -.080, -.255), seg=20, rings=14), .009)
            for k in (-1, 1): tube("Finger", [(k * .018, -.138, -.250), (k * .020, -.132, -.282)], .0045, K, g, 6)
        # legs
        s.legs = []
        for sd in (-1, 1):
            g = empty("Leg", (sd * .145, 0, .15)); g.parent = s.root; s.legs.append(g); ink(ball("Foot", s.foot, F, g, (sd * .015, -.085, -.085), seg=24, rings=16, shape=lambda p: p), .010)
            for k in (-1, 1): tube("Toe", [(sd * .015 + k * .030, -.085 - s.foot[1] * .93, -.070), (sd * .015 + k * .032, -.085 - s.foot[1] * .90, -.112)], .005, K, g, 6)
            ink(ball("Haunch", (.120, .165, .165), F, s.body, (sd * .175, .035, .125)), .012)
        s.make_tail(F, B)
        s.beak = empty("Hold", (0, -.300 + .215, .372 + .050)); s.beak.parent = s.body; s.throat = None; s.held = None; s.pose()

    def pose(s, spread=0.0, lift=0.0, lean=0.0, head=0.0, look=0.0, tilt=0.0, stretch=0.0, mouth=0.0, lids=0.0, brow=0.0, eyes=(0, 0), tuck=0.0, wave=0.0, wag=0.0, hold=0.0):
        s.body.rotation_euler = (R(lean * .8), 0, 0); s.neck.rotation_euler = (R(head * .45), 0, 0); s.head.rotation_euler = (R(head * .55), R(tilt), R(look)); s.head.location = (0, -.03 * stretch, .04 + .10 * stretch)
        s.mouth.scale = (.75 + .25 * mouth, 1, max(.02, mouth)); s.mouth.hide_render = mouth < .03
        for o in s.mouth.children: o.hide_render = mouth < .06
        s.smile.scale = (1, 1, 1 if brow < .6 else -.8)
        for e in s.eyes: e.rotation_euler = (R(-eyes[1]), 0, R(eyes[0]))
        for l in s.lids: l.rotation_euler = (R(-82 + 107 * lids), 0, 0)
        for b, sd in s.brows: b.location = (-sd * .010, -.020, .142 + (.012 if brow > 0 else .030) * abs(brow) - .018 * lids); b.rotation_euler = (0, R(sd * (22 if brow > 0 else -7) * brow), 0)
        for g, sd in s.ears: g.rotation_euler = (R(-6 + (26 if brow > 0 else 8) * min(1, abs(brow)) * (1 if brow > 0 else -1)), R(sd * (s.ear + (20 * min(1, brow) if brow > 0 else 0))), 0)
        for g, sd in s.arms:
            h = hold * (1 - wave) if sd > 0 else hold; up = max(spread * .78 * (1 - h), .76 * wave if sd > 0 else 0); out = 8 + 128 * up + (.45 * lift * spread if sd < 0 or not wave else 24 * wag * wave); fore = -38 * (1 - up) - 26 * h
            g.rotation_euler = (R(fore), R(-sd * out * (1 - .9 * h)), R(-sd * 20 * h))
        for g in s.legs: g.rotation_euler = (R(38 * tuck), 0, 0); g.location.z = .15 + .05 * tuck
        return s

    def hold(s, thing): thing.parent = s.beak; thing.location = (0, -.215, -.050); s.held = thing; return s
    def idle(s, t): pass


class Squirrel(Critter):
    name, ear, foot = "Squirrel", 15, (.078, .135, .062)
    def make_ear(s, g, sd, F, I):
        ink(ball("EarOut", (.112, .050, .165), F, g, (0, 0, .075), seg=24, rings=16, shape=lambda p: Vector((p.x * (1 - .55 * max(0, p.z) ** 1.5), p.y, p.z))), .011); ball("EarIn", (.066, .016, .108), I, g, (0, -.042, .062), seg=20, rings=14, shape=lambda p: Vector((p.x * (1 - .55 * max(0, p.z) ** 1.5), p.y, p.z)))
        for a, l in ((-16, .11), (4, .15), (22, .10)): ink(leaf("EarTuft", l, .045, F, g, (0, .004, .205), (0, R(-90 + a), 0), .012), .008)
    def make_tail(s, F, B):
        s.tail = empty("Tail", (0, .20, .06)); s.tail.parent = s.body; T = paint("SquirrelTail", s.fur, lambda t, c: t.mix(t.step(t.noise(t.obj(), 6, 3, (1, 1, .35)), .56, .575), c, (.50, .125, .022)), shade=s.shade)
        pts = [(0, -.02, 0), (-.03, .13, .03), (-.09, .27, .16), (-.15, .35, .36), (-.21, .36, .58), (-.27, .33, .78), (-.34, .33, .95), (-.43, .41, 1.05), (-.50, .52, 1.02), (-.52, .58, .93)]; out = []
        for i in range(len(pts) - 1):   # smooth curve through the points
            a, b, c, d = (Vector(pts[max(0, min(len(pts) - 1, i + k))]) for k in (-1, 0, 1, 2))
            for j in range(4): q = j / 4; out.append(.5 * (2 * b + (c - a) * q + (2 * a - 5 * b + 4 * c - d) * q ** 2 + (3 * b - a - 3 * c + d) * q ** 3))
        out.append(Vector(pts[-1])); n = len(out); r = [.045 + .185 * math.sin(math.pi * min(1, (i / (n - 1)) * .93 + .03)) ** .75 if i < n - 1 else .012 for i in range(n)]
        o = tube("TailFur", out, r, T, s.tail, 28)
        for i, v in enumerate(o.data.vertices): a = i % 28; c = out[min(n - 1, i // 28)]; d = v.co - c; v.co = c + d * (1 + .13 * abs(math.sin(a * .7 + i // 28 * .9)) + .12 * mnoise.noise(v.co * 7))
        ink(o, .014)
        for i in range(6, n - 2, 3):
            for sd in (-1, 1): d = (out[i + 1] - out[i - 1]).normalized(); ink(leaf("TailTuft", .15, .070, T, s.tail, out[i] + Vector((sd * r[i] * .80, 0, 0)), (0, -math.atan2(d.z, d.x + sd * .75), 0), .020), .010)
    def idle(s, t): s.tail.rotation_euler = (R(3 * math.sin(2.1 * t)), R(3.5 * math.sin(1.7 * t + 1)), R(4 * math.sin(1.3 * t)))


class Rabbit(Critter):
    name, ear, foot, cream, shade = "Rabbit", 8, (.092, .170, .070), False, (.64, .68, .90)
    fur, belly, lid, browc, brown, blush, inner = (.84, .84, .88), (.90, .90, .92), (.66, .66, .75), (.24, .19, .22), (.17, .065, .030), (.93, .42, .44), (.90, .40, .42)
    def make_ear(s, g, sd, F, I): ink(ball("EarOut", (.100, .050, .300), F, g, (0, 0, .215), seg=24, rings=20, shape=lambda p: Vector((p.x * (1 + .12 * p.z - .25 * max(0, p.z) ** 3), p.y, p.z))), .012); ball("EarIn", (.055, .016, .215), I, g, (0, -.043, .215), seg=20, rings=16)
    def make_tail(s, F, B): s.tail = empty("Tail", (0, .27, .14)); s.tail.parent = s.body; ink(ball("TailPuff", (.115, .105, .110), F, s.tail, shape=lambda p: p * (1 + .14 * abs(mnoise.noise(p * 5)))), .012)
    def idle(s, t):
        for (g, sd), k in zip(s.ears, (0, 1.4)): g.rotation_euler[0] += R(3 * math.sin(1.6 * t + k) + 9 * max(0, math.sin(.9 * t + 3 * k)) ** 24)
        s.tail.rotation_euler = (0, R(7 * math.sin(3 * t)), 0)
