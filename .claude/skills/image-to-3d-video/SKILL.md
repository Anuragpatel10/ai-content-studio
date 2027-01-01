---
name: image-to-3d-video
description: Makes finished 3D animated films (MP4) with this repository's movie studio - script, storyboard, character pictures, image-to-3D models, Blender clean-up and rigging, Three.js scenes, camera, sound and rendering. Use it to create an AI movie or animated children's story, turn an image into a 3D model or character, build a 3D environment, animate a GLB in Three.js, plan cinematic camera shots, render a 3D scene to video, or debug, extend or resume a film in the movie studio, even if the user only says "make a cartoon about ..." or "make this picture 3D".
---

# Image to 3D video

The studio lives in `movie/`. Runtime agents take a prompt to an MP4. This skill covers 3D films (`animation-3d`); explainers, adverts, clips, limits, the library and the editor are in `reyansh-ai-media-studio`. Drive that system; do not rebuild its steps by hand.

New films of this kind are no longer offered: `make` and `demo` refuse or choose another kind. This skill is for films that already have it, and for the 3D engine itself.
The result must be real 3D animation. Never deliver a slideshow of pictures in its place.

```
script → storyboard → designs → pictures → 3D models → clean → rig → animate → scenes → timeline → sound → frames → MP4 → checks
```

## Make a film

1. **Check the tools.** Node 26, Blender 4.2 or newer, headless Chromium and ffmpeg are required. Claude, ComfyUI and an image-to-3D server are optional. The dashboard page **3D movies > Agents** lists what is ready.
2. **Settle the brief**: title, story, language, seconds, height (360, 720, 1080). Choose sensible defaults and state them. Start with 360 or 720; rendering is on the CPU unless `MOVIE_GL` says otherwise.
3. **Run it** from the repository root:
   ```bash
   node movie/src/cli.ts demo                                  # Rabbit Adventure, 20 s
   node movie/src/cli.ts make "A bear finds a lantern" --title "Lantern" --seconds 20 --language Hindi --height 720
   node movie/src/cli.ts list
   node movie/src/cli.ts resume <slug>                         # after a stop or a failure
   ```
   The terminal approves every checkpoint automatically. Add `--ask` when the person wants to decide in the dashboard.
4. **Look at the result.** Read the quality report (`projects/<slug>/metadata/quality.v1.json`) and look at frames from different shots. The checks cannot judge taste.
5. **Report honestly.** Give the MP4 path, its length, the checks that failed, and which assets are procedural. Every artifact has a `label` with its origin; repeat it, do not improve on it.

## Work on one part

| Task | Command | Then read |
|---|---|---|
| Check JSON you wrote | `node scripts/check-templates.mjs scene my-scene.json` | [threejs-scene-engine](references/threejs-scene-engine.md) |
| Check a model | `python3 scripts/validate-glb.py hero.glb --require-rig --clips idle,walk` | [image-to-3d](references/image-to-3d.md) |
| Check a project folder | `python3 scripts/validate-assets.py projects/<slug>` | [quality-control](references/quality-control.md) |
| Clean, rig and animate a model | `python3 scripts/process-model.py hero.glb --out work --height 1 --rig biped --clips idle,walk --preview` | [blender-processing](references/blender-processing.md) |
| Look at moments of a film | `python3 scripts/render-scene.py movie.json --project projects/<slug> --stills 1,4,9 --height 360` | [cinematic-camera](references/cinematic-camera.md) |
| Render frames | `python3 scripts/render-scene.py movie.json --project projects/<slug>` | [rendering-engine](references/rendering-engine.md) |
| Make the MP4 | `python3 scripts/assemble-video.py movie.json --frames DIR --audio mix.wav --out film.mp4` | [ffmpeg-export](references/ffmpeg-export.md) |

Script paths are relative to this skill's folder. The scripts find the repository by themselves; set `MOVIE_REPO` when the skill is copied elsewhere.
Start new JSON from `templates/`: `project`, `character`, `environment`, `scene`, `shot`, `animation`.

## Rules

- **Never call a procedural asset AI-generated.** Without an image-to-3D model the built-in kit makes the figure, and the label says so.
- **Never overwrite.** Files are versioned (`rabbit.v2.glb`). Approved work is only redone when the person says so (`force`).
- **One heavy GPU job at a time** on 8 GB. Do not start ComfyUI and an image-to-3D model side by side.
- **Do not spend money unasked.** Runway and Gemini run only when the user names one in `MOVIE_VIDEO_PROVIDER` and raises the limit of the film.
- **Everything drawn is a pure function of time.** No `Math.random()`, no `Date.now()` in the engine.
- **A failed step stays visible.** Do not skip it or replace its result silently.
- Look at stills before a full render, and estimate a long render first: frames × seconds per frame.

## References

Read only what the task needs.

| File | About |
|---|---|
| [production-pipeline](references/production-pipeline.md) | the task graph, checkpoints, folders, redoing work |
| [agent-architecture](references/agent-architecture.md) | the agents, messages, retries, queues; adding an action |
| [image-generation](references/image-generation.md) | ComfyUI, workflows, Claude drawings |
| [character-consistency](references/character-consistency.md) | keeping one identity from drawing to film |
| [image-to-3d](references/image-to-3d.md) | Hunyuan3D, TRELLIS, the model kit, limits |
| [blender-processing](references/blender-processing.md) | the Blender workers and their JSON |
| [character-rigging](references/character-rigging.md) | skeletons, landmarks, weights |
| [threejs-scene-engine](references/threejs-scene-engine.md) | scene files, the stage, engine modules |
| [animation-system](references/animation-system.md) | clips, movement, timing |
| [cinematic-camera](references/cinematic-camera.md) | shot types, moves, continuity |
| [lighting-and-materials](references/lighting-and-materials.md) | light presets, colours, water |
| [rendering-engine](references/rendering-engine.md) | frames, resume, speed |
| [audio-production](references/audio-production.md) | voices, effects, music, subtitles |
| [ffmpeg-export](references/ffmpeg-export.md) | encoding and checking the MP4 |
| [quality-control](references/quality-control.md) | the automatic checks and the ones for a person |
| [troubleshooting](references/troubleshooting.md) | symptoms, causes, fixes |
