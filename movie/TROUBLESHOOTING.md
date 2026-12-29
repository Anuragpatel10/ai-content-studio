# Troubleshooting

Start with the **Log** tab of the film and the error on the failed task in **Tasks**. `MOVIE_LOG=1` prints the same log in the terminal. **3D movies > Agents** shows which tools are ready.

| Problem | What to do |
|---|---|
| "The render browser could not start" | `npx playwright-core install --with-deps chromium-headless-shell`. Without root: [INSTALLATION.md](INSTALLATION.md#without-root) |
| `error while loading shared libraries` when starting Blender or Chromium by hand | `. .tools/env.sh` first |
| "Blender was not found" | Install it or set `BLENDER_BIN` ([BLENDER_SETUP.md](BLENDER_SETUP.md)) |
| "Blender stopped … without a result" | Often too little memory. Close other programs and retry the task |
| A film waits and nothing runs | Look for an approval on **Overview**, or the film is paused |
| "is approved. Redo it from the dashboard" | The work is locked. Use **Redo** on that task and confirm |
| Redo shows a question (HTTP 409) | It replaces finished work and runs later steps again. Old versions stay on disk |
| The script or designs say "built-in rules" | Claude was not available. Run `claude`, type `/login`, then redo the task |
| Pictures are colour bars | No image model was available. Start ComfyUI or sign in to Claude, then redo |
| "The pictures are only colour cards" | The same: an image-to-3D model needs real pictures |
| "waiting for …" or "needs … GB of video memory" | Another job or program uses the GPU. Close it, or lower the `…_VRAM_GB` setting if your model needs less |
| "ComfyUI has no checkpoint" | Put one in `ComfyUI/models/checkpoints` |
| Hunyuan3D runs but is "Not running" | Check `HUNYUAN3D_URL`. The studio looks for `/health` or `/openapi.json` there |
| Hunyuan3D never finishes | The Hunyuan3D-2 server keeps saying "processing" after a crash. Look at its own terminal. The task gives up after 20 minutes (`HUNYUAN3D_TIMEOUT_MIN`); cancel it to be faster |
| Limbs bend in the wrong place | Joints were estimated. Redo the pictures or the 3D model of that character; the arms should be away from the body |
| Rendering is slow | Use 720p for trials. With enough memory, raise `MOVIE_RENDER_WORKERS`. A slow render does not change the film |
| Scenes render again from the start | The scene, a model, the engine or `MOVIE_GL` changed, so old frames do not fit |
| "The voices need more time" | The film got longer to fit the lines. Shorten the script, or ask for a longer film |
| "No voices" or a language error | The studio voices speak Hindi and English only. Use `MOVIE_VOICE_PROVIDER=command` for others |
| "The queue is not reachable" | RabbitMQ is down. Start it (work continues by itself), or empty `RABBITMQ_URL` and restart |
| An extra worker does nothing | It needs the same `MONGODB_URI`, `RABBITMQ_URL` and project folder as the server |
| The CLI or server says the database port is in use | Another studio process runs its own MongoDB on 27027. Stop it, or set `MONGODB_URI` |
| The disk fills up | `projects/<slug>/renders/frames` holds every frame. Delete it once the film is finished; a redo renders them again |

After a crash or power cut, just start the studio again. Interrupted tasks go back in line within a minute.
