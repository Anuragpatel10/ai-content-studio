---
name: kit-character
description: "Adds a character (species) or a place to this repository's 3D model kit in fixed steps, and checks one: entered in every list, right size, feet on the ground, face and hands visible, all movements there, a stage that is flat and free, and one sheet of pictures from all sides and in the poses that matter. Use it when the user wants a new animal, person, character kind, place or set for 3D films, when a kit character or place looks or moves wrong, or after a change in make_character.py, make_environment.py, rig.py or animate.py. To see whether an engine change broke films, use film-test; to make one film, use image-to-3d-video."
---

# Kit character

The kit builds characters and places from code in Blender. A new one has to be entered in several files, and most of them give no error when it is forgotten. From the repository folder:

```bash
K=.claude/skills/kit-character/scripts/kit.mjs
node $K list                         # every character and place, and where one is missing; a second
node $K character bear               # measure it and draw the sheet; about 20 s, later 8 s
node $K character bear --numbers     # measure only
node $K place river
```

Exit code 0: no fault; 1: a fault; 2: it could not run. **No fault does not mean that it looks good.** Open the sheet it names with Read. It uses the studio's own Blender workers, camera rules and engine, with the colours and height a design has without an AI. It builds again only when the Blender code, the height or the colours change. No AI, database or running studio is needed.

## Before you start

- "Mia" or "a brown bear in a red coat" is not a new kind. Names, colours, clothes and height are the design of one character, and belong under Characters in the dashboard. A new kind is needed only for another shape.
- Run the check on the existing character or place that is nearest to the new one. Its sheet is what the new one is compared with, and a fault it has already is not yours.
- Run `node .claude/skills/film-test/scripts/film-test.mjs run`, so that later changes in the films can be told from earlier ones.
- One Blender at a time. Do not run this next to a film that is being made.

## Add a character

One lower-case English word, such as `squirrel`. It must not be a thing in `PROP_KINDS`, or be contained in another word that stories often use: the brief finds a species by searching the text for it.

| # | File | What |
|---|---|---|
| 1 | [make_character.py](../../../movie/workers/blender/make_character.py) | a row in `SPECIES`: ears, muzzle, `out` (how far the snout comes forward), tail, cheeks, and flags such as `whiskers`, `mask`, `belly`. The comment above it lists the kinds of ears and tails |
| 2 | same file | only when needed: a new kind in `ears()` or `tail()`, or new parts in `character()` |
| 3 | [contracts.ts](../../../movie/src/contracts.ts) | `SPECIES`. From here the prompts for the script and the checks know it |
| 4 | [design.ts](../../../movie/src/agents/design.ts) | `FUR` (body, belly, accent) and `TALL` (metres, in proportion to the others) |
| 5 | [Brief.jsx](../../../client/src/pages/movies/Brief.jsx) | `SPECIES`, so that it can be chosen for a film |
| 6 | [Characters.jsx](../../../client/src/pages/Characters.jsx) | `FIGURES`, so that it can be chosen for a character |
| 7 | [cinematography.ts](../../../movie/src/cinematography.ts) | `faceAt`, only when the check says so: long ears or tall hair put the face lower or higher than usual |

A new part needs a `tag`. The tag decides what clothes lie on and what the mouth and the scarf ignore. Ears and tail also need their two points in `J`, or no bone moves them.

Then:

1. `character <name> --numbers` until no fault is left, then the sheet.
2. Look at the sheet, row by row (below). Compare with the nearest existing character: could a child tell them apart from far away, by the outline alone?
3. If you changed code that others share, such as `ears()`, `rig.py` or `animate.py`, check every character: `for c in $(node $K list | sed -n '/places/q;s/^  \([a-z]*\) .*/\1/p'); do node $K character $c --numbers; done`. It takes about three minutes.

## Add a place

| # | File | What |
|---|---|---|
| 1 | [make_environment.py](../../../movie/workers/blender/make_environment.py) | a function that builds it, and a line in `KINDS`. Start from the nearest one; `P.ground()`, `woodland`, `P.scatter`, `P.carpet`, `cottage` and `fence` do most of the work |
| 2 | [contracts.ts](../../../movie/src/contracts.ts) | `PLACES` |
| 3 | [design.ts](../../../movie/src/agents/design.ts) | `SUN`: its usual light |
| 4 | [sound.ts](../../../movie/src/sound.ts) | `AmbienceKind`, and in `ambience()` what it sounds like. Without a rule of its own it gets wind and birds |
| 5 | [story.ts](../../../movie/src/agents/story.ts) | only when a writer has to know something: which words of a story mean this place, or where to stand in it. The river has both |

Rules of the set. The check measures the first three:

- **The stage is flat and empty:** x -6 to 6, z -4 to 4 (in Blender y is the other way round: -y is towards the camera). Things that stand there are walked through. Only grass and flowers may: name them `grass…`, `flowers…` or `meadow_flowers…`, and the engine lets them sink where somebody stands.
- **The camera side is free**, because the cameras stand at +z. `P.free()` keeps scattered things out of both; what you place by hand is not checked by it.
- **The world does not end** inside a picture. The ground is 96 m wide, and fog hides the rest.
- **A room has walls on both sides up to z 20**, and floor as far, or a look to the side goes past them. The check looks to both sides in every place whose usual light in `SUN` is `interior`.
- Names of materials matter. `ground`, `bark`, `rock`, `wood` and `wall` get photographed surfaces, a name with `leaf`, `foliage`, `grass`, `flower` or `petal` sways in the wind, and `water` becomes water.
- Colours come from `P.col`, so that a design can change them. Chance comes from `P.r`, so that it is the same every time.

Then check it: `place <name>`, and look at the sheet.

## Reading the sheet

Characters, four rows of four; the output names every picture.

- **Standing:** a clear outline, clothes on the body and not in it, ears and tail right from the back too.
- **Face:** eyes and mouth free, the open mouth on the muzzle, the sad lids over the eyes and not beside them.
- **Walking and waving:** legs and arms bend in the joints, the other foot is in front in the second picture, the raised hand stands out from ears and hair.
- **Holding, sitting, asleep:** both hands on the ball, nothing pushed through the ground or the belly.

Places, three rows of three: is it clear at once where we are, does the figure stand out from what is behind it and from the floor, does the light of the night work, and does anything float or stand in something else? The figure is the rabbit, 1 m tall. The view towards the camera side may be empty, since films seldom show it, but it must not be broken.

## When it is good

1. `npx tsc -p .` and `node --test --test-concurrency=3 test/*.test.ts` in `movie/`.
2. `film-test`: the old films must look as before. For a character with an unusual shape, add a short film with it, and its look to `LOOKS` in `parts.mjs`.
3. The two pages in the dashboard: `node .claude/skills/dashboard-test/scripts/dashboard.mjs pages`.
4. Show the user the sheet, and say what you decided by taste, such as height and colours.
5. Not tested by any of this: whether the AI chooses it at the right moment. A short real film shows that. Offer it, since it uses the user's database and Claude account.

A film that was made earlier keeps its models, also after a change to the kit.

## What the check does not see

- Beauty, and likeness to the real animal.
- Clothes other than the small scarf, other head sizes and proportions that a design may ask for (`headScale` 0.6 to 1.8). It checks 1.25.
- Clothes that go through the body, and gaps between them. Look for those.
- Places with other seeds and densities than one of each, and things that float.
- Movements between the pictures, apart from feet and torn skin, which are measured at eight moments of every movement.

`--model file.glb` checks a finished file under the same rules, for example a character made from a picture. It needs the bones and the points of the face that the studio's own steps write; the size is compared with `TALL`.

If the script says that a list is not there any more, the code was changed: correct `WHERE` in [kit.mjs](scripts/kit.mjs), and never remove the line. Results are in `server/.data/kit-character`, which git ignores.
