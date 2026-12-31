# Animation system

Clips in every new character GLB: `idle walk run jump talk look sit dance wave point clap cheer laugh sad surprised sleep nod`. They loop and stay in place; the engine moves the character.

- **Position:** `from` → `to` over the whole shot. Someone who is not in a shot waits where they were last seen.
- **Speed:** walking fits about 1 body height per second, running 2.2. The engine adapts the clip to the distance, so feet hold the ground, but an extreme speed still looks wrong. The storyboard step changes `walk` to `run` or shortens the path when needed.
- **Direction:** when shots are planned, walkers face the way they go, then `lookAt` an id counts, then `rotationY`. In a finished scene file `rotationY` wins if it is there.
- **Talking:** the animation director changes `idle` and `look` to `talk` while a character speaks. The mouth follows the sounds (`speech` in the scene file, drawn by `engine/Face.ts`) when the model has face marks; the model kit writes them, generated models have none.
- **Between clips** the engine blends for a moment.
- **Paths:** a figure walks in a straight line. When shots are planned, whoever would walk through another or through a tree stops in front, or takes a lane beside them (`around` in `cinematography.ts`).
- **Hiding:** when somebody or a trunk hides another, `planCamera` swings the camera up to 50 degrees to the side (`hidden` in `cinematography.ts`). A sleeper always faces the front.
- **Coming and waking:** a sleeper goes on sleeping until the visitor has arrived (`sleepOn`), and a visitor speaks after arriving (`arriveFirst` in `staging.ts`). `wakesAt` on an actor is the share of the shot in which they still sleep; then the eyes open in the picture. A visitor who would come from the front comes from the side (`settle`).
- **Words and pictures:** `says` on a shot holds the numbers of the lines that belong to it. `fitVoices` starts the line with the shot; when there is no time to wait, the shot begins earlier.
- **Together:** when two near each other laugh, cheer, clap or dance and only near shots of one show it, the first such shot becomes a two-shot (`together`). A near shot avoids a cut-off piece of somebody else at its edge (`cutOff`).
- **Look** turns the head to all sides, so with a `lookAt` it becomes `idle`, which keeps the face on the other.
- **Plants:** grass and flowers sink into the ground where somebody stands or walks, and before a near camera (`lanes` in `engine/EnvironmentManager.ts`). The set model itself is not changed.
- **Cheer, clap and dance** are turned half to the viewer, because raised arms do not show from the side.
- **Small things** (ball, flower, lantern, treasure, mushroom, star) lie where they were left until somebody takes them. `heldBy` in a prop cue puts one into the hands of a character: the engine places it before the chest and bends the arms around it (`engine/Hold.ts`), with any clip and any model that has arms. `wave` and `point` keep one hand on it.
- **Feelings** are turned half to the viewer (`settle`), also at a river.
- **Trees and rocks** stay where they are in all scenes of a place, as long as somebody begins the scene where they ended the last one (`keepStanding` in `story.ts`, `stay` in `cinematography.ts`).
- **Pointing** goes straight ahead, so set `lookAt` to the thing. **Sleeping** is done sitting. **Waving** uses the left arm, or `wave_r` when the right one is nearer the camera; the engine chooses.
- **Faces:** laugh, cheer, surprised, sad and sleep also move the mouth or the eyelids (`feel` in `engine/Face.ts`). A mouth that speaks keeps to its words.
- **Older models** have only the first eight clips. The scene builder then takes the nearest one (`movie/src/clips.ts`) and says so in the log. Redo `animate.<id>` to add the new ones; a library character keeps its own.
- **Props:** `motion` is `none`, `flutter`, `bob` or `spin`.

## Natural staging
Stop before looking at something. Give a reaction its own shot, 1.5 to 3 seconds. Continue each path where it ended. Do not let two characters end on the same spot; keep about one body width between them.

## A new clip
1. Add it in `movie/workers/blender/animate.py` and to `CLIPS` in `movie/src/contracts.ts`.
2. Its last pose must equal its first. Give it a stand-in for older models in `movie/src/clips.ts`, and if the head sinks, a value in `lowered`.
3. Redo `animate.<id>`; the check fails when a clip in `CLIPS` is missing.
