# Platform architecture

| Part | Where |
|---|---|
| Contracts (zod), also used in the browser | `movie/src/contracts.ts` (3D films), `movie/src/media.ts` (modes, limits, motion films, edits) |
| Database models | `movie/src/db.ts`, collections `movie_*` |
| Orchestrator and queue | `movie/src/orchestrator.ts`, `queue.ts`, `gpu.ts` |
| Agents | `movie/src/agents/*.ts`; `specialists.ts` maps the team to them |
| Providers | `movie/src/providers/*.ts`; `registry.ts` lists them all |
| Engines | `movie/engine` (Three.js), `movie/motion` (2D and hybrid) |
| HTTP | `movie/src/routes.ts` under `/api/movies`, mounted by `server/` |
| Dashboard | `client/src/pages/movies` |

- MongoDB holds the state and the paths. Media files are on disk: `projects/<slug>/{script,images,models,scenes,clips,audio,renders,output,edits,metadata}` and `library/`.
- Files are versioned (`name.v2.ext`) and never replaced.
- Both engines draw a frame from a time only, so any frame can be rendered alone, in any order.
- One user, on 127.0.0.1, no sign-in. Do not expose the port. Accounts and roles do not exist.

Before a change to several parts, read `movie/CONTRACTS.md` and change the contract first.
