# HTTP API

Everything is JSON under `http://127.0.0.1:4000/api`. An error is `{ "error": "message" }` with a fitting status. There is no login: keep the server on `127.0.0.1`.

[Where the code is](#where-the-code-is) · [Videos](#videos-apivideos) · [Studio](#studio-api) · [Films](#films-apimovies) · [Voice Studio](#voice-studio-apivoice-studio)

## Where the code is

A route reads the request and sends the answer. The rules and the database work are in `service.js` beside it.

| Address | Code | For |
|---|---|---|
| `/api/videos` | `features/videos/` | `service.js` creates and edits, `production.js` makes, `scenes.js` helps with one scene, `publishing.js` has the downloads and the YouTube link |
| `/api/channels` | `features/channels/` | Channels and YouTube links |
| `/api/series` | `features/series/` | Series, and the AI's next episode. `story.js` tells the AI about earlier episodes |
| `/api/characters` | `features/characters/` | Characters and their portraits |
| `/api/voices`, `/speech` | `features/voices/` | Voice samples, speaking one line |
| `/api/voice-studio` | `features/voice-studio/` | AI Voice Studio |
| `/api/uploads` | `features/uploads/` | Receiving pictures |
| `/api/ideas`, `/searches` | `features/ideas/` | Ideas. `finder.js` asks the AI and YouTube |
| `/api/rivals` | `features/rivals/` | Followed channels of others |
| `/api/plans` | `features/plans/` | Launch plan |
| `/api/assets` | `features/assets/` | The list of all files, and tags |
| `/api/overnight`, `/overnight/queue` | `features/overnight/` | Night queue |
| `/api/analytics`, `/patterns`, `/what-works` | `features/analytics/` | Public numbers |
| `/api/settings`, `/ai` | `features/settings/` | Settings and the choice of AI |
| `/api/summary`, `/system` | `features/system/` | Status, backups, clean-up |
| `/api/movies` | `movie/src/routes.ts` | AI studio |

Files are served from `/uploads`, `/audio` and `/movie-files`.

## Videos: `/api/videos`

| Method and path | Purpose |
|---|---|
| `GET /`, `POST /` | List with search and filters, create |
| `GET`, `PATCH`, `DELETE /:id` | Read, change, delete |
| `POST /join` | Join Shorts into one long video |
| `POST /:id/derive`, `/:id/version` | Make a copy, make a new version |
| `POST /:id/write`, `/:id/produce`, `/:id/cancel` | Write the script, make the video, stop |
| `POST /:id/first` | Make this waiting video now. The running one waits and continues later |
| `POST /:id/decide` | Approve or reject a video made at night |
| `POST /:id/scenes/suggest`, `/:id/scenes/:scene/picture` | Rewrite a line, draw a picture |
| `POST /:id/continuity` | Look for contradictions in the saved script |
| `POST /:id/likeness` | Compare the characters in the saved pictures |
| `POST /:id/publish` | Save the YouTube link |
| `GET /:id/voice.wav`, `/:id/video.mp4` | Download |

## Studio: `/api`

| Area | Paths |
|---|---|
| Channels | `GET, POST /channels` · `GET, PATCH, DELETE /channels/:id` · `POST …/brief`, `…/youtube`, `…/sync` · `DELETE …/youtube` |
| Characters | `GET, POST /characters` · `POST /characters/draw` · `GET, PATCH, DELETE /characters/:id` |
| Series | `GET, POST /series` · `PATCH, DELETE /series/:id` · `GET /series/:id/suggest` |
| Ideas | `GET, POST /ideas` · `POST /ideas/run` · `PATCH, DELETE /ideas/:id` · `GET /searches` |
| Other channels | `GET /rivals?channel=`, `POST /rivals` · `POST /rivals/check` · `DELETE /rivals/:id` |
| Launch plan | `GET, PUT /plans/:channel` · `POST …/fill`, `…/slots` · `PATCH, DELETE …/slots/:slot` |
| Overnight | `GET, PUT /overnight` · `PUT /overnight/queue` · `DELETE /overnight/queue/:id` |
| Analytics | `GET /analytics`, `/patterns`, `/what-works` |
| Simple voices | `GET, POST /voices` · `DELETE /voices/:id` · `POST /speech` |
| Files | `GET /assets?q=&kind=&tag=&only=unused\|copies\|tagged&page=` · `PUT /assets/tags`. The list is worked out from the records each time; only tags are stored (`AssetTag`) |
| Settings and AI | `GET, PATCH /settings` · `GET /ai` · `POST /ai/test` |
| System | `GET /summary`, `/system`, `/system/storage`, `/system/backups/:file` · `POST /system/voices`, `/system/timing` (download the voices, the word timing), `/system/backup`, `/system/backups/:file/check`, `/system/cleanup`, `/system/cleanup/films` (`{ names }`: delete the folders of removed films) |
| Uploads | `POST /uploads` |

## Films: `/api/movies`

| Method and path | Purpose |
|---|---|
| `GET /`, `POST /` | List, create |
| `GET`, `PATCH`, `DELETE /:id` | Read, change, delete |
| `POST /:id/start`, `/pause`, `/resume`, `/cancel`, `/version` | Control a film, make a new version |
| `POST /:id/tasks/:taskId/retry`, `/cancel` | Control one task |
| `POST /:id/approvals/:approvalId` | Approve or reject |
| `GET, PUT /:id/edit` · `POST /:id/edit/export` | Editor |
| `GET /:id/tasks/:taskId/runs` | Every run of one task: wait, duration, provider and why it was chosen, attempt, peak video memory, cost, error |
| `GET /:id/logs`, `/:id/movie` | Log, and the film's scene data |
| `POST /route` | Which mode fits a request |
| `GET /agents`, `/modes`, `/specialists`, `/providers` | What the studio has |
| `GET, POST /library` · `GET /library/:item/:name` · `PUT /library/:item/character` · `DELETE /library/:item` | Library |
| `GET, POST /surfaces` · `GET /surfaces/:key.jpg` | Photographed surfaces for 3D films |
| `GET /memory` · `DELETE /memory/times`, `/memory/:item` | Memory |

### Fields and answers

Shapes of the requests and answers. The types are in `movie/src/contracts.ts`, `movie/src/media.ts` and `movie/src/brief.ts`. Files of a film are at `/movie-files/<slug>/<path>`.

- `GET /` → `{projects:[{_id,slug,title,prompt,status,auto,progress(0-100),stages:{[Stage]:"pending|running|waiting|done|failed"},cost:{usd,credits,calls},elapsedMs,error,updatedAt,video:null|{url,sec}}], totals:{active,completed,failedTasks,rendering,cost:{usd,credits,calls}}}`
- `POST /` body `{title,prompt,language,durationSec,auto,fps,height}` → project (draft). Without `durationSec` the brief decides the length (`autoLength`). `DELETE /:id` removes the records; files stay on disk.
- `GET /agents` → `{agents:[{id,name,responsibilities:[str],tools:[str],lane,actions:[str],retry:{attempts,backoffMs}, status:"idle|working|waiting|failed", current:null|{taskId,projectId,projectTitle,action,startedAt}, done, failed, avgMs}], lanes:{[Lane]:{limit,running,queued}}, gpu:null|{name,totalGb,freeGb,temp,reserved}, providers:[{kind:"llm|image|model3d|voice|blender|ffmpeg|queue",name,ready,note}]}`
- `GET /:id` → `{project, versions:[{_id,title,status,version,change,createdAt}], tasks:[Task], approvals:[{_id,gate,taskId,status:"pending|approved|rejected",note,by:"person|automatic",at,createdAt}], artifacts:[Artifact], renders:[{sceneId,done,total,status}], report:null|{ok,checks:[{name,ok,detail,severity}]}}`
  Task `{taskId,agentId,action,title,stage,status,gate|null,dependencies:[taskId],input,output,error,attempts,maxAttempts,progress(0-1),note,startedAt,finishedAt,elapsedMs}`
  Artifact `{_id,kind:"brief|script|storyboard|shot|character|environment|image|model|animation|scene|movie|audio|subtitles|video|report",name,version,file,url,approved,provider,procedural,label,meta,createdAt,taskId}` (`label` is the honest one-line origin, always show it)
- `GET /:id/tasks/:taskId/runs` → `{runs:[{_id,attempt,status,error,lane,waitMs,startedAt,finishedAt,ms,providers,tool:{category,id,why}|null,gpuWaitMs,vram:{peakGb,totalGb}|null,cost}]}`, newest first, at most 50. `status`: running, done, failed, interrupted, cancelled
- `GET /:id/logs?after=` → `{logs:[{_id,at,level,agentId,taskId,message}]}`
- `POST /:id/version` body `{change?, voice?, start?}` → 201 with the new film. It starts at once unless `start` is `false`.
- `POST /:id/start|pause|resume|cancel`; `POST /:id/tasks/:taskId/retry` body `{force?}` (force = redo a completed or approved result; the server answers 409 with a reason when force is needed); `POST /:id/tasks/:taskId/cancel`
- `POST /:id/approvals/:approvalId` body `{approve:bool, note?, brief?}` (`brief`: a changed `Brief` from `src/brief.ts`, only with `approve:true` at the gate `creative-brief`; it is checked, saved as a new version and approved in one step; 400 with the reason when it cannot be made); `PATCH /:id` body `{auto?,title?,autonomy?,limits?}`
- `GET /:id/movie` → Movie JSON (404 until the timeline exists)
- `POST /` also takes `mode` (a `Mode` or `"auto"`, default auto), `autonomy`, `limits` (partial `Limits`), `voice` (`studio` or `ai-voice`) and `lessons` (at most 12, each `{ key, text, sure }`).
- Project summary adds `steps: null|{version,newest}` (the production steps the film began with; null for a draft).
- Project summary adds `mode, modeReason, autonomy, limits, repairs: { used, max }, usage: { usd, credits, calls, minutes }`.
- `GET /modes` → `{ modes: [{ id, name, description, engine, ready, note }] }`. `POST /route { prompt }` → `{ mode, reason, by: 'claude' | 'rules' }`.
- `GET /specialists` → `{ departments: [{ name, specialists: [{ id, name, description, status: 'implemented' | 'partial' | 'planned', note, runs: [{ agentId, action }] }] }] }`.
- `GET /providers` → `{ providers: ProviderInfo[] }`. For `image`, `image-to-3d` and `video` the one in use has `why`, and a tool with finished jobs has `measured:{done,failed,row,lastFailed,typicalMs,peakGb,totalGb}` (its last 20 jobs in films).
- `GET /:id` adds `repairs: [{ at, check, problem, taskId, title, result: 'working' | 'fixed' | 'not-fixed' | 'gave-up' }]`.
- `GET /library` → `{ items: [{ _id, kind: 'character' | 'environment', name, version, source: { title }, url, preview, label, procedural, createdAt, design, clips: [name], films: [{ _id, title, status }] }] }` (`films` are those made with the item); `POST /library { projectId, id }` (cast or place id); `DELETE /library/:id`. `POST /` takes `library: string[]`: items to reuse, and `characters: string[]`: at most 6 ids of the server's `Character` records, who all get a part. The project summary has `characters`.
- `GET /surfaces` → `{ on, surfaces: [{ key, title, picture, about: null | { name, authors, url, licence } }] }`; `about` is null until it is loaded. `POST /surfaces` loads what is missing (502 when it cannot). The switch is `PATCH /api/settings { films: { surfaces } }`.
- `GET /library` items also have `character: null | { _id, name, same }`: the record this is a 3D model of; `same` is false when its looks were changed since. `PUT /library/:id/character { character: id | null | 'new' }` links, unlinks, or makes a record from the design (409 when it has one).
- A script written by the AI has `continuity: { checked, corrected, left: [{ scenes: [scene id], problem }] }`.
- Script `facts[]` of motion films: `{ claim, source, check?: { state: 'sourced' | 'disputed' | 'unproven', note, sources: [{ url, title }] } }`. Without `check` nothing was looked up.
- `Brief.characters[]` has `record` (id or null) and `manner`. For a linked character `follow()` in `src/cast.ts` replaces name, look, manner, species and voice by those of the record.
- `GET /memory?projectId=` → `{ items: [{ _id, scope: 'project' | 'library', project, kind, key, value, uses, createdAt }] }`: the notes of that film, or of every film without `projectId`, and always the numbers about tools. `DELETE /memory/:id` forgets one; `DELETE /memory/times` clears the numbers about tools and keeps the notes.
- `GET /:id/edit` → `{ film: { fps, width, height, scenes: [{ sceneId, title, duration, first, count }], subtitles }, edit: Edit, version: number, exports: [{ version, url, sec, notes, createdAt }] }`; `PUT /:id/edit` with an `Edit` saves a new version; `POST /:id/edit/export` → 202, then a task `export` shows progress. Replaced subtitle cues use the time of the original film. `notes` says what could not be done exactly. Frames for scrubbing: `/movie-files/<slug>/renders/frames/f000000.png`.

## Voice Studio: `/api/voice-studio`

All addresses start with `/api/voice-studio`. Errors have status 400 (wrong input), 404, 409 (not possible now), 502 or 503.

### Studio

| Request | What it does |
|---|---|
| `GET /` | Numbers and latest jobs for the dashboard |
| `GET /health` | State of the models, the graphics card and the queue |
| `GET /options` | Feelings, styles, starter voices and agents |
| `GET /settings`, `PATCH /settings` | `model`, `narrator`, `steps` (4–30), `idleMin` (0–60), `pause` (0–3), `useAi`, `forNew` |
| `GET /usual` | Whether videos and films can use these voices, whether new ones do, and the narrator's name |

### Models

| Request | What it does |
|---|---|
| `GET /models` | Capabilities, limits, licence, state and memory use |
| `POST /models/:id/install` | Needs `{ "confirm": true }`, because downloads are large. Without it the answer says how large |
| `POST /models/:id/install/cancel` | Stops. It continues from there next time |
| `POST /models/:id/unload` | Gives the graphics memory back. 409 while it speaks |

`:id` is `voxcpm2` or `supertonic3`.

### Voices

| Request | What it does |
|---|---|
| `GET /voices` | The library |
| `POST /voices/check` | Form with `file`. Measures a recording without saving it |
| `POST /voices/clone` | Form with `file`, `name`, `description`, `language`, `who` (`me` or `permission`), `person`, `consent` (`true`). Refused without consent |
| `POST /voices/design` | `{ starter }` or `{ name, design, language }` |
| `POST /voices/:id/again` | Another version of a designed voice |
| `PATCH /voices/:id`, `DELETE /voices/:id` | Change or delete, including its files |
| `GET /voices/:id/audio` | The recording |
| `GET /characters`, `PUT /characters/:id` | `{ profile, emotion, intensity, style, speed, pitch, energy, strictness, acting, accent, instructions }` |

### Speech

| Request | What it does |
|---|---|
| `POST /speech` | One text. `preview: true` speaks only the beginning, before everything that waits |
| `POST /analyse` | `{ script, ai }`. Divides a script into lines, without speaking |
| `POST /dialogue` | `{ title, model, lines: [...] }`, up to 400 lines |
| `POST /videos/:id/lines` | `{ ai, scenes }`. The lines of a video's scenes |
| `POST /videos/:id/voices` | `{ lines, send }`. Speaks them. `send: true` puts them in the video at the end |

A line:

```json
{ "speaker": "Meera", "text": "डरो मत, मैं हूँ!", "profile": "<voice id>", "emotion": "happy", "intensity": 60, "style": "normal",
  "speed": 1, "pitch": 0, "energy": 50, "strictness": 50, "acting": "voice", "accent": "", "instructions": "", "pauseBefore": 0, "pauseAfter": 0.35 }
```

Only `text` is required. `speed` is 0.6 to 1.6, `pitch` −6 to 6 half tones, the others 0 to 100. `acting` is `voice` (a saved voice stays itself, feelings are gentle) or `feeling` (stronger, but less like the saved voice).

### Jobs

Speaking answers at once with status 202 and a job. Ask for the job until `open` is `false`.

| Request | What it does |
|---|---|
| `GET /jobs?kind=&state=&q=&limit=` | History |
| `GET /jobs/:id` | One job with its lines |
| `PATCH /jobs/:id` | `{ lines, mix }`. Only lines that changed are spoken again |
| `POST /jobs/:id/cancel`, `POST /jobs/:id/retry` | Stop, or continue. Finished lines are kept |
| `POST /jobs/:id/lines/:line/again` | Speak one line again, with changes if given |
| `POST /jobs/:id/send` | `{ scenes }`. Put the recordings in the video |
| `POST /jobs/:id/place` | `{ video, scene }`. Put any recording in a video |
| `GET /jobs/:id/audio?line=&scene=` | WAV |
| `GET /jobs/:id/peaks?line=&scene=` | Numbers for drawing the sound |
| `GET /jobs/:id/download?format=mp3&rate=48000&channels=1` | MP3 or WAV, 24, 44.1 or 48 kHz |
| `GET /jobs/:id/subtitles?line=` | SRT file for the finished recording, or for one line. Exact when Word timing is installed, otherwise by length |
| `DELETE /jobs/:id` | Deletes it with its files. A video keeps the recordings it uses |

Music and effects: `GET /sounds`, `POST /sounds` (form with `file`, `name`, `kind`), `DELETE /sounds/:id`, `GET /sounds/:id/audio`.

### Example

```sh
curl -s localhost:4000/api/voice-studio/speech -H 'Content-Type: application/json' -d '{"text":"नमस्ते! आज मैं एक कहानी सुनाता हूँ।","emotion":"happy"}'
curl -s localhost:4000/api/voice-studio/jobs/<id>
curl -sOJ 'localhost:4000/api/voice-studio/jobs/<id>/download?format=mp3'
```
