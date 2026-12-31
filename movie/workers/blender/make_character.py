"""
Storybook characters. The body is a smooth union of simple shapes, meshed from its distance field, so limbs flow into the body.
Built about 1 unit tall to the crown, facing -Y, in an A-pose, then scaled to the asked height. Left is +X.
"""
import json
import math
import re

import numpy as np
import openvdb

from common import Mesh, mix, rgb, rot, shade, smooth, to_gltf

VOXEL = 0.0085


# --- Distance fields ----------------------------------------------------------------------------------------------
def ellipsoid(p, c, r, R=None):
    q = p - np.asarray(c)
    if R is not None:
        q = q @ R  # into the shape's own axes
    r = np.broadcast_to(np.asarray(r, 'd'), 3)
    k0 = np.linalg.norm(q / r, axis=-1)
    k1 = np.linalg.norm(q / (r * r), axis=-1)
    return np.where(k1 < 1e-9, -r.min(), k0 * (k0 - 1) / np.maximum(k1, 1e-9))


def capsule(p, a, b, ra, rb):
    a, b = np.asarray(a, 'd'), np.asarray(b, 'd')
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * ab, axis=-1) - (ra + (rb - ra) * t)


def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k / 4


def smax(a, b, k):
    return -smin(-a, -b, k)


class Field:
    """Shapes with colours. Carve shapes cut into the union."""

    def __init__(self):
        self.parts = []  # (distance function, blend, colour, tag)
        self.cuts = []
        self.lo, self.hi = np.full(3, 9.0), np.full(3, -9.0)

    def _grow(self, *pts):
        for c, r in pts:
            self.lo, self.hi = np.minimum(self.lo, np.asarray(c) - r), np.maximum(self.hi, np.asarray(c) + r)

    def ell(self, c, r, color, k=0.03, R=None, tag='body'):
        self.parts.append((lambda p: ellipsoid(p, c, r, R), k, color, tag))
        self._grow((c, np.max(r)))
        return self

    def cap(self, a, b, ra, rb, color, k=0.03, tag='body'):
        self.parts.append((lambda p: capsule(p, a, b, ra, rb), k, color, tag))
        self._grow((a, ra), (b, rb))
        return self

    def cut(self, c, r, k=0.01, R=None):
        self.cuts.append((lambda p: ellipsoid(p, c, r, R), k))
        return self

    def both(self, name, *args, **kw):
        """Add a shape and its mirror image."""
        flip = lambda c: [-c[0], c[1], c[2]]
        R = kw.pop('R', None)
        F = np.diag([-1.0, 1, 1])
        if name == 'cap':
            self.cap(*args, **kw)
            self.cap(flip(args[0]), flip(args[1]), *args[2:], **kw)
        else:
            getattr(self, name)(*args, R=R, **kw)
            getattr(self, name)(flip(args[0]), *args[1:], R=None if R is None else F @ R @ F, **kw)
        return self

    def dist(self, p, tags=None):
        d = None
        for fn, k, _, tag in self.parts:
            if tags and tag not in tags:
                continue
            x = fn(p)
            d = x if d is None else smin(d, x, k)
        if not tags:
            for fn, k in self.cuts:
                d = smax(d, -fn(p), k)
        return d

    def colors(self, p, sharp=0.007):
        # Inner ears are painted over whatever they lie in.
        paint = lambda d, tag: np.where(d < 0, -0.07, d + 0.01) if tag == 'inner' else np.clip(d, -0.02, 0.4)
        w = np.stack([np.exp(-paint(fn(p), tag) / sharp) for fn, _, _, tag in self.parts])
        return np.einsum('ij,ik->jk', w, np.stack([c for *_, c, _ in self.parts])) / w.sum(0)[:, None]

    def mesh(self, fn=None, pad=0.03):
        """Mesh the zero surface of `fn` (default: the whole field)."""
        fn = fn or self.dist
        lo, hi = self.lo - pad, self.hi + pad
        n = np.ceil((hi - lo) / VOXEL).astype(int) + 1
        ax = [lo[i] + np.arange(n[i]) * VOXEL for i in range(3)]
        d = np.empty(n, 'f')
        for i, x in enumerate(ax[0]):  # one slice at a time keeps memory low
            g = np.stack(np.meshgrid([x], ax[1], ax[2], indexing='ij'), -1).reshape(-1, 3)
            d[i] = fn(g).reshape(n[1], n[2])
        grid = openvdb.FloatGrid(1.0)
        grid.copyFromArray(np.clip(d / VOXEL, -4, 4).astype('f'))
        v, q = grid.convertToQuads(0)
        v = v.astype('d') * VOXEL + lo
        q = q.astype(int)
        # Make faces point outwards: compare one face normal with the way the distance grows.
        a, b, c = v[q[:400, 0]], v[q[:400, 1]], v[q[:400, 2]]
        nrm = np.cross(b - a, c - a)
        nrm /= np.maximum(np.linalg.norm(nrm, axis=1), 1e-9)[:, None]
        if np.mean(fn(a + nrm * 0.004) - fn(a)) < 0:
            q = q[:, ::-1]
        return v, q

    def front(self, x, z, without=None):
        """y of the surface in front (-Y side) at x, z. Parts with the tag `without` are not seen."""
        ys = np.arange(-0.6, 0.3, 0.002)
        d = self.dist(np.stack([np.full_like(ys, x), ys, np.full_like(ys, z)], 1), {t for *_, t in self.parts} - {without} if without else None)
        hit = np.nonzero(d < 0)[0]
        return float(ys[hit[0]]) if len(hit) else 0.0

    def side(self, y, z):
        """x of the surface on the left at y, z."""
        xs = np.arange(0.4, 0, -0.002)
        hit = np.nonzero(self.dist(np.stack([xs, np.full_like(xs, y), np.full_like(xs, z)], 1)) < 0)[0]
        return float(xs[hit[0]]) if len(hit) else 0.0


# --- Species ------------------------------------------------------------------------------------------------------
# ears: long, round, big-round, point, flop, flap, side, human, none. tail: puff, thin, bush, tuft, short, fan, thick, none
SPECIES = {
    'rabbit': dict(ears='long', muzzle=0.050, out=0.0, tail='puff', cheeks=1),
    'bear': dict(ears='round', muzzle=0.066, out=0.03, tail='puff', cheeks=1, belly=1.12),
    'cat': dict(ears='point', muzzle=0.046, out=0.0, tail='thin', cheeks=1, whiskers=1),
    'fox': dict(ears='point', muzzle=0.044, out=0.055, tail='bush', cheeks=0.8, mask=1),
    'dog': dict(ears='flop', muzzle=0.060, out=0.045, tail='thin', cheeks=1),
    'mouse': dict(ears='big-round', muzzle=0.040, out=0.040, tail='thin', cheeks=1, whiskers=1),
    'lion': dict(ears='round', muzzle=0.062, out=0.03, tail='tuft', cheeks=1, mane=1),
    'elephant': dict(ears='flap', muzzle=0.03, out=0.0, tail='tuft', cheeks=1, trunk=1, belly=1.1, inner_mouth=0),
    'monkey': dict(ears='monkey', muzzle=0.066, out=0.012, tail='thin', cheeks=0.9, face=1),
    'bird': dict(ears='none', muzzle=0.0, out=0.0, tail='fan', cheeks=1, beak=1, wings=1),
    'tiger': dict(ears='round', muzzle=0.060, out=0.03, tail='thin', cheeks=1, whiskers=1, stripes=1),
    'cow': dict(ears='side', muzzle=0.074, out=0.035, tail='tuft', cheeks=0.95, belly=1.1, horns=1, patches=1, nostrils=0.030),
    'tortoise': dict(ears='none', muzzle=0.050, out=0.012, tail='short', cheeks=0.95, shell=1, nostrils=0.013),
    'crocodile': dict(ears='none', muzzle=0.074, out=0.150, tail='thick', cheeks=0.9, jaws=1, ridge=1, nostrils=0.026, eyes=0.060),
    'child': dict(ears='human', muzzle=0.0, out=0.0, tail='none', cheeks=0.75, human=1),
    'adult': dict(ears='human', muzzle=0.0, out=0.0, tail='none', cheeks=0.45, human=1, tall=1),
}
MIRROR = np.array([-1.0, 1, 1])


def character(d):
    sp = SPECIES[d['species']]
    human = sp.get('human')
    col = {k: rgb(v) for k, v in d['colors'].items()}
    body, belly, accent, clothes = col['body'], col['belly'], col['accent'], col['clothes']
    words = ' '.join(re.findall(r'[a-z-]+', d.get('clothing', '').lower()))
    dressed = bool(words.strip()) and not words.strip().startswith(('none', 'no '))
    hs = float(np.clip(d['headScale'], 0.6, 1.8)) * (0.70 if sp.get('tall') else 0.88 if human else 1.0)
    fat = sp.get('belly', 0.80 if human else 1.0)
    leg = 0.13 if sp.get('tall') else 0.05 if human else 0.0  # extra leg length

    # Joints, left side
    J = {
        'hips': [0, 0.005, 0.27 + leg], 'spine': [0, 0.005, 0.35 + leg], 'chest': [0, 0.0, 0.43 + leg], 'neck': [0, -0.002, 0.525 + leg], 'head': [0, -0.005, 0.565 + leg],
        'upper_arm_L': [0.085 * fat, 0, 0.485 + leg], 'lower_arm_L': [0.185, -0.004, 0.425 + leg], 'hand_L': [0.275, -0.016, 0.365 + leg], 'hand_L_tip': [0.325, -0.024, 0.332 + leg],
        'upper_leg_L': [0.072, 0, 0.25 + leg], 'lower_leg_L': [0.078, -0.012, 0.145 + leg * 0.5], 'foot_L': [0.082, 0.008, 0.05], 'toe_L': [0.088, -0.09, 0.025],
    }
    J = {k: np.array(v, 'd') for k, v in J.items()}
    hc = J['head'] + [0, -0.008, 0.135 * hs]  # centre of the head
    top = hc[2] + 0.158 * hs
    J['head_top'] = np.array([0, 0, top])
    H = lambda x, y, z: hc + np.array([x, y, z]) * hs

    F = Field()
    zt = 0.345 + leg
    # torso
    F.ell([0, 0.004, zt], [0.128 * fat, 0.108 * fat, 0.150], body, 0.05, tag='torso')
    F.ell([0, 0.002, 0.455 + leg], [0.095 * fat, 0.078, 0.085], body, 0.06, tag='torso')
    F.cap(J['neck'] - [0, 0, 0.03], J['head'] + [0, 0, 0.02], 0.056, 0.056, body, 0.03, tag='neck')
    # head: skull plus low, full cheeks
    F.ell(hc, np.array([0.178, 0.158, 0.156]) * hs, body, 0.05, tag='head')
    ch = sp['cheeks']
    F.both('ell', H(0.074, -0.066, -0.062), np.array([0.088, 0.080, 0.072]) * hs * ch, body, 0.05, tag='head')
    if human:
        F.ell(H(0, -0.07, -0.098), np.array([0.060, 0.055, 0.040]) * hs, body, 0.06, tag='head')  # chin
    # limbs
    lr = 0.85 if human else 1.0
    F.both('cap', J['upper_arm_L'], J['lower_arm_L'], 0.041 * lr, 0.034 * lr, body, 0.035, tag='arm')
    F.both('cap', J['lower_arm_L'], J['hand_L'], 0.034 * lr, 0.032 * lr, body, 0.015, tag='arm')
    paw = body if human else mix(body, belly, np.array(0.55)) if not sp.get('mask') else accent
    if sp.get('wings'):
        A = rot(0, 33, 0)
        F.both('ell', (J['lower_arm_L'] + J['hand_L']) / 2, [0.13, 0.024, 0.062], mix(body, accent, np.array(0.5)), 0.03, R=A, tag='arm')
    else:
        F.both('ell', J['hand_L'] + [0.020, -0.004, -0.014], [0.044 * lr, 0.040 * lr, 0.038 * lr], paw, 0.018, tag='hand')
        F.both('ell', J['hand_L'] + [0.004, -0.040 * lr, 0.004], [0.017, 0.020, 0.016], paw, 0.014, tag='hand')  # thumb
    if sp.get('wings'):
        F.both('cap', J['upper_leg_L'] + [0, 0, -0.03], J['foot_L'], 0.040, 0.014, accent, 0.02, tag='leg')
        for a in (-0.032, 0, 0.032):
            F.both('cap', J['foot_L'] - [0, 0, 0.026], [0.082 + a, -0.075, 0.016], 0.015, 0.013, accent, 0.012, tag='foot')
    else:
        F.both('cap', J['upper_leg_L'], J['lower_leg_L'], 0.064 * lr, 0.048 * lr, body, 0.035, tag='leg')
        F.both('cap', J['lower_leg_L'], J['foot_L'], 0.048 * lr, 0.040 * lr, body, 0.02, tag='leg')
        shoe = accent if human else paw
        F.both('ell', [0.087, -0.030, 0.036], [0.050 * lr, 0.084, 0.037], shoe, 0.022, tag='foot')
        if not human:  # toes
            for a in (-0.026, 0.002, 0.030):
                F.both('ell', [0.087 + a, -0.098, 0.030], [0.018, 0.022, 0.021], shoe, 0.012, tag='foot')

    # muzzle
    mz = sp['muzzle']
    snout = H(0, -0.150 - sp['out'], -0.052)
    if mz:
        light = body if sp.get('jaws') else belly
        if sp['out'] > 0.035:
            F.cap(H(0, -0.10, -0.045), snout, mz * 1.25 * hs, mz * 0.8 * hs, light if sp.get('mask') else body, 0.045, tag='head')
        F.both('ell', snout + np.array([0.030, 0.010, 0.0]) * hs, np.array([mz * 0.95, mz * 0.9, mz * 0.80]) * hs, light, 0.022, tag='head')
        F.ell(snout + np.array([0, 0.018, -0.034]) * hs, np.array([mz * 0.62, mz * 0.6, mz * 0.5]) * hs, belly, 0.02, tag='head')

    if sp.get('eyes'):  # eyes that stand out on top of the head
        F.both('ell', H(0.082, -0.060, 0.088), np.array([0.066, 0.076, 0.074]) * hs, body, 0.03, tag='head')
    if sp.get('horns'):
        horn = rgb('#e9d9b4')
        P = [H(0.075, 0.0, 0.125), H(0.125, -0.005, 0.185), H(0.135, -0.015, 0.245)]
        for a, b, ra, rb in zip(P, P[1:], (0.030, 0.024), (0.024, 0.010)):
            F.both('cap', a, b, ra * hs, rb * hs, horn, 0.008, tag='horn')
    if sp.get('shell'):
        F.ell([0, 0.098, 0.383], [0.206, 0.112, 0.168], accent, 0.006, tag='shell')
        F.ell([0, 0.070, 0.383], [0.220, 0.040, 0.179], mix(accent, belly, np.array(0.55)), 0.006, tag='shell')  # the rim
        J['shell'], J['shell_side'], J['shell_top'] = np.array([0, 0.034, 0.383]), np.array([0.220, 0.034, 0.383]), np.array([0, 0.034, 0.562])
    if sp.get('ridge'):  # a row of points down the back
        for i in range(6):
            z = 0.250 + 0.050 * i
            F.ell([0, -F.front(0, z) * 0.62 + 0.030, z], [0.014, 0.036, 0.022], accent, 0.008, R=rot(-20, 0, 0), tag='ridge')
    ears(F, sp, J, H, hs, body, belly, accent)
    if sp.get('mane'):
        for i in range(16):
            a = i / 16 * 2 * math.pi
            F.ell(H(0.185 * math.sin(a), 0.045 + 0.012 * (i % 2), 0.185 * math.cos(a) - 0.005), np.array([0.062, 0.062, 0.066]) * hs, shade(accent, -0.12 * (i % 2)), 0.022, tag='head')
    if sp.get('trunk'):
        P = [H(0, -0.13, -0.02), H(0, -0.205, -0.075), H(0, -0.235, -0.15), H(0, -0.255, -0.215), H(0, -0.300, -0.245)]
        for a, b, ra, rb in zip(P, P[1:], (0.056, 0.048, 0.040, 0.034), (0.048, 0.040, 0.034, 0.033)):
            F.cap(a, b, ra * hs, rb * hs, body, 0.012, tag='trunk')
        J.update({f'nose_{i}': q for i, q in enumerate(P)})
        F.cut(P[-1] + np.array([0, -0.034, -0.004]) * hs, np.array([0.017, 0.02, 0.015]) * hs, 0.008)
    tail(F, sp, J, leg, body, belly, accent)

    # --- Body mesh and colours
    v, q = F.mesh()
    c = F.colors(v)
    on = lambda tag_z0, tag_z1: smooth(tag_z0, tag_z0 + 0.02, v[:, 2]) * (1 - smooth(tag_z1 - 0.02, tag_z1, v[:, 2]))
    if not human:  # pale belly
        e = np.sqrt((v[:, 0] / (0.083 * fat)) ** 2 + ((v[:, 2] - zt - 0.012) / 0.128) ** 2)
        c = mix(c, belly, (1 - smooth(0.86, 1.04, e)) * (v[:, 1] < -0.01) * on(0.15 + leg, 0.53 + leg))
    r = (v - hc) / hs
    front = v[:, 1] < hc[1]
    if sp.get('mask'):  # fox: pale lower face
        c = mix(c, belly, front * (1 - smooth(-0.035, -0.012, r[:, 2] + 0.18 * np.abs(r[:, 0]) - 0.02)) * (v[:, 2] > J['neck'][2]) * smooth(0.02, 0.05, np.abs(r[:, 0]) + (r[:, 2] < -0.03)))
    if sp.get('face'):  # monkey: heart-shaped pale face
        e = np.minimum(np.hypot((np.abs(r[:, 0]) - 0.058) / 0.074, (r[:, 2] - 0.022) / 0.082), np.hypot(r[:, 0] / 0.125, (r[:, 2] + 0.06) / 0.072))
        c = mix(c, belly, front * (r[:, 1] < -0.05) * (1 - smooth(0.92, 1.05, e)))
    if sp.get('stripes'):
        light = float(accent @ [0.2126, 0.7152, 0.0722])
        c = mix(c, accent * min(1, 0.016 / max(light, 1e-6)), stripes(F, v, r, hc, J) * (1 - smooth(0.25, 0.7, np.linalg.norm(c - body, axis=1) / max(1e-6, np.linalg.norm(belly - body)))))
    if sp.get('patches'):
        e = np.full(len(v), 9.0)
        for m, w in (([0.10, -0.10, 0.10], 0.095), ([-0.13, 0.10, 0.02], 0.115), ([0.06, 0.14, -0.05], 0.085)):  # on the head, one around an eye
            e = np.minimum(e, np.linalg.norm(r - m, axis=1) / w)
        for m, w in (([-0.12, -0.03, 0.30], 0.085), ([0.12, 0.07, 0.40], 0.095), ([-0.07, 0.12, 0.42], 0.070), ([0.10, 0.02, 0.17], 0.065), ([-0.22, 0.0, 0.40], 0.050)):
            e = np.minimum(e, np.linalg.norm(v - m, axis=1) / w)
        e = e + 0.10 * np.sin(v[:, 0] * 41 + 1) * np.sin(v[:, 2] * 37)
        plain = 1 - smooth(0.25, 0.6, np.linalg.norm(c - body, axis=1))  # not over the muzzle, the horns and the belly
        c = mix(c, accent, (1 - smooth(0.90, 1.0, e)) * plain)
    if sp.get('shell'):  # plates: one row of three down the middle, and one on each side
        on_shell = (v[:, 1] > 0.10) & (F.dist(v, ('shell',)) < 0.006)
        at = np.stack([v[:, 0] / 0.088, (v[:, 2] - 0.383) / 0.100], 1)
        middles = np.array([(0, 0), (0, 1), (0, -1), (1.0, 0.5), (1.0, -0.5), (-1.0, 0.5), (-1.0, -0.5), (0, 2), (0, -2), (2, 0), (-2, 0), (1, 1.5), (1, -1.5), (-1, 1.5), (-1, -1.5)])
        near = np.sort(np.linalg.norm(at[:, None] - middles, axis=2), 1)
        line = 1 - smooth(0.07, 0.17, near[:, 1] - near[:, 0])
        c = np.where(on_shell[:, None], mix(mix(c, mix(accent, rgb('#d9a85a'), np.array(0.55)), 1 - smooth(0.1, 0.45, near[:, 0])), shade(accent, -0.55), line), c)
    blush = mix(body, rgb('#ff6f7d'), np.array(0.42 if human else 0.5))
    e = np.hypot((np.abs(r[:, 0]) - 0.112) / 0.036, (r[:, 2] + 0.052) / 0.025)
    c = mix(c, blush, front * (r[:, 1] < -0.04) * (r[:, 1] > (-0.19 if sp.get('jaws') else -9)) * (1 - smooth(0.35, 1.1, e)) * 0.85)
    # soft shading: a little darker underneath, lighter on top
    c = c * (0.90 + 0.14 * smooth(0.0, 0.9, v[:, 2]))[:, None]
    if human:  # painted stockings/trousers sit on the legs
        c = mix(c, shade(clothes, -0.45), (v[:, 2] < J['hips'][2] - 0.01) * (v[:, 2] > 0.068) * (np.abs(v[:, 0]) < 0.17)) if dressed and not skirted(words) else c

    M = Mesh()
    M.add(v, q, np.clip(c, 0, 1), 'skin' if human else 'fur')
    face(M, F, sp, H, hs, hc, snout, mz, body, accent, col['eyes'], human, J)
    if human:
        hair(M, F, H, hs, hc, accent, words, sp, d)
    if dressed:
        clothing(M, F, J, words, clothes, accent, fat, leg, human)

    # --- Scale to the asked height, feet on the ground
    allv = np.concatenate(M.v)
    zmin, zmax = allv[:, 2].min(), allv[:, 2].max()
    s = d['height'] / (zmax - zmin)
    M.v = [(p - [0, 0, zmin]) * s for p in M.v]
    joints = {}
    for k, p in J.items():
        p = np.asarray(p, 'd')
        joints[k] = to_gltf((p - [0, 0, zmin]) * s)
        if '_L' in k:
            joints[k.replace('_L', '_R')] = to_gltf((p * MIRROR - [0, 0, zmin]) * s)
    o = M.build(d['id'])
    o['landmarks'] = json.dumps(joints)
    o['procedural'] = True
    return {'landmarks': joints, 'height': d['height'], 'species': d['species']}


def stripes(F, v, r, hc, J):
    """How dark a tiger is at each point: wedges that point to the face, bands around the back, the arms, the legs and the tail."""
    band = lambda t, n, wide: 1 - smooth(wide, wide + 0.10, np.abs((t * n) % 1 - 0.5) * 2)
    part = lambda *tags: F.dist(v, tags) < 0.004
    rho, th = np.hypot(r[:, 0], r[:, 2]), np.arctan2(np.abs(r[:, 0]), r[:, 2])
    head = np.zeros(len(v))
    for at, wide, start in ((0.0, 0.10, 0.098), (0.42, 0.10, 0.112), (1.72, 0.11, 0.140), (2.08, 0.10, 0.140)):
        w = wide * smooth(start, start + 0.045, np.where(r[:, 1] < 0.02, rho, rho + 0.055))
        head = np.maximum(head, (1 - smooth(0.75, 1.0, np.abs(th - at) / np.maximum(w, 1e-4))) * (w > 0.01))
    around = np.abs(np.arctan2(v[:, 0], -v[:, 1]))  # 0 in front, pi behind
    torso = band(v[:, 2] + 0.018 * np.cos(around * 2), 13.5, 0.38 * smooth(0.95, 1.7, around)) * (around > 0.95)
    limb = J['hand_L'] - J['upper_arm_L']
    t = (np.stack([np.abs(v[:, 0]), v[:, 1], v[:, 2]], 1) - J['upper_arm_L']) @ limb / (limb @ limb)
    arm = band(t, 4.2, 0.30) * (t > 0.12) * (t < 0.86) * smooth(-0.030, -0.005, v[:, 1] + 0.02)
    leg = band(v[:, 2], 17.0, 0.30) * (v[:, 2] > 0.085) * smooth(-0.045, -0.015, v[:, 1])
    tail_ = np.maximum(band(v[:, 2] + v[:, 1] * 0.6, 16.0, 0.42), smooth(0.395, 0.41, v[:, 2]))
    above = v[:, 2] > J['neck'][2] + 0.03
    return np.where(part('tail') & (v[:, 1] > 0.12), tail_, np.where(above, head * ~part('ear'), np.where(part('arm', 'hand') & (np.abs(v[:, 0]) > 0.115), arm, np.where(v[:, 2] < 0.225, leg, torso))))


def ears(F, sp, J, H, hs, body, belly, accent):
    pink = mix(belly, rgb('#f58ea0'), np.array(0.62))
    kind = sp['ears']

    def ear(base, tip, r, inner=pink, depth=0.55, tilt=0.0, k=0.03, cut=True):
        """A flat leaf from base to tip with a hollow, coloured front."""
        base, tip = H(*base), H(*tip)
        L = np.linalg.norm(tip - base)
        z = (tip - base) / L
        y = np.array([0, 1.0, 0]) - z[1] * z  # thin axis, front to back
        y /= np.linalg.norm(y)
        R = np.stack([np.cross(y, z), y, z], 1) @ rot(0, 0, tilt)
        c = (base + tip) / 2
        F.both('ell', c, [r[0] * hs, r[1] * hs, L * 0.56], body, k, R=R, tag='ear')
        if cut:
            c2 = c - R[:, 1] * r[1] * hs * 0.95 + z * L * 0.03
            F.both('cut', c2, [r[0] * hs * 0.66, r[1] * hs * 0.75, L * 0.43], 0.008, R=R)
            F.both('ell', c - R[:, 1] * r[1] * hs * 0.10 + z * L * 0.03, [r[0] * hs * 0.64, r[1] * hs * 0.55, L * 0.42], inner, 0.004, R=R, tag='inner')
        J['ear_L'], J['ear_L_tip'] = base, tip

    if kind == 'long':
        ear((0.066, 0.02, 0.125), (0.130, 0.055, 0.520), (0.056, 0.025))
    elif kind == 'round':
        ear((0.118, 0.02, 0.105), (0.160, 0.025, 0.190), (0.058, 0.030))
    elif kind == 'monkey':
        ear((0.155, 0.02, 0.0), (0.245, 0.03, 0.02), (0.060, 0.026))
    elif kind == 'big-round':
        ear((0.105, 0.03, 0.105), (0.200, 0.04, 0.270), (0.098, 0.022))
    elif kind == 'point':
        for t, w in ((0.0, 0.062), (0.35, 0.047), (0.7, 0.028)):  # a rounded cone, wide at the foot
            F.both('ell', H(0.098 + 0.040 * t, 0.018, 0.120 + 0.115 * t), np.array([w, 0.026, 0.048]) * hs, body, 0.03, R=rot(0, 16, 0), tag='ear')
        F.both('cut', H(0.112, -0.012, 0.165), np.array([0.032, 0.018, 0.055]) * hs, 0.008, R=rot(0, 16, 0))
        F.both('ell', H(0.112, 0.006, 0.163), np.array([0.034, 0.012, 0.055]) * hs, pink, 0.004, R=rot(0, 16, 0), tag='inner')
        J['ear_L'], J['ear_L_tip'] = H(0.095, 0.018, 0.125), H(0.140, 0.02, 0.245)
    elif kind == 'flop':
        F.both('cap', H(0.120, 0.02, 0.110), H(0.190, 0.0, 0.055), 0.036 * hs, 0.040 * hs, accent, 0.025, tag='ear')
        F.both('ell', H(0.205, -0.005, -0.020), np.array([0.026, 0.052, 0.088]) * hs, accent, 0.03, R=rot(0, -10, 0), tag='ear')
        J['ear_L'], J['ear_L_tip'] = H(0.130, 0.02, 0.105), H(0.215, -0.005, -0.095)
    elif kind == 'flap':
        F.both('ell', H(0.245, 0.055, 0.000), np.array([0.120, 0.022, 0.140]) * hs, body, 0.03, R=rot(0, 8, -18), tag='ear')
        F.both('ell', H(0.250, 0.038, -0.002), np.array([0.092, 0.016, 0.110]) * hs, pink, 0.005, R=rot(0, 8, -18), tag='inner')
        J['ear_L'], J['ear_L_tip'] = H(0.150, 0.03, 0.02), H(0.340, 0.08, -0.02)
    elif kind == 'side':  # stands out to the side and droops a little
        ear((0.150, 0.02, 0.060), (0.290, 0.03, 0.015), (0.050, 0.024), tilt=0)
    elif kind == 'human':
        F.both('ell', H(0.174, 0.0, -0.02), np.array([0.020, 0.028, 0.036]) * hs, body, 0.012, tag='head')


def tail(F, sp, J, leg, body, belly, accent):
    z = 0.255 + leg
    kind = sp['tail']
    J['tail'], J['tail_tip'] = np.array([0, 0.095, z]), np.array([0, 0.16, z + 0.03])
    if kind == 'none':
        del J['tail'], J['tail_tip']
    elif kind == 'short':  # too short to wag, and half under the shell
        F.cap([0, 0.08, z - 0.03], [0, 0.185, z - 0.065], 0.030, 0.010, body, 0.015, tag='tail')
        del J['tail'], J['tail_tip']
    elif kind == 'thick':
        P = [(0, 0.06, z + 0.035), (0, 0.16, z + 0.020), (0, 0.255, z + 0.040), (0, 0.345, z + 0.095), (0, 0.400, z + 0.160)]
        R = (0.074, 0.060, 0.045, 0.031, 0.017)
        for i in range(4):
            F.cap(P[i], P[i + 1], R[i], R[i + 1], body, 0.02, tag='tail')
            F.ell(np.add(P[i + 1], [0, -0.02, R[i + 1] + 0.006]), [0.011, 0.024, 0.020], accent, 0.006, R=rot(18, 0, 0), tag='ridge')
        J['tail_tip'] = np.array(P[-1])
    elif kind == 'puff':
        for p in ((0, 0.125, 0.012), (0.018, 0.135, 0.03), (-0.018, 0.138, 0.0), (0, 0.155, 0.022)):
            F.ell([p[0], p[1], z + p[2]], [0.040] * 3, mix(belly, np.ones(3), np.array(0.3)), 0.012, tag='tail')
    elif kind == 'fan':
        for a in (-24, 0, 24):
            F.ell([math.sin(math.radians(a)) * 0.08, 0.165, z + 0.02], [0.030, 0.085, 0.014], accent, 0.015, R=rot(12, 0, -a), tag='tail')
        J['tail_tip'] = np.array([0, 0.25, z + 0.04])
    elif kind == 'bush':
        F.cap([0, 0.09, z], [0, 0.16, z + 0.02], 0.028, 0.05, body, 0.03, tag='tail')
        F.ell([0, 0.205, z + 0.075], [0.062, 0.070, 0.105], body, 0.04, R=rot(-28, 0, 0), tag='tail')
        F.ell([0, 0.245, z + 0.165], [0.040, 0.044, 0.060], belly, 0.03, R=rot(-20, 0, 0), tag='tail')
        J['tail_tip'] = np.array([0, 0.25, z + 0.21])
    else:
        P = [(0, 0.09, z), (0, 0.17, z - 0.01), (0, 0.235, z + 0.035), (0, 0.262, z + 0.11), (0, 0.245, z + 0.18)]
        r = 0.017 if kind == 'thin' else 0.013
        for a, b in zip(P, P[1:]):
            F.cap(a, b, r, r, body, 0.012, tag='tail')
        if kind == 'tuft':
            F.ell([0, 0.240, z + 0.205], [0.030, 0.030, 0.042], accent, 0.015, tag='tail')
        J['tail_tip'] = np.array([0, 0.25, z + 0.19])


def lathe(axis_z, angles, r, colors):
    """Sphere cap rings around +Z for the painted eye."""
    seg = 28
    v, c, f = [[0, 0, r]], [colors[0]], []
    for a, cc in zip(angles, colors):
        for j in range(seg):
            t = j / seg * 2 * math.pi
            v.append([r * math.sin(a) * math.cos(t), r * math.sin(a) * math.sin(t), r * math.cos(a)])
            c.append(cc)
    f += [[0, 1 + j, 1 + (j + 1) % seg] for j in range(seg)]
    for i in range(len(angles) - 1):
        f += [[1 + i * seg + j, 1 + (i + 1) * seg + j, 1 + (i + 1) * seg + (j + 1) % seg, 1 + i * seg + (j + 1) % seg] for j in range(seg)]
    return np.array(v), f, np.array(c)


def face(M, F, sp, H, hs, hc, snout, mz, body, accent, iris, human, J):
    dark = np.array([0.012, 0.008, 0.010])
    # Eyes: big and set low and wide, which reads as young and friendly.
    ex, ez = (0.071, -0.008) if human else (0.082, sp.get('eyes', 0.010))
    re = (0.042 if human else 0.052) * hs * (0.85 if sp.get('tall') else 1)
    x, z = H(ex, 0, ez)[[0, 2]]
    y = F.front(x, z) + re * 0.42
    J['eye_L'], J['eye_L_top'] = np.array([x, y, z]), np.array([x, y, z + re * 1.16])  # for blinking
    bright = np.clip(shade(iris, 0.22), 0, 1)
    deg = np.radians([6, 21, 23, 30, 38, 41, 44, 47, 60, 80, 100, 125])
    paint = [dark, dark, shade(iris, -0.35), iris, bright, shade(iris, -0.6), shade(iris, -0.75), np.full(3, 0.88)] + [np.full(3, 0.9)] * 4
    v, f, c = lathe(None, deg, 1, paint)
    c = c * (1 - 0.35 * smooth(0.2, 0.9, v[:, 1]))[:, None]  # shade from the upper lid
    for s in (1, -1):
        at = np.array([x * s, y, z])
        look = np.array([0.20 * s, -1, 0.02])  # eyes follow the round face a little
        R = align_eye(look)
        p = (v @ R.T) * [re, re, re * 1.16] + at
        M.add(p, f, c, 'eye')
        for dx, dz, k in ((0.30, 0.42, 0.20), (-0.26, -0.30, 0.10)):
            n = R @ np.array([dx, dz, math.sqrt(1 - dx * dx - dz * dz)])
            M.ball(at + n * [re, re, re * 1.16] * 0.985, [re * k, re * k * 0.6, re * k], np.ones(3), 'glow_white', 2)
        # upper lid
        lv, lf = lid()
        lv = (lv @ (R @ rot(0, 0, -6 * s)).T) * [re * 1.09, re * 1.09, re * 1.25] + at
        M.add(lv, lf, shade(body, -0.12), 'skin' if human else 'fur')
        # brow
        bz = z + re * 1.62
        pts = [[(x + t * re * 0.85) * s, 0, bz + re * (0.20 - 0.30 * t * t - 0.10 * t)] for t in (-1, -0.5, 0, 0.5, 1)]
        for q in pts:
            q[1] = F.front(q[0], q[2]) - 0.001
        M.tube(pts, np.array([0.4, 0.95, 1.1, 0.95, 0.3]) * re * 0.13, shade(accent if human else body, -0.55), 'fur', 6)
    # Nose and mouth
    if sp.get('beak'):
        b = H(0, -0.135, -0.030)
        for dz, tip, r in ((0.010, -0.018, 0.046), (-0.018, -0.030, 0.034)):
            M.tube([b + np.array([0, 0.02, dz]) * hs, b + np.array([0, -0.045, dz]) * hs, b + np.array([0, -0.085, tip]) * hs, b + np.array([0, -0.100, tip - 0.006]) * hs],
                   np.array([r, r * 0.78, r * 0.34, 0.004]) * hs, accent if dz > 0 else shade(accent, -0.2), 'gloss', 14)
            k = 'beak' if dz > 0 else 'jaw'  # the lower half opens
            J[k], J[k + '_tip'] = b + np.array([0, 0.02, dz]) * hs, b + np.array([0, -0.100, tip - 0.006]) * hs
        return
    if sp.get('trunk'):
        mouth(M, F, 0.0, hc[2] - 0.085 * hs, 0.092 * hs, dark, hs, both=True, J=J)
        return
    if human:
        ny = F.front(0, H(0, 0, -0.045)[2])
        M.ball([0, ny - 0.002, H(0, 0, -0.045)[2]], np.array([0.017, 0.016, 0.014]) * hs, mix(body, rgb('#ff8a7a'), np.array(0.22)), 'skin', 3)
        mouth(M, F, 0, H(0, 0, -0.088)[2], 0.036 * hs, np.array([0.20, 0.03, 0.03]), hs, smile=1, J=J)
        return
    nz = snout[2] + mz * 0.55 * hs
    ny = F.front(0, nz)
    nose = rgb('#e8697d') if sp['ears'] in ('long', 'big-round', 'point') and not sp.get('mask') else np.array([0.03, 0.02, 0.02])
    mz0 = snout[2] - mz * 0.22 * hs
    if sp.get('nostrils'):
        nz = snout[2] + mz * 0.42 * hs
        for s in (1, -1):
            x1 = s * sp['nostrils'] * hs
            M.ball([x1, F.front(x1, nz) - 0.0005 * hs, nz], np.array([0.009, 0.006, 0.012]) * hs * (0.4 + mz * 9), dark * 4, 'gloss', 2)
        mouth(M, F, 0, mz0 - 0.004 * hs, 0.044 * hs, dark * 3, hs, smile=1, J=J)
        if sp.get('jaws'):  # the smile goes on along both sides, with a few small teeth
            zs = lambda u: mz0 + (-0.004 + 0.008 * min(1, u / 0.3) - 0.010 * math.sin(u * math.pi) + 0.050 * max(0, u - 0.7) / 0.3) * hs
            y0, y1 = snout[1] - mz * 0.35 * hs, H(0, -0.120, 0)[1]
            for s in (1, -1):
                line = [[s * F.side(y0 + (y1 - y0) * u, zs(u)), y0 + (y1 - y0) * u, zs(u)] for u in np.linspace(0, 1, 12)]
                tip = [[s * x1 * hs, F.front(s * x1 * hs, zs(0)) - 0.0005, zs(0)] for x1 in (0.043, 0.052, 0.060)]
                M.tube(tip + line, 0.0032 * hs, dark * 3, 'gloss', 6)
                for i in (2, 4, 6):
                    x1, y2, z2 = line[i]
                    M.ball([x1 - s * 0.003 * hs, y2, z2 - 0.006 * hs], np.array([0.0075, 0.0085, 0.013]) * hs, np.array([0.93, 0.92, 0.88]), 'gloss', 2)
        return
    M.ball([0, ny - 0.002 * hs, nz], np.array([0.022, 0.014, 0.015]) * hs * (0.7 + mz * 6), nose, 'gloss', 3, top=shade(nose, 0.18))
    M.tube([[0, F.front(0, z1) - 0.001, z1] for z1 in np.linspace(nz - 0.012 * hs, mz0, 4)], 0.0028 * hs, dark * 3, 'gloss', 6)
    mouth(M, F, 0, mz0, 0.034 * hs, dark * 3, hs, J=J)
    if sp['ears'] == 'long':  # the two front teeth
        for s in (1, -1):
            zt = mz0 - 0.013 * hs
            M.box([s * 0.0072 * hs, F.front(0, zt) + 0.001 * hs, zt], np.array([0.0132, 0.008, 0.020]) * hs, np.array([0.93, 0.92, 0.88]), 'gloss', bevel=0.0022 * hs)
    if sp.get('whiskers'):
        for s in (1, -1):
            for k in (-1, 0, 1):
                a = snout + np.array([0.055 * s, 0.018, 0.004 + 0.012 * k]) * hs
                M.tube([a, a + np.array([0.07 * s, 0.0, 0.014 * k]) * hs, a + np.array([0.13 * s, 0.02, 0.020 * k - 0.006]) * hs], np.array([0.0022, 0.0018, 0.0008]) * hs, np.array([0.8, 0.78, 0.75]), 'gloss', 5)


def mouth(M, F, x0, z, w, color, hs, smile=0, both=False, J=None):
    """Two small arcs below the nose, or one smile. Its place is kept, because the engine draws the speaking mouth there."""
    sides = [None] if smile or both else [1, -1]
    if J is not None:
        zc = z + (0.12 * w if sides[0] else 0)  # height of the corners
        J['mouth'], J['mouth_L'] = np.array([x0, F.front(x0, z, 'trunk'), z]), np.array([x0 + w, F.front(x0 + w, zc, 'trunk'), zc])
        if sides[0] is None:
            J['chin'] = J['mouth'] - [0, 0, w * 0.42]  # one smile, which hangs lowest in the middle
    for s in sides:
        t = np.linspace(-1, 1, 9)
        xs = t * w if s is None else (t + 1) / 2 * w * s
        zs = z + (t * t - 1) * w * (0.42 if s is None else 0.26) + (0 if s is None else 0.12 * w * (t + 1) / 2)
        M.tube([[a, F.front(a, b, 'trunk') - 0.0006, b] for a, b in zip(xs + x0, zs)], np.array([0.6, 0.9, 1, 1, 1, 1, 1, 0.9, 0.6]) * 0.0033 * hs, color, 'gloss', 6)


def align_eye(d):
    """Eye axes: local z looks along d, local y stays up."""
    d = d / np.linalg.norm(d)
    x = np.cross([0, 0, 1.0], d)
    x /= np.linalg.norm(x)
    return np.stack([x, np.cross(d, x), d], 1)


def lid():
    """Part of a sphere shell above the eye, opening downwards."""
    n, m = 9, 16
    v, f = [], []
    for i in range(n):
        el = math.radians(52 + (128 - 52) * i / (n - 1))  # tilt over the top of the eye
        for j in range(m + 1):
            az = math.pi * j / m
            v.append([math.cos(az), math.sin(az) * math.sin(el), math.sin(az) * math.cos(el)])
    for i in range(n - 1):
        for j in range(m):
            a = i * (m + 1) + j
            f.append([a, a + 1, a + m + 2, a + m + 1])
    v = np.array(v)
    a, b, c = f[len(f) // 2][:3]
    if np.dot(np.cross(v[b] - v[a], v[c] - v[a]), v[a]) < 0:
        f = [q[::-1] for q in f]
    return v, f


def shell(F, fn, color_fn, M, mat='cloth'):
    v, q = F.mesh(fn)
    if len(v):
        M.add(v, q, color_fn(v), mat)


def hair(M, F, H, hs, hc, color, words, sp, d):
    """A cap of hair around the skull, open at the face, with a swept fringe."""
    text = f"{d.get('description', '')} {words} {d.get('prompt', '')}".lower()
    long = any(w in text for w in ('girl', 'woman', 'mother', 'daughter', 'sister', 'grandmother', 'lady', 'queen', 'princess', 'braid', 'long hair'))

    def fn(p):
        r = (p - hc) / hs
        cap = ellipsoid(p, hc + np.array([0, 0.012, 0.012]) * hs, np.array([0.196, 0.180, 0.176]) * hs)
        wave = 0.010 * np.sin(np.arctan2(r[..., 0], -r[..., 1]) * 7) * hs
        line = (0.052 + 0.10 * np.abs(r[..., 0]) - 0.35 * np.maximum(np.abs(r[..., 0]) - 0.10, 0)) * hs
        opening = smax(p[..., 1] - (hc[1] - 0.020 * hs), p[..., 2] - (hc[2] + line + wave), 0.02)  # below the fringe, in front
        d0 = smax(cap, -opening, 0.014)
        d0 = smax(d0, -(p[..., 2] - (hc[2] - 0.085 * hs)), 0.03)
        for s in ((0.05, 0.10, -0.01), (-0.03, 0.09, 0.03)):  # tufts on top
            d0 = smin(d0, ellipsoid(p, hc + np.array([s[0], -0.03, 0.165]) * hs, np.array([0.055, 0.075, 0.026]) * hs, rot(-14, s[2] * 400, 25)), 0.03)
        if long:
            for sgn in (1, -1):
                d0 = smin(d0, capsule(p, hc + np.array([0.150 * sgn, 0.055, -0.03]) * hs, hc + np.array([0.165 * sgn, 0.030, -0.215]) * hs, 0.050 * hs, 0.026 * hs), 0.02)
        return smax(d0, -(F.dist(p) + 0.006), 0.004)
    shell(F, fn, lambda v: mix(shade(color, -0.25), shade(color, 0.10), smooth(-0.1, 0.18, (v[:, 2] - hc[2]) / hs) * (0.75 + 0.25 * np.sin(np.arctan2(v[:, 0], v[:, 1] - hc[1]) * 18))), M, 'fur')


def has(words, *names):
    return any(re.search(rf'\b{n}s?\b', words) for n in names)


def skirted(words):
    return has(words, 'dress', 'skirt', 'frock', 'lehenga', 'saree', 'sari', 'gown', 'robe')


NAMED = {'red': '#d23b38', 'blue': '#3f74c9', 'sky': '#69b7e8', 'green': '#4d9b57', 'yellow': '#f2c03d', 'orange': '#ef8a35', 'pink': '#ef86a8', 'purple': '#8b62c4', 'violet': '#8b62c4',
         'white': '#f3f0ea', 'black': '#2b2a30', 'brown': '#80543a', 'teal': '#2f9c95', 'gold': '#e2ab3a', 'golden': '#e2ab3a', 'grey': '#8b8f98', 'gray': '#8b8f98', 'cream': '#f0e0c0', 'maroon': '#8a2a3a', 'indigo': '#4c4fa8'}


def color_of(words, names, default):
    """Colour named up to three words before a garment, as in "a red wool scarf"."""
    m = re.search(rf"((?:[a-z-]+ ){{0,3}})\b(?:{'|'.join(names)})s?\b", words)
    named = [NAMED[w] for w in (m.group(1).split() if m else []) if w in NAMED]
    return rgb(named[-1]) if named else default


def clothing(M, F, J, words, color, accent, fat, leg, human):
    torso = lambda p: F.dist(p, ('torso',))
    front = lambda x, z: F.front(x, z, 'trunk')  # clothes lie on the chest, not on an elephant's trunk
    zb, zn = 0.245 + leg, 0.515 + leg
    dark = shade(color, -0.30)
    SCARF, VEST = ('scarf', 'muffler', 'bandana', 'shawl'), ('waistcoat', 'vest', 'jacket')
    wants_scarf = has(words, *SCARF)
    scarf = color_of(words, SCARF, color)
    if has(words, *VEST):
        color = color_of(words, VEST, shade(accent, -0.1) if wants_scarf else color)
        dark = shade(color, -0.30)
    trim = lambda v, lo: mix(color, dark, 1 - smooth(lo + 0.010, lo + 0.014, v[:, 2]))
    if skirted(words):
        def fn(p):
            top = np.maximum(torso(p) - 0.011, zb + 0.06 - p[..., 2])
            r = np.hypot(p[..., 0], p[..., 1] * 1.1)
            t = np.clip((zb + 0.11 - p[..., 2]) / 0.22, 0, 1)
            edge = (0.108 + 0.075 * t) * max(fat, 0.9) + 0.006 * t * np.sin(np.arctan2(p[..., 0], p[..., 1]) * 10)
            cone = np.maximum(np.abs(r - edge) - 0.007, np.abs(p[..., 2] - (zb + 0.0)) - 0.11)
            sleeve = np.maximum(F.dist(p, ('arm',)) - 0.013, np.abs(p[..., 0]) - 0.165)
            return np.maximum(smin(smin(top, cone, 0.02), sleeve, 0.02), p[..., 2] - zn)
        shell(F, fn, lambda v: trim(v, zb - 0.11), M)
    elif human or has(words, 'shirt', 't-shirt', 'coat', 'sweater', 'hoodie', 'kurta', 'tunic'):
        long = 0.09 if has(words, 'kurta', 'tunic', 'coat') else 0.02

        def fn(p):
            sleeve = np.maximum(F.dist(p, ('arm',)) - 0.012, np.abs(p[..., 0]) - 0.215)
            d = smin(F.dist(p, ('torso', 'leg')) - 0.012, sleeve, 0.02)  # with the hips, which are wider than the belly
            hem = np.maximum(ellipsoid(p, [0, 0.004, zb], [0.150 * max(fat, 0.90), 0.122, 0.2]) - 0.004, np.abs(p[..., 2] - zb) - long)
            return np.maximum(smin(d, hem, 0.02), np.maximum(zb - long - p[..., 2], p[..., 2] - zn))
        shell(F, fn, lambda v: trim(v, zb - long), M)
        for i in range(3):
            z = zn - 0.055 - i * 0.055
            M.ball([0, front(0, z) - 0.013, z], [0.0085, 0.005, 0.0085], accent, 'gloss', 2)
    elif not wants_scarf or has(words, *VEST):
        def fn(p):  # waistcoat, open at the front
            gap = 0.020 + 0.20 * np.maximum(p[..., 2] - (zb + 0.13), 0) + 0.10 * np.maximum(zb + 0.05 - p[..., 2], 0)
            d = smax(torso(p) - 0.012, np.maximum(zb + 0.012 - p[..., 2], p[..., 2] - zn + 0.01), 0.008)
            d = smax(d, -np.maximum(np.abs(p[..., 0]) - gap, p[..., 1]), 0.008)
            return smax(d, -(F.dist(p, ('arm',)) - 0.004), 0.006)
        edge = lambda v: np.abs(v[:, 0]) - (0.020 + 0.20 * np.maximum(v[:, 2] - (zb + 0.13), 0) + 0.10 * np.maximum(zb + 0.05 - v[:, 2], 0))
        shell(F, fn, lambda v: mix(trim(v, zb + 0.012), dark, (v[:, 1] < 0) * (1 - smooth(0.008, 0.012, edge(v)))), M)
        for i in range(2):
            z = zb + 0.075 + i * 0.05
            M.ball([0.036, front(0.036, z) - 0.013, z], [0.0095, 0.006, 0.0095], rgb('#f4c95d'), 'gloss', 2)
    if wants_scarf:
        z0 = J['neck'][2] - 0.004
        n = 40
        a = np.linspace(math.pi, 3 * math.pi, n + 1)  # the seam is at the back
        ring = np.stack([np.sin(a) * 0.098 * max(fat, 0.9), -np.cos(a) * 0.090 - 0.004, z0 + 0.012 * np.cos(a * 2) - 0.012 * np.cos(a)], 1)
        ribs = 0.034 + 0.0022 * np.sin(a * 20)
        M.tube(ring, ribs, scarf, 'cloth', 12, caps=False)
        y = lambda z, x: front(x, z) - 0.024
        for x0, dx, L in ((0.040, 0.026, 0.135), (0.018, -0.010, 0.100)):
            zs = np.linspace(z0 - 0.006, z0 - L, 7)
            pts = np.array([[x0 + dx * i / 6, y(z, x0 + dx * i / 6), z] for i, z in enumerate(zs)])
            m0 = Mesh()
            m0.tube(pts, [0.026, 0.026, 0.028, 0.029, 0.030, 0.031, 0.030], scarf, 'cloth', 10)
            v = m0.v[0]
            mid = np.repeat(pts, 10, 0)
            v = mid + (v - mid) * [1, 0.36, 1]
            band = (np.arange(7) >= 5).repeat(10)
            M.add(v, m0.f, np.where(band[:, None], mix(scarf, np.ones(3), np.array(0.75)), scarf), 'cloth')
        M.ball([0.030, front(0.03, z0 - 0.006) - 0.020, z0 - 0.004], [0.032, 0.022, 0.028], shade(scarf, -0.08), 'cloth', 3)
    if has(words, 'hat', 'cap', 'topi'):
        t = J['head_top']
        M.tube([t + [0, 0, -0.030], t + [0, 0, -0.018], t + [0, 0, 0.05], t + [0, 0, 0.062]], [0.095, 0.105, 0.085, 0.05], color, 'cloth', 20)
