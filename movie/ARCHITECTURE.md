# Architecture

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

The server starts the orchestrator and mounts the API in `server/src/index.js` and `app.js`. If the movie studio cannot start, the rest of Content Studio still runs. Reused from the server: `writer.js` (Claude), `pictures.js` (SVG checks), `voice.js` (speech) and `db.js`.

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
  scenes/  audio/  output/  metadata/
  renders/frames/      f000000.png …, work files
```

Names carry a version, such as `rabbit.v2.glb`. A new version never replaces a file. Only rendered frames are replaced, when the scene changes. Paths that leave the project folder are refused. Deleting a film removes its records; its folder stays. `MOVIE_PROJECTS_DIR` moves the root; storage is a normal folder, S3 is not built.

## API

`/api/movies` is described in [CONTRACTS.md](CONTRACTS.md), project files are at `/movie-files/<slug>/…`. There is no login, like in the rest of the studio: keep it on `127.0.0.1`.
