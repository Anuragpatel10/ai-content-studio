# Quality control

The quality agent writes `metadata/quality.v<n>.json`. A failed critical check stops the film before the last checkpoint.

| Critical | Warning |
|---|---|
| 3D models complete, textures present | someone is in the picture during each shot |
| one model per character, right height | transitions fit their shots |
| all used clips exist | length as asked |
| all frames exist | the picture never stands still |
| H.264, size, frame count, speed, length | |
| no black stretches | |
| sound present, not silent, not clipping | |
| voice lines inside their scenes, no overlap | |

"Origin of the models" is information: it says how many characters are procedural.

Outside the server: `python3 scripts/validate-assets.py projects/<slug>` checks models, clips, versions and frames.

## What only a person can see
Make stills from every shot, then look for:
- feet in the ground or above it, limbs through the body or clothes
- faces hidden, or a character lost against the background
- plants or rocks between camera and subject
- a jump in position or light between two shots
- subtitles over a face
- a story that is not clear without sound

Then watch the MP4 once with sound. Say which of these you checked. "All checks passed" means the automatic ones only.
