#!/usr/bin/env python3
"""Join rendered frames and a sound mix into an H.264 MP4. Refuses when a frame is missing or damaged.
   assemble-video.py projects/x/scenes/movie.v1.json --frames projects/x/renders/frames --out film.mp4 [--audio mix.wav] [--no-subtitles] [--height 360]"""
import argparse
import json
import os

from studio import movie_of, node


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('movie')
    p.add_argument('--frames', required=True)
    p.add_argument('--out', required=True)
    p.add_argument('--audio', help='one finished mix for the whole film; without it the video is silent')
    p.add_argument('--no-subtitles', action='store_true')
    p.add_argument('--height', type=int, help='the height used for the render, when it was not that of the film')
    p.add_argument('--fps', type=int, choices=[24, 30], default=24, help='for a single scene file')
    p.add_argument('--force', action='store_true', help='replace an existing file')
    o = p.parse_args()
    if os.path.exists(o.out) and not o.force:
        p.error(f'{o.out} already exists; choose another name or add --force')
    if o.audio and not os.path.isfile(o.audio):
        p.error(f'{o.audio} does not exist')
    movie = movie_of(o.movie, o.fps)
    if o.height:
        movie['width'], movie['height'] = round(o.height * movie['width'] / movie['height'] / 2) * 2, o.height
    out = os.path.abspath(o.out)
    info = node({'mode': 'encode', 'movie': movie, 'frames': os.path.abspath(o.frames), 'out': out, 'audio': os.path.abspath(o.audio) if o.audio else None, 'subtitles': not o.no_subtitles})
    print(json.dumps({'file': out, **info[-1]['video']}, indent=2))


if __name__ == '__main__':
    main()
