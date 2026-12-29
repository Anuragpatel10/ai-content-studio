# Image to 3D

`MOVIE_MODEL3D_PROVIDER` = `auto` (default), `hunyuan3d`, `trellis`, `tripo` or `procedural`. `auto` uses a running Hunyuan3D or TRELLIS server, otherwise the built-in kit. It never chooses Tripo, because that costs credits.

| Provider | Views | Runs | Settings |
|---|---|---|---|
| Hunyuan3D 2 / 2.1 (`api_server.py`) | one | local or remote | `HUNYUAN3D_URL` (`:8081`), `HUNYUAN3D_REMOTE`, `HUNYUAN3D_TEXTURE=1`, `HUNYUAN3D_OCTREE`, `HUNYUAN3D_STEPS`, `HUNYUAN3D_VRAM_GB`, `HUNYUAN3D_API_KEY`, `HUNYUAN3D_TIMEOUT_MIN` |
| TRELLIS (`trellis-stable-projectorz`) | several | local or remote | `TRELLIS_URL` (`:7960`), `TRELLIS_REMOTE`, `TRELLIS_VRAM_GB` |
| Tripo v3 | several | paid cloud | `TRIPO_API_KEY`, `TRIPO_MODEL` |
| Model kit | the design, no picture | Blender | none |

## Limits to tell the person about
- One picture does not show the back. The model invents it. Use several views for a hero.
- Generated meshes have uneven triangles, often joined limbs or floating pieces, and no skeleton. Cleaning helps; a mesh with arms fused to the body cannot be rigged well. Make a new picture in A-pose.
- **8 GB of video memory:** small shape models usually fit, texture generation often does not. The adapter refuses a job that needs more than the card has, and waits when memory is in use. The `*_VRAM_GB` values are estimates to adjust.
- Check the licence of the model before commercial use.

## Sets and props
They are always built from separate geometry (terrain, plants, water, sky), never as one generated mesh: that would break as soon as the camera moves. They are procedural and labelled so.

## Add a provider
Implement `ImageTo3DProvider` in `movie/src/providers/model3d.ts`: `status`, `generateModel`, `generateMultiViewModel` (both return a job id), `getJobStatus`, `downloadModel`, `validateModel`. Add it to `MODEL_PROVIDERS`, and test it against a fake server as in `movie/test/providers.test.ts`.
