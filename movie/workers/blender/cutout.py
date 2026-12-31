"""Cuts a figure out of a picture with a plain background, and saves it with transparency. The colour of the background is read from the edge."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from common import WorkerError, main, smooth


def spread(seed, free):
    """Everything in `free` that hangs together with `seed`."""
    on = seed & free
    while True:
        n = on.copy()
        for axis in (0, 1):  # whole runs at once, in all four directions
            for flip in (False, True):
                a = np.flip(n, axis) if flip else n
                f = np.flip(free, axis) if flip else free
                a, f = (a.T, f.T) if axis == 0 else (a, f)
                k = np.arange(a.shape[1])
                last_on = np.maximum.accumulate(np.where(a, k, -1), 1)
                last_wall = np.maximum.accumulate(np.where(f, -1, k), 1)
                a = f & (last_on > last_wall)
                a = a.T if axis == 0 else a
                n |= np.flip(a, axis) if flip else a
        if (n == on).all():
            return on
        on = n


def run(req):
    im = bpy.data.images.load(req['input'])
    w, h = im.size
    px = np.empty(w * h * 4, 'f')
    im.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)
    warnings = []
    if (px[..., 3] < 0.05).mean() > 0.1:  # it is cut out already
        inside = px[..., 3]
    else:
        rgb = px[..., :3]
        edge = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
        key = np.median(edge, 0)
        if key.max() - key.min() > 0.35:  # a strong colour: compare the hue, so that a shadow on it goes too
            pure = key - key.min()
            pure = pure / np.linalg.norm(pure)
            c = rgb - rgb.min(2, keepdims=True)
            strength = np.linalg.norm(c, axis=2)
            like = (c @ pure) / np.maximum(strength, 1e-4)
            # A white figure takes on a little of the colour in its shadows. The background has much more of it, also where it is dark.
            pure_part = c.max(2) / np.maximum(rgb.max(2), 1e-4)
            back = (like > 0.93) & (strength > 0.12) & (pure_part > 0.72 * (key.max() - key.min()) / key.max())
        else:
            back = np.linalg.norm(rgb - key, axis=2) < 0.12
        seed = np.zeros((h, w), bool)
        seed[0], seed[-1], seed[:, 0], seed[:, -1] = True, True, True, True
        away = spread(seed, back)
        # Closed gaps, such as between an arm and the body, are background too when they are large and of its colour
        holes = back & ~away & (np.linalg.norm(rgb - key, axis=2) < 0.35)  # not the shadows of a white figure
        core = holes.copy()
        for _ in range(4):
            core[1:-1, 1:-1] = core[1:-1, 1:-1] & core[:-2, 1:-1] & core[2:, 1:-1] & core[1:-1, :-2] & core[1:-1, 2:]
        if key.max() - key.min() > 0.35:
            away |= spread(core, holes)
        figure = ~away
        middle = np.zeros((h, w), bool)
        middle[int(h * 0.35):int(h * 0.65), int(w * 0.4):int(w * 0.6)] = True
        figure = spread(middle, figure)  # without crumbs
        share = float(figure.mean())
        if not 0.04 < share < 0.85:
            raise WorkerError(f'The figure could not be cut out of its background: it would fill {share:.0%} of the picture')
        a = figure.astype('f')
        for _ in range(2):  # one pixel inwards, and a soft edge
            m = a.copy()
            m[1:-1, 1:-1] = (a[1:-1, 1:-1] * 2 + a[:-2, 1:-1] + a[2:, 1:-1] + a[1:-1, :-2] + a[1:-1, 2:]) / 6
            a = m
        inside = smooth(0.55, 0.95, a)
        if key.max() - key.min() > 0.35:  # light from the background colours the figure too: such places become grey
            grey = rgb.max(2, keepdims=True)
            px[..., :3] = rgb + (grey - rgb) * smooth(0.80, 0.95, like)[..., None]
        if figure[:3].any() or figure[-3:].any() or figure[:, :3].any() or figure[:, -3:].any():
            warnings.append('The figure touches the edge of the picture, so a part of it may be missing')
    out = bpy.data.images.new('out', w, h, alpha=True)
    out.alpha_mode = 'STRAIGHT'
    px[..., 3] = inside
    out.pixels.foreach_set(px.ravel())
    out.filepath_raw = req['out']
    out.file_format = 'PNG'
    out.save()
    return {'out': req['out'], 'share': round(float((inside > 0.5).mean()), 3), 'warnings': warnings}


main(run)
