# Universal studio: assessment and plan

Branch `reyansh-ai-studio`. This extends the movie studio in `movie/`; nothing existing is replaced.

## What was already there

| Asked for | Already in the repository |
|---|---|
| Orchestration (DAG, lanes, retry, pause, recovery, RabbitMQ) | `src/orchestrator.ts`, `src/queue.ts`, `src/gpu.ts` |
| Versioned assets, approvals, audit log | `src/storage.ts`, `src/db.ts` |
| 3D: image to 3D, Blender, rigging, Three.js, cameras, frames, MP4 | `src/agents`, `workers/blender`, `engine`, `src/render.ts` |
| Hindi voices, sound, subtitles | `src/providers/voice.ts`, `src/sound.ts` |
| Channels, ideas, YouTube links and public view counts, characters, series | `server/`, `client/` |

## Decisions

- **Stack:** the repository is Express and React in JavaScript, with TypeScript in `movie/`. The brief prefers NestJS but also says to follow the repository and not rewrite. New code goes in `movie/` as TypeScript; no NestJS.
- **Two frame engines, one pipeline.** `animation-3d` uses Three.js. The other modes use a new 2D and hybrid "motion" engine. Both make numbered PNG frames, so sound, subtitles, MP4 and checks are shared.
- **Specialists are capabilities, not processes.** Each specialist in the brief points to the code that does its work, or is marked partial or planned.
- **Money:** the default limit is 0 USD and 0 credits. A paid provider runs only when the user raises it.
- **One user.** The studio listens on 127.0.0.1 and has no sign-in. Organisations, roles and access rules need a decision about hosting first, so they are planned, not started.
- **Nothing is published automatically.**

## Contract

`src/contracts.ts` and `src/media.ts` are shared. Only the main agent changes them, `src/db.ts`, `src/orchestrator.ts`, `src/routes.ts` and `src/agents/index.ts`.
