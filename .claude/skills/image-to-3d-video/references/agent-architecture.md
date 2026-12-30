# Agent architecture

These are runtime agents: TypeScript code that runs tasks. The development subagents in `.claude/agents/` are something else; they help to write this repository.

| File in `movie/src/agents` | Agents |
|---|---|
| `story.ts` | director, script-writer, storyboard |
| `design.ts` | character-designer, environment-designer, image-generation |
| `models.ts` | image-to-3d, technical-artist, rigging, animation |
| `staging.ts` | cinematographer, scene-builder, animation-director |
| `output.ts` | audio, rendering, quality-assurance |

An agent (`base.ts`) has an id, responsibilities, tools, a retry policy, a lane and `actions`. An action has a zod `input` and `output`, a time limit, an optional `validate`, and `run(input, ctx)`.

`ctx` gives: `dep(key)` and `deps(prefix)` for results of earlier tasks, `save()` for a versioned file, `progress()`, `log()`, `cost()`, `signal`, `tmp`, `feedback`, and `spawn()` (director only).

## Rules of the orchestrator
- State is in MongoDB. A queue message only says that a task is ready; a worker claims it atomically, so lost or doubled messages do no harm.
- Statuses: `pending → queued → running → waiting_for_approval → completed`, or `failed`, `cancelled`.
- A failed attempt waits (backoff doubles) and runs again. `FatalError` is not tried again: use it when repeating cannot help.
- A worker sends a heartbeat. Silent for 45 s: the task goes back in line.
- Lanes limit parallel work: `llm` 3, `cpu` 3, `gpu` 1, `blender` 1, `render` 1. Change with `MOVIE_LANE_<NAME>`.
- With `RABBITMQ_URL` the queue is RabbitMQ, otherwise it runs in the process. `node movie/src/worker-main.ts render,blender` adds a worker; it needs `MONGODB_URI`, `RABBITMQ_URL` and the same projects folder.

## Add an action
1. Write it with `action({ input, output, timeoutMs, run })` in the agent that is responsible.
2. Pass `ctx.signal` to everything that waits. Save files with `ctx.save` and an honest `label`.
3. Add the task to `story` in a new version of the production steps (`movie/src/steps.ts`) with its `after` keys. Never edit a published version. A task can only read results it waits for.
4. Test: `node --test movie/test/units.test.ts` checks the graph.
