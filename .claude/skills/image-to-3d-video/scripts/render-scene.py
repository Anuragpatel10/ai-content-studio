#!/usr/bin/env python3
"""Render a film or scene file to PNG frames with the Three.js engine. Continues where an interrupted render stopped.
   render-scene.py projects/x/scenes/movie.v1.json --project projects/x [--scene scene-1] [--frames DIR] [--height 360] [--stills 1,3.5] [--workers 1]
A single scene file (SceneConfig) works too; it becomes a film of one scene. Model paths are relative to --project."""
import argparse
import json
import os

from studio import movie_of, node


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('movie')
    p.add_argument('--project', required=True, help='project folder that holds the models')
    p.add_argument('--scene', help='only this scene id')
    p.add_argument('--frames', help='where the frames go (default: renders/frames in the project; with another size or --stills: a folder of its own)')
    p.add_argument('--height', type=int, help='another size, such as 360 for a quick look')
    p.add_argument('--fps', type=int, choices=[24, 30], default=24, help='for a single scene file')
    p.add_argument('--stills', help='only draw these moments, in seconds of the film')
    p.add_argument('--workers', type=int, default=1, help='browsers at the same time, about 1 GB of memory each')
    o = p.parse_args()
    movie, project = movie_of(o.movie, o.fps), os.path.abspath(o.project)
    resized = bool(o.height and o.height != movie['height'])
    if resized:
        movie['width'], movie['height'] = round(o.height * movie['width'] / movie['height'] / 2) * 2, o.height
    sub = 'stills' if o.stills else f"frames-{movie['height']}p" if resized else 'frames'
    frames = os.path.abspath(o.frames or os.path.join(project, 'renders', sub))
    request = {'mode': 'stills', 'times': [float(t) for t in o.stills.split(',')]} if o.stills else {'mode': 'render', 'scene': o.scene, 'workers': o.workers}
    if o.scene and not any(s['sceneId'] == o.scene for s in movie['scenes']):
        p.error(f'there is no scene "{o.scene}" in this film')
    print(json.dumps({'frames': frames, 'results': node({**request, 'movie': movie, 'project': project, 'frames': frames})}, indent=2))


if __name__ == '__main__':
    main()
