# Troubleshooting

Common problems with the app, signing in and **Videos** are in the [guide](GUIDE.md#when-something-goes-wrong). If the whole server stopped, the reason is in `server/.data/crash.log`.

## AI studio

Start with the **Log** tab of the film and the error on the failed task in **Tasks**. `MOVIE_LOG=1` prints the same log in the terminal. **AI studio > Providers** shows which tools are ready.

| Problem | What to do |
|---|---|
| "The render browser could not start" | `npx playwright-core install --with-deps chromium-headless-shell`. Without root: [Without root](INSTALLATION.md#without-root) |
| `error while loading shared libraries` when starting Blender or Chromium by hand | `. .tools/env.sh` first |
| "Blender was not found" | Install it or set `BLENDER_BIN` ([INSTALLATION.md](INSTALLATION.md#blender)) |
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
| "MongoDB does not answer" | Start it with `sudo systemctl start mongod`, or check `MONGODB_URI` |
| The disk fills up | `projects/<slug>/renders/frames` holds every frame. Delete it once the film is finished; a redo renders them again |

After a crash or power cut, just start the studio again. Interrupted tasks go back in line within a minute.

## AI Voice Studio

| What you see | What to do |
|---|---|
| "VoxCPM2 is not installed yet" | **Model Manager > Install**. It continues a stopped download |
| The installation stops again and again | A slow connection. Press **Continue**; finished parts are kept. In a terminal: `npm run voice:install` |
| "…did not match its checksum" | The file was damaged on the way and was removed. Install again |
| "There was not enough video memory" | Close games, browsers with many tabs and other AI programs. Then press **Continue** |
| "The graphics card cannot be used by the voice engine" | Update the NVIDIA driver in Windows, then run `wsl --shutdown` and start again. `nvidia-smi` must work in the terminal |
| It waits for "…needs 6 GB of video memory" | Another program holds the memory. `nvidia-smi` shows how much. It starts by itself when there is room |
| It waits for pictures, 3D models or a film | One heavy job uses the card at a time. It starts when the other one ends |
| "Paused: …" | A protection rule: heat, disk space or battery. See **System > Protection** |
| "The voice engine was stopped, probably because the computer ran out of memory" | Close other programs, or give WSL more memory in `.wslconfig`. Then press **Continue** |
| "The voice engine stopped unexpectedly" | Press **Try again**. The reason is in the terminal of the server, in lines that start with `[voxcpm]` |
| A word is read wrongly | Add it under **Network > Words the voices say wrongly**, in Devanagari. Then speak the line again |
| A feeling is too weak | Choose **A stronger feeling** under **More important**. The line then sounds less like the saved voice |
| A line sounds like another person | Choose **The same voice** under **More important** |
| A feeling is still not right | Move **How strong**, or raise **Follow the voice and feeling**. Then press **Again**: every try is a little different |
| The voice buzzes or sounds strained | Lower **Follow the voice and feeling**, and use shorter lines |
| A copied voice is not similar | Record 8 to 20 seconds in a quiet room without music, one person, close to the microphone |
| "Listen to this line: it may be…" | The measurement found something odd and three tries did not fix it. Listen, then press **Again** or change the words |
| The browser does not let you record | Allow the microphone for this page. Without one, upload a file |
| The scene still has the old voice in the MP4 | Produce the video again |
| A scene went back to its studio voice | Its words changed after the recording. Record it again |

Where to look:

- `curl localhost:4000/api/voice-studio/health` shows the models, the card and the queue.
- Every job lists what happened in `steps` (`GET /api/voice-studio/jobs/<id>`).
