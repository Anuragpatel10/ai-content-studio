# Blender processing

Workers are in `movie/workers/blender`. Each reads a JSON request and always writes a JSON result with `ok`, `error` and `warnings`:

```bash
blender -b --factory-startup --python-exit-code 1 --python movie/workers/blender/rig.py -- request.json result.json
```

| Worker | Request |
|---|---|
| `procedural.py` | `kind: "character"`, `design`, `out` · `kind: "environment"`, `design`, `seed`, `out` · `kind: "prop"`, `prop`, `color`, `out` |
| `process_model.py` | `input`, `processed`, `optimized`, `targetTriangles`, `textureSize`, `height?` |
| `rig.py` | `input`, `out`, `kind: "biped" \| "bird"`, `landmarks?` |
| `animate.py` | `input`, `out`, `clips` (see `templates/animation.json`) |
| `preview.py` | `input`, `out`, `size`, `clip?`, `frame?`, `angle?`, `camera?` |

`scripts/process-model.py` chains them outside the server.

- **Processing** removes loose parts and doubles, fixes normals, adds missing UVs, then writes a full `processed` and a light `optimized` file. The original is never changed.
- **Budget:** 30,000 triangles and 1024 px textures per character. A set stays under about 150,000 triangles; the check refuses 400,000.
- **Give `height` for generated models.** They come in any size. The kit already uses metres.
- Models stand on the ground at the origin and look along +Z in the GLB (-Y in Blender).
- Blender is found through `BLENDER_BIN`, `.tools/blender`, then the PATH.
- Read the report. Automatic clean-up is not a retopology: thin parts can vanish at a low triangle target, and hard edges can soften.
