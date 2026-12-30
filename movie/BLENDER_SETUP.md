# Blender

Tested with Blender 4.5.18 LTS on Linux. The workers need nothing besides Blender: numpy and openvdb come with it.

## Install

Portable, without root:

```bash
mkdir -p .tools/dl && cd .tools/dl
curl -fLO https://download.blender.org/release/Blender4.5/blender-4.5.18-linux-x64.tar.xz
curl -fL  https://download.blender.org/release/Blender4.5/blender-4.5.18.sha256 | grep linux-x64 | sha256sum -c -
tar -xf blender-4.5.18-linux-x64.tar.xz && mv blender-4.5.18-linux-x64 ../blender
```

The studio looks in this order: `BLENDER_BIN`, `.tools/blender`, the `PATH`, `/usr/local/bin`, `/snap/bin`, and on Windows `C:\Program Files\Blender Foundation\` (newest first). In WSL, use a Linux Blender.

If it does not start, look for missing libraries: `ldd .tools/blender/blender | grep 'not found'`, then see "Without root" in [INSTALLATION.md](INSTALLATION.md).

## Workers

`src/blender.ts` runs one script per job and reads its JSON result:

```bash
. .tools/env.sh
.tools/blender/blender -b --factory-startup --python-exit-code 1 --python movie/workers/blender/<worker>.py -- request.json result.json
```

The result always has `ok`, `error` and `warnings`. Warnings go to the production log.

| Worker | Request | Does |
|---|---|---|
| `procedural.py` | `kind` (`character`, `environment`, `prop`), `design` or `prop`, `color`, `seed`, `out` | Builds models from code |
| `process_model.py` | `input`, `processed`, `optimized`, `targetTriangles`, `textureSize`, `height` | Cleans the mesh and normals, adds missing UVs, reduces triangles and textures. Reports before and after |
| `rig.py` | `input`, `out`, `landmarks`, `kind` | Keeps a usable skeleton, otherwise builds one and weights the skin, at most four bones per vertex |
| `animate.py` | `input`, `out`, `clips` | Adds looping clips: idle, walk, run, jump, talk, look, sit, dance, wave, point, clap, cheer, laugh, sad, surprised, sleep, nod, and `wave_r` (the same wave with the right arm) |
| `preview.py` | `input`, `out`, `clip`, `frame`, `size`, `angle`, `samples`, `camera` | Draws one picture on the CPU |

Files are glTF: metres, Y up, facing +Z, standing at the origin. Inside Blender that is Z up, facing −Y.

## Limits

- Models are cleaned and reduced, not retopologised.
- The kit gives joint positions with its models. For AI models they are estimated from the shape, which works for a figure standing upright with its arms away from its body. The log says when it was estimated; check the animation preview before you approve.
- Skeletons are for two-legged figures. Animals stand upright.
- Holes that an image-to-3D model leaves in a surface are reported, not repaired.
