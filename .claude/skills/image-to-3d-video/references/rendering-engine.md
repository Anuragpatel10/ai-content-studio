# Rendering engine

`movie/src/render.ts` opens the engine in headless Chromium, draws frame `n` at `n / fps` seconds, and saves `f000000.png`, `f000001.png` … counted over the whole film. Computer speed never changes the result.

- **Resume:** complete frames are kept. A fingerprint of scene, models, size, speed and engine code decides whether they still fit; if not, the scene is drawn again.
- **Retry:** a frame is tried three times with a new browser. An error in the page stops the render with its message.
- **Memory:** about 1 GB per browser. `MOVIE_RENDER_WORKERS` sets how many; the default is one or two.
- **Graphics:** `MOVIE_GL` = `swiftshader` (default, on the CPU, works everywhere), `egl`, `vulkan` or `gpu`. `MOVIE_CHROME` points to another browser. Inside WSL, headless Chromium may not reach the NVIDIA card; native Windows or Ubuntu can.
- A dissolve also draws the scene before, so it costs about twice as much.

## Estimate
Measure, do not guess: render one second at the final size and read "s each" once it settles. Time = seconds × fps × seconds per frame ÷ workers. 1080p has 2.25 times the pixels of 720p, 4K four times those of 1080p. For over ten minutes tell the person first.

## By hand
```bash
python3 scripts/render-scene.py projects/x/scenes/movie.v1.json --project projects/x --scene scene-1
python3 scripts/render-scene.py projects/x/scenes/movie.v1.json --project projects/x --height 360
```
Another size goes into its own folder (`renders/frames-360p`), so the real frames stay.
