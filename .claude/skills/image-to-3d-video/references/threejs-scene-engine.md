# Three.js scene engine

`movie/engine/index.ts` exports `createEngine({ canvas, movie, baseUrl, pixelRatio?, scenes? })`, which returns `{ ready, duration, seek(t), orbit(on), dispose() }`. The renderer and the dashboard preview use the same engine.

Managers: Scene, Asset, Character, Environment, Camera, Lighting, Animation, Timeline (GSAP), Transition, Render. There is no story in the engine; everything comes from JSON.

## The stage
- Metres, Y up. The flat area is x -6 to 6 and z -4 to 4. The camera side is +Z; +X is screen right.
- `rotationY` 0 looks at the camera side, 90 to screen right, 180 away.
- In a river set the water runs along x at z ≈ -5.5. Characters look at it from about z -3 with `rotationY: 180`.
- A mesh or material named `water` moves by itself. Nodes `wing_L` and `wing_R` flap when the prop's motion is `flutter`.

## Files
- **Scene** (`templates/scene.json`): models, light and shots. Shots follow each other without a gap, and the last one ends at `duration`.
- **Shot** (`templates/shot.json`): times are seconds from the start of its scene.
- **Movie**: `{ title, fps: 24|30, width, height, scenes, subtitles: [{ start, end, text }] }`. Subtitle times are seconds of the film.
- Model paths are relative to the project folder.

Check before rendering: `node scripts/check-templates.mjs scene my-scene.json` (also `movie`, `shot`, `character`, `environment`).

## Changing the engine
Nothing may remember the last frame: `seek(9)`, `seek(2)`, `seek(9)` must give the same picture twice. Use the time you are given and fixed numbers derived from ids. `node --test movie/test/engine.test.ts` compares the pixels. A change makes old frames invalid, and they are drawn again.
