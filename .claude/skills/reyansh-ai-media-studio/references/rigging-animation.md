# Rigging and animation

Two skeletons exist: `biped` and `bird`. Clips come from code: idle, walk, run, jump, talk, wave, laugh, sad, sleep and others in `CLIPS`. Older models use the nearest clip they have. Walking speed follows the path so that feet do not slide.

- A note on a clip cannot change it, because clips are not generated. Change the design, the model or the shot.
- Speech plays the `talk` clip. The mouth of a character from the model kit follows the words, and it blinks. A model made from a picture has no moving mouth.
- Unusual shapes (four legs on the ground, long robes) deform badly. Look at the preview before going on.

See [character-rigging](../../image-to-3d-video/references/character-rigging.md) and [animation-system](../../image-to-3d-video/references/animation-system.md).
