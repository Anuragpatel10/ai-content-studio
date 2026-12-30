# AI studio

Turns a short brief into a finished MP4, made in the way that fits it:

| Mode | For | Drawn by |
|---|---|---|
| `animation-3d` | stories with characters | Three.js |
| `explainer` | teaching, with diagrams, charts and narration | the motion engine |
| `advert` | products, with clips or pictures and animated text | the motion engine |
| `animation-2d` | stories in gently moving pictures | the motion engine |
| `realistic` | shots from an AI video model | the motion engine; needs a video model |

For a 3D film, agents write the script, design characters and places, make and animate 3D models, stage and film the scenes in Three.js, record voices, mix sound, render, and check the result.

It is a workspace of Content Studio and runs inside the same server. The dashboard is at **AI studio** (`/movies`). What is finished, partial and planned is listed in [PLATFORM_PLAN.md](PLATFORM_PLAN.md).

## Run it

Install first: [INSTALLATION.md](INSTALLATION.md). Then, from the repository root:

```bash
npm run dev                      # dashboard at http://localhost:5173/movies
npm run movie -- demo            # Rabbit Adventure, 20 seconds, from the terminal
npm run movie -- make "A bear finds a lantern" --title Lantern --seconds 20 --height 720
npm run movie -- make "बारिश कैसे होती है?" --mode explainer --title Barish --seconds 40 --height 720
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
| `--mode` | `animation-3d` | one of the modes above, or `auto` to let the studio choose |
| `--ask` | off | stop at every approval and decide in the dashboard |
| `--supervised` | off | stop for the brief, the script and the finished film only |
| `--max-usd`, `--max-credits` | 0, 0 | what paid services may cost; at 0 they are not used |
| `--max-calls`, `--max-minutes` | 60, 240 | AI calls and minutes of work; at the limit the film pauses |
| `--repairs` | 2 | how often a failed check may redo the work that caused it |

The CLI and the dashboard both work without asking, unless you choose another level. The CLI joins the studio's database when it is running, so its films show up in the dashboard too.

`Ctrl+C` stops cleanly. `resume` continues, including half-rendered scenes.

## What is AI and what is not

Nothing is labelled as AI unless a model made it. Every file carries a `label` with its origin and a `procedural` flag, and the dashboard shows both.

| Part | With a model | Without |
|---|---|---|
| Script, storyboard, designs | Claude | built-in rules |
| Reference pictures | ComfyUI, or vector drawings by Claude | colour cards |
| Characters in 3D | Hunyuan3D or TRELLIS | a model kit in Blender |
| Sets and props | always built from code in Blender | the same |
| Clips, cameras, sound effects, music | always made by code | the same |
| Voices | Supertonic 3, on this computer | subtitles only |

## Documents

- [INSTALLATION.md](INSTALLATION.md): Ubuntu, WSL and Windows
- [ARCHITECTURE.md](ARCHITECTURE.md): parts, database, storage, queue, API
- [AGENT_ARCHITECTURE.md](AGENT_ARCHITECTURE.md): the agents, the task graph, approvals, retries
- [PLATFORM_PLAN.md](PLATFORM_PLAN.md): decisions, and the state of every part of the plan
- [PROVIDER_CONFIGURATION.md](PROVIDER_CONFIGURATION.md): every setting and provider
- [GPU_REQUIREMENTS.md](GPU_REQUIREMENTS.md): video memory and the GPU lock
- [BLENDER_SETUP.md](BLENDER_SETUP.md): Blender and its workers
- [THREEJS_RENDERING.md](THREEJS_RENDERING.md): engine, frames and encoding
- [SKILL_USAGE.md](SKILL_USAGE.md): the `image-to-3d-video` skill; the whole studio is in `.claude/skills/reyansh-ai-media-studio`
- [TROUBLESHOOTING.md](TROUBLESHOOTING.md)
- [CONTRACTS.md](CONTRACTS.md): the interfaces between the parts

## Tests

```bash
npm test -w movie            # all suites
npm run test:real -w movie   # one small job at each real service that runs; see PROVIDER_CONFIGURATION.md
npm run typecheck -w movie
```

The orchestrator and provider suites start their own temporary MongoDB. Provider tests use fake servers; no test calls Claude or a paid service.

## Verified results

On 29 December 2026, in WSL2 (RTX 4060 Laptop, 8 GB):

- **Barish Kaise Hoti Hai** (explainer, Hindi, 40 s, 720p): the studio chose the mode itself; 12 of 12 checks passed. Claude drew two pictures. One of them stands in for an AI video clip, and is labelled so.
- **Aura Watch** (advertisement, 20 s, 720p): 12 of 12 checks passed. Both product shots are drawings with a camera move, not AI video.
- **Rabbit Returns** (3D, 12 s, 360p): rabbit, forest and river came from the library. No picture or model was made again; 15 of 15 checks passed.
- An upright (9:16) edit of the explainer was exported through the API, and one of Rabbit Adventure with the skill's script.
- **Rabbit Adventure** went through the whole pipeline: 1920×1080, 24 fps, 480 frames, 20.00 s, H.264 with AAC sound, Hindi voices and subtitles. All 14 quality checks passed. The three scenes rendered in under 2 minutes in total.
- Claude wrote the script, designs and storyboard and drew the reference pictures. The rabbit, sets and props are procedural models, not AI-generated 3D, because no image-to-3D server was running.
- Tests passed: orchestrator 15, units 14, universal studio 13, motion engine and edits 13, video providers 15, other providers 10, render 8, RabbitMQ 7 (real broker), engine 5, routes 4, and 36 for the existing server.

Not verified: ComfyUI (pictures and video), Runway, Gemini, Hunyuan3D and TRELLIS were tested only against fake servers. Windows without WSL was not tested.

Known limits: mouths move and eyes blink only on characters from the built-in kit, no facial expressions, no depth of field or motion blur, no fade at the end, and no cloud storage. The quality checks cannot judge how a film looks.
