# Settings

Most settings are in the app: under **System**, **Overnight**, **Ideas**, **AI Voice Studio > Settings** and **AI studio > Providers**. For the rest, copy [server/.env.example](../server/.env.example) to `server/.env`. Every line is optional. The server, the terminal commands and extra workers read it, so restart them after a change.

[General](#general) · [AI Voice Studio](#ai-voice-studio) · [AI studio](#ai-studio)

## General

| Variable | Default | Purpose |
|---|---|---|
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/content_studio` | Another database |
| `PORT`, `HOST` | `4000`, `127.0.0.1` | Where the server listens. Add a login before changing `HOST` |
| `CLAUDE_MODEL` | `claude-opus-5-6` | Claude's default model |
| `CLAUDE_BIN`, `CODEX_BIN` | found automatically | Where the AI commands are |
| `RENDER_SIZE` | `1080` | Short side of **Videos**. `720` renders faster |
| `BACKUPS_DIR` | `server/backups` | Where backups go, for example a folder on another drive |
| `UPLOADS_DIR`, `AUDIO_DIR`, `RENDERS_DIR`, `VOICE_SAMPLES_DIR` | folders in `server/` | Where these files are kept. Move the files yourself first |
| `VOICE_THREADS` | `4` | Processor threads of the simple voices |
| `CODEX_HOME` | `~/.codex` | Folder of Codex, read for its list of models |

## AI Voice Studio

### In the app

**AI Voice Studio > Settings**:

| Setting | Default | Meaning |
|---|---|---|
| Model | VoxCPM2 | What every page starts with |
| Narrator | Storyteller | Reads every line without a voice of its own. Made at the first use if you choose none |
| Care | 10 steps | 4 to 30. More steps take longer. 10 is what the makers suggest |
| Pause between lines | 0.35 s | For new lines |
| Keep the model in graphics memory | 3 minutes | After the last line. It leaves earlier when other work needs the card |
| Let the AI direct scripts | On | Uses your Claude or Codex plan. Off: simple rules |

Pronunciations are shared with the studio voices: **Network > Words the voices say wrongly**. The protection rules for heat, disk and battery are under **System > Protection**.

### In `server/.env`

All are optional. Restart the app after a change.

| Variable | Default | Meaning |
|---|---|---|
| `VOXCPM_DEVICE` | graphics card | `cpu` works without a card, but much slower, and needs more memory |
| `VOXCPM_VRAM_GB` | measured value, see [GPU.md](GPU.md#voxcpm2-measured) | Video memory it asks the scheduler for |
| `VOXCPM_STEPS` | `2048` | Longest part in model steps. More needs more video memory |
| `VOXCPM_PYTHON` | `.tools/voice/env/bin/python` | Another Python |
| `VOICE_STUDIO_DIR` | `server/.data/voice-studio` | Voices and recordings |
| `VOICE_MODELS_DIR` | `server/.data/voice-models` | The model |
| `VOICE_TOOLS_DIR` | `.tools/voice` | Python and PyTorch |
| `MOVIE_VOICE_PROVIDER` | `studio` | Only for films where nobody chose the voices. When it is set, new films use it unless you choose |
| `MOVIE_VRAM_RESERVE_GB` | `0.7` | Video memory that all heavy jobs leave for the desktop |

### Add another speech model

Write an adapter next to `server/src/engines/speech/voxcpm.js` with the same methods and add it to `ADAPTERS` in `index.js`:

`getCapabilities`, `needs`, `validateInput`, `prepare`, `loadModel`, `unloadModel`, `generateSpeech`, `cloneVoice`, `healthCheck`, `getResourceUsage`.

The pages read `getCapabilities()` and show only what the model can do. Also add its name to `voiceStudio.model` in `server/src/core/models.js`.

## AI studio

**AI studio > Providers** shows what is in use, what is ready and how to set up the others.

**Run for real with this studio:** pictures from FLUX.2 klein and 3D models from TRELLIS.2, both in ComfyUI. **Tested only against fake servers that follow the real protocols:** ComfyUI with a checkpoint and for video, Hunyuan3D, TRELLIS (the first version), Runway and Gemini.

**Try them yourself:** start a server or put a key in `server/.env`, then run `npm run test:real -w movie`. Each service that answers gets one small job, and the local ones also a job that is stopped half-way. The others are skipped with the reason. Runway and Gemini cost money, about $0.25 each, so they run only with `MOVIE_REAL_PAID=1 npm run test:real -w movie`. The results stay in a temporary folder, whose path is shown.

### Which provider is used

| Setting | `auto` (default) picks | Can be set to |
|---|---|---|
| `MOVIE_IMAGE_PROVIDER` | ComfyUI if it runs, then Claude, then the colour card | `comfyui`, `claude`, `card` |
| `MOVIE_MODEL3D_PROVIDER` | TRELLIS.2 if ComfyUI has it, then Hunyuan3D or TRELLIS if one runs, then the kit | `trellis2`, `hunyuan3d`, `trellis`, `procedural` |
| `MOVIE_VOICE_PROVIDER` | (default `studio`; each film can choose `studio` or `ai-voice` itself) | `studio`, `ai-voice` (the AI Voice Studio, with feelings and a voice for each character), `command`, `none` |
| `MOVIE_VIDEO_PROVIDER` | ComfyUI if it has the video model, else none | `comfyui`, `runway`, `gemini`, `none` |
| `MOVIE_LLM` | (default `claude`) | `claude` (the AI chosen under **System > AI**, Claude or Codex), `off` |

A provider you name is never replaced by another one; if it is not ready, the task fails and says why. `auto` never picks Runway or Gemini, because they cost money.

#### How `auto` chooses

[src/providers/choose.ts](../movie/src/providers/choose.ts) decides between the tools that are ready, in this order:

1. **It must work.** A tool is passed over when it needs more video memory than the card has, or when its last 2 jobs failed and the last failure is less than 6 hours old.
2. **A film keeps its tool**, so that its pictures match. If you start ComfyUI while a film is being made with AI drawings, that film goes on with drawings. To change it, name the tool and redo the pictures.
3. **The best quality wins.** For pictures, ComfyUI comes before the AI drawing. Hunyuan3D and TRELLIS count as equal.
4. **Between equal tools**, one that would have to wait gives way: the card is within 5 °C of its limit, or too little memory is free. Then speed counts, when both finished at least 3 jobs and one is 1.5 times faster.

The colour card and the model kit only stand in when no real tool is ready, never because of a measurement. With one real tool there is nothing to choose, so it is used even after failures.

The numbers come from the last 20 jobs of each tool in `movie_task_runs`. They go when their film is deleted. The needed memory is the `*_VRAM_GB` setting, not the measured peak, because the driver only tells what all programs use together. The reason is on the Providers page, with each run of a task, and in the log when a tool was passed over.

Only characters go through image-to-3D. Sets and props are always built in Blender. An image-to-3D model refuses colour cards as input.

### Claude or Codex

Uses the AI chosen under **System > AI**, Claude Code or Codex, with your own sign-in, through the same `server/src/engines/ai.js` as the rest of the studio (`CLAUDE_MODEL`, `CLAUDE_BIN`, `CODEX_BIN`). Calls count towards your usage limits. The dashboard counts calls, not their price.

### ComfyUI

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

#### FLUX.2 klein

Used by itself when ComfyUI has no checkpoint but has these three files. The other views are drawn by looking at the first picture. Characters get a background of one strong colour that they do not have themselves, so that they can be cut out for a 3D model.

| Setting | Default | Folder in `ComfyUI/models` |
|---|---|---|
| `COMFYUI_FLUX2_MODEL` | `flux-2-klein-4b-fp8.safetensors` | `diffusion_models` |
| `COMFYUI_FLUX2_TEXT_ENCODER` | `qwen_3_4b.safetensors` | `text_encoders` |
| `COMFYUI_FLUX2_VAE` | `flux2-vae.safetensors` | `vae` |

### TRELLIS.2 in ComfyUI

Makes a textured 3D model from the front picture. ComfyUI needs the files that `movie/workflows/trellis2.json` names; the provider's note says which one is missing. On an RTX 4060 with 8 GB one character took about two minutes. `TRELLIS2_VRAM_GB` (6) is the free memory it waits for.

Such a model has no movable mouth or eyelids: the figure moves its body, but does not move its lips when it speaks. For talking faces set `MOVIE_MODEL3D_PROVIDER=procedural`.

The copy of ComfyUI in `.tools/comfyui` has no web page of its own, so it starts with an empty folder in its place:

```bash
mkdir -p /tmp/comfy-front && echo API > /tmp/comfy-front/index.html
cd .tools/comfyui/app && ../env/bin/python main.py --listen 127.0.0.1 --port 8188 --disable-auto-launch --front-end-root /tmp/comfy-front
```

Start it before the film: a film keeps the tools it began with.

### Hunyuan3D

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

### TRELLIS

Made for [trellis-stable-projectorz](https://github.com/IgorAherne/trellis-stable-projectorz), which has a one-click installer for Windows and steps for a manual install. Start its API server (`run-fp16.bat`, or `python api_spz/main_api.py`), by default on port 7960. It uses the front, side and back views.

`TRELLIS_URL` (default `http://127.0.0.1:7960`), `TRELLIS_VRAM_GB` (7), `TRELLIS_REMOTE` (off).

### Video clips

Without a video provider, the film uses a labelled still picture instead. Every clip is decoded completely before it is accepted. A clip keeps the size and frame rate of its model.

#### In ComfyUI (free)

Uses [Wan 2.2 5B](https://docs.comfy.org/tutorials/video/wan/wan2_2), from text or from a first picture: up to 5 seconds, 1280 x 704, 24 frames a second. Its guide says it should fit in 8 GB of video memory, because ComfyUI moves parts to normal memory. It has not been tried on this computer. The files are about 17 GB together, so a computer with little normal memory may be too slow or run out. Update ComfyUI, then download:

| File | Folder in `ComfyUI/models` |
|---|---|
| [`wan2.2_ti2v_5B_fp16.safetensors`](https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/blob/main/split_files/diffusion_models/wan2.2_ti2v_5B_fp16.safetensors) | `diffusion_models` |
| [`wan2.2_vae.safetensors`](https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/blob/main/split_files/vae/wan2.2_vae.safetensors) | `vae` |
| [`umt5_xxl_fp8_e4m3fn_scaled.safetensors`](https://huggingface.co/Comfy-Org/Wan_2.1_ComfyUI_repackaged/blob/main/split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors) | `text_encoders` |

| Setting | Default |
|---|---|
| `COMFYUI_VIDEO_MODEL`, `COMFYUI_VIDEO_TEXT_ENCODER`, `COMFYUI_VIDEO_VAE` | the files above |
| `COMFYUI_VIDEO_STEPS` | 20 |
| `COMFYUI_VIDEO_VRAM_GB` | 6 (free memory to wait for) |

`COMFYUI_URL`, `COMFYUI_REMOTE` and `COMFYUI_POLL_MS` are shared with pictures. If a node or file is missing, the provider's note names it. Your own `video-text.json` and `video-image.json` in `COMFYUI_WORKFLOWS` replace the built-in ones. Placeholders: `{{model}} {{text_encoder}} {{vae}} {{prompt}} {{image}} {{width}} {{height}} {{length}} {{steps}} {{seed}}`.

#### Runway and Gemini (paid clouds)

Three things are needed: the name in `MOVIE_VIDEO_PROVIDER`, the key, and a limit on the film that allows the clip. The limits start at 0, so nothing is spent until you raise them. If one of the three is missing, the task fails and says which. Your descriptions and pictures are sent to the company.

| | Runway | Gemini |
|---|---|---|
| Name and key | `runway`, `RUNWAYML_API_SECRET` | `gemini`, `GEMINI_API_KEY` (a project with billing) |
| Model | `gen4.5`, 2 to 10 seconds | `gemini-omni-1.2-flash`, 3 to 15 seconds, with sound and an invisible SynthID mark |
| Price, read on 2026-12-29 | 12 credits a second; Runway sells a credit for $0.01 ([prices](https://docs.dev.runwayml.com/guides/pricing)) | about $0.07 a second at 720p ([prices](https://ai.google.dev/gemini-api/docs/pricing)) |
| Limit that counts | credits | USD |

`RUNWAY_MODEL` and `GEMINI_VIDEO_MODEL` can be changed, but a model whose price is not in `src/providers/video.ts` is refused. When a price changes, update it there. If Runway quotes more than expected, the clip is cancelled.

If you cancel a clip, its full price is counted, because both companies may still charge it. A paid clip that is lost or damaged after it was made is not made again by itself. Google keeps the request and the clip for some time, by [its own rules](https://ai.google.dev/gemini-api/docs/interactions-overview).

`RUNWAY_URL`, `GEMINI_URL` and `MOVIE_VIDEO_POLL_MS` (5000) rarely need a change.

### Voices

- `studio`: Supertonic 3 on this computer, Hindi and English. Downloads 145 MB on first use. The narrator is Asha; characters get Neel, Mohan and Asha in turn.
- `command`: any program that writes a 16-bit WAV file. No shell is involved:

  ```
  MOVIE_VOICE_COMMAND='["my-tts","--voice","{voice}","--out","{out}","{text}"]'
  ```
- `none`: subtitles only.

With **System > Engines > Word timing** installed, each recorded line also keeps when its words are spoken (`words` in the output of `record-voices`), and subtitles use it. Old films and lines without it share the time by length. `TIMING_MODEL_DIR` and `TIMING_DIR` move the model and its saved answers.

Effects, ambience and music are made by code. There is no provider for them.

### Other settings

| Setting | Default | |
|---|---|---|
| `MOVIE_PROJECTS_DIR` | `projects` | Where films are kept |
| `MOVIE_LIBRARY_DIR` | `library`, beside the films folder | Characters and places kept for other films, and the surfaces |
| `POLYHAVEN_URL` | `https://api.polyhaven.com` | Where the surfaces for 3D films come from. |
| `RABBITMQ_URL` | empty | Empty: the queue runs in the server |
| `MOVIE_LANE_LLM`, `_CPU`, `_GPU`, `_BLENDER`, `_RENDER` | 3, 3, 1, 1, 1 | Tasks at once, per process |
| `MOVIE_VRAM_RESERVE_GB` | 0.7 | |
| `MOVIE_RENDER_VRAM_GB` | 1 | For 3D scenes, only when the browser draws on the card |
| `MOVIE_GPU_LEASE_MS` | 30000 | A job without a sign of life for this long loses the graphics card |
| `BLENDER_BIN`, `FFMPEG_BIN`, `MOVIE_CHROME` | found automatically | |
| `ANIME_BLENDER_BIN` | found automatically | Blender 5.1 or newer, for 3D anime films |
| `MOVIE_GL`, `MOVIE_RENDER_WORKERS` | `auto`, automatic | See [FILMS.md](FILMS.md#frames) |
| `MOVIE_LOG` | off | `1` prints the production log as JSON lines |

`VOICE_ENGINE=silent` is for tests only.

### Adding a provider

- Images: implement `ImageProvider` in `src/providers/image.ts` and add it to `IMAGE_PROVIDERS`.
- 3D: implement `ImageTo3DProvider` in `src/providers/model3d.ts` and add it to `MODEL_PROVIDERS`.
- Video: implement `VideoProvider` in `src/providers/video.ts` and add it to `VIDEO_PROVIDERS`. `estimate()` must throw when the price is not known.
- Add its facts to `src/providers/registry.ts`. Write `verified: 'run'` only after it has made something real.
- Say truthfully in `usesGpu()` and `capabilities` or `multiView` what it does, and write the `label` people will read.
