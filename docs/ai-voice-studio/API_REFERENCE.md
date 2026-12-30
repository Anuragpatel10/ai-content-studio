# API

All addresses start with `/api/voice-studio`. Requests and answers are JSON unless noted. The server listens on this computer only and has no login. Errors are `{ "error": "a sentence for people" }` with status 400 (wrong input), 404, 409 (not possible now), 502 or 503.

## Studio

| Request | What it does |
|---|---|
| `GET /` | Numbers and latest jobs for the dashboard |
| `GET /health` | State of the models, the graphics card and the queue |
| `GET /options` | Feelings, styles, starter voices and agents |
| `GET /settings`, `PATCH /settings` | `model`, `narrator`, `steps` (4–30), `idleMin` (0–60), `pause` (0–3), `useAi`, `forNew` |
| `GET /usual` | Whether videos and films can use these voices, whether new ones do, and the narrator's name |

## Models

| Request | What it does |
|---|---|
| `GET /models` | Capabilities, limits, licence, state and memory use |
| `POST /models/:id/install` | Needs `{ "confirm": true }`, because downloads are large. Without it the answer says how large |
| `POST /models/:id/install/cancel` | Stops. It continues from there next time |
| `POST /models/:id/unload` | Gives the graphics memory back. 409 while it speaks |

`:id` is `voxcpm2` or `supertonic3`.

## Voices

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

## Speech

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

## Jobs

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

## Example

```sh
curl -s localhost:4000/api/voice-studio/speech -H 'Content-Type: application/json' -d '{"text":"नमस्ते! आज मैं एक कहानी सुनाता हूँ।","emotion":"happy"}'
curl -s localhost:4000/api/voice-studio/jobs/<id>
curl -sOJ 'localhost:4000/api/voice-studio/jobs/<id>/download?format=mp3'
```
