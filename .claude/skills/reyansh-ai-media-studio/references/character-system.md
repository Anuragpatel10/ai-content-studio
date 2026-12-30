# Characters

A design (`CharacterDesign`) holds species, proportions, colours, clothing and personality. Pictures, model, rig and clips all come from that one design, so a 3D character is the same in every shot.

**Library.** Keep a finished character with *Keep in library* on the Assets tab, or `POST /api/movies/library {projectId, id}`. Choose it for a new film under *New production*. The design and the animated model are copied; nothing is generated again. A character is reused only when the script uses the same id and species.

- Library items have versions. Deleting one does not change films made with it.
- Only the user moves a character out of its film. Do not do it unasked.
- **Characters in the app (`server/`) are the source of truth** for name, look, figure, clothes, colours, manner, voice and reference pictures (`dna` in the `Character` model, `movie/src/cast.ts`). `POST /api/movies { characters: [id] }` gives them a part. A linked library model (`character`, `print`) is reused by itself while the looks are the same.

In explainers, adverts and clips there is no fixed character. Consistency tips: [character-consistency](../../image-to-3d-video/references/character-consistency.md).
