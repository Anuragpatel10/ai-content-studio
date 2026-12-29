# Quality control

`review-film` (3D) and `review-motion` (others) check the finished file: every frame is there, length, size, sound level, black or frozen stretches, text that fits and can be read, faces in the frame, honest labels. The report is `metadata/quality.vN.json`.

A failed check can name the task that caused it; see repair in [autonomous-orchestration](autonomous-orchestration.md).

**A person, or you, must still look at:** whether pictures show the right thing, whether a diagram is true, taste, pronunciation, and every entry in the script's `facts`. No model looks at the pictures.
For a new check: measure something, return `{check, problem, critical, key, note}`, and test it with a film that passes and one that fails.
More: [quality-control](../../image-to-3d-video/references/quality-control.md).
