# AI studio (films)

How films are made inside, for work on the code. The kinds of film, the brief, the checks and the choice of tools are in the [technical reference](HOW_IT_WORKS.md#8-ai-studio-films), and how to use the pages in the [guide](GUIDE.md#ai-studio).
Related: [installation](INSTALLATION.md) · [settings and providers](SETTINGS.md#ai-studio) · [graphics card](GPU.md) · [API](API.md#films-apimovies) · [contracts between the parts](CONTRACTS.md) · [skill for single steps](SKILL_USAGE.md) · [troubleshooting](TROUBLESHOOTING.md#ai-studio)

[From the terminal](#from-the-terminal) · [What is AI](#what-is-ai-and-what-is-not) · [Parts](#parts) · [Queue](#queue) · [Database](#database) · [Files](#files) · [Agents](#agents) · [Engine](#engine) · [Frames](#frames) · [Blender workers](#blender-workers) · [What is finished](#what-is-finished) · [Tests](#tests)

## From the terminal

From the repository root:

```bash
npm run dev                      # dashboard at http://localhost:5173/movies
npm run movie -- demo            # Rabbit Adventure, 20 seconds, from the terminal
npm run movie -- make "A bear finds a lantern" --title Lantern --seconds 20 --height 720
npm run movie -- make "बारिश कैसे होती है?" --mode explainer --title Barish --seconds 40 --height 720
npm run movie -- list
npm run movie -- resume <slug>
npm run movie -- version <slug> "what should be different"
```

| Option of `make` and `demo` | Default | |
|---|---|---|
| `--title` | first words of the brief | |
| `--seconds` | the story decides (`demo`: 20) | 4 to 600 |
| `--language` | Hindi | the built-in voices speak Hindi and English |
| `--height` | 1080 | 144, 360, 720, 1080 or 2160; the picture is 16:9 |
| `--fps` | 24 | 24 or 30 |
| `--mode` | `auto` | one of the [four modes](HOW_IT_WORKS.md#four-kinds-of-film); `auto` lets the studio choose |
| `--ask` | off | stop at every approval and decide in the dashboard |
| `--supervised` | off | stop for the brief, the script and the finished film only |
| `--max-usd`, `--max-credits` | 0, 0 | what paid services may cost; at 0 they are not used |
| `--max-calls`, `--max-minutes` | 60, 240 | AI calls and minutes of work; at the limit the film pauses |
| `--repairs` | 2 | how often a failed check may redo the work that caused it |

The CLI and the dashboard both work without asking, unless you choose another level. The CLI joins the studio's database when it is running, so its films show up in the dashboard too.

`Ctrl+C` stops cleanly. `resume` continues, including half-rendered scenes.

## What is AI and what is not

Nothing is labelled as AI unless a model made it. Every file carries a `label` with its origin and a `procedural` flag, and the dashboard shows both.

| Part | With a model | Without |
|---|---|---|
| Script, storyboard, designs | Claude or Codex | built-in rules |
| Reference pictures | ComfyUI, or vector drawings by Claude or Codex | colour cards |
| Characters in 3D | TRELLIS.2 in ComfyUI, Hunyuan3D or TRELLIS | a model kit in Blender |
| Sets and props | always built from code in Blender | the same |
| Clips, cameras, sound effects, music | always made by code | the same |
| Voices | Supertonic 3, on this computer | subtitles only |

## Parts

```
React dashboard ── /api/movies ──► routes.ts ──► Orchestrator ──► queue (in process or RabbitMQ)
                                                     │                      │
                                              MongoDB (all state)     agents, by lane
                                                                            │
                     Claude · ComfyUI · Hunyuan3D/TRELLIS · Blender · Chromium + Three.js · ffmpeg · voices
                                                                            │
                                                              projects/<slug>/ (all files)
```

| Path | What it holds |
|---|---|
| `movie/src/contracts.ts` | Shared schemas (zod): script, designs, shots, scenes, movie, task message. Used in Node and in the browser |
| `movie/src/orchestrator.ts` | Productions, tasks, approvals, retries, recovery |
| `movie/src/agents/` | The 21 agents; `src/specialists.ts` maps the 52 roles of the team to them |
| `movie/src/providers/` | Claude, images, image-to-3D, voices |
| `movie/src/queue.ts`, `gpu.ts` | Queues, GPU lock |
| `movie/src/cinematography.ts` | Camera positions from shot type, movement and subject |
| `movie/src/render.ts`, `ffmpeg.ts`, `sound.ts` | Frames, MP4, sound synthesis and mix |
| `movie/src/glb.ts`, `storage.ts`, `db.ts` | Model checks, versioned files, database models |
| `movie/engine/` | Three.js engine, shared by the renderer and the dashboard preview |
| `movie/workers/blender/` | Python scripts that Blender runs |
| `movie/workflows/` | ComfyUI workflow templates |
| `client/src/pages/movies/` | Dashboard |

The server starts the orchestrator and mounts the API in `server/src/index.js` and `app.js`. If the movie studio cannot start, the rest of Content Studio still runs. Reused from the server: `ai.js` and `writer.js` (Claude or Codex), `pictures.js` (SVG checks), `voice.js` (speech) and `db.js`.

## Queue

MongoDB holds the truth. A queue message only says that a task is ready; a worker must still claim it with an atomic `queued` → `running` update. A lost or doubled message is therefore harmless.

- A running task writes a heartbeat every 4 seconds. After 45 seconds of silence it goes back in line.
- A clean stop puts running tasks back without using up an attempt. A killed run counts as one attempt.
- A file is written under a temporary name (`.<id>.part`), gets its real name in one step, and then its record. Each record has the `runId` of the run that saved it. A run that repeats an unfinished one takes over the same content instead of making a second version; `finishedRuns` on the task tells them apart.
- The tasks that a task adds and its own result (`planned`) are saved in one command. After a crash that task is only finished, not run again.
- `paid` on a task is the note about a job at Runway or Gemini. It is written before the job is sent and gets the job's id from the answer. Cancelling or redoing a task that is running cancels a Runway job; closing the studio does not.
- `test/crash.test.ts` kills a small film after every step of saving and compares the result with a film that was never stopped.
- Each run of a task leaves a record in `movie_task_runs` (`src/trace.ts`). Provider adapters call `used(name)`, and `withGpu` adds the wait for the card and the peak memory, read every 2 seconds for the whole card. A production never waits for this record or fails because of it. The records go when the film is deleted. `choseTool` adds which tool the task was given and why; `src/providers/choose.ts` reads these records to choose the next one.
- RabbitMQ uses one durable priority queue per lane, `movie.<lane>`, and reconnects by itself.

| Lane | Work | Limit per process |
|---|---|---|
| `llm` | Claude | 3 |
| `cpu` | planning, sound, checks, cloud providers | 3 |
| `gpu` | local ComfyUI, Hunyuan3D, TRELLIS, voices from the AI Voice Studio | 1 |
| `blender` | models, sets, rigs, clips | 1 |
| `render` | scene checks, frames, encoding | 1 |

## Database

Collections start with `movie_`, because Content Studio already has its own `characters` and `videos`.

| Collection | Holds |
|---|---|
| `movie_projects`, `movie_agents` | Films; totals per agent |
| `movie_agent_tasks` | Tasks with input, output, attempts and history |
| `movie_scripts`, `movie_storyboards`, `movie_shots` | Script, storyboard, one record per shot |
| `movie_characters`, `movie_environments` | Designs |
| `movie_character_references` | All pictures: references, previews, poster |
| `movie_assets3d`, `movie_animations` | GLB models; animated characters |
| `movie_scenes` | Scene files and the film's timeline |
| `movie_audio_assets` | Voices, mix, subtitles |
| `movie_video_outputs` | MP4 files and reports |
| `movie_render_jobs`, `movie_approvals`, `movie_production_logs` | Render progress, decisions, log |
| `movie_task_runs` | One record for each run of a task |
| `movie_repairs`, `movie_memory` | Repairs after checks; notes of a film and numbers about tools |
| `movie_library` | Characters and places kept for other films |
| `movie_locks` | The GPU lock |

Files are never stored in MongoDB, only their path, size, SHA-256, origin and version. JSON results are also kept in the record.

## Files

```
projects/<slug>/
  script/  storyboard/  storyboard/shots/  characters/  environments/  images/
  models/original/     as generated, never changed
  models/processed/    cleaned; rigged
  models/optimized/    cleaned and reduced
  animations/          rigged characters with clips, used by the film
  surfaces/            pictures for ground, bark, rock, wood and walls, each with its source
  scenes/  audio/  output/  metadata/
  renders/frames/      f000000.png …, work files
```

Names carry a version, such as `rabbit.v2.glb`. A new version never replaces a file. Only rendered frames are replaced, when the scene changes. Paths that leave the project folder are refused. Deleting a film removes its records; its folder stays until it is deleted under System > Storage & backups. `MOVIE_PROJECTS_DIR` moves the root; storage is a normal folder, S3 is not built.

## Agents

An agent is code, not a prompt file. Each one (`src/agents/`) has an id, responsibilities, tools, a retry policy, a lane, and actions. An action has an input schema, an output schema, a time limit, a handler and optional checks. A result that does not match its schema or checks counts as a failed attempt.

| Agent | Actions | Lane |
|---|---|---|
| `director` | `plan-production`, `assign-production`, `deliver` | cpu |
| `media-router` | `write-brief` (`choose-mode` only in films from before the brief) | llm |
| `script-writer` | `write-script`, `write-motion-script` | llm |
| `storyboard` | `draw-storyboard` | llm |
| `character-designer` | `design-character` | llm |
| `environment-designer` | `design-environment` (llm), `build-set`, `build-prop` | blender |
| `image-generation` | `character-references`, `environment-reference`, `slide-picture` | gpu for local ComfyUI, llm for Claude, else cpu |
| `image-to-3d` | `generate-character` | gpu for a local model, blender for the kit, else cpu |
| `technical-artist` | `process-model` (blender), `check-model` (cpu) | |
| `rigging` | `rig-character` | blender |
| `animation` | `animate-character` | blender |
| `cinematographer` | `plan-cameras` | cpu |
| `scene-builder` | `build-scene` | render |
| `animation-director` | `direct-timeline` | cpu |
| `audio` | `record-voices`, `mix-sound` | gpu for voices from the AI Voice Studio, else cpu |
| `rendering` | `render-scene`, `assemble-video` | render |
| `quality-assurance` | `review-film`, `review-motion` | cpu |
| `motion-designer` | `build-slide`, `direct-motion` | llm for `build-slide`, else cpu |
| `video-generation` | `generate-clip` | gpu for a local model, cpu for a cloud one, llm for a still picture |
| `asset-library` | `reuse-design`, `reuse-model` | cpu |
| `film-editor` | `export-edit` | render |

The chosen AI writes the brief, script, storyboard and designs, and draws pictures when no image model runs. The other agents are deterministic code. If the AI cannot be used (turned off, not installed, not signed in), the writing agents use built-in rules and label the result so. If it is available but fails, the task fails and is tried again; it does not fall back silently.

### Task graph

`brief` ✋ → `plan` → `script` ✋ → `assign`, which adds everything else:

```
design.<character> ─► images ✋ ─► model ─► process ✋ ─► rig ─► animate ✋ ─┐
design.<place> ─► images ✋ ─► set ─► check ─────────────────────────────────┤
set.<prop> ─► check ─────────────────────────────────────────────────────────┤
storyboard (needs character designs) ─► cameras ─────────────────────────────┴► scene.<id>
voices, scene.* ─► timeline ─┬► sound ───────┐
                             └► render.<id> ─┴► assemble ─► qa ─► deliver ✋
```

✋ is an approval. This is version 1 of the production steps. Tasks without a link between them run side by side, within the lane limits. Task ids are `<slug>.<key>`, for example `rabbit-adventure.model.rabbit`.

Agents pass on pointers to files (`Ref`: kind, name, version, path, origin), not the files. The queue message is `TaskMessage` in `contracts.ts`.

### Status

Tasks: `pending`, `queued`, `running`, `waiting_for_approval`, `completed`, `failed`, `cancelled`.
Films also have `draft` and `paused`. A film is `failed` only when nothing else can go on.

### Approvals

`creative-brief`, `script`, `character-design`, `environment-design`, `character-3d`, `animation-preview`, `final-video`.

- **Approve** locks the files of that task. Saving over approved work is refused.
- **Reject** repeats the step that caused the result, with your note, and everything built on it. Repeating only the rejected step would often give the same result.

  | Rejected | Done again with the note |
  |---|---|
  | `script` | the script |
  | `character-design`, `environment-design` | the design, then the pictures |
  | `character-3d` | the model from the image-to-3D provider; with the built-in kit, the design |
  | `final-video` | the storyboard |
  | `animation-preview` | only the clips. They come from a fixed library, so a note cannot change them; the log says so |

- **Automatic mode** approves by itself and records that. Turning it on also approves what is waiting now.

Every decision is kept in `movie_approvals`. An approval that was lost in a crash is opened again.

### Retry and redo

- A failure is tried again with a doubling pause, 2 or 3 attempts in total depending on the agent. A `FatalError` (missing key, refused request, impossible input) is not tried again.
- **Retry** on a failed or cancelled task starts it with fresh attempts.
- **Redo** on finished work needs confirmation (`force`); without it the API answers 409. It runs the task and everything that used its result again. Older versions stay on disk.
- Redoing the script or `assign` replaces the whole later task list.
- **Pause** lets running tasks finish and starts no new ones. **Cancel** interrupts them; starting the film again continues with the finished work.

### Autonomy, limits and repair

- **Levels:** `autonomous` asks nothing, `supervised` stops for the brief, the script and the final film, `manual` stops at every checkpoint.
- **Limits** per film: USD, credits, AI calls, minutes of work, repairs. At a limit the film pauses and says which one.
- **Repair:** a review can return `problems` that name the task behind them. That task runs again with a note, then everything built on it, then the review. Work a person approved is never replaced this way.
- **Events:** log entries carry an `event` such as `task.failed` or `production.completed`.
- **Memory:** decisions and successful repairs of a film go into its later prompts. Between films, only run times and failures of tools are shared.
- **Dead letters:** with RabbitMQ, messages that cannot be read or handled go to `movie.dead` with the reason in the header `why`.

### Adding an agent action

1. Write it with `action({ input, output, timeoutMs, run })` in the agent's file. Save files only through `ctx.save`, with an honest `label`.
2. Pass `ctx.signal` to every process and request, so that cancelling works.
3. Add its task and dependencies in a new version of the production steps, as below.

### Changing the production steps

The steps are in `src/steps/v1.ts`, `v2.ts` and so on, listed in `src/steps.ts`. A film notes the newest version when it starts (`steps` on the project) and plans with that version again when a step is redone. Films from before the numbers count as version 1.

1. Never edit a version that films were made with. Copy the newest file to the next number and change the copy.
2. Say in `change` what is different, and add it at the end of `STEPS`.
3. Run `RECORD_STEPS=1 node --test test/steps.test.ts` once. It writes `test/steps/v<n>.json`, which is compared from then on.
4. Keep every action that an older version asks for. The same test checks that.

Only the list of steps and their order is kept. How an agent does a step, its prompts and its tools follow the studio's code, also in an older film. Until a new version is in a release, it may still be edited: delete its recorded plan and record it again.

A new agent also needs its id in `AGENT_IDS` and an entry in `agents/index.ts`.

These runtime agents have nothing to do with the Claude Code subagents in `.claude/agents`, which help to develop the code.

## Engine

```js
import { createEngine } from 'movie/engine/index.ts';
const engine = createEngine({ canvas, movie, baseUrl: '/movie-files/rabbit-adventure', pixelRatio: 0.5 });
await engine.ready;
engine.seek(3.2);        // draw the film at 3.2 seconds
engine.orbit(true);      // move the camera by mouse
engine.dispose();
```

`movie` is the `Movie` JSON from `contracts.ts` (`GET /api/movies/:id/movie`). `scenes: ['scene-1']` loads only those scenes. Three.js and GSAP are the only runtime dependencies.

The picture depends on `t` alone: no clock and no unseeded randomness. Moments can be drawn in any order, so preview and film match.

| Module | Job |
|---|---|
| `SceneManager` | One scene: models, light, camera |
| `Hold` | Hands around a thing that somebody carries (`heldBy` of a prop in a shot) |
| `Surfaces` | Photographed grain on ground, bark, rock, wood and walls (`environment.surfaces` in the scene) |
| `AssetLoader` | Loads each GLB once, hands out copies |
| `CharacterManager`, `AnimationManager` | Positions, facing, clips; steps follow the distance walked, so feet do not slide |
| `Face` | Mouth shapes while a character speaks, blinking, beaks. Needs the marks `mouth`, `eye_L` or `jaw` in the model |
| `EnvironmentManager` | Sky, fog, water (mesh or material named `water`), drifting motes, swaying plants |
| `CameraManager` | Lens in millimetres, moves, following a subject |
| `LightingManager` | `day`, `golden-hour`, `sunset`, `night`, `magic`, `interior` |
| `TimelineManager` | Film time to scene and shot, easing (paused GSAP timeline) |
| `TransitionManager` | Cut, fade, dissolve |
| `RenderManager` | Shadows, bloom, tone mapping, colour grade |

Nothing in the engine knows a particular story.

### Scene files

World units are metres, Y up. The stage is flat from x −6 to 6 and z −4 to 4; +X is screen right and the camera is usually on the +Z side. Shot times count from the start of their scene and must join without gaps. `SceneConfig` checks this before anything is drawn, and the scene builder loads each scene once in a real browser.

## Frames

`src/render.ts` opens headless Chromium, draws frame *n* at exactly *n* / fps, and saves `renders/frames/f000000.png` onward. Speed does not affect the result.

- **Continue:** complete frames are reused if nothing that affects the scene changed. A `<scene>.fingerprint` file covers the scene and its neighbours, the model files, size, fps, the engine code and the driver.
- **Retry:** a frame that fails is drawn again in a new browser, up to three times.
- **Whole files:** a frame is written under another name first, so a crash leaves no half pictures. Damaged or missing frames are found before encoding.
- The browser only reaches a small server on `127.0.0.1` that serves this project.

| Setting | |
|---|---|
| `MOVIE_GL` | `auto` (default): `egl` if it works, else `swiftshader`. Also `vulkan` and `gpu` |
| `MOVIE_CHROME` | Path of another Chromium or Chrome |
| `MOVIE_RENDER_WORKERS` | Browsers per scene, up to 8. By default 2 with at least 8 cores and 4 GB of free memory, else 1. Each needs about 1 GB |

Frames drawn with different drivers can differ slightly, so do not change `MOVIE_GL` in the middle of a film. A change makes the scenes render again.

### Video

`encode()` joins the frames and the mix into an MP4: H.264 High, yuv420p, CRF 18, AAC 192 kbit/s, ready for streaming, subtitles drawn into the picture. It refuses to run while frames are missing, then decodes the result and compares the frame count and length.

`npm run build:engine -w movie` writes the page bundle to `movie/engine/dist` for inspection. Rendering does not need it.

## Blender workers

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
| `anime.py` | `shots`, `voice`, `fps`, `count`, `width`, `height`, `out` | Draws the pictures of one scene of an anime film. Needs Blender 5.1 |
| `preview.py` | `input`, `out`, `clip`, `frame`, `size`, `angle`, `samples`, `camera` | Draws one picture on the CPU |

### Anime films

`anime-3d` films are drawn by `workers/blender/anime/`: figures, places and movements made from code, with flat light, ink lines and sharp shadows. There are no fixed characters: the script has a `design` for each one (kind, size, colours, ears, snout, tail, hair, clothes and extras, see [design.ts](../movie/src/design.ts)), and `figure.py` and `bird.py` build it. [anime.ts](../movie/src/anime.ts) lists what the stage has, checks the script against it, and sets the times.

1. The writer directs the shots while writing the script (`write-anime-script`). A story that needs a place, or somebody, that cannot be built stops with the reason.
2. The voices are recorded first. `direct-anime` then times shots, mouths, falling pebbles and words from them.
3. `draw-anime` draws each scene with Blender, one at a time, under the lock of the graphics card. The folder `clips/<scene>.<print>-frames` is named after everything that decides the pictures, so a stopped scene goes on and an unchanged one is not drawn again.
4. From there on it is a motion film: words, subtitles, sound, MP4, checks and editor are shared.

These films need Blender 5.1 or newer, because the shadows use its Raycast shader. It is looked for as `.tools/blender-5*` and `~/.local/blender-5*`, or set `ANIME_BLENDER_BIN`. The 3D models of other films stay with the usual Blender. At 1080p the pictures take about 3 GB for each minute, and the finished frames as much again.

To add a part, such as a new hat, list it in `design.ts` and draw it in `figure.py` (`adorn` for birds too); a test builds every part once. To add a place, write it in `sets.py`, use it in `play.py`, and list it in `PLACES` and `ACTIONS`.

Files are glTF: metres, Y up, facing +Z, standing at the origin. Inside Blender that is Z up, facing −Y.

### Limits of the models

- Models are cleaned and reduced, not retopologised.
- The kit gives joint positions with its models. For AI models they are estimated from the shape, which works for a figure standing upright with its arms away from its body. The log says when it was estimated; check the animation preview before you approve.
- Skeletons are for two-legged figures. Animals stand upright.
- Holes that an image-to-3D model leaves in a surface are reported, not repaired.

## What is finished

Words used: **tested** = built, tested and used for a real film or page here. **Built, not tried** = tested only against a stand-in. **Partial**, **planned** as they say.

| Part | State | What is there, what is missing |
|---|---|---|
| Skill with 23 references, templates, scripts | tested | `.claude/skills/reyansh-ai-media-studio` |
| Specialists as capabilities | tested | 52 roles; the Studio team page shows which are partial (14) or planned (7) |
| Orchestration, queue, recovery, events, dead letters | tested | with and without RabbitMQ |
| Autonomy levels, limits, bounded repair | tested | the repair loop ran in tests; no real film has needed one yet |
| Media router | tested | Claude, with rules as fallback |
| 3D animations | tested, no longer offered | models from the built-in kit |
| Explainers and advertisements | tested | product shots were drawings, not AI video |
| 2D stories | partial | pictures move as a whole; no jointed characters. No film of this kind has been made |
| 3D anime films | tested | one film of 16 s at 720p, from one sentence to the MP4, before characters were made from designs; about 1 s of drawing for each picture at 1080p; eight places; up to two figures in a shot |
| Realistic AI video | no longer offered | adapters for Wan 2.2 in ComfyUI, Runway and Gemini: built, not tried |
| Image to 3D | works with TRELLIS.2 in ComfyUI | the faces of such models do not move; Hunyuan3D, TRELLIS: built, not tried |
| Video to 3D | planned | |
| Character and place library | tested | reuse in a new film |
| Effects | tested in the motion engine | 3D films have water, particles and fog |
| Voices, music, effects, subtitles | tested | |
| Lip-sync and blinking in 3D films | tested | characters from the built-in kit; not on models made from pictures |
| Dubbing, AI music | planned | |
| Editor | partial | cut, reorder, fades, volumes, subtitles, colour moods, 3 shapes, versions, undo. No free tracks or keyframes |
| Quality checks | tested | measured by code. Only **Same looks**, off until you turn it on, lets the AI compare the characters in the pictures |
| Memory | tested | per film; between films only numbers about tools |
| GPU sharing | tested | with a test probe; no heavy model has run |
| Dashboard | tested | films, new production, library, team, agents, providers, memory; per film: tasks and graph, assets, preview, video, editor, log |
| Publishing, analytics of AI films | planned | needs a YouTube sign-in and your permission for each upload |
| Accounts, organisations, roles | planned | needs a decision about hosting |
| S3 storage, OpenTelemetry, WebSockets | planned | files on disk, JSON logs, and polling are used |

Open tasks are in [TODO.md](../TODO.md).

### Decisions

- **Stack:** Express and React in JavaScript as in the rest of the repository, with TypeScript in `movie/`. No NestJS, because that would mean a rewrite.
- **Two frame engines, one pipeline.** `animation-3d` uses Three.js. In `anime-3d` Blender draws the scenes. All modes but `animation-3d` use the 2D and hybrid "motion" engine. Both make numbered PNG frames, so sound, subtitles, MP4 and checks are shared.
- **Specialists are capabilities, not processes.** Each specialist points to the code that does its work, or is marked partial or planned.
- **Money:** the default limit is 0 USD and 0 credits. A paid provider runs only when the user raises it.
- **One user.** The studio listens on 127.0.0.1 and has no sign-in. Organisations, roles and access rules need a decision about hosting first, so they are planned, not started.
- **Nothing is published automatically.**

### Films made as a test

On 29 December 2026, in WSL2 (RTX 4060 Laptop, 8 GB):

- **Barish Kaise Hoti Hai** (explainer, Hindi, 40 s, 720p): the studio chose the mode itself; 12 of 12 checks passed. Claude drew two pictures. One of them stands in for an AI video clip, and is labelled so.
- **Aura Watch** (advertisement, 20 s, 720p): 12 of 12 checks passed. Both product shots are drawings with a camera move, not AI video.
- **Rabbit Returns** (3D, 12 s, 360p): rabbit, forest and river came from the library. No picture or model was made again; 15 of 15 checks passed.
- An upright (9:16) edit of the explainer was exported through the API, and one of Rabbit Adventure with the skill's script.
- **Rabbit Adventure** went through the whole pipeline: 1920×1080, 24 fps, 480 frames, 20.00 s, H.264 with AAC sound, Hindi voices and subtitles. All 14 quality checks passed. The three scenes rendered in under 2 minutes in total.
- Claude wrote the script, designs and storyboard and drew the reference pictures. The rabbit, sets and props are procedural models, not AI-generated 3D, because no image-to-3D server was running.

**Not verified:** ComfyUI with a checkpoint and for video, Runway, Gemini, Hunyuan3D and TRELLIS were tested only against fake servers. Windows without WSL was not tested.

**Known limits:** mouths move and eyes blink only on characters from the built-in kit, no facial expressions, no depth of field or motion blur, no fade at the end, and no cloud storage. The quality checks cannot judge how a film looks.

## Tests

```bash
npm test -w movie            # all suites
npm run test:real -w movie   # one small job at each real service that runs; see SETTINGS.md
npm run typecheck -w movie
```

The orchestrator and provider suites start their own temporary MongoDB. Provider tests use fake servers; no test calls Claude or a paid service.
