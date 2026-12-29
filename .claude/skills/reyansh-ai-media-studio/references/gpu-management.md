# Sharing the graphics card

The `gpu` lane runs one job. `withGpu` (`src/gpu.ts`) also waits until enough video memory is free and refuses a model that can never fit.

- Several projects share one lane, so models do not load together.
- ComfyUI is asked to free its memory after a job. An image-to-3D server keeps its model loaded: stop it before a video job on 8 GB.
- Values such as `COMFYUI_VIDEO_VRAM_GB` are what a job needs, not what the card has.
- Normal memory matters too. WSL has 11 GB here, and the Wan 2.2 files are about 17 GB together; this has not been tried.
- Do not download models without asking. State size, licence and disk space first.

See `movie/GPU_REQUIREMENTS.md`.
