# Agents

An agent is code, not a prompt file. Each one (`src/agents/`) has an id, responsibilities, tools, a retry policy, a lane, and actions. An action has an input schema, an output schema, a time limit, a handler and optional checks. A result that does not match its schema or checks counts as a failed attempt.

| Agent | Actions | Lane |
|---|---|---|
| `director` | `plan-production`, `assign-production`, `deliver` | cpu |
| `media-router` | `write-brief` (`choose-mode` only in films from before the brief) | llm |
| `script-writer` | `write-script` | llm |
| `storyboard` | `draw-storyboard` | llm |
| `character-designer` | `design-character` | llm |
| `environment-designer` | `design-environment` (llm), `build-set`, `build-prop` | blender |
| `image-generation` | `character-references`, `environment-reference` | gpu for local ComfyUI, llm for Claude, else cpu |
| `image-to-3d` | `generate-character` | gpu for a local model, blender for the kit, else cpu |
| `technical-artist` | `process-model` (blender), `check-model` (cpu) | |
| `rigging` | `rig-character` | blender |
| `animation` | `animate-character` | blender |
| `cinematographer` | `plan-cameras` | cpu |
| `scene-builder` | `build-scene` | render |
| `animation-director` | `direct-timeline` | cpu |
| `audio` | `record-voices`, `mix-sound` | gpu for voices from the AI Voice Studio, else cpu |
| `rendering` | `render-scene`, `assemble-video` | render |
| `quality-assurance` | `review-film` | cpu |

Claude writes the script, storyboard and designs. The other agents are deterministic code. If Claude cannot be used (turned off, not installed, not signed in), the four writing agents use built-in rules and label the result so. If Claude is available but fails, the task fails and is tried again; it does not fall back silently.

## Task graph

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

## Status

Tasks: `pending`, `queued`, `running`, `waiting_for_approval`, `completed`, `failed`, `cancelled`.
Films also have `draft` and `paused`. A film is `failed` only when nothing else can go on.

## Approvals

`script`, `character-design`, `environment-design`, `character-3d`, `animation-preview`, `final-video`.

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

## Retry and redo

- A failure is tried again with a doubling pause, 2 or 3 attempts in total depending on the agent. A `FatalError` (missing key, refused request, impossible input) is not tried again.
- **Retry** on a failed or cancelled task starts it with fresh attempts.
- **Redo** on finished work needs confirmation (`force`); without it the API answers 409. It runs the task and everything that used its result again. Older versions stay on disk.
- Redoing the script or `assign` replaces the whole later task list.
- **Pause** lets running tasks finish and starts no new ones. **Cancel** interrupts them; starting the film again continues with the finished work.

## Autonomy, limits and repair

- **Levels:** `autonomous` asks nothing, `supervised` stops for the brief, the script and the final film, `manual` stops at every checkpoint.
- **Limits** per film: USD, credits, AI calls, minutes of work, repairs. At a limit the film pauses and says which one.
- **Repair:** a review can return `problems` that name the task behind them. That task runs again with a note, then everything built on it, then the review. Work a person approved is never replaced this way.
- **Events:** log entries carry an `event` such as `task.failed` or `production.completed`.
- **Memory:** decisions and successful repairs of a film go into its later prompts. Between films, only run times and failures of tools are shared.
- **Dead letters:** with RabbitMQ, messages that cannot be read or handled go to `movie.dead` with the reason in the header `why`.

## Adding an agent action

1. Write it with `action({ input, output, timeoutMs, run })` in the agent's file. Save files only through `ctx.save`, with an honest `label`.
2. Pass `ctx.signal` to every process and request, so that cancelling works.
3. Add its task and dependencies in a new version of the production steps, as below.


## Changing the production steps

The steps are in `src/steps/v1.ts`, `v2.ts` and so on, listed in `src/steps.ts`. A film notes the newest version when it starts (`steps` on the project) and plans with that version again when a step is redone. Films from before the numbers count as version 1.

1. Never edit a version that films were made with. Copy the newest file to the next number and change the copy.
2. Say in `change` what is different, and add it at the end of `STEPS`.
3. Run `RECORD_STEPS=1 node --test test/steps.test.ts` once. It writes `test/steps/v<n>.json`, which is compared from then on.
4. Keep every action that an older version asks for. The same test checks that.

Only the list of steps and their order is kept. How an agent does a step, its prompts and its tools follow the studio's code, also in an older film. Until a new version is in a release, it may still be edited: delete its recorded plan and record it again.

A new agent also needs its id in `AGENT_IDS` and an entry in `agents/index.ts`.

These runtime agents have nothing to do with the Claude Code subagents in `.claude/agents`, which help to develop the code.
