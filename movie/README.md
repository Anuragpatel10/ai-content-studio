# 3D movie studio

Turns a short brief into a 3D animated MP4. Sixteen agents write the script, design characters and places, make and animate 3D models, stage and film the scenes in Three.js, record voices, mix sound, render, and check the result.

It is a workspace of Content Studio and runs inside the same server. The dashboard is at **3D movies** (`/movies`).

## Run it

Install first: [INSTALLATION.md](INSTALLATION.md). Then, from the repository root:

```bash
npm run dev                      # dashboard at http://localhost:5173/movies
npm run movie -- demo            # Rabbit Adventure, 20 seconds, from the terminal
npm run movie -- make "A bear finds a lantern" --title Lantern --seconds 20 --height 720
npm run movie -- list
npm run movie -- resume <slug>
```

| Option of `make` and `demo` | Default | |
|---|---|---|
| `--title` | first words of the brief | |
| `--seconds` | 20 | 4 to 600 |
| `--language` | Hindi | the built-in voices speak Hindi and English |
| `--height` | 1080 | 144, 360, 720, 1080 or 2160; the picture is 16:9 |
| `--fps` | 24 | 24 or 30 |
| `--ask` | off | stop at the six approvals and decide in the dashboard |

The CLI approves by itself unless you add `--ask`. A film made in the dashboard asks for approval unless you turn on automatic mode. The CLI joins the studio's database when it is running, so its films show up in the dashboard too.

`Ctrl+C` stops cleanly. `resume` continues, including half-rendered scenes.

## What is AI and what is not

Nothing is labelled as AI unless a model made it. Every file carries a `label` with its origin and a `procedural` flag, and the dashboard shows both.

| Part | With a model | Without |
|---|---|---|
| Script, storyboard, designs | Claude | built-in rules |
| Reference pictures | ComfyUI, or vector drawings by Claude | colour cards |
| Characters in 3D | Hunyuan3D, TRELLIS or Tripo | a model kit in Blender |
| Sets and props | always built from code in Blender | the same |
| Clips, cameras, sound effects, music | always made by code | the same |
| Voices | Supertonic 3, on this computer | subtitles only |

## Documents

- [INSTALLATION.md](INSTALLATION.md): Ubuntu, WSL and Windows
- [ARCHITECTURE.md](ARCHITECTURE.md): parts, database, storage, queue, API
- [AGENT_ARCHITECTURE.md](AGENT_ARCHITECTURE.md): the agents, the task graph, approvals, retries
- [PROVIDER_CONFIGURATION.md](PROVIDER_CONFIGURATION.md): every setting and provider
- [GPU_REQUIREMENTS.md](GPU_REQUIREMENTS.md): video memory and the GPU lock
- [BLENDER_SETUP.md](BLENDER_SETUP.md): Blender and its workers
- [THREEJS_RENDERING.md](THREEJS_RENDERING.md): engine, frames and encoding
- [SKILL_USAGE.md](SKILL_USAGE.md): the Claude Code skill
- [TROUBLESHOOTING.md](TROUBLESHOOTING.md)
- [CONTRACTS.md](CONTRACTS.md): the interfaces between the parts

## Tests

```bash
npm test -w movie            # all suites
npm run typecheck -w movie
```

The orchestrator and provider suites start their own temporary MongoDB. Provider tests use fake servers; no test calls Claude or a paid service.

## Verified results

On 29 December 2026, in WSL2 (RTX 4060 Laptop, 8 GB):

- **Rabbit Adventure** went through the whole pipeline: 1920×1080, 24 fps, 480 frames, 20.00 s, H.264 with AAC sound, Hindi voices and subtitles. All 14 quality checks passed. The three scenes rendered in under 2 minutes in total.
- Claude wrote the script, designs and storyboard and drew the reference pictures. The rabbit, sets and props are procedural models, not AI-generated 3D, because no image-to-3D server was running.
- Tests passed: orchestrator 15, units 14, providers 10, render 8, RabbitMQ 6 (real broker), engine 5, routes 2, and 36 for the existing server.

Not verified: ComfyUI, Hunyuan3D, TRELLIS and Tripo were tested only against fake servers. Windows without WSL was not tested.

Known limits: no blinking or lip-sync, no depth of field or motion blur, no fade at the end, and no cloud storage. The quality checks cannot judge how a film looks.
