# Production pipeline

The director adds `plan`, `script` and `assign`. After the script is approved, `assign` creates the rest (`story` in `movie/src/steps/v1.ts`; versions are listed in `movie/src/steps.ts`):

| Task key | Waits for | Checkpoint |
|---|---|---|
| `design.<cast or place>` | script | |
| `storyboard` | character designs | |
| `voices` | script | |
| `images.<id>` | its design | `character-design`, `environment-design` |
| `model.<cast>` | pictures | |
| `process.<cast>` | model | `character-3d` |
| `rig.<cast>`, `animate.<cast>` | the step before | `animation-preview` (on `animate`) |
| `set.<place or prop>`, `check.<…>` | design, picture | |
| `cameras` | storyboard | |
| `scene.<id>` | cameras, its models | |
| `timeline` | all scenes, voices | |
| `sound`, `render.<scene>` | timeline | |
| `assemble` → `qa` → `deliver` | the step before | `final-video` |

The script itself has the checkpoint `script`. Everything without a link runs in parallel.

## Checkpoints
A finished task with a checkpoint waits as `waiting_for_approval`. Approving locks its artifacts. Rejecting repeats the step that caused the result (pictures: the design; a kit model: the design; the final film: the storyboard) with the note as `input.feedback`, and everything built on it. Automatic mode approves at once and records `by: "automatic"`.

## Redoing work
Retrying a failed task is free. Redoing a finished one needs `force: true`: it also resets everything that used the result. After a new script the later tasks are planned again.

## Folders
```
projects/<slug>/  script storyboard characters environments images models/{original,processed,optimized} animations scenes audio renders output metadata
```
`renders/frames` is working space. Everything else is versioned and never replaced. `MOVIE_PROJECTS_DIR` moves the root. MongoDB keeps only metadata, in collections named `movie_*`.
