"""
Writes looping, in-place clips for a character rig. Movements are described as directions in the character's own space, so they fit any
rest pose (A or T) and any proportions. Legs are solved from foot paths, so feet hold the ground at the speeds in the result.
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from common import WorkerError, bounds, load, main, meshes, save
from mathutils import Matrix, Quaternion, Vector

TAU = 2 * math.pi
FPS = 60  # dense keys, because the engine may play walking slower than it was made
SPEED = {'walk': 1.0, 'run': 2.2}  # body heights per second
sin, cos = math.sin, math.cos


def R(x=0.0, y=0.0, z=0.0):
    """Degrees. +x leans forward, +y tips towards the character's left, +z turns to its left."""
    return Quaternion((0, 0, 1), math.radians(z)) @ Quaternion((0, 1, 0), math.radians(y)) @ Quaternion((1, 0, 0), math.radians(x))


def ease(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def bump(a, b, x):
    """0 → 1 → 0 between a and b."""
    return sin(math.pi * (x - a) / (b - a)) ** 2 if a < x < b else 0.0


class Rig:
    def __init__(self, arm, height):
        self.arm, self.H = arm, height
        B = arm.data.bones
        self.rest = {b.name: b.matrix_local.to_quaternion() for b in B}
        self.head = {b.name: b.head_local.copy() for b in B}
        self.tip = {b.name: b.tail_local.copy() for b in B}
        self.parent = {b.name: b.parent.name if b.parent else None for b in B}
        self.order = [b.name for b in arm.data.bones]
        self.order.sort(key=lambda n: len(B[n].parent_recursive))
        self.legs = all(f'{k}_{s}' in B for k in ('upper_leg', 'lower_leg', 'foot') for s in 'LR') and 'hips' in B
        self.arms = all(f'{k}_{s}' in B for k in ('upper_arm', 'lower_arm') for s in 'LR')
        if self.legs:
            self.thigh = (self.head['lower_leg_L'] - self.head['upper_leg_L']).length
            self.shin = (self.head['foot_L'] - self.head['lower_leg_L']).length
            self.stand = self.head['foot_L'].z

    def dir(self, bone, child=None):
        a = self.head[bone]
        b = self.head[child] if child in self.head else self.tip[bone]
        return (b - a).normalized()


class Pose:
    """World turns of bones for one frame. `turn` is relative to the parent, `aim` points a limb in the space of another bone."""

    def __init__(self, rig):
        self.r = rig
        self.D = {}  # absolute turn from rest
        self.shift = Vector((0, 0, 0))

    def base(self, bone):
        b = bone
        while b:
            if b in self.D:
                return self.D[b]
            b = self.r.parent[b]
        return Quaternion()

    def turn(self, bone, q):
        if bone in self.r.rest:
            self.D[bone] = self.base(self.r.parent[bone]) @ q
        return self

    def aim(self, bone, child, d, space='chest', twist=0.0):
        if bone in self.r.rest:
            rest = self.r.dir(bone, child)
            d = Vector(d).normalized()
            self.D[bone] = self.base(space) @ Quaternion(d, math.radians(twist)) @ rest.rotation_difference(d)
        return self

    def spine(self, hips=(0, 0, 0), spine=(0, 0, 0), chest=(0, 0, 0), neck=(0, 0, 0), head=(0, 0, 0)):
        for b, a in zip(('hips', 'spine', 'chest', 'neck', 'head'), (hips, spine, chest, neck, head)):
            self.turn(b, R(*a))
        return self

    def ears(self, l=(0, 0, 0), r=(0, 0, 0)):
        self.turn('ear_L', R(*l))
        self.turn('ear_R', R(r[0], -r[1], -r[2]))
        return self

    def arm(self, s, upper, lower, twist=0.0):
        """Directions for the left arm: x out, y back, z up. Mirrored for the right."""
        k = 1 if s == 'L' else -1
        m = lambda d: (d[0] * k, d[1], d[2])
        self.aim(f'upper_arm_{s}', f'lower_arm_{s}', m(upper))
        self.aim(f'lower_arm_{s}', f'hand_{s}', m(lower), twist=twist * k)
        return self

    def rest_arms(self, sway=0.0):
        for s in 'LR':
            self.arm(s, (0.56 + sway, 0.04, -0.83), (0.30 + sway, -0.26, -0.92))
        return self

    def reach(self, s, at, bend=(0.7, 0.35, -0.6)):
        """Bring the wrist to `at`: a place in the resting model, carried along by the chest. The elbow points towards `bend`. Short arms stop on the way."""
        r = self.r
        if not r.arms:
            return self
        k = 1 if s == 'L' else -1
        up, low, hand = (r.head.get(f'{b}_{s}', r.tip[f'lower_arm_{s}']) for b in ('upper_arm', 'lower_arm', 'hand'))
        a, b = (low - up).length, (hand - low).length
        d = Vector((at[0] * k, at[1], at[2])) - up
        L = max(abs(a - b) * 1.02 + 1e-4, min(d.length, (a + b) * 0.98))
        d.normalize()
        out = Vector((bend[0] * k, bend[1], bend[2]))
        out = (out - d * out.dot(d)).normalized()
        c = max(-1, min(1, (a * a + L * L - b * b) / (2 * a * L)))
        elbow = d * a * c + out * a * math.sqrt(1 - c * c)
        self.aim(f'upper_arm_{s}', f'lower_arm_{s}', elbow)
        return self.aim(f'lower_arm_{s}', f'hand_{s}', d * L - elbow)

    def hip(self, s):
        r = self.r
        c = r.head['hips']
        return c + self.shift + self.base('hips') @ (r.head[f'upper_leg_{s}'] - c)

    def foot(self, s, at=(0, 0, 0), pitch=0.0, knee=0.0):
        """Put the ankle at its rest place plus `at` (metres, y back, z up). `knee` opens the knee outwards."""
        r = self.r
        if not r.legs:
            return self
        a = self.hip(s)
        t = r.head[f'foot_{s}'] + Vector(at)
        d = t - a
        L = min(d.length, (r.thigh + r.shin) * 0.999)
        L = max(L, abs(r.thigh - r.shin) * 1.02 + 1e-4)
        d.normalize()
        k = 1 if s == 'L' else -1
        front = Vector((0.12 * k + knee * k, -1, 0.0))
        front = (front - d * front.dot(d)).normalized()
        c = max(-1, min(1, (r.thigh ** 2 + L ** 2 - r.shin ** 2) / (2 * r.thigh * L)))
        kn = a + d * r.thigh * c + front * r.thigh * math.sqrt(max(0, 1 - c * c))
        ankle = a + d * L
        for bone, child, v in ((f'upper_leg_{s}', f'lower_leg_{s}', kn - a), (f'lower_leg_{s}', f'foot_{s}', ankle - kn)):
            self.D[bone] = r.dir(bone, child).rotation_difference(v.normalized())
        self.D[f'foot_{s}'] = R(pitch, 0, 6 * k * min(1, knee))
        return self

    def bases(self):
        """Bone-local rotations and the move of the hips."""
        out = {}
        for b in self.r.order:
            p = self.r.parent[b]
            up = self.base(p) if p else Quaternion()
            local = up.inverted() @ self.D.get(b, up)
            m = self.r.rest[b]
            out[b] = (m.inverted() @ local @ m).normalized()
        return out, self.r.rest['hips'].inverted() @ self.shift if 'hips' in self.r.rest else None


# --- Clips: (seconds, pose(rig, phase 0…1)) -----------------------------------------------------------------------
def idle(r, t):
    b = sin(TAU * t * 2)  # two breaths per loop
    s = sin(TAU * t)
    p = Pose(r)
    p.shift = Vector((0.006 * s, 0, -0.004 - 0.003 * b)) * r.H
    p.spine((0, 0.8 * s, 0), (-0.8 * b, -0.4 * s, 0), (-1.3 * b, 0, 1.0 * s), (0.4 * b, 0, 0), (0.8 * b + 1, 1.8 * sin(TAU * t + 0.9), 3.0 * s))
    twitch = bump(0.56, 0.63, t) + 0.6 * bump(0.64, 0.70, t)
    p.ears((2.0 * sin(TAU * t * 2 - 0.8) - 9 * twitch, 12 * twitch, 0), (2.0 * sin(TAU * t * 2 - 0.8) - 6 * bump(0.20, 0.26, t), 8 * bump(0.20, 0.26, t), 0))
    p.rest_arms(0.018 * b)
    p.turn('tail', R(0, 0, 7 * sin(TAU * t * 2)))
    return p.foot('L').foot('R')


def stride(r, ph, reach, stance, lift):
    """Ankle offset for a foot at phase `ph`: on the ground for the first `stance` of the cycle, then swinging forward."""
    ph %= 1
    if ph < stance:
        k = ph / stance
        y = -reach + 2 * reach * k
        roll = 14 * (1 - ease(0, 0.18, k)) * -1 + 34 * ease(0.62, 1, k)  # heel first, then up on the toes
        return (0, y, 0.42 * r.stand * ease(0.62, 1, k)), roll
    k = (ph - stance) / (1 - stance)
    y = reach - 2 * reach * (k * k * (3 - 2 * k))
    z = lift * sin(math.pi * k ** 0.85) + 0.42 * r.stand * (1 - ease(0, 0.4, k))
    return (0, y, z), 34 * (1 - ease(0, 0.45, k)) - 14 * ease(0.6, 1, k)


def gait(kind):
    fast = kind == 'run'

    def f(r, t):
        T = CLIPS[kind][0](r) if callable(CLIPS[kind][0]) else CLIPS[kind][0]
        stance = 0.36 if fast else 0.56
        reach = SPEED[kind] * r.H * T * stance / 2
        p = Pose(r)
        two = cos(TAU * 2 * t)  # twice per cycle: one per step
        side = sin(TAU * t)
        bob = (0.024 * -cos(TAU * 2 * (t - stance / 2)) if fast else 0.011 * -cos(TAU * 2 * (t - 0.05))) * r.H
        p.shift = Vector((0.010 * side * (0.5 if fast else 1) * r.H, 0, bob - (0.020 if fast else 0.016) * r.H))
        yaw = 9 * cos(TAU * t)
        lean = 13 if fast else 3.5
        p.spine((lean * 0.5, -3.0 * side, -yaw * 0.6), (lean * 0.3, 2.2 * side, yaw * 0.6), (lean * 0.2 + 1.2 * two, 1.5 * side, yaw * 0.9), (-lean * 0.35, 0, -yaw * 0.4), (-lean * 0.5 - 2.0 * sin(TAU * 2 * t - 0.6), -1.6 * side, -yaw * 0.5))
        back = -26 if fast else -3
        amp = 9 if fast else 6
        lag = amp * sin(TAU * 2 * t - 1.9)
        p.ears((back + lag, 3 + 2.5 * side, 0), (back + amp * sin(TAU * 2 * t - 2.3), 3 - 2.5 * side, 0))
        for s, o in (('L', 0.0), ('R', 0.5)):
            at, pitch = stride(r, t + o, reach, stance, (0.085 if fast else 0.050) * r.H)
            p.foot(s, at, pitch)
            w = cos(TAU * (t + o))  # +1 when this leg is forward, and so the arm is back
            if fast:
                a = 52 * w
                p.arm(s, (0.42, sin(math.radians(a)) * 0.9, -cos(math.radians(a))), (0.05, -0.75 + 0.45 * w, -0.25 - 0.45 * max(0, w)))
            else:
                a = 30 * w
                p.arm(s, (0.52, sin(math.radians(a)), -cos(math.radians(a))), (0.26, sin(math.radians(a * 0.9 - 20)), -cos(math.radians(a * 0.9 - 20))))
        p.turn('tail', R(8 * two, 0, 10 * side))
        return p
    return f


def jump(r, t):
    H = r.H
    crouch = bump(0.0, 0.34, t) + 0.8 * bump(0.66, 0.96, t)
    air = min(1, max(0, (t - 0.27) / 0.43))
    up = 4 * air * (1 - air)
    p = Pose(r)
    p.shift = Vector((0, 0.01 * crouch * H, -0.085 * crouch * H + 0.30 * up * H))
    p.spine((16 * crouch - 3 * up, 0, 0), (8 * crouch - 3 * up, 0, 0), (4 * crouch - 4 * up, 0, 0), (-8 * crouch, 0, 0), (-12 * crouch - 6 * up, 0, 0))
    v = (1 - 2 * air) * (1 if 0 < air < 1 else 0)  # ears trail the movement
    p.ears((26 * v * up ** 0.5 + 10 * crouch, 4 * up, 0), (24 * v * up ** 0.5 + 10 * crouch, 4 * up, 0))
    k = ease(0, 1, up)
    for s in 'LR':
        p.arm(s, (0.56 + 0.35 * k, 0.55 * crouch, -0.83 + 1.35 * k), (0.30 + 0.35 * k, -0.26 + 0.3 * crouch, -0.92 + 1.75 * k))
        z = 0.30 * up * H
        p.foot(s, (0, 0.045 * up * H, z + 0.050 * up * H * (1.25 if s == 'L' else 0.6)), 26 * up, 0.25 * up)
    p.turn('tail', R(-14 * v, 0, 0))
    return p


def talk(r, t):
    s, q = sin(TAU * t), sin(TAU * 2 * t)
    p = Pose(r)
    p.shift = Vector((0.006 * s, 0, -0.005 + 0.003 * q)) * r.H
    p.spine((0, 1.0 * s, 0), (0.8 * q, 0, 0), (1.0 * sin(TAU * 2 * t + 0.5), 0, 2.5 * s), (1.2 * sin(TAU * 4 * t), 0, 0), (2.6 * sin(TAU * 4 * t + 0.4) + 1.5 * q, 3.5 * sin(TAU * t + 0.6), 5 * s))
    p.ears((2.5 * sin(TAU * 4 * t - 0.8), 2, 0), (2.5 * sin(TAU * 4 * t - 1.1), 2, 0))
    g, h = 0.5 + 0.5 * sin(TAU * 2 * t - 0.4), 0.5 + 0.5 * sin(TAU * t + 2.2)
    p.arm('L', (0.60, -0.22 - 0.10 * g, -0.72), (0.34 + 0.35 * g, -0.78, 0.10 + 0.42 * g))
    p.arm('R', (0.58, -0.12 - 0.16 * h, -0.78), (0.28 + 0.25 * h, -0.62 - 0.1 * h, -0.42 + 0.62 * h))
    p.turn('tail', R(0, 0, 8 * q))
    return p.foot('L').foot('R')


def look(r, t):
    # left, hold, right, hold, back
    yaw = 44 * (ease(0.06, 0.20, t) - ease(0.42, 0.62, t)) - 44 * (ease(0.42, 0.62, t) - ease(0.84, 0.97, t))
    up = bump(0.18, 0.44, t) + bump(0.60, 0.86, t)
    b = sin(TAU * t * 2)
    p = Pose(r)
    p.shift = Vector((-0.010 * yaw / 44, 0, -0.004 + 0.002 * b)) * r.H
    p.spine((0, 0, yaw * 0.06), (-0.8 * b, 0, yaw * 0.10), (-0.8 * b, 0, yaw * 0.18), (0, 0, yaw * 0.22), (-6 * up, 5 * yaw / 44, yaw * 0.62))
    tw = bump(0.24, 0.30, t) + bump(0.66, 0.72, t)
    p.ears((-5 * up - 8 * tw, 2 + 9 * tw, 0), (-5 * up - 6 * bump(0.27, 0.33, t), 2 + 6 * bump(0.69, 0.75, t), 0))
    p.rest_arms(0.012 * b)
    p.turn('tail', R(0, 0, -yaw * 0.15))
    return p.foot('L').foot('R')


def seat(r, p, t, lean=-9.0, wiggle=7.0):
    """Hips on the ground, legs out in front."""
    if not r.legs:
        return p
    low = r.head['upper_leg_L'].z - 0.082 * r.H
    reach = (r.thigh + r.shin) * 0.93
    p.shift = Vector((0, 0.06 * r.H, -low + 0.001 * sin(TAU * t * 2) * r.H))
    p.turn('hips', R(lean, 0.8 * sin(TAU * t), 0))
    for k in 'LR':
        wig = wiggle * max(0, sin(TAU * t * 2 + (0 if k == 'L' else 2.4)))
        sg = 1 if k == 'L' else -1
        hip = p.hip(k)
        at = Vector((hip.x + 0.055 * sg * r.H, hip.y - reach, r.stand + 0.02 * r.H)) - r.head[f'foot_{k}']
        p.foot(k, at, -58 + wig, 0.15)
    return p


def sit(r, t):
    """Sitting on the ground, legs out in front."""
    b, s = sin(TAU * t * 2), sin(TAU * t)
    p = seat(r, Pose(r), t)
    if r.legs:
        p.spine((-9, 0.8 * s, 0), (6 - 0.8 * b, 0, 0), (4 - 1.0 * b, 0, 1.5 * s), (0, 0, 0), (1 + 0.8 * b, 2.5 * s, 5 * s))
    p.ears((3 * sin(TAU * 2 * t - 0.8), 3, 0), (3 * sin(TAU * 2 * t - 1.1) - 8 * bump(0.4, 0.46, t), 3 + 8 * bump(0.4, 0.46, t), 0))
    for k in 'LR':
        p.arm(k, (0.50, -0.30, -0.81), (0.10, -0.62, -0.62))
    p.turn('tail', R(-10, 0, 5 * b))
    return p


def dance(r, t):
    s, q = sin(TAU * t), sin(TAU * 2 * t)
    hop = abs(sin(TAU * 2 * t))
    p = Pose(r)
    p.shift = Vector((0.045 * s, 0, 0.020 * hop - 0.024)) * r.H
    p.spine((2, 7 * s, 7 * s), (0, -6 * s, 4 * s), (2 * hop, -6 * s, 6 * s), (0, 3 * s, 0), (-3 * hop, 9 * s, -8 * s))
    p.ears((9 * sin(TAU * 4 * t - 1.6) * 0.8, 5 + 8 * s, 0), (9 * sin(TAU * 4 * t - 1.9) * 0.8, 5 - 8 * s, 0))
    for k, o in (('L', 0.0), ('R', 0.5)):
        w = sin(TAU * (t + o))
        p.arm(k, (0.82, -0.18, 0.05 + 0.42 * w), (0.35 + 0.25 * sin(TAU * 2 * t + 1), -0.30, 0.90 + 0.1 * w))
        up = max(0, -w)  # the foot opposite the lean lifts
        p.foot(k, (0.012 * (1 if k == 'L' else -1) * r.H, -0.04 * up * r.H, 0.060 * up * r.H), 16 * up, 0.35 * up)
    p.turn('tail', R(0, 0, 18 * q))
    return p


# The movements below are held for a whole shot, so they have no beginning and no end: the engine blends into them.
def wave(side):
    """Greeting with one arm, twice to and fro in a second. The right one is the mirror image of the left."""
    k = 1 if side == 'L' else -1

    def f(r, t):
        s, w = sin(TAU * t), sin(TAU * 4 * t)
        p = Pose(r)
        p.shift = Vector((-0.010 * k, 0, -0.004)) * r.H
        p.spine((0, -1.5 * k, 0), (0, (-2.0 + 0.6 * w) * k, 0), (-2, -2.0 * k, 2 * s * k), (0, 1 * k, 0), (-2 + 1.2 * sin(TAU * 2 * t), (7 + 2 * s) * k, 3 * s * k))
        p.ears(*((3 * sin(TAU * 4 * t - 0.8), 4, 0), (3 * sin(TAU * 4 * t - 1.1), 2, 0))[::k])
        p.rest_arms(0.012 * s)
        p.arm(side, (0.88, -0.16, 0.40 + 0.04 * w), (0.42 + 0.42 * w, -0.16, 0.90))
        p.turn('tail', R(0, 0, 12 * sin(TAU * 2 * t) * k))
        return p.foot('L').foot('R')
    return f


def point(r, t):
    """Pointing straight ahead with the left arm."""
    b, j = sin(TAU * t * 2), bump(0.10, 0.24, t) + bump(0.24, 0.38, t)
    p = Pose(r)
    p.shift = Vector((0, -0.012 - 0.006 * j, -0.006)) * r.H
    p.spine((2, 0, -3), (2 - 0.8 * b, 0, -4), (2 - 0.8 * b + 1.5 * j, 0, -5), (0, 0, 5), (-2 + 0.8 * b, 0, 7))
    p.ears((-6 + 2 * b, 0, 0), (-6 + 2 * b, 0, 0))
    p.rest_arms(0.012 * b)
    p.arm('L', (0.42, -0.95, 0.02 + 0.03 * b), (0.10 - 0.06 * j, -1.0, 0.10 + 0.03 * b))
    p.turn('tail', R(-6, 0, 5 * b))
    return p.foot('L').foot('R')


def clap(r, t):
    beat = 0.5 + 0.5 * cos(TAU * 4 * t)  # 1 = hands together
    s = sin(TAU * t)
    p = Pose(r)
    p.shift = Vector((0.008 * s, 0, -0.010 - 0.008 * beat)) * r.H
    p.spine((1, 1.5 * s, 0), (1, -1 * s, 0), (2 * beat, 0, 2 * s), (0, 0, 0), (3 * beat - 2, 4 * s, 3 * s))
    p.ears((5 * sin(TAU * 4 * t - 0.8), 4, 0), (5 * sin(TAU * 4 * t - 1.1), 4, 0))
    if r.arms:
        sh, wrist = r.head['upper_arm_L'], r.head.get('hand_L', r.tip['lower_arm_L'])
        arm = (r.head['lower_arm_L'] - sh).length + (wrist - r.head['lower_arm_L']).length
        x = 0.05 * r.H + (1 - beat) * 0.55 * arm
        for k in 'LR':
            p.reach(k, (x, sh.y - math.sqrt(max((0.35 * arm) ** 2, (0.94 * arm) ** 2 - (sh.x - x) ** 2)), sh.z - 0.10 * arm))
    p.turn('tail', R(0, 0, 14 * sin(TAU * 2 * t)))
    return p.foot('L').foot('R')


def cheer(r, t):
    """Small hops on both feet, arms up."""
    H = r.H
    k = (t * 2) % 1  # two hops
    air = min(1, max(0, (k - 0.30) / 0.52))
    up = 4 * air * (1 - air)
    crouch = bump(-0.18, 0.30, k) + bump(0.82, 1.30, k)
    s = sin(TAU * t)
    p = Pose(r)
    p.shift = Vector((0, 0, (0.085 * up - 0.040 * crouch) * H))
    p.spine((6 * crouch - 2, 2.5 * s, 0), (3 * crouch - 2 * up, 0, 0), (-4 * up, 0, 3 * s), (0, 0, 0), (-5 - 3 * up + 3 * crouch, 4 * s, 0))
    v = (1 - 2 * air) * (1 if 0 < air < 1 else 0)
    p.ears((16 * v * up ** 0.5 + 4 * crouch, 5, 0), (14 * v * up ** 0.5 + 4 * crouch, 5, 0))
    for a, o in (('L', 0.0), ('R', 0.35)):
        w = sin(TAU * 2 * t + o)
        p.arm(a, (0.86, -0.10, 0.46 + 0.14 * up), (0.52 + 0.10 * w, -0.16, 0.88))
        p.foot(a, (0, 0.012 * up * H, 0.085 * up * H + 0.012 * up * H), 22 * up, 0.2 * up)
    p.turn('tail', R(-10 * v, 0, 10 * s))
    return p


def laugh(r, t):
    """Shaking with laughter, hands at the belly."""
    ha = sin(TAU * 9 * t) * (0.55 + 0.45 * cos(TAU * t))  # it swells and fades
    s = sin(TAU * t)
    p = Pose(r)
    p.shift = Vector((0.004 * s, 0.008, -0.012 + 0.006 * ha)) * r.H
    p.spine((-3, 0, 0), (-4 + 1.5 * ha, 1.5 * s, 0), (-4 + 2.0 * ha, 0, 0), (0, 0, 0), (-10 + 2.6 * ha - 4 * cos(TAU * t), 4 * s, 3 * s))
    p.ears((-6 + 4 * sin(TAU * 9 * t - 0.8), 5, 0), (-6 + 4 * sin(TAU * 9 * t - 1.1), 5, 0))
    for k in 'LR':
        p.arm(k, (0.80, -0.06 - 0.03 * ha, -0.60), (-0.62, -0.74, -0.24 + 0.06 * ha))
    p.turn('tail', R(0, 0, 8 * sin(TAU * 3 * t)))
    return p.foot('L').foot('R')


def sad(r, t):
    """Head and shoulders hanging, now and then a sob."""
    b = sin(TAU * t * 2)
    sob = bump(0.30, 0.38, t) + 0.8 * bump(0.40, 0.48, t)
    no = sin(TAU * t)
    p = Pose(r)
    p.shift = Vector((0, 0.004, -0.014 - 0.002 * b)) * r.H
    p.spine((3, 0, 0), (7 - 0.8 * b, 0, 0), (9 - 1.0 * b - 2.5 * sob, 0, 0), (6, 0, 0), (17 + 0.8 * b - 3 * sob, 2 * no, 5 * no))
    p.ears((16 + 2 * b, 22, 0), (16 + 2 * b, 22, 0))
    for k in 'LR':
        p.arm(k, (0.40, -0.12, -0.92), (0.10, -0.24 - 0.02 * sob, -0.97))
    p.turn('tail', R(14, 0, 2 * b))
    return p.foot('L').foot('R')


def surprised(r, t):
    """Leaning back, arms thrown open, trembling a little."""
    b, q = sin(TAU * t), sin(TAU * 8 * t)
    p = Pose(r)
    p.shift = Vector((0, 0.014, 0.006 + 0.002 * b)) * r.H
    p.spine((-4, 0, 0), (-5 + 0.5 * q, 0, 0), (-5 - 1.0 * b, 0, 0), (4, 0, 0), (2 + 0.6 * q, 2.5 * b, 0))
    p.ears((-10 + 1.5 * q, -3, 0), (-10 + 1.5 * q, -3, 0))
    for k, o in (('L', 0.0), ('R', 1.1)):
        w = sin(TAU * 8 * t + o)
        p.arm(k, (0.88, -0.30, 0.02 + 0.03 * b), (0.42 + 0.03 * w, -0.42, 0.80))
    p.turn('tail', R(-22, 0, 1.5 * q))
    lift = 0.006 * r.H
    return p.foot('L', (0, 0, lift), 7).foot('R', (0, 0, lift), 7)


def sleep(r, t):
    """Sitting asleep: one slow breath per loop, the head sunk to one side."""
    b = sin(TAU * t)
    p = seat(r, Pose(r), 0, 2.0, 0.0)
    if r.legs:
        p.spine((2, 0, 0), (8 - 1.6 * b, 1.5, 0), (8 - 2.0 * b, 2.0, 0), (5, 3, 0), (15 + 2.2 * b, 9 + 0.8 * b, 0))
    else:
        p.spine((2, 0, 0), (5 - 1.6 * b, 1, 0), (6 - 2.0 * b, 1, 0), (5, 3, 0), (15 + 2.2 * b, 9, 0))
    p.ears((12 + 1.5 * b, 14, 0), (12 + 1.5 * b, 8, 0))
    for k in 'LR':
        p.arm(k, (0.46, -0.34, -0.82), (0.04, -0.60, -0.70))
    p.turn('tail', R(6, 0, 1.0 * b))
    return p


def nod(r, t):
    """Yes: three nods, then a moment of rest."""
    n = bump(0.04, 0.26, t) + bump(0.26, 0.48, t) + 0.7 * bump(0.48, 0.70, t)
    b = sin(TAU * t)
    p = Pose(r)
    p.shift = Vector((0, 0, -0.004 - 0.004 * n)) * r.H
    p.spine((0, 0, 0), (1.0 * n, 0, 0), (2.0 * n - 0.6 * b, 0, 0), (3 * n, 0, 0), (15 * n - 2, 2 * b, 0))
    p.ears((-7 * n, 2, 0), (-7 * n, 2, 0))
    p.rest_arms(0.012 * b)
    p.turn('tail', R(0, 0, 6 * b))
    return p.foot('L').foot('R')


def step_time(kind):
    """Seconds per cycle that keep the legs within reach."""
    def f(r):
        leg = (r.thigh + r.shin) if r.legs else 0.45 * r.H
        k, stance = (0.74, 0.56) if kind == 'walk' else (0.80, 0.36)
        T = 2 * leg * k / (SPEED[kind] * r.H * stance)
        return max(8, round(T * FPS / 2) * 2) / FPS
    return f


CLIPS = {'idle': (4.0, idle), 'walk': (step_time('walk'), gait('walk')), 'run': (step_time('run'), gait('run')), 'jump': (1.25, jump), 'talk': (3.0, talk), 'look': (4.0, look), 'sit': (4.0, sit), 'dance': (2.0, dance),
         'wave': (2.0, wave('L')), 'wave_r': (2.0, wave('R')), 'point': (3.0, point), 'clap': (1.6, clap), 'cheer': (1.4, cheer), 'laugh': (2.4, laugh), 'sad': (4.0, sad), 'surprised': (2.0, surprised), 'sleep': (4.0, sleep), 'nod': (2.0, nod)}


def bake(rig, name):
    T, fn = CLIPS[name]
    T = T(rig) if callable(T) else T
    n = max(2, round(T * FPS))
    act = bpy.data.actions.new(name)
    arm = rig.arm
    arm.animation_data_create().action = act
    slot = act.slots.new('OBJECT', arm.name) if not act.slots else act.slots[0]
    arm.animation_data.action_slot = slot
    rows = [fn(rig, (i % n) / n).bases() for i in range(n + 1)]  # the last frame equals the first
    bag = act.layers.new('l').strips.new(type='KEYFRAME').channelbag(slot, ensure=True)

    def curve(path, i, values, group):
        c = bag.fcurves.new(path, index=i)
        c.keyframe_points.add(len(values))
        c.keyframe_points.foreach_set('co', [x for f, v in enumerate(values) for x in (f, v)])
        for k in c.keyframe_points:
            k.interpolation = 'LINEAR'
        c.update()
    worst = 0.0
    for b in rig.order:
        qs, last = [], None
        for bases, _ in rows:
            q = bases[b].copy()
            if last and q.dot(last) < 0:
                q.negate()
            if last:
                worst = max(worst, math.degrees(q.rotation_difference(last).angle))
            qs.append(q)
            last = q
        for i in range(4):
            curve(f'pose.bones["{b}"].rotation_quaternion', i, [q[i] for q in qs], b)
    if rows[0][1] is not None:
        for i in range(3):
            curve('pose.bones["hips"].location', i, [m[i] for _, m in rows], 'hips')
    arm.animation_data.action = None
    tr = arm.animation_data.nla_tracks.new()
    tr.name = name
    st = tr.strips.new(name, 0, act)
    st.name = name
    if hasattr(st, 'action_slot'):
        st.action_slot = slot
    return {'name': name, 'duration': n / FPS, 'frames': n, 'fastestTurn': round(worst, 1)}


def run(req):
    bpy.context.scene.render.fps = FPS
    everything = load(req['input'])
    arm = next((o for o in everything if o.type == 'ARMATURE'), None)
    if not arm:
        raise WorkerError('The model has no skeleton. Rig it first')
    unknown = [c for c in req['clips'] if c not in CLIPS]
    if unknown:
        raise WorkerError(f"Unknown movements: {', '.join(unknown)}")
    warnings = []
    if arm.animation_data:  # clips that came with the model are replaced by name, others kept
        for t in list(arm.animation_data.nla_tracks):
            if t.name in req['clips']:
                arm.animation_data.nla_tracks.remove(t)
        arm.animation_data.action = None
        for t in arm.animation_data.nla_tracks:
            t.mute = True
    for b in arm.pose.bones:
        b.rotation_mode = 'QUATERNION'
        b.matrix_basis = Matrix.Identity(4)
    lo, hi = bounds(meshes(everything))
    scale = arm.matrix_world.to_scale()[2] or 1
    rig = Rig(arm, float(hi[2] - lo[2]) / scale)
    if not rig.legs:
        warnings.append('The skeleton has no complete legs, so the feet do not move')
    if not rig.arms:
        warnings.append('The skeleton has no complete arms, so they do not move')
    clips = [bake(rig, c) for c in dict.fromkeys(req['clips'])]
    speed = {k: round(v * rig.H * scale, 4) for k, v in SPEED.items() if k in req['clips']}
    if arm.animation_data:
        for t in arm.animation_data.nla_tracks:
            t.mute = False
    arm['speed'] = json.dumps(speed)
    save(req['out'], animations=True)
    return {'out': req['out'], 'clips': clips, 'speed': speed, 'height': round(rig.H * scale, 4), 'bones': len(rig.order), 'warnings': warnings, 'bytes': os.path.getsize(req['out'])}


main(run)
