# Graphics card

No graphics card is needed for the default setup: the AI runs elsewhere, and Blender, the simple voices and the renderer use the processor. It matters for the voices with feeling (VoxCPM2) and for local picture, video and 3D models.

Developed on an RTX 4060 laptop GPU with 8 GB. VoxCPM2 was measured on it, [see below](#voxcpm2-measured). FLUX.2 klein and TRELLIS.2 were run on it too. The other figures in this table are what the scheduler assumes, or what the projects state.

| Model | Scheduler asks for | The project says |
|---|---|---|
| ComfyUI | 6 GB (`COMFYUI_VRAM_GB`) | depends on the checkpoint |
| FLUX.2 klein in ComfyUI | 6 GB (`COMFYUI_VRAM_GB`) | measured here: 13 to 50 s for the three views of a character |
| TRELLIS.2 in ComfyUI | 6 GB (`TRELLIS2_VRAM_GB`) | measured here: 104 to 130 s for a model with texture |
| Hunyuan3D-2 | 6 GB (`HUNYUAN3D_VRAM_GB`) | [6 GB for shape, 16 GB for shape and texture](https://github.com/Tencent/Hunyuan3D-2) |
| TRELLIS (half precision) | 7 GB (`TRELLIS_VRAM_GB`) | [fits 8 GB cards](https://github.com/IgorAherne/trellis-stable-projectorz) |

With 8 GB, leave Hunyuan3D textures off.

## One heavy job at a time

`src/gpu.ts` guards local GPU work:

1. The `gpu` lane runs one task per process (`MOVIE_LANE_GPU`).
2. A lock in MongoDB (`movie_locks`) holds between processes too. It is renewed while a job runs and expires 30 seconds after a crash (`MOVIE_GPU_LEASE_MS`). A job that finds that another one has the lock, for example after the computer slept, is stopped and done again. If nobody took it, the job goes on.
3. The job starts when `nvidia-smi` shows enough free memory after a reserve of 0.7 GB (`MOVIE_VRAM_RESERVE_GB`), or when at least 90% of the card is free.
4. A job that needs more than the card has fails at once with a clear message. A wait of 20 minutes counts as a failed attempt. The memory a job needs is asked again on every look, because a voice model that was loaded may be gone after the wait.
5. ComfyUI is asked to unload its models before and after its jobs. Hunyuan3D and TRELLIS keep their model loaded: on 8 GB, run only one of these servers at a time, next to nothing else.
6. A voice job that waits for the lock gives its loaded model back, so that the job with the lock can start.
7. While the card is too hot, the disk is nearly full or the computer runs on battery (**System > Protection**), no new task starts in the lanes `gpu`, `blender` and `render`. Tasks that already run may finish. Waiting costs no attempt.
8. The lock also notes which local server was given work (`guest` in `movie_locks`). When that work was stopped, or the studio crashed, the next job first waits until the server is idle, and says so.
   - ComfyUI: what is left of the studio's own work is cancelled again. Work you started in ComfyUI yourself is not touched.
   - TRELLIS: it is asked to stop (`/interrupt`) and is idle when `/ping` no longer says `busy`.
   - Hunyuan3D cannot be stopped, so the next job waits until it has finished. Version 2.0 never reports a failed job. After 20 minutes (`HUNYUAN3D_TIMEOUT_MIN`) such a job is taken for lost.
9. 3D scenes take the lock when the browser draws them on the card. The studio asks the browser which driver it uses, so the default, which draws on the processor, waits for nobody. `MOVIE_RENDER_VRAM_GB` (1) is the memory this needs. 2D films and Blender always work on the processor.

Without `nvidia-smi` the memory check is skipped; the lock still works.

## Another computer or a cloud GPU

Point the URL to that server and set `COMFYUI_REMOTE=1`, `HUNYUAN3D_REMOTE=1` or `TRELLIS_REMOTE=1`. The job then skips the local GPU lane and lock. These servers have no protection of their own that the studio can use, so reach them through an SSH tunnel or VPN.

## Rendering

Chromium draws with the Mesa driver (`egl`) when it works, and otherwise in software. `MOVIE_GL=gpu` lets it use a real GPU where the system offers one; in WSL this was not available. See [Frames](FILMS.md#frames).

## VoxCPM2, measured

Measured on 30 December 2026 with an NVIDIA RTX 4060 Laptop (8 GB), PyTorch 2.8 for CUDA 12.8, VoxCPM2 2.0.3 in bfloat16.

### Results

| | |
|---|---|
| Loading | 5 to 6 seconds |
| Video memory after loading | 4.75 GB |
| Highest video memory while speaking | 5.5 GB, also for a text of 64 seconds |
| Free video memory before and after | 7.46 GB, so all of it is given back |
| Normal memory of the process | 5.7 GB at its highest |
| Stopping a line | 0.5 seconds |

| Steps | Work for one second of sound |
|---|---|
| 6 | 0.65 s |
| 10 (default) | 0.9 s |
| 20 | 1.5 s |

Two takes for each. The first line after loading is slower, about 1.4 s. Whether more steps sound better was not judged.

### What was done to make it fit

- **The model is built directly on the card.** The library first makes a full copy in normal memory (about 9 GB), which does not fit in WSL here.
- **Shorter longest part.** The library reserves memory for 8,192 steps. The studio uses 2,048, because long texts come in parts anyway.
- **The compiler is off** (`torch.compile`). It needs extra memory and time at every start.
- **Runaway takes are stopped.** The model sometimes misses the end of a sentence and goes on for up to 30 seconds.

### Sharing the card

- The studio asks for 6 GB, plus 0.7 GB that stay free for the desktop. If less is free, it waits and says why.
- The model stays loaded for 3 minutes after the last line. It leaves earlier when other work needs the card, also while the next voice job waits in line.
- A job that loses the card, for example because the computer slept, goes back in line and keeps its finished lines.
- If the memory runs out, the process is ended, started again, and the line is tried once more.

### Without a card

`VOXCPM_DEVICE=cpu` is possible, but **was not tested**. Supertonic 3 is the better choice then.
