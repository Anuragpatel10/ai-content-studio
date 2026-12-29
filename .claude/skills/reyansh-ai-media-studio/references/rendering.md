# Rendering

Both engines use `src/render.ts`: headless Chromium draws PNG frames, ffmpeg makes H.264 with AAC. `engine: "motion"` in the film file selects the motion engine.

- An interrupted render continues. Frames are reused only when film, files, size and engine are unchanged.
- Encoding refuses when a frame is missing or damaged.
- Rendering uses the processor unless `MOVIE_GL` says otherwise. Try 360 lines first, then the final size.
- Estimate first: frames × seconds per frame, measured on a few frames.

See [rendering-engine](../../image-to-3d-video/references/rendering-engine.md) and [ffmpeg-export](../../image-to-3d-video/references/ffmpeg-export.md).
