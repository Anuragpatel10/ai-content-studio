# Troubleshooting

| Seen | Cause and fix |
|---|---|
| `The render browser could not start` | `npx playwright-core install --with-deps chromium-headless-shell`. Without root, unpack the missing libraries into `.tools/syslibs`; see `docs/INSTALLATION.md` |
| `Blender was not found` | install Blender 4.2 or newer, or set `BLENDER_BIN` |
| `Claude Code is not signed in` | run `claude`, then `/login`. Without Claude the agents use simple built-in rules and label the result |
| Characters are "procedural" | no image-to-3D server answered. Start one and redo `model.<id>`, or accept it and say so |
| `The pictures are only colour cards` | an image-to-3D model needs real pictures: start ComfyUI or sign in to Claude, then redo `images.<id>` |
| `needs about … GB of video memory` | use a smaller model, a remote server (`*_REMOTE=1`), or correct `*_VRAM_GB` |
| Task waits: `… GB is free` | another program uses the card. Close it; the task goes on by itself |
| `… is approved` | redo it from the dashboard and confirm; that is on purpose |
| `Trying again in … s`, then failed | read the error in the task, fix the cause, then retry it. Later tasks continue |
| Film stopped after a restart | it continues with the server, or with `cli.ts resume <slug>` |
| Everything is rendered again | scene, model, size or engine code changed; the old frames no longer fit |
| `The browser lost its WebGL context`, crashes | too little memory: `MOVIE_RENDER_WORKERS=1`, smaller height, close other programs |
| Feet slide | the distance does not fit the time: change the path or the length of the shot |
| `The voices need more time` | shorten the lines or allow a longer film |
| `RabbitMQ is not reachable` | start it, or remove `RABBITMQ_URL` to use the built-in queue |

The log of a film is in the dashboard and in `movie_production_logs`. `MOVIE_LOG=1` prints it as JSON lines.
