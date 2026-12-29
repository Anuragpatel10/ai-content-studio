#!/usr/bin/env python3
"""Check a whole project folder: models used by the newest scene and movie files, every GLB, gaps in versions, and missing frames.
   validate-assets.py projects/rabbit-adventure [--no-frames]
Prints JSON. Exit code 0 = nothing is broken, 1 = there are errors."""
import argparse
import glob
import importlib.util
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('validate_glb', os.path.join(HERE, 'validate-glb.py'))
glb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(glb)
VERSION = re.compile(r'^(.+)\.v(\d+)\.(\w+)$')


def complete_png(path, size):
    try:
        with open(path, 'rb') as f:
            head = f.read(24)
            f.seek(-8, os.SEEK_END)
            tail = f.read(4)
    except OSError:
        return False
    return head[:8] == b'\x89PNG\r\n\x1a\n' and tail == b'IEND' and (int.from_bytes(head[16:20], 'big'), int.from_bytes(head[20:24], 'big')) == size


def newest(files):
    best = {}
    for f in files:
        m = VERSION.match(os.path.basename(f))
        if m and int(m[2]) > best.get(m[1], (0, ''))[0]:
            best[m[1]] = (int(m[2]), f)
    return {k: v[1] for k, v in best.items()}


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('project')
    p.add_argument('--no-frames', action='store_true', help='do not look at rendered frames')
    o = p.parse_args()
    root = os.path.realpath(o.project)
    if not os.path.isdir(root):
        sys.exit(f'{o.project} is not a folder')
    errors, warnings = [], []
    seen = {}
    for f in sorted(glob.glob(os.path.join(glob.escape(root), '**', '*.glb'), recursive=True)):
        rel = os.path.relpath(f, root)
        seen[rel] = r = glb.inspect(f)
        errors += [f'{rel}: {e}' for e in r['errors']]
    versions = {}
    for d, _, names in os.walk(root):
        if os.path.relpath(d, root).startswith('renders'):
            continue
        for n in names:
            m = VERSION.match(n)
            if m:
                versions.setdefault(os.path.relpath(os.path.join(d, m[1]), root), set()).add(int(m[2]))
    for name, v in versions.items():
        gaps = sorted(set(range(1, max(v) + 1)) - v)
        if gaps:
            warnings.append(f"{name}: version {', '.join(map(str, gaps))} is missing; versions should never be deleted")
    films = newest(glob.glob(os.path.join(glob.escape(root), 'scenes', '*.json')))
    used, frames = set(), None
    for name, f in films.items():
        try:
            with open(f, encoding='utf8') as h:
                data = json.load(h)
        except ValueError as e:
            errors.append(f'{os.path.basename(f)}: not valid JSON ({e})')
            continue
        for s in data.get('scenes', [data]):
            for kind, items in (('environment', [s['environment']]), ('character', s['characters']), ('prop', s['props'])):
                for x in items:
                    used.add(x['model'])
                    full = os.path.realpath(os.path.join(root, x['model']))
                    if not full.startswith(root + os.sep):
                        errors.append(f"{name}: {x['id']} points outside the project ({x['model']})")
                    elif not os.path.isfile(full):
                        errors.append(f"{name}: the model of {x['id']} is missing ({x['model']})")
                    elif kind == 'character':
                        need = {a['animation'] for shot in s['shots'] for a in shot['actors'] if a['id'] == x['id']}
                        have = {c['name'] for c in seen.get(x['model'], {}).get('clips', [])}
                        errors += [f"{name}: {x['id']} has no \"{c}\" clip" for c in sorted(need - have)]
        if name == 'movie' and not o.no_frames:
            count = int(sum(s['duration'] for s in data['scenes']) * data['fps'] + 0.5)
            folder = os.path.join(root, 'renders', 'frames')
            gone = [n for n in range(count) if not complete_png(os.path.join(folder, f'f{n:06d}.png'), (data['width'], data['height']))]
            frames = {'expected': count, 'missing': len(gone), 'first': gone[:10]}
            if gone and len(gone) < count:
                errors.append(f'{len(gone)} of {count} frames are missing or damaged, starting with {gone[0]}')
            elif gone:
                warnings.append('Nothing is rendered yet')
    errors = list(dict.fromkeys(errors))
    print(json.dumps({'project': root, 'ok': not errors, 'errors': errors, 'warnings': warnings, 'models': len(seen), 'modelsInUse': sorted(used), 'sceneFiles': sorted(os.path.basename(f) for f in films.values()), 'frames': frames}, indent=2, ensure_ascii=False))
    sys.exit(1 if errors else 0)


if __name__ == '__main__':
    main()
