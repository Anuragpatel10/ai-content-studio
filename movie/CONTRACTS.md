# Build contracts (for the development subagents)

Rules: TypeScript runs directly in Node 26 (type stripping: no enums, no parameter properties, import with `.ts`). No build step in Node.
Comments and code style like `server/src`: short, no filler. Only touch your own folder. Heavy load on this machine: one Blender or one Chromium at a time.
`. .tools/env.sh` before running Chromium or Blender by hand.

## Blender workers — `movie/workers/blender/*.py`
Run: `blender -b --factory-startup --python-exit-code 1 --python X.py -- request.json result.json`. The result is always written:
`{ "ok": bool, "error": str|null, "warnings": [str], ... }`. Z-up in Blender, glTF export converts to Y-up; models stand on the ground at the origin and face +Z in glTF (-Y in Blender).
- `procedural.py` request `{kind:"character", design: CharacterDesign, out}` → one unrigged mesh in A-pose, standing upright, plus `landmarks` (joint name → [x,y,z] in glTF metres) in the result and in the GLB root extras.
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
  Artifact `{_id,kind:"script|storyboard|character|environment|image|model|animation|scene|movie|audio|subtitles|video|report",name,version,file,url,approved,provider,procedural,label,meta,createdAt,taskId}` (`label` is the honest one-line origin, always show it)
- `GET /:id/logs?after=` → `{logs:[{_id,at,level,agentId,taskId,message}]}`
- `POST /:id/start|pause|resume|cancel`; `POST /:id/tasks/:taskId/retry` body `{force?}` (force = redo a completed or approved result; the server answers 409 with a reason when force is needed); `POST /:id/tasks/:taskId/cancel`
- `POST /:id/approvals/:approvalId` body `{approve:bool, note?}`; `PATCH /:id` body `{auto?,title?}`
- `GET /:id/movie` → Movie JSON (404 until the timeline exists)
