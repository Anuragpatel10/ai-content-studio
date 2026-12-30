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

## State

Words used: **tested** = built, tested and used for a real film or page here. **Built, not tried** = tested only against a stand-in. **Partial**, **planned** as they say.

| Part of the brief | State | What is there, what is missing |
|---|---|---|
| Skill with 23 references, templates, scripts | tested | `.claude/skills/reyansh-ai-media-studio` |
| Specialists as capabilities | tested | 52 roles; the Studio team page shows which are partial (15) or planned (7) |
| Orchestration, queue, recovery, events, dead letters | tested | with and without RabbitMQ |
| Autonomy levels, limits, bounded repair | tested | the repair loop ran in tests; no real film has needed one yet |
| Media router | tested | Claude, with rules as fallback |
| 3D films | tested | models from the built-in kit |
| Explainers and advertisements | tested | product shots were drawings, not AI video |
| 2D stories | partial | pictures move as a whole; no jointed characters. No film of this kind has been made |
| Realistic AI video | needs a model or a key | adapters for Wan 2.2 in ComfyUI, Runway and Gemini: built, not tried |
| Image to 3D | needs a model | Hunyuan3D, TRELLIS: built, not tried |
| Video to 3D | planned | |
| Character and place library | tested | reuse in a new film |
| Effects | tested in the motion engine | 3D films have water, particles and fog |
| Voices, music, effects, subtitles | tested | |
| Lip-sync and blinking in 3D films | tested | characters from the built-in kit; not on models made from pictures |
| Dubbing, AI music | planned | |
| Editor | partial | cut, reorder, fades, volumes, subtitles, 3 shapes, versions, undo. No free tracks, keyframes or grading |
| Quality checks | tested | measured by code; no model judges the pictures |
| Memory | tested | per film; between films only numbers about tools |
| GPU sharing | tested | with a test probe; no heavy model has run |
| Dashboard | tested | films, new production, library, team, agents, providers, memory; per film: tasks and graph, assets, preview, video, editor, log |
| Publishing, analytics of AI films | planned | needs a YouTube sign-in and your permission for each upload |
| Accounts, organisations, roles | planned | needs a decision about hosting |
| S3 storage, OpenTelemetry, WebSockets | planned | files on disk, JSON logs, and polling are used |
| NestJS | decided against | see above |
