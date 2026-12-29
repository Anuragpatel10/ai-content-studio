"""Builds labelled stand-in assets in real 3D geometry when no image-to-3D model is available: characters, places and props."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from common import WorkerError, main, meshes, save, triangles
from make_character import character
from make_environment import environment
from make_prop import prop


def run(req):
    kind = req.get('kind')
    if kind == 'character':
        extra = character(req['design'])
    elif kind == 'environment':
        extra = environment(req['design'], int(req.get('seed', 1)))
    elif kind == 'prop':
        extra = prop(req['prop'], req.get('color') or '#f2a541')
    else:
        raise WorkerError(f'Unknown kind "{kind}"')
    save(req['out'])
    objs = meshes()
    return {'out': req['out'], 'procedural': True, 'triangles': triangles(objs), 'objects': len(objs), 'meshes': len({o.data.name for o in objs}), **extra}


main(run)
