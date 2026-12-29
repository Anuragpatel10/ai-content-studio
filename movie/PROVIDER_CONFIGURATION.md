# Providers and settings

Settings go in `server/.env`; the server, the CLI and extra workers all read it. Restart after a change. **3D movies > Agents** shows what is ready.

**Tested only against fake servers that follow the real protocols: ComfyUI, Hunyuan3D, TRELLIS and Tripo.** None of them has been run for real with this studio yet.

## Which provider is used

| Setting | `auto` (default) picks | Can be set to |
|---|---|---|
| `MOVIE_IMAGE_PROVIDER` | ComfyUI if it runs, then Claude, then the colour card | `comfyui`, `claude`, `card` |
| `MOVIE_MODEL3D_PROVIDER` | Hunyuan3D if it runs, then TRELLIS, then the kit | `hunyuan3d`, `trellis`, `tripo`, `procedural` |
| `MOVIE_VOICE_PROVIDER` | (default `studio`) | `studio`, `command`, `none` |
| `MOVIE_LLM` | (default `claude`) | `claude`, `off` |

A provider you name is never replaced by another one; if it is not ready, the task fails and says why. `auto` never picks Tripo, because it costs money.

Only characters go through image-to-3D. Sets and props are always built in Blender. An image-to-3D model refuses colour cards as input.

## Claude

Uses Claude Code with your own sign-in, through the same `writer.js` as the rest of the studio (`CLAUDE_MODEL`, `CLAUDE_BIN`). Calls count towards your usage limits. The dashboard counts calls, not their price.

## ComfyUI

Install it by [its guide](https://docs.comfy.org/installation/manual_install) and put a checkpoint in `ComfyUI/models/checkpoints`. Start it with `python main.py`; it listens on `127.0.0.1:8188`.

| Setting | Default | |
|---|---|---|
| `COMFYUI_URL` | `http://127.0.0.1:8188` | |
| `COMFYUI_CHECKPOINT` | first one installed | File name |
| `COMFYUI_STEPS`, `COMFYUI_CFG` | 28, 6.5 | |
| `COMFYUI_VRAM_GB` | 6 | Free memory to wait for |
| `COMFYUI_REMOTE` | off | `1` if it runs on another computer |
| `COMFYUI_WORKFLOWS` | `movie/workflows` | Folder with your own `txt2img.json` and `reference.json` |
| `COMFYUI_POLL_MS` | 1000 | |

The templates use built-in nodes only. The first view is made from text, and the others start from that picture (image to image), which keeps colours but copies a character only roughly. For better likeness, supply your own `reference.json`, for example with IP-Adapter nodes. Export it in API format and use these placeholders: `{{checkpoint}} {{prompt}} {{negative}} {{width}} {{height}} {{seed}} {{steps}} {{cfg}} {{variations}} {{denoise}} {{reference}}`.

## Hunyuan3D

Made for `api_server.py` of [Hunyuan3D-2](https://github.com/Tencent/Hunyuan3D-2):

```bash
python api_server.py --host 127.0.0.1 --port 8081        # add --enable_tex for textures
```

Pass `--host`; its default listens on all networks. It takes one picture, so only the front view is used.

| Setting | Default | |
|---|---|---|
| `HUNYUAN3D_URL` | `http://127.0.0.1:8081` | |
| `HUNYUAN3D_STEPS`, `HUNYUAN3D_OCTREE` | 5, 256 | Steps and mesh detail |
| `HUNYUAN3D_TEXTURE` | off | `1` needs `--enable_tex` and much more memory |
| `HUNYUAN3D_VRAM_GB`, `HUNYUAN3D_REMOTE` | 6, off | |
| `HUNYUAN3D_API_KEY` | none | Only for a server that asks for a key |
| `HUNYUAN3D_TIMEOUT_MIN` | 20 | Longest wait for one model |

The server of **Hunyuan3D-2.1** works too. If you start it with a key (`HY3D_API_KEY`), put the same key in `HUNYUAN3D_API_KEY`. The studio finds it through `/health`.

## TRELLIS

Made for [trellis-stable-projectorz](https://github.com/IgorAherne/trellis-stable-projectorz), which has a one-click installer for Windows and steps for a manual install. Start its API server (`run-fp16.bat`, or `python api_spz/main_api.py`), by default on port 7960. It uses the front, side and back views.

`TRELLIS_URL` (default `http://127.0.0.1:7960`), `TRELLIS_VRAM_GB` (7), `TRELLIS_REMOTE` (off).

## Tripo (paid cloud)

```
MOVIE_MODEL3D_PROVIDER=tripo
TRIPO_API_KEY=
```

Uses the [v3 API](https://developers.tripo3d.com/en/docs/generation-image-to-model/standard) with several views. Your pictures are uploaded to Tripo, and every model costs credits, also when you redo one. The credits are added to the film. `TRIPO_MODEL` (default `v3.5-20261108`) and `TRIPO_URL` can be changed.

## Voices

- `studio`: Supertonic 3 on this computer, Hindi and English. Downloads 145 MB on first use. The narrator is Asha; characters get Neel, Mohan and Asha in turn.
- `command`: any program that writes a 16-bit WAV file. No shell is involved:

  ```
  MOVIE_VOICE_COMMAND='["my-tts","--voice","{voice}","--out","{out}","{text}"]'
  ```
- `none`: subtitles only.

Effects, ambience and music are made by code. There is no provider for them.

## Other settings

| Setting | Default | |
|---|---|---|
| `MOVIE_PROJECTS_DIR` | `projects` | Where films are kept |
| `RABBITMQ_URL` | empty | Empty: the queue runs in the server |
| `MOVIE_LANE_LLM`, `_CPU`, `_GPU`, `_BLENDER`, `_RENDER` | 3, 3, 1, 1, 1 | Tasks at once, per process |
| `MOVIE_VRAM_RESERVE_GB` | 0.7 | |
| `BLENDER_BIN`, `FFMPEG_BIN`, `MOVIE_CHROME` | found automatically | |
| `MOVIE_GL`, `MOVIE_RENDER_WORKERS` | `auto`, automatic | See [THREEJS_RENDERING.md](THREEJS_RENDERING.md) |
| `MOVIE_LOG` | off | `1` prints the production log as JSON lines |

`LOCAL_DB_PORT` (27027) and `MONGODB_URI` are shared with the server. `VOICE_ENGINE=silent` is for tests only.

## Adding a provider

- Images: implement `ImageProvider` in `src/providers/image.ts` and add it to `IMAGE_PROVIDERS`.
- 3D: implement `ImageTo3DProvider` in `src/providers/model3d.ts` and add it to `MODEL_PROVIDERS`.
- Say truthfully in `usesGpu()` and `capabilities` or `multiView` what it does, and write the `label` people will read.
