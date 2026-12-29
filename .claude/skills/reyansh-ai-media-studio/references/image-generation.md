# Pictures

Order for `auto`: ComfyUI when it answers, then Claude drawing vector pictures, then a colour card. The label says which.

- Characters: several matching views; places: one wide view; slides: one 16:9 picture (`slide-picture`).
- Slide prompts ask for no text. Words come from the engine, so they are sharp and can be corrected.
- With a heading the upper left must stay calm; the prompt asks for that.
- Vector drawings are flat and simple. For photographic pictures ComfyUI with a checkpoint is needed.
- Drawings are rasterised in a child process (`src/raster.ts`), because the library can crash on a strange file.

Rejecting a picture with a note draws it again with the note. Changing one part of a picture (inpainting) does not exist.
ComfyUI workflows: [image-generation](../../image-to-3d-video/references/image-generation.md).
