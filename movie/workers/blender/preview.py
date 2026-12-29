"""Renders one still of a GLB to PNG on the CPU, so a person or the quality agent can look at it."""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from mathutils import Vector
from common import WorkerError, bounds, load, main, meshes


def run(req):
    objs = load(req['input'])
    arm = next((o for o in objs if o.type == 'ARMATURE'), None)
    warnings = []
    frame = 0
    if req.get('clip'):
        tracks = {t.name: t for t in (arm.animation_data.nla_tracks if arm and arm.animation_data else [])}
        track = tracks.get(req['clip']) or next((t for n, t in tracks.items() if n.split('_')[0] == req['clip']), None)
        if not track:
            raise WorkerError(f'The model has no "{req["clip"]}" animation')
        arm.animation_data.action = None
        for t in tracks.values():
            t.mute = t != track
        frame = int(req.get('frame', 0))
    sc = bpy.context.scene
    sc.frame_set(frame)
    lo, hi = bounds(meshes(objs))
    size = req.get('size', 512)
    w, h = size if isinstance(size, (list, tuple)) else (size, size)
    cam = bpy.data.cameras.new('cam')
    cam.clip_end = 500
    co = bpy.data.objects.new('cam', cam)
    sc.collection.objects.link(co)
    if req.get('camera'):  # glTF coordinates
        p, t = req['camera']['position'], req['camera']['target']
        pos, target = Vector((p[0], -p[2], p[1])), Vector((t[0], -t[2], t[1]))
        cam.lens = req['camera'].get('focalLength', 35)
    else:
        target = Vector((lo + hi) / 2)
        a = math.radians(req.get('angle', 25))
        r = float(np.linalg.norm(hi - lo)) / 2
        cam.lens = 60
        pos = target + Vector((math.sin(a), -math.cos(a), 0.18)).normalized() * r / math.sin(cam.angle / 2) * 1.02
    co.location = pos
    co.rotation_euler = (target - pos).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = co
    for rot, power, color in (((50, 0, 35), 3.2, (1, 0.93, 0.82)), ((65, 0, -60), 0.9, (0.75, 0.85, 1)), ((-60, 0, 180), 1.4, (1, 0.9, 0.8))):
        l = bpy.data.lights.new('sun', 'SUN')
        l.energy, l.color, l.angle = power, color, 0.1
        lo_ = bpy.data.objects.new('sun', l)
        lo_.rotation_euler = [math.radians(x) for x in rot]
        sc.collection.objects.link(lo_)
    sc.world = bpy.data.worlds.new('world')
    sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.72, 0.9, 1)
    sc.world.node_tree.nodes['Background'].inputs[1].default_value = 0.65
    sc.render.engine = 'CYCLES'  # needs no display
    sc.cycles.samples = int(req.get('samples', 16))
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 3
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = 6
    sc.view_settings.view_transform = 'Standard'
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.render.image_settings.file_format = 'PNG'
    sc.render.filepath = req['out']
    bpy.ops.render.render(write_still=True)
    return {'out': req['out'], 'warnings': warnings}


main(run)
