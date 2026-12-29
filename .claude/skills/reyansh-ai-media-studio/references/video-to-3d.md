# Video to 3D

**Not built.** No provider, no agent, no fallback. Say so when asked; do not present a single frame through image-to-3D as video-to-3D.

What can be done now: take one sharp frame of the subject with ffmpeg and use it as the picture for [image-to-3d](image-to-3d.md). The result is a still model without the movement.

To build it, decide first which of three different things is wanted: a scene from a moving camera (photogrammetry, Gaussian splats), a person's movement (pose tracking onto the studio's skeleton), or a moving object. The second fits the studio best, since rigs and clips already exist in `movie/workers/blender`. Check licence and video memory before choosing a model; 8 GB rules out many.
