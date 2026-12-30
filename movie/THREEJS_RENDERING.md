# Three.js engine and rendering

## Engine

```js
import { createEngine } from 'movie/engine/index.ts';
const engine = createEngine({ canvas, movie, baseUrl: '/movie-files/rabbit-adventure', pixelRatio: 0.5 });
await engine.ready;
engine.seek(3.2);        // draw the film at 3.2 seconds
engine.orbit(true);      // move the camera by mouse
engine.dispose();
```

`movie` is the `Movie` JSON from `contracts.ts` (`GET /api/movies/:id/movie`). `scenes: ['scene-1']` loads only those scenes. Three.js and GSAP are the only runtime dependencies.

The picture depends on `t` alone: no clock and no unseeded randomness. Moments can be drawn in any order, so preview and film match.

| Module | Job |
|---|---|
| `SceneManager` | One scene: models, light, camera |
| `AssetLoader` | Loads each GLB once, hands out copies |
| `CharacterManager`, `AnimationManager` | Positions, facing, clips; steps follow the distance walked, so feet do not slide |
| `Face` | Mouth shapes while a character speaks, blinking, beaks. Needs the marks `mouth`, `eye_L` or `jaw` in the model |
| `EnvironmentManager` | Sky, fog, water (mesh or material named `water`), drifting motes, swaying plants |
| `CameraManager` | Lens in millimetres, moves, following a subject |
| `LightingManager` | `day`, `golden-hour`, `sunset`, `night`, `magic`, `interior` |
| `TimelineManager` | Film time to scene and shot, easing (paused GSAP timeline) |
| `TransitionManager` | Cut, fade, dissolve |
| `RenderManager` | Shadows, bloom, tone mapping, colour grade |

Nothing in the engine knows a particular story.

## Scene files

World units are metres, Y up. The stage is flat from x −6 to 6 and z −4 to 4; +X is screen right and the camera is usually on the +Z side. Shot times count from the start of their scene and must join without gaps. `SceneConfig` checks this before anything is drawn, and the scene builder loads each scene once in a real browser.

## Frames

`src/render.ts` opens headless Chromium, draws frame *n* at exactly *n* / fps, and saves `renders/frames/f000000.png` onward. Speed does not affect the result.

- **Continue:** complete frames are reused if nothing that affects the scene changed. A `<scene>.fingerprint` file covers the scene and its neighbours, the model files, size, fps, the engine code and the driver.
- **Retry:** a frame that fails is drawn again in a new browser, up to three times.
- **Whole files:** a frame is written under another name first, so a crash leaves no half pictures. Damaged or missing frames are found before encoding.
- The browser only reaches a small server on `127.0.0.1` that serves this project.

| Setting | |
|---|---|
| `MOVIE_GL` | `auto` (default): `egl` if it works, else `swiftshader`. Also `vulkan` and `gpu` |
| `MOVIE_CHROME` | Path of another Chromium or Chrome |
| `MOVIE_RENDER_WORKERS` | Browsers per scene, up to 8. By default 2 with at least 8 cores and 4 GB of free memory, else 1. Each needs about 1 GB |

Frames drawn with different drivers can differ slightly, so do not change `MOVIE_GL` in the middle of a film. A change makes the scenes render again.

## Video

`encode()` joins the frames and the mix into an MP4: H.264 High, yuv420p, CRF 18, AAC 192 kbit/s, ready for streaming, subtitles drawn into the picture. It refuses to run while frames are missing, then decodes the result and compares the frame count and length.

`npm run build:engine -w movie` writes the page bundle to `movie/engine/dist` for inspection. Rendering does not need it.
