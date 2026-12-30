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
## HTTP API — mounted at `/api/movies` in the existing server (`movie/src/routes.ts`); project files at `/movie-files/<slug>/<path>`
- `GET /` → `{projects:[{_id,slug,title,prompt,status,auto,progress(0-100),stages:{[Stage]:"pending|running|waiting|done|failed"},cost:{usd,credits,calls},elapsedMs,error,updatedAt,video:null|{url,sec}}], totals:{active,completed,failedTasks,rendering,cost:{usd,credits,calls}}}`
- `POST /` body `{title,prompt,language,durationSec,auto,fps,height}` → project (draft). `DELETE /:id` removes the records; files stay on disk.
- `GET /agents` → `{agents:[{id,name,responsibilities:[str],tools:[str],lane,actions:[str],retry:{attempts,backoffMs}, status:"idle|working|waiting|failed", current:null|{taskId,projectId,projectTitle,action,startedAt}, done, failed, avgMs}], lanes:{[Lane]:{limit,running,queued}}, gpu:null|{name,totalGb,freeGb,reserved}, providers:[{kind:"llm|image|model3d|voice|blender|browser|ffmpeg|queue",name,ready,note}]}`
- `GET /:id` → `{project, tasks:[Task], approvals:[{_id,gate,taskId,status:"pending|approved|rejected",note,by:"person|automatic",at,createdAt}], artifacts:[Artifact], renders:[{sceneId,done,total,status}], report:null|{ok,checks:[{name,ok,detail,severity}]}}`
  Task `{taskId,agentId,action,title,stage,status,gate|null,dependencies:[taskId],input,output,error,attempts,maxAttempts,progress(0-1),note,startedAt,finishedAt,elapsedMs}`
  Artifact `{_id,kind:"brief|script|storyboard|character|environment|image|model|animation|scene|movie|audio|subtitles|video|report",name,version,file,url,approved,provider,procedural,label,meta,createdAt,taskId}` (`label` is the honest one-line origin, always show it)
- `GET /:id/tasks/:taskId/runs` → `{runs:[{_id,attempt,status,error,lane,waitMs,startedAt,finishedAt,ms,providers,tool:{category,id,why}|null,gpuWaitMs,vram:{peakGb,totalGb}|null,cost}]}`, newest first, at most 50. `status`: running, done, failed, interrupted, cancelled
- `GET /:id/logs?after=` → `{logs:[{_id,at,level,agentId,taskId,message}]}`
- `POST /:id/start|pause|resume|cancel`; `POST /:id/tasks/:taskId/retry` body `{force?}` (force = redo a completed or approved result; the server answers 409 with a reason when force is needed); `POST /:id/tasks/:taskId/cancel`
- `POST /:id/approvals/:approvalId` body `{approve:bool, note?, brief?}` (`brief`: a changed `Brief` from `src/brief.ts`, only with `approve:true` at the gate `creative-brief`; it is checked, saved as a new version and approved in one step; 400 with the reason when it cannot be made); `PATCH /:id` body `{auto?,title?,autonomy?,limits?}`
- `GET /:id/movie` → Movie JSON (404 until the timeline exists)

## Universal studio (branch `reyansh-ai-studio`)

Types are in `src/media.ts`.

### Motion engine (`movie/motion/`, `src/render.ts`, `src/edit.ts`)
- `renderScene`, `renderStills`, `encode`, `missingFrames`, `sceneFrames`, `frameCount` take a `Movie` or a `MotionFilm` (`engine: 'motion'`). Frames, resume, fingerprints and MP4 work the same for both.
- `checkMotionScene({ film, sceneId, projectDir, signal })` loads and draws the scene at 3 moments and returns `{ problems: string[] }`: text that does not fit, layers outside the frame, missing files, low contrast.
- `exportEdit({ film, edit, framesDir, audio, projectDir, out, signal, onProgress })` makes a new MP4 from the finished frames and sound. It never changes them.

### Video providers (`src/providers/video.ts`)
- `VideoProvider { id, name, label, procedural, local, capabilities: { textToVideo, imageToVideo, seconds: [min, max], sizes }, needs: string, usesGpu(), status(), estimate(r): { usd, credits }, generate(r, hooks): Promise<{ file, sec, meta }> }`
- `VideoRequest { prompt, image?: path, seconds, width, height, fps, seed, to: path }`; `hooks` as in `image.ts`.
- `videoProvider(limits): Promise<VideoProvider | null>` returns the one to use now, never a paid one unless it is named in the settings and its limit allows it. Null means the agent makes a labelled still instead. A named provider that cannot be used throws; it is never replaced silently. Providers report their own cost through `hooks.cost`.
- `src/providers/registry.ts`: `providerList(): Promise<ProviderInfo[]>` for every category; `ProviderInfo { category, id, name, capabilities: string[], ready, note, needs, cost, paid, local, verified: 'run' | 'fake-server' | 'never', active }`; `active` marks the one a new film uses now.

### HTTP additions (all under `/api/movies`)
- `POST /` also takes `mode` (a `Mode` or `"auto"`, default auto), `autonomy`, `limits` (partial `Limits`).
- Project summary adds `steps: null|{version,newest}` (the production steps the film began with; null for a draft).
- Project summary adds `mode, modeReason, autonomy, limits, repairs: { used, max }, usage: { usd, credits, calls, minutes }`.
- `GET /modes` → `{ modes: [{ id, name, description, engine, ready, note }] }`. `POST /route { prompt }` → `{ mode, reason, by: 'claude' | 'rules' }`.
- `GET /specialists` → `{ departments: [{ name, specialists: [{ id, name, description, status: 'implemented' | 'partial' | 'planned', note, runs: [{ agentId, action }] }] }] }`.
- `GET /providers` → `{ providers: ProviderInfo[] }`. For `image`, `image-to-3d` and `video` the one in use has `why`, and a tool with finished jobs has `measured:{done,failed,row,lastFailed,typicalMs,peakGb,totalGb}` (its last 20 jobs in films).
- `GET /:id` adds `repairs: [{ at, check, problem, taskId, title, result: 'working' | 'fixed' | 'not-fixed' | 'gave-up' }]`.
- `GET /library` → `{ items: [{ _id, kind: 'character' | 'environment', name, version, source: { title }, url, preview, label, procedural, createdAt, design, clips: [name], films: [{ _id, title, status }] }] }` (`films` are those made with the item); `POST /library { projectId, id }` (cast or place id); `DELETE /library/:id`. `POST /` takes `library: string[]`: items to reuse, and `characters: string[]`: at most 6 ids of the server's `Character` records, who all get a part. The project summary has `characters`.
- `GET /library` items also have `character: null | { _id, name, same }`: the record this is a 3D model of; `same` is false when its looks were changed since. `PUT /library/:id/character { character: id | null | 'new' }` links, unlinks, or makes a record from the design (409 when it has one).
- A script written by the AI has `continuity: { checked, corrected, left: [{ scenes: [scene id], problem }] }`.
- Script `facts[]` of motion films: `{ claim, source, check?: { state: 'sourced' | 'disputed' | 'unproven', note, sources: [{ url, title }] } }`. Without `check` nothing was looked up.
- `Brief.characters[]` has `record` (id or null) and `manner`. For a linked character `follow()` in `src/cast.ts` replaces name, look, manner, species and voice by those of the record.
- `GET /memory?projectId=` → `{ items: [{ _id, scope: 'project' | 'library', project, kind, key, value, uses, createdAt }] }`: the notes of that film, or of every film without `projectId`, and always the numbers about tools. `DELETE /memory/:id` forgets one; `DELETE /memory/times` clears the numbers about tools and keeps the notes.
- `GET /:id/edit` → `{ film: { fps, width, height, scenes: [{ sceneId, title, duration, first, count }], subtitles }, edit: Edit, version: number, exports: [{ version, url, sec, notes, createdAt }] }`; `PUT /:id/edit` with an `Edit` saves a new version; `POST /:id/edit/export` → 202, then a task `export` shows progress. Replaced subtitle cues use the time of the original film. `notes` says what could not be done exactly. Frames for scrubbing: `/movie-files/<slug>/renders/frames/f000000.png`.
