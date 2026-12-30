# Cinematic camera

The storyboard chooses type, movement and subject. `planCamera` in `movie/src/cinematography.ts` works out positions. Write a camera by hand only for a shot it cannot make.

| Type | Lens | Shows |
|---|---|---|
| `wide` | 28 mm | place, whole path, everyone |
| `tracking` | 38 mm | full figure, moving along |
| `over-the-shoulder` | 40 mm | what the character sees |
| `medium` | 45 mm | about knees up |
| `close-up` | 70 mm | head and shoulders |
| `extreme-close-up` | 90 mm | eyes and mouth |
| `two-shot` | 40 mm | the subject and the one it looks at, both faces |
| `low-angle` | 20 mm | looks up: big, brave, frightening |
| `high-angle` | 35 mm | looks down: small, lost, alone |

Moves: `static dolly-in dolly-out pan tilt orbit crane tracking zoom-in zoom-out`. A zoom changes only the lens.

- A camera has `position`, `target`, `toPosition`, `toTarget`, `focalLength` (36 mm wide sensor) and optionally `toFocalLength`. With `follow`, all positions are offsets from that character.
- Distance for a picture height h: `h × focalLength × 1.78 / 36`.

## Choosing
- **Move for a reason:** dolly in for a feeling that grows, zoom in for a sudden discovery, dolly out for loneliness or an ending, crane to reveal, tracking to travel along. Otherwise `static`.
- **A simple scene:** wide (where), medium or tracking (what), close-up (what it means).
- **Continuity:** the planner stays on one side of the action, so someone who walks right keeps walking right. Neighbouring shots should differ clearly in size or angle.
- **Length:** 2 to 4 seconds for a shot, at least 1.5.
- **Transitions:** `cut` inside a scene, `dissolve` for a change of place or time, `fade` at the start of the film.

Look before you render: `python3 scripts/render-scene.py movie.json --project DIR --stills 1,4,9 --height 360`.
