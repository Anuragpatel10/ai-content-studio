# Image generation

`MOVIE_IMAGE_PROVIDER` = `auto` (default), `comfyui`, `claude` or `card`. `auto` takes ComfyUI when it answers and has a checkpoint or FLUX.2 klein, then Claude, then the colour card. A provider chosen by name is never replaced. `auto` passes over a tool that failed twice in a row or does not fit on the card, and a film keeps its tool (`src/providers/choose.ts`).

| Provider | Result | Label |
|---|---|---|
| ComfyUI | raster AI pictures | AI image |
| Claude | SVG drawings, all views on one sheet | AI vector drawing |
| Card | only the colours | placeholder, not an AI image |

An image-to-3D model refuses colour cards. Claude's flat drawings work as design references, but give weaker 3D models than shaded pictures.

## ComfyUI
- `COMFYUI_URL` (default `http://127.0.0.1:8188`), `COMFYUI_CHECKPOINT` (default: the first one installed), `COMFYUI_STEPS`, `COMFYUI_CFG`, `COMFYUI_VRAM_GB` (default 6), `COMFYUI_REMOTE=1` for a cloud machine, which skips the local GPU lock.
- Workflows are in `movie/workflows`, in ComfyUI's API format: `txt2img.json` for the first view and `reference.json` (image to image) for the others. `COMFYUI_WORKFLOWS` points to your own folder with the same two names.
- Placeholders: `{{checkpoint}} {{prompt}} {{negative}} {{width}} {{height}} {{seed}} {{steps}} {{cfg}} {{variations}} {{denoise}} {{reference}}`. Alone in a string they keep their type. The output node must be a `SaveImage`.
- The supplied workflows use core nodes only. For stronger identity put IP-Adapter or ControlNet in your own `reference.json`; whether they work depends on the checkpoint family.

## Views
Characters: front, side, back, three-quarter, face, expressions (1024 × 1024). Places: one wide view (1344 × 768).

## Prompts that turn into good models
One subject, full body, A-pose, limbs apart from the body, plain light background, even light. No text, no crop, no props in the hands.
