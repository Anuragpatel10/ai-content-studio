#!/usr/bin/env python3
"""Clean a model in Blender, and optionally give it a skeleton and clips. The input file is never changed.
   process-model.py rabbit.glb --out work/ [--triangles 30000] [--texture 1024] [--height 1.0] [--rig biped|bird] [--clips idle,walk] [--preview]
Writes <name>.processed.glb and <name>.optimized.glb, then <name>.rigged.glb, <name>.animated.glb and <name>.png. Prints JSON."""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile

from studio import repo


def blender_path(root):
    for f in (os.environ.get('BLENDER_BIN'), os.path.join(root, '.tools', 'blender', 'blender'), shutil.which('blender')):
        if f and os.path.isfile(f):
            return f
    sys.exit('Blender was not found. Install Blender 4.2 or newer, or set BLENDER_BIN.')


def run(root, worker, request, timeout):
    env = dict(os.environ)
    libs = os.path.join(root, '.tools', 'syslibs', 'usr', 'lib', 'x86_64-linux-gnu')
    if os.path.isdir(libs):
        env['LD_LIBRARY_PATH'] = ':'.join(filter(None, [libs, env.get('LD_LIBRARY_PATH')]))
    with tempfile.TemporaryDirectory() as tmp:
        req, res = os.path.join(tmp, 'req.json'), os.path.join(tmp, 'res.json')
        with open(req, 'w', encoding='utf8') as f:
            json.dump(request, f)
        script = os.path.join(root, 'movie', 'workers', 'blender', f'{worker}.py')
        try:
            p = subprocess.run([blender_path(root), '-b', '--factory-startup', '--python-exit-code', '1', '--python', script, '--', req, res], env=env, capture_output=True, text=True, timeout=timeout)
        except subprocess.TimeoutExpired:
            sys.exit(f'{worker}: Blender took longer than {timeout} s')
        if not os.path.isfile(res):
            sys.exit(f'{worker}: Blender stopped (exit code {p.returncode}) without a result: {(p.stderr or p.stdout).strip()[-600:]}')
        with open(res, encoding='utf8') as f:
            out = json.load(f)
    if not out['ok']:
        sys.exit(f"{worker}: {out['error']}")
    for w in out.get('warnings', []):
        print(f'{worker}: {w}', file=sys.stderr)
    return out


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('input')
    p.add_argument('--out', required=True, help='folder for the results')
    p.add_argument('--triangles', type=int, default=30000)
    p.add_argument('--texture', type=int, default=1024)
    p.add_argument('--height', type=float, help='scale to this height in metres (generated models come in any size)')
    p.add_argument('--rig', choices=['biped', 'bird'])
    p.add_argument('--clips', default='', help='needs --rig, or a model that already has a skeleton')
    p.add_argument('--preview', action='store_true')
    p.add_argument('--timeout', type=int, default=900, help='seconds for each Blender step')
    o = p.parse_args()
    root, src, folder = repo(), os.path.abspath(o.input), os.path.abspath(o.out)
    os.makedirs(folder, exist_ok=True)
    name = os.path.splitext(os.path.basename(src))[0]
    at = lambda what: os.path.join(folder, f'{name}.{what}')
    steps = {'process': run(root, 'process_model', {'input': src, 'processed': at('processed.glb'), 'optimized': at('optimized.glb'), 'targetTriangles': o.triangles, 'textureSize': o.texture, **({'height': o.height} if o.height else {})}, o.timeout)}
    last = at('optimized.glb')
    if o.rig:
        steps['rig'] = run(root, 'rig', {'input': last, 'out': at('rigged.glb'), 'kind': o.rig}, o.timeout)
        last = at('rigged.glb')
    if o.clips:
        steps['animate'] = run(root, 'animate', {'input': last, 'out': at('animated.glb'), 'clips': o.clips.split(',')}, o.timeout)
        last = at('animated.glb')
    if o.preview:
        steps['preview'] = run(root, 'preview', {'input': last, 'out': at('png'), 'size': 512, **({'clip': o.clips.split(',')[0], 'frame': 6} if o.clips else {})}, o.timeout)
    print(json.dumps({'result': last, 'steps': steps}, indent=2, ensure_ascii=False))


if __name__ == '__main__':
    main()
