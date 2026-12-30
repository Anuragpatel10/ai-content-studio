# Repository audit

What was in Content Studio before the AI Voice Studio, what could be reused, and what had to change. The code was read on 30 December 2026.

## Architecture

| Part | Technology | Where |
|---|---|---|
| Web pages | React 19, React Router, TanStack Query, plain CSS | `client/src` |
| API and background worker | Node.js 26, Express 5, Mongoose 9 | `server/src` |
| AI studio (films) | TypeScript run directly by Node, inside the same server process | `movie/src` |
| Database | MongoDB 9, database `content_studio` | system service |
| Media tools | ffmpeg (from `ffmpeg-static`), Chromium, Blender | `node_modules`, `.tools` |

There is one server process. It listens on 127.0.0.1 only, has no login, and refuses changes sent by other websites (it compares `Origin` with `Host`). There was no authentication to replace, and none was added.

Server code is divided into `core` (database models, helpers), `engines` (work with files, models and other programs) and `features` (one folder per subject with `routes.js` and `service.js`). `server/test/structure.test.js` enforces these borders.

## Modules that matter for voices

| Module | What it does | Used by the voice studio |
|---|---|---|
| `server/src/engines/voice.js` | Supertonic 3 on the processor, in a forked process. Files are named after their content, in `server/.data/audio` | Wrapped as the second speech model. It also learned to use a recording from the voice studio |
| `server/src/engines/hindi.js` | Numbers, dates and symbols in words, Hindi/English detection, pronunciations | Reused for every model |
| `server/src/worker.js` | Runs the jobs of videos one after another: voices, pictures, MP4 | The voice queue starts with it and obeys the same protection rules (battery, heat, disk) |
| `server/src/engines/render.js` | Makes the MP4 from scenes, pictures and voices | Unchanged, except that it asks for the voice through `lineOf()` |
| `server/src/engines/ai.js` | Asks Claude Code or Codex for an answer in a fixed format | Reused by two agents |
| `movie/src/gpu.ts` | The scheduler for the graphics card: one heavy job at a time, with a lock in MongoDB (`movie_locks`) | Reused without change |
| `movie/src/providers/voice.ts` | Voices for films: `studio`, `command`, `none` | Got one more provider, `ai-voice` |
| `server/src/core/web.js` | Uploads with limits | Extended with private folders and more audio types |
| `server/src/features/system/backup.js` | Backup, and finding unused files | Knows recordings that scenes use |

## Data

The collections `videos` (with scenes inside), `characters`, `series`, `channels`, `ideas`, `settings`, `versions`, and the `movie_*` collections of the AI studio. A scene had `narration`, `speaker` and `voice` (Asha, Mohan or Neel). A character had one of the same three voices.

## Queues and jobs

Videos have a job inside their own document, and the worker looks for the next one. Films use the task graph of the AI studio, in memory or through RabbitMQ. There is no Redis. The voice studio follows the first pattern: jobs in MongoDB and a small loop in the server. RabbitMQ is optional in this project, so it could not be required.

## The way to a finished video

1. The AI writes a script, and the script becomes scenes.
2. Each scene gets a voice. Its length sets the length of the scene.
3. Pictures are chosen or drawn.
4. `render.js` joins voices, pictures, captions and music into the MP4.

Films in the AI studio have a similar chain with more steps: `record-voices`, `mix-sound`, frames, export.

## Limits found

- Three fixed voices without feelings, and no way to copy a voice.
- One voice for each scene, so two people could not talk in one scene.
- 8 GB of video memory and 11 GB of memory in WSL. This rules out large models and the stock loader of many others.
- The system has Python 3.14 without `venv` or `pip`, and no administrator rights are assumed. PyTorch needs an older Python of its own.

## Changes that were made

New: `server/src/engines/speech/`, `server/src/features/voice-studio/`, `client/src/pages/voice/`, three collections, and this folder. Existing files changed only where they meet the new part; the list is in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md). New fields are optional, so older documents need no migration.

Two alternatives were rejected:

- **A separate Python web service.** It would be one more server to start and protect. A child process that talks through pipes has no network port at all.
- **Storing sound in MongoDB.** Files in private folders with names in the database are what the project does already.
