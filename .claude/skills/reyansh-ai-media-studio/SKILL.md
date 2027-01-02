---
name: reyansh-ai-media-studio
description: "Runs this repository's universal AI studio (Reyansh AI Studio): one request becomes a finished video as a 3D anime film, an explainer with animated diagrams, an advertisement or a 2D illustrated story, with voices, sound, checks, repairs and an editor. Use it to make or plan any video here (\"explain photosynthesis in Hindi\", \"make an ad for my watch\", \"make a video about ...\"), choose the production mode, set autonomy or cost limits, use or add AI video/image/voice providers, reuse characters from the library, edit or export a finished film (upright, square), or work on the code of these parts. For work only on 3D models, rigging or the Three.js engine, image-to-3d-video goes deeper."
---

# Reyansh AI media studio

The code is in `movie/`, the dashboard page is **AI studio**. Drive this system; do not make films by hand beside it.

```
request → mode → script → plan (task graph) → pictures, clips, models → scenes → sound → frames → MP4 → review → repair → delivered
```

## Make a film

1. **See what is ready**: `node scripts/studio.mjs doctor`. A missing video or 3D model is normal; the studio then uses a labelled fallback.
2. **Choose the mode** (or `--mode auto`; `node scripts/studio.mjs route "<request>"` shows the choice without making anything).

   | Mode | For | Engine |
   |---|---|---|
   | `explainer` | teaching: diagrams, charts, narration | motion |
   | `advert` | products: clips or pictures with animated text | motion |
   | `animation-2d` | stories in moving pictures | motion |
   | `anime-3d` | cartoon stories with animals, birds and people made for the film | Blender 5, then motion |

   `animation-3d` and `realistic` are no longer offered; do not make new films with them. Films that have them still work.

3. **Run it** from the repository root:
   ```bash
   node movie/src/cli.ts make "बारिश कैसे होती है, बच्चों के लिए" --mode explainer --title "Barish" --seconds 40 --language Hindi --height 720
   node movie/src/cli.ts resume <slug>
   ```
   `--supervised` stops for the brief, the script and the final film, `--ask` at every checkpoint. Limits: `--max-usd --max-credits --max-calls --max-minutes --repairs`.
4. **Look at it.** Read `projects/<slug>/metadata/quality.v*.json`, then use the skill `film-review` to look at every shot. The checks measure; they do not judge.
5. **Report honestly**: path, length, failed checks, repairs, fallbacks, and the script's `facts` that a person should check.

## Work on one part

| Task | Command |
|---|---|
| Check JSON you wrote | `node scripts/studio.mjs check script|anime|slide|film|edit|limits file.json` |
| Look at moments of a motion film | `node scripts/studio.mjs stills projects/<slug>/scenes/movie.v1.json --project projects/<slug> --times 1,4,9 --out DIR` |
| Export an edit without the dashboard | `node scripts/studio.mjs edit projects/<slug> edit.json --out short.mp4` |
| Who does what | `node scripts/studio.mjs team` |

Script paths are relative to this folder. Start new JSON from `templates/` (`motion-script`, `slide`, `edit`, `limits`); `node scripts/studio.mjs check` without arguments checks them all.

## Rules

- **Money:** the limits are 0 USD and 0 credits until the user raises them. Never raise them yourself, and never choose a paid provider for the user.
- **Publishing** needs the user's permission for that video and account. Autonomous mode does not include it.
- **Labels are facts.** Every file has a `label` and `procedural`. A still with a camera move is not AI video; a kit figure is not an AI model.
- **Never overwrite** a file, and never redo work a person approved without asking.
- **One heavy GPU job at a time.**
- **Private to its film:** designs and memories are shared only when the user puts them in the library.
- **Real people:** no cloned voice or likeness without that person's consent. Use only music and pictures the user may use.
- **A capability counts when it has run.** Built, tested and never tried on a real model are three different things; `docs/FILMS.md`, under "What is finished", lists which is which.

## References

Read only what the task needs.

| File | About |
|---|---|
| [platform-architecture](references/platform-architecture.md) | parts, files, data, folders |
| [agent-architecture](references/agent-architecture.md) | agents, specialists, adding one |
| [production-workflows](references/production-workflows.md) | the task graph of each mode |
| [autonomous-orchestration](references/autonomous-orchestration.md) | autonomy, limits, repair, events, recovery |
| [provider-system](references/provider-system.md) | choosing and adding providers |
| [image-generation](references/image-generation.md) | pictures |
| [video-generation](references/video-generation.md) | AI clips and their fallback |
| [image-to-3d](references/image-to-3d.md) · [video-to-3d](references/video-to-3d.md) | models |
| [character-system](references/character-system.md) · [environment-system](references/environment-system.md) | designs and the library |
| [blender-processing](references/blender-processing.md) · [rigging-animation](references/rigging-animation.md) | model work |
| [threejs-engine](references/threejs-engine.md) · [cinematic-camera](references/cinematic-camera.md) | 3D scenes |
| [vfx-engine](references/vfx-engine.md) | the motion engine: layers, diagrams, charts, effects |
| [audio-production](references/audio-production.md) | voices, sound, subtitles |
| [media-editor](references/media-editor.md) | edits and exports |
| [rendering](references/rendering.md) | frames and MP4 |
| [quality-control](references/quality-control.md) | checks and repairs |
| [distribution](references/distribution.md) | what exists for publishing |
| [gpu-management](references/gpu-management.md) | sharing 8 GB |
| [troubleshooting](references/troubleshooting.md) | symptoms and fixes |
