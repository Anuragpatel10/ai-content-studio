# AI video clips

`clip` scenes go to `generate-clip`. `MOVIE_VIDEO_PROVIDER` chooses:

| Value | Meaning |
|---|---|
| `auto` | local ComfyUI with Wan 2.2 TI2V 5B when its nodes and files are there, else a labelled still |
| `comfyui` | the same, but fail when it is not ready |
| `runway`, `gemini` | paid; also needs the key and a limit above 0 (credits for Runway, USD for Gemini) |
| `none` | always a still |

- A still is a picture with a slow camera move. Its output has `fallback: true`. Say so when you report.
- Clips are 5 seconds or so. The engine holds the last frame when the scene is longer, so write short clip scenes.
- Describe one subject, one action, one camera move. No text in the clip.
- Characters may change from clip to clip. For the same character throughout, use `anime-3d`, which builds each character once from a design in the script.
- Paid clips run one after another, so together they cannot pass the limit. A paid clip that is lost is not made again by itself.
- No adapter has run against a real model on this computer yet. Files and memory needed: `docs/SETTINGS.md`.
