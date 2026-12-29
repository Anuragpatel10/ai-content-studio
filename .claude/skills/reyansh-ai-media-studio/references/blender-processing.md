# Blender

Workers in `movie/workers/blender` run Blender headless with one JSON request and one JSON answer. They clean and reduce meshes, bake scale, make UVs, build sets and characters, rig, animate and draw previews.

Use one alone: `python3 .claude/skills/image-to-3d-video/scripts/process-model.py hero.glb --out work --height 1 --rig biped --clips idle,walk --preview`.
The input file is never changed. Never run Python code that a model or a user supplied inside Blender.
Details: [blender-processing](../../image-to-3d-video/references/blender-processing.md).
