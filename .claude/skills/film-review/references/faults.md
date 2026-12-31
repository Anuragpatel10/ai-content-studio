# What to look for

"Checked" names the automatic check that covers part of it. Look anyway: these checks work with positions, not with pictures.

## 3D films

| Look for | Checked | Where to begin in `movie/` |
|---|---|---|
| A movement of the script is missing, or another is shown | Actions of the script, without jump | `src/agents/story.ts`: `NAMED`, `greeting`, `missingMoves` |
| Someone who feels, greets or speaks has their back to the viewer | Facing, for feelings only | `src/cinematography.ts`: `settle`, `feelsAway` |
| Two who talk or greet do not look at each other | Facing | `src/cinematography.ts`: `turnedAway`, `facing` |
| A thing on the ground is elsewhere in the next shot or scene | Small things, within a scene | `src/agents/story.ts`: `keepStanding`; `src/cinematography.ts`: `stay`, `settle` (`lies`) |
| A character is suddenly elsewhere inside a scene | no | `src/cinematography.ts`: `settle` |
| A thing floats, or is not in the hands of whoever has it | Small things, Actions of the script | `heldBy` in the storyboard; `src/cinematography.ts`: `inHands`, `strayThings`; `engine/Hold.ts` |
| Someone stands right before the camera | Before the camera | `src/cinematography.ts`: `nearLens`, `planCamera` |
| Someone speaks in their sleep | Speakers | `src/agents/staging.ts`: `arriveFirst`, `lengthen` |
| Someone walks through another or a tree | Paths | `src/cinematography.ts`: `walksThrough` |
| Someone or a plant hides the one who acts | In sight; plants of the set are not covered | `src/cinematography.ts`: `hidden`, `planCamera` |
| Head, ears or feet are cut off without reason | Camera, only that somebody is in the picture | `src/cinematography.ts`: `planCamera`, `FRAME` |
| Feet in or above the ground; limbs through body or clothes | no | `engine/CharacterManager.ts`; `workers/blender/animate.py` |
| Mouth moves while another speaks, or is still while speaking | no | `engine/Face.ts` |
| Light or place changes between two shots of one scene | no | `engine/LightingManager.ts`, storyboard |
| A character cannot be told from the background | no | design colours, `engine/LightingManager.ts` |

## Explainers, adverts and 2D stories

| Look for | Checked | Where to begin in `movie/` |
|---|---|---|
| The picture does not show what is said at that moment | no | the script's `slide`, `src/agents/story.ts` |
| Arrows, order or labels of a diagram are wrong | no | the script's `slide.items`; `src/layout.ts` |
| A chart does not fit the numbers that are said | no | the script; `motion/layers.ts` |
| Text overlaps, is cut off or is hard to read | text that fits | `src/layout.ts` |
| Broken or boxed Hindi letters | no | fonts in `motion/` |
| A person or thing looks different from scene to scene | Character consistency, opt-in | the picture's task on the Tasks page |
| Extra fingers, false writing or logos in AI pictures | no | the picture's task on the Tasks page |

## Every film

- The first three seconds show what the film is about.
- The story can be followed from the pictures alone.
- The last picture closes the story and does not stop in the middle of a movement.
- Captions do not cover a face, and say what the script says.
- Two shots in a row are not nearly the same picture.
- For children: nothing frightens by accident, such as a face in the dark or staring eyes.
