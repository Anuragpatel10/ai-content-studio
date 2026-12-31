# Content Studio V2: tasks

The order follows the V2 roadmap: reliability first, then creative direction, production quality, learning, and the wider platform.
What exists was checked in the code on 30 December 2026. Technical reference: [docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md).

**Status:** ✅ done and tested · 🧪 done, tested only with stand-ins · 🔨 partly there · ⬜ not started · 🔑 needs an account, a model server or hardware

**Rules**

- One Node.js process and MongoDB. No microservices.
- One heavy job on the graphics card at a time (RTX 4060, 8 GB; 24 GB of RAM).
- A new agent must have its own input, output, checks and result. No second name for the same AI call.
- Nothing is published or paid for without your permission.

## Already there, so not a task

The roadmap asks for these, and the code has them: a task graph in MongoDB with priorities, leases, retries, approvals, pause, resume and recovery; five resource lanes; a graph page; redoing one task and what depends on it; versioned files with SHA-256; film memory; repairs after quality checks; an editor with fades, sound and subtitles; feelings and one saved voice for each character; provider fallbacks; ideas from search suggestions.

## Phase 1: reliability (P0)

| Id | Task | Status | Done when |
|---|---|---|---|
| P0-1 | One lock and one set of limits for all heavy work | 🧪 | A job that lost the card stops; a waiting voice job holds no video memory; films keep to heat, disk and battery limits. *Left: one real run each of VoxCPM2 and a film* |
| P0-2 | Backup of database and files, with a check and a way back | ✅ | Files are saved once each; a check restores for real; lost files come back; nothing is overwritten. *Left: automatic weekly check, copy to another drive* |
| P0-3 | Safe to retry: a crash at any point leaves no double or lost result | 🧪 | A test stops a film at every step of saving, and the result is the same as without a stop. Paid clips are followed after a restart. *Left: one real restart during a Runway or Gemini clip (needs a key). An AI step that answers differently the second time still leaves its first file as an older version* |
| P0-4 | Job tracing | 🧪 | Each run of a task shows its wait, duration, provider, attempts, peak video memory and error, on the film's page. *Left: see the peak memory of one real job on the graphics card. Blender always works on the processor and shows none* |
| P0-5 | After a stopped 3D job the next one waits until the server is idle; GPU rendering takes the lock | 🧪 | The next job never starts while Hunyuan3D, TRELLIS or ComfyUI still works, also after a crash. *Left: one real cancel at each server (P0-6). Hunyuan3D 2.0 hides failed jobs, so there the wait can last 20 minutes* |
| P0-6 | Tests against real services, started by hand | 🔑 | ComfyUI, Hunyuan3D, TRELLIS, Runway and Gemini each have one small real test that is skipped when the service is absent. *The tests are written (`npm run test:real -w movie`). Left: run them, with a server or key of yours* |

## Phase 2: creative direction (P1)

| Id | Task | Status | Needs | Done when |
|---|---|---|---|---|
| P1-1 | Creative brief: one sentence becomes mode, audience, look, scenes, characters, voices, music, reuse and checks | ✅ | P0-3 | You approve or change the brief once, and planning follows it. It replaces the separate choice of mode. *Tested with a whole explainer film, and one real answer of Claude. Left: a whole 3D film with a brief. What must be right is shown to you at the end, and not measured* |
| P1-2 | Character DNA: one record for face, body, clothes, colours, voice, manner and reference pictures | ✅ | – | Videos, films and voices read the same record, and a 3D model knows whose it is. *Tested with stand-ins for the AI, the image model and the voice model. Left: a whole 3D film with a saved character, and reference pictures with a real ComfyUI* |
| P1-3 | Research and fact check with sources | ✅ | P1-1 | Every claim has a source or is marked as unproven. *Off until you turn it on. For all kinds of film except 3D stories. Left: the scripts under Videos* |
| P1-4 | Story continuity check | ✅ | P1-2 | Contradictions between scenes and episodes are found before pictures are made. *For AI studio films and for Videos with their series. The script is corrected once* |
| P1-5 | Provider choice from measurements | ✅ | P0-4 | Memory, heat, past time and failures decide, and the reason is shown. *For pictures and 3D models; video has only one free tool. Tested with stand-ins. Left: real ComfyUI, Hunyuan3D and TRELLIS side by side* |
| P1-6 | Workflow templates with versions | ✅ | P0-3 | A film keeps the version it began with. *Version 1 is the only one so far; the change to a second one was tested with an example. Prompts and tools have no versions* |

## Phase 3: production quality

| Id | Task | Status | Needs |
|---|---|---|---|
| P2-1 | Audio intelligence: timing, sounds and mouth shapes from a recording, for all three parts. Needs the optional 48 MB model under System > Engines | ✅ | – |
| P2-2 | Lip-sync and faces in 3D films: mouths follow the sounds, eyes blink, beaks open. *Left: models made from pictures (with P2-3), facial expressions* | ✅ | P2-1 |
| P2-3 | Image-to-3D with a real model, and quality limits for it | 🔑 | P0-5, P0-6 |
| P2-4 | Consistency score for characters in pictures and clips. *In Videos with a button; in films opt-in, with repair. The chosen AI judges, code makes the score. Left: a run with real AI video clips (needs a video model)* | ✅ | P1-2 |
| P2-5 | Colour grading: one colour mood for a whole film (Edit tab, on export) or video (Setup tab). *Left: evening out scenes that differ from each other, own colour tables* | ✅ | – |
| P2-6 | Asset search, tags, duplicates and "used in": the page **Files**. *Left: choosing a file from there for a scene, finding pictures that only look alike* | ✅ | P1-2 |
| P2-7 | More movements and camera choices: nine movements (wave, point, clap, cheer, laugh, sad, surprised, sleep, nod), three shots (two-shot, low and high angle), zoom. *Left: characters in the library keep their eight old movements; the dog's arms do not move (skeleton fault)* | ✅ | – |

### Faults seen in the test film "Test: bear and mouse" (30 December 2026)

Each is a small task of its own. Smallest first; P2-11 is the largest. The code is in `movie/src`. The skill `film-test` keeps watch over P2-9 to P2-11 in short test films.

| Id | Task | Status | Needs | Done when |
|---|---|---|---|---|
| P2-8 | The report misses a movement when the script words it in another way, such as "waves in a friendly way" (`missingMoves` in `agents/story.ts`). *The wave is in the film "Test: ball at the river"* | ✅ | – | The missing wave of this film is found, and "the waves of the river" still is not |
| P2-9 | Someone sad or surprised can have their back to the viewer. At a river the storyboard rules make characters face the water (`agents/story.ts`, `settle` in `cinematography.ts`) | ✅ | – | Whoever shows a feeling is turned at least partly to the viewer, and the report finds who is not |
| P2-10 | A small thing on the ground, such as a ball, jumps to another place between two scenes. Only trees and rocks stay (`STANDS`, `keepStanding` and `stay`) | ✅ | – | It lies in the same place until somebody takes it |
| P2-11 | Characters cannot hold things: a ball that is picked up sits on the mouse's head | ✅ | P2-10 | A small thing is held before the body and moves along, for a small and a big character. |

### Faults seen in the model kit (31 December 2026)

Found by the skill `kit-character`, which also shows when they are gone: `node .claude/skills/kit-character/scripts/kit.mjs character dog`.

| Id | Task | Status | Needs | Done when |
|---|---|---|---|---|
| P2-12 | The dog's arms do not move, so it cannot wave or hold. The weight of its hanging ears has no end past the ear tip and takes the arms too (`movie/workers/blender/rig.py`) | ✅ | – | The check of the dog has no fault, and its sheet shows it waving and holding the ball |
| P2-13 | Elephant: one scarf end lies over the trunk, held things are away from its hands, and the skin is pulled out in `look` | ✅ | – | The check of the elephant has no fault, and the scarf hangs on the chest |
| P2-14 | Adult: close shots aim below the face (`faceAt` in `cinematography.ts`), and skin shows between shirt and hem | ✅ | – | The check of the adult has no fault, and no skin shows at the hips |
| P2-15 | Interior: the white rug is so bright that a light character on it looks washed out | ✅ | – | The rabbit stands out clearly on the rug |
| P2-16 | Interior: the side walls end just before the stage, so a close look to the side can show past them, as it did in the new classroom (`interior` in `make_environment.py`) | ✅ | – | A close shot to the left and one to the right show only the room |

### More characters and places (31 December 2026)

✅ Tiger, cow, tortoise and crocodile; a school (a classroom) and a market. The test film `school-market` of the skill `film-test` has all of them. Not tried yet: whether the AI chooses the tiger, cow, crocodile, school and market well in a real film.

### Faults seen in the film of the hare and the tortoise (31 December 2026)

The test film `race` of the skill `film-test` has all four situations.

| Id | Task | Status | Needs | Done when |
|---|---|---|---|---|
| P2-17 | No finish line in the kit: the AI used a rock, and nobody sees who wins | ✅ | – | A kind `finish-line` that people walk through, and the camera sees the face of the winner |
| P2-18 | The tortoise is 0.85 m and looks bigger than the rabbit, whose 1 m includes the ears | ✅ | – | It is 0.6 m |
| P2-19 | In a full scene a line is spoken while its speaker still sleeps or is on the way (`arriveFirst` in `agents/staging.ts`) | ✅ | – | The scene gets more time, first from the other scenes, and the report finds whoever speaks in their sleep |
| P2-20 | Somebody small stands right before the lens of a shot about another (`planCamera`, `nearLens` in `cinematography.ts`) | ✅ | – | The camera goes around them, and the report names it |

## Phase 4: learning

| Id | Task | Status | Needs |
|---|---|---|---|
| P3-1 | YouTube sign-in for watch time and retention | 🔑 | a Google project of yours |
| P3-2 | Which topics, titles, thumbnails and lengths did well: Analytics, **What works**. *Left: watch time and retention (P3-1); what the pictures show, beyond light and colour* | ✅ | P3-1 for retention |
| P3-3 | Lessons go into the next creative brief, and you can see and remove them. *Clear ones are used, hints only if you tick them. Left: a film with lessons of a real linked channel; lessons for normal videos; keeping one out of all later films* | 🧪 | P1-1, P3-2 |
| P3-4 | Trends, gaps and competitors: Ideas, **Other channels**. *Left: rising or falling over time (needs weeks of numbers), search volumes, the same topic in another script, films in the list of what you made* | ✅ | – |

## Phase 5: later

Uploads to platforms after your permission, shared templates, several films at once, automation rules, and render workers on other computers.
