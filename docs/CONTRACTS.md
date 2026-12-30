# Build contracts (for the development subagents)

Rules: TypeScript runs directly in Node 26 (type stripping: no enums, no parameter properties, import with `.ts`). No build step in Node.
Comments and code style like `server/src`: short, no filler. Only touch your own folder. Heavy load on this machine: one Blender or one Chromium at a time.
`. .tools/env.sh` before running Chromium or Blender by hand.

## Blender workers — `movie/workers/blender/*.py`
Run: `blender -b --factory-startup --python-exit-code 1 --python X.py -- request.json result.json`. The result is always written:
`{ "ok": bool, "error": str|null, "warnings": [str], ... }`. Z-up in Blender, glTF export converts to Y-up; models stand on the ground at the origin and face +Z in glTF (-Y in Blender).
- `procedural.py` request `{kind:"character", design: CharacterDesign, out}` → one unrigged mesh in A-pose, standing upright, plus `landmarks` (joint name → [x,y,z] in glTF metres), also `mouth`, `mouth_L`, `chin`, `eye_L`, `eye_L_top`, `beak`, `jaw` for the face in the result and in the GLB root extras.
  `{kind:"environment", design: EnvironmentDesign, seed, out}` → play area flat per contracts.ts; foliage must stay out of x -6…6, z -4…4 and out of the camera side z 4…14 near the centre. `{kind:"prop", prop:{id,kind,look}, color, out}`: a butterfly has nodes `wing_L` and `wing_R` pivoted at the body.
- `process_model.py` request `{input, processed, optimized, targetTriangles, textureSize, height?}` → cleans (loose, doubles, degenerate, normals), UVs if missing, exports both files; reports before/after.
- `rig.py` request `{input, out, landmarks?, kind:"biped"|"bird"}` → keeps a valid existing skeleton, else builds one and skins it (max 4 influences, all vertices weighted). Reports bones, unweighted vertices.
- `animate.py` request `{input, out, clips:[Clip]}` → GLB with those named clips, looping, in place. Walk moves 1.0 body heights per second, run 2.2.
- `preview.py` request `{input, out, clip?, frame?, size}` → PNG.

## Engine — `movie/engine/`
`createEngine({canvas, movie, baseUrl, pixelRatio}) → {ready: Promise, seek(t), duration, dispose(), orbit(on)}`. Pure function of t. Used by the render page and by the React preview.
## Renderer — `movie/src/render.ts`
`renderScene({movie, sceneId, projectDir, framesDir, signal, onProgress})`, `missingFrames(dir, first, count)`, `encode({framesDir, audio, subtitles, out, movie, signal})`, `probe(file)`.
## HTTP API
Mounted at `/api/movies` in the existing server (`movie/src/routes.ts`). Every request and answer is in [API.md](API.md#films-apimovies); change that page together with the routes.

## Universal studio

Types are in `movie/src/media.ts`; paths below start in `movie/`.

### Motion engine (`movie/motion/`, `src/render.ts`, `src/edit.ts`)
- `renderScene`, `renderStills`, `encode`, `missingFrames`, `sceneFrames`, `frameCount` take a `Movie` or a `MotionFilm` (`engine: 'motion'`). Frames, resume, fingerprints and MP4 work the same for both.
- `checkMotionScene({ film, sceneId, projectDir, signal })` loads and draws the scene at 3 moments and returns `{ problems: string[] }`: text that does not fit, layers outside the frame, missing files, low contrast.
- `exportEdit({ film, edit, framesDir, audio, projectDir, out, signal, onProgress })` makes a new MP4 from the finished frames and sound. It never changes them.

### Video providers (`src/providers/video.ts`)
- `VideoProvider { id, name, label, procedural, local, capabilities: { textToVideo, imageToVideo, seconds: [min, max], sizes }, needs: string, usesGpu(), status(), estimate(r): { usd, credits }, generate(r, hooks): Promise<{ file, sec, meta }> }`
- `VideoRequest { prompt, image?: path, seconds, width, height, fps, seed, to: path }`; `hooks` as in `image.ts`.
- `videoProvider(limits): Promise<VideoProvider | null>` returns the one to use now, never a paid one unless it is named in the settings and its limit allows it. Null means the agent makes a labelled still instead. A named provider that cannot be used throws; it is never replaced silently. Providers report their own cost through `hooks.cost`.
- `src/providers/registry.ts`: `providerList(): Promise<ProviderInfo[]>` for every category; `ProviderInfo { category, id, name, capabilities: string[], ready, note, needs, cost, paid, local, verified: 'run' | 'fake-server' | 'never', active }`; `active` marks the one a new film uses now.
