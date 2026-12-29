# Motion engine and effects

`movie/motion` draws explainers, adverts, 2D stories and clips. A scene is a list of layers in percent of the frame:

| Kind | Draws |
|---|---|
| `text`, `icon`, `panel` | words (Latin and Devanagari), one of 25 icons, a card |
| `points` | a list that appears item by item |
| `diagram` | `flow`, `cycle` or `hub` with arrows that draw themselves |
| `chart` | `bar`, `line` or `donut` with counting values |
| `media` | a picture with a slow push-in, or frames of a clip |
| `effect` | rain, snow, dust, sparkle, smoke, fire, fog, lightning |

Entrances: fade, rise, pop, wipe, draw, type. `keys` moves a layer over time.

- Effects are drawn by code. Use one per scene, and less than you think: `amount` 0.3 to 0.5.
- An effect must not cover words. The review measures whether text fits and can be read.
- 3D films have only water, particles and fog of their own.

Look before rendering: `node scripts/studio.mjs stills ...`.
