"""Shared by the skill's scripts: finds the movie studio and talks to its renderer. Standard library only."""
import json
import os
import subprocess
import sys


def repo():
    here = os.environ.get('MOVIE_REPO') or os.path.dirname(os.path.abspath(__file__))
    while not os.path.isfile(os.path.join(here, 'movie', 'src', 'render.ts')):
        up = os.path.dirname(here)
        if up == here:
            sys.exit('The movie studio was not found. Set MOVIE_REPO to its folder.')
        here = up
    return here


def movie_of(path, fps=24, height=720):
    """A Movie file as it is; one scene file (SceneConfig) is wrapped into a film of one scene."""
    try:
        with open(path, encoding='utf8') as f:
            data = json.load(f)
    except (OSError, ValueError) as e:
        sys.exit(f'{path} could not be read: {e}')
    if 'scenes' in data:
        return data
    return {'title': data.get('title', 'Scene'), 'fps': fps, 'height': height, 'width': round(height * 16 / 9 / 2) * 2, 'scenes': [data], 'subtitles': []}


def node(request):
    """Run the bridge, show progress on stderr, and return its last result. Ends the program on an error."""
    root = repo()
    glue = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'render-glue.mjs')
    p = subprocess.Popen(['node', glue], cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    p.stdin.write(json.dumps({'repo': root, **request}))
    p.stdin.close()
    results, error = [], None
    try:
        for line in p.stdout:
            try:
                m = json.loads(line)
            except ValueError:
                print(line.rstrip(), file=sys.stderr)
                continue
            if 'progress' in m:
                x = m['progress']
                print(f"{x['sceneId']}: {x['done']}/{x['total']} frames, {x['secPerFrame']:.2f} s each", file=sys.stderr)
            elif 'log' in m:
                print(m['log'], file=sys.stderr)
            elif 'error' in m:
                error = m['error']
            else:
                results.append(m)
        code = p.wait()
    except KeyboardInterrupt:
        p.terminate()
        p.wait()
        sys.exit(130)
    if error or code:
        sys.exit(error or f'node stopped with exit code {code}')
    return results
