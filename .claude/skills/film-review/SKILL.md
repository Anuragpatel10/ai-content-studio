---
name: film-review
description: "Watches a film made by this repository's AI studio and finds what the automatic checks cannot judge: someone with their back to the viewer, things that jump between shots, a movement of the script that is missing, objects that float, plants before the camera, captions over a face, a picture that does not show what is said. Use it after a film is made or an engine change, or when the user asks to review, check, watch, judge or find mistakes in a film, explainer or advert in projects/, compare it with its script, or says that something in it looks wrong."
---

# Film review

The studio's checks measure a film. This skill looks at it. It reports faults with a time and a picture; it changes neither the film nor the code.

## 1. Prepare

From the repository folder:

```bash
node .claude/skills/film-review/scripts/review.mjs projects/<slug>
```

It writes `renders/review/review.md` in the film's folder, with one or more picture sheets per scene. `--scene ID` does one scene, `--width 720` gives larger pictures, `--out DIR` another place. It needs no server, no database and no AI call. Without a finished video it draws the pictures itself, which loads the processor a little.

If the folder does not exist, say so. A film that was removed and cleared under Storage cannot be reviewed.

## 2. Look

1. Read `review.md`: the failed checks, then **Look here first**.
2. Open every sheet with Read. A row is one shot (in an explainer or advert, a third of the scene): beginning, middle, end.
3. Per scene, first say to yourself what the pictures show, and only then read the script. Whoever reads first sees what they expect.
4. Go through the list in [faults](references/faults.md).
5. Compare the last row of a scene with the first row of the next one in the same place.
6. For anything doubtful, run again with `--scene ID --width 960`.

Three pictures per shot miss what happens between them. For a movement that may stutter or pass through something, take more moments from the video:

```bash
node_modules/ffmpeg-static/ffmpeg -ss 12.0 -t 1 -i projects/<slug>/output/<slug>.v1.mp4 -vf "fps=8,scale=360:-2,tile=4x2" -frames:v 1 /path/to/scratch/moment.jpg
```

## 3. Decide

- **A fault** is something you can see, or a contradiction between two numbers that you checked in the picture. A hint alone is not a fault.
- Say which it was: *seen* or *from the film file*.
- Do not repeat what the automatic checks already found, except to confirm or refute it.
- Taste is not a fault. Put it under "Could be better", at most three points.
- Finding nothing is a valid result. Do not fill the list.

## 4. Report

Begin with one sentence: can it be shown as it is, or what must change first. Then a table, worst first:

| Time | Scene and shot | What is wrong | How I know | Likely cause |
|---|---|---|---|---|

Levels: **must fix** (the story is wrong or cannot be understood), **should fix** (a viewer notices), **small**.

For the cause, name a file and function only after you have looked at the code. The table in [faults](references/faults.md) says where to begin. Say whether the fault belongs to this film (redo a step) or to the studio (it will come back in the next film).

Always end with what you did not check. You cannot hear: voices, pronunciation, music and the match of sound and picture need a person. The skill `sound-review` finds the places to listen to. Claims of fact need a person too.

## After the review

Ask before you change anything. If the user agrees:
- **This film:** redo the step from the film's Tasks page, with the note you would give.
- **The studio:** add the fault to `TODO.md` in the style of the table "Faults seen in the test film", with a "Done when" that can be tested.
- **A kind of fault that is not in the list yet:** add it to [faults](references/faults.md).
