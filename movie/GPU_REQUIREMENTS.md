# GPU

No GPU is needed for the default setup: Claude runs elsewhere, and Blender, the voices and the renderer use the CPU. A GPU matters only for local image and image-to-3D models.

Developed on an RTX 4060 laptop GPU with 8 GB. **No local AI model has been run with this studio yet.** The memory figures below are what the scheduler assumes, or what the projects state.

| Model | Scheduler asks for | The project says |
|---|---|---|
| ComfyUI | 6 GB (`COMFYUI_VRAM_GB`) | depends on the checkpoint |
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

Two gaps remain:

- Hunyuan3D and TRELLIS cannot be told to stop. After a cancelled job their server works on for a while without the lock. Only the memory check holds the next job back then.
- Rendering with `MOVIE_GL=gpu` or `vulkan` does not take the lock. The default does not use the card.

Without `nvidia-smi` the memory check is skipped; the lock still works.

## Another computer or a cloud GPU

Point the URL to that server and set `COMFYUI_REMOTE=1`, `HUNYUAN3D_REMOTE=1` or `TRELLIS_REMOTE=1`. The job then skips the local GPU lane and lock. These servers have no protection of their own that the studio can use, so reach them through an SSH tunnel or VPN.

## Rendering

Chromium draws with a software driver by default. `MOVIE_GL=gpu` lets it use a real GPU where the system offers one; in WSL this was not available. See [THREEJS_RENDERING.md](THREEJS_RENDERING.md).
