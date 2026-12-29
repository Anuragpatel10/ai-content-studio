# Three.js engine

`movie/engine` draws 3D films. `window.seek(t)` draws the frame at time `t`; nothing depends on the frame before.

- No `Math.random()`, `Date.now()` or clock. Use the seeded helpers.
- Scenes are JSON (`SceneConfig`); do not write scene code for one film.
- After an engine change the bundle is rebuilt by itself, and old frames are no longer reused.

See [threejs-scene-engine](../../image-to-3d-video/references/threejs-scene-engine.md). For 2D and mixed scenes see [vfx-engine](vfx-engine.md).
