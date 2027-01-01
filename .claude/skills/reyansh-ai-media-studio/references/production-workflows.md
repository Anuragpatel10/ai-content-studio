# Production workflows

`route` runs first when the mode is `auto`. Then `plan` writes the first tasks and `assign` adds the rest once the script is known.

**Explainer, advert, 2D story, realistic**
```
script → assign → art.<scene> (picture or clip) → scene.<scene> → timeline (also waits for voices) → sound, render.<scene> → assemble → qa → deliver
```
**3D anime film**: the voices come first, so that mouths and pebbles follow the words.
```
script (with its shots) → assign → voices → timeline → sound, draw.<scene> (Blender, one at a time) → render.<scene> (words on top) → assemble → qa → deliver
```
**3D film**: see [production-pipeline](../../image-to-3d-video/references/production-pipeline.md).

| Slide template | Needs |
|---|---|
| `title`, `outro` | heading; first item gives an icon |
| `points` | 2 to 5 items |
| `diagram` | 3 to 6 items, form `flow`, `cycle` or `hub` (first item in the middle) |
| `chart` | 2 to 7 items with values, form `bar`, `line` or `donut`, unit |
| `compare` | 2, 4 or 6 items; the first half is the left side |
| `quote` | text; the heading is the source |
| `picture`, `clip` | `visual`: what to show, in English |

Writers never give coordinates. `layout.ts` places everything inside the picture and above the subtitles.
The first scene states the hook, one idea per scene, headings under about 32 characters. Narration sets the length: a scene grows when its voice is longer.
Exact names of the tasks of a film: `GET /api/movies/:id`, or the graph on its Tasks tab.
