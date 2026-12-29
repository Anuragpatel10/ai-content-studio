# Rigging and animation

Two skeletons exist: `biped` and `bird`. Clips come from code: idle, walk, run, jump, talk and others in `CLIPS`. Walking speed follows the path so that feet do not slide.

- A note on a clip cannot change it, because clips are not generated. Change the design, the model or the shot.
- Speech plays the `talk` clip. The mouth does not follow the words; there is no lip-sync.
- Unusual shapes (four legs on the ground, long robes) deform badly. Look at the preview before going on.

See [character-rigging](../../image-to-3d-video/references/character-rigging.md) and [animation-system](../../image-to-3d-video/references/animation-system.md).
