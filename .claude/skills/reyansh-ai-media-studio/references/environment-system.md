# Places

A place has a `kind` (forest, meadow, riverside and others in `contracts.ts`), a light preset, colours and features. Blender builds the set from code; it is procedural and labelled so. Props are built the same way.

- The library works for places as for [characters](character-system.md); a place is reused when id and kind match.
- Light: six presets, chosen by the design. See [lighting-and-materials](../../image-to-3d-video/references/lighting-and-materials.md).
- Paths for characters are checked against obstacles when the scene is built.
- A new kind needs a builder in `movie/workers/blender`, the enum in `contracts.ts`, and a test that builds it.
