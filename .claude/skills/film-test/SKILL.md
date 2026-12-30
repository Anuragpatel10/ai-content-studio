---
name: film-test
description: "Makes the same five short 3D films after a change to this repository's film engine and compares them with the last accepted pictures: finds new faults (a back to the viewer, things that jump, a ball that floats, a missing movement), says which known faults are gone, and shows every changed shot before and after. Needs no AI, database, voices or running studio. Use it before and after a change in movie/src/cinematography.ts, movie/src/agents/story.ts or staging.ts, movie/engine or movie/workers/blender, when working on a film fault from TODO.md, or when the user asks whether a change broke the films. To judge one finished film, use film-review."
---

# Film test

A fix for one scene can break another, and unit tests do not see pictures. From the repository folder:

```bash
T=.claude/skills/film-test
node $T/scripts/film-test.mjs run                  # all films, about 15 seconds
node $T/scripts/film-test.mjs run ball --numbers   # one film, faults only, about a second
node $T/scripts/film-test.mjs accept               # the last run is from now on the good version
```

Exit code 0: no new fault; 1: a new fault; 2: it could not run. **Exit code 0 does not mean that nothing changed.** Read the lines "looks different".

The films use fixed scripts and storyboards, with the mistakes an AI makes in them. The studio's own code does the rest: staging, cameras, timeline and drawing. The first run builds the models in Blender, and so does the first run after a change to the Blender code.

## Around a change

1. **Before you change anything**, run it. If a shot looks different already, the accepted version is old: look at the sheets, and accept them if they are right. Without this step you cannot tell your change from an earlier one.
2. Change the code. Use `--numbers` while you work.
3. Run it with pictures. Open every sheet it names with Read: red frame is before, green is after.
4. For each changed shot, say whether it is better, worse or only different. A shot that you did not mean to change is a question to answer, not to wave through.
5. Accept only when every change is wanted. Tell the user what changed in the pictures, and ask when it is a matter of taste.

It draws exactly the same pictures each time on one computer, so even "only 60 pixels" is a real change. After a new graphics driver or browser, everything may differ a little: accept once, with unchanged code.

## Known faults

`films/known.json` lists faults that have a task in `TODO.md`. They do not fail the test.

- **GONE**: your change removed one. Check it in the picture, since a fault can also vanish because the scene changed. Then remove the line.
- **NEW FAULT**: fix it. Put it on the list only if the user agrees to leave it, with a task in `TODO.md`. Never to make the test pass.

## Add a film

When a fault is found in a real film, copy its storyboard into the smallest scene that still shows it. See [ball.mjs](films/ball.mjs) for a short one, and [parts.mjs](scripts/parts.mjs) for the words.

- See it fail before you fix the engine. If it does not show the fault, it does not test it.
- `expect` is for what only this film can say. Faults to look for in all films belong in `faultsOf` in the script.
- A movement repeats every 1.4 to 4 seconds and is seen at three moments. Give the shot another length if the arms happen to be down.
- A new species needs a look in `LOOKS`, a new thing a colour in `THINGS`.
- `surfaces: true` lays pictures on the ground, bark, rock, wood and walls, as new films have them. They are drawn patterns, not the photographs from Poly Haven, so no internet is needed. Judge how the real ones look in a real film.
- When holding things is built (P2-11), change `ball.mjs` to the new way of saying it.

## What it does not test

- What the AI writes: the words of the prompts for script and storyboard. For those, make a real film and use `film-review`.
- Models made from pictures, real voices, sound, captions and the finished video file.
- Explainers, adverts and 2D films.
- Movement between the three pictures of a shot.

Say so in your report. The pictures are in `server/.data/film-test`, which git ignores: another computer has to accept its own.
