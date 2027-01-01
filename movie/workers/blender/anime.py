"""Draws the pictures of one scene of an anime film, and skips those that are already there.
Every picture depends only on its moment, so a stopped scene goes on where it was. Needs Blender 5: the shadows use its Raycast shader."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, 'anime')]
import bpy
from common import WorkerError, main


def run(req):
    if not hasattr(bpy.types, 'ShaderNodeRaycast'):
        raise WorkerError(f'Anime films need Blender 5.1 or newer, and this is {bpy.app.version_string}')
    import style
    from motion import Actor
    from play import build
    shots, fps, count, out = req['shots'], req['fps'], req['count'], req['out']
    style.SIZE[:] = [req['width'], req['height'], req.get('samples', 20)]
    Actor.voice = req.get('voice') or []
    os.makedirs(out, exist_ok=True)
    wanted = req.get('only') if req.get('only') is not None else range(count)
    todo = [n for n in wanted if req.get('check') or not os.path.exists(f'{out}/f{n:06d}.png')]
    now, draw, made = None, None, 0
    for n in todo:
        t = n / fps
        shot = next((s for s in reversed(shots) if s['from'] <= t + 1e-6), shots[0])
        if shot is not now:
            style.stage()
            now, draw = shot, build(shot)
        draw(t)
        bpy.context.view_layer.update()
        if not req.get('check'):
            path, part = f'{out}/f{n:06d}.png', f'{out}/part.png'
            bpy.context.scene.render.filepath = part
            bpy.ops.render.render(write_still=True)
            os.replace(part, path)
        made += 1
        print(f'DREW {made} {len(todo)}', flush=True)
    return {'made': made, 'kept': count - len(todo), 'device': bpy.context.scene.cycles.device if todo else ''}


main(run)
