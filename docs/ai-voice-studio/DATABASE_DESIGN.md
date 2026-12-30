# Database

Everything is in the existing MongoDB database `content_studio`. The models are in `server/src/core/models.js`. Sounds are files; the database has only their names.

## New collections

### `voiceprofiles`: saved voices

| Field | Meaning |
|---|---|
| `name`, `description`, `language` | Shown in the library. Names are not used twice |
| `kind` | `cloned` (from a recording) or `designed` (from a description) |
| `status`, `error` | `making`, `ready` or `failed` |
| `design`, `starter`, `seed` | What a designed voice was made from |
| `file`, `original` | The prepared recording that the model copies, and the uploaded one |
| `info`, `advice` | What was measured in the recording |
| `consent` | For copied voices: the date, `me` or `permission`, the person's name, and the sentence that was agreed to |

### `voicejobs`: work and history

| Field | Meaning |
|---|---|
| `kind` | `speech`, `dialogue`, `video`, `profile` (making a voice), `preview` |
| `state` | `queued`, `preparing`, `loading model`, `generating`, `processing audio`, `completed`, `failed`, `cancelled` |
| `note`, `error` | What it is doing or why it stopped, in words |
| `model`, `modelVersion` | What spoke |
| `lines[]` | Speaker, words, voice, feeling, style, speed, pitch, pauses, cuts, volume. Then the result: `raw` (as the model made it), `file` (with cuts and speed), `sec`, `quality`, and `made` (time, tries, memory) |
| `lines[].acting` | `voice` or `feeling`: what matters more when a saved voice shows a feeling. Also in `characters.speech` |
| `mix` | Music, effects, even loudness |
| `output` | The finished recording |
| `video`, `scenes[]` | For videos: one recording per scene, and when it was sent |
| `steps[]` | What each agent did, the last 60 |
| `queuedAt`, `startedAt`, `finishedAt`, `waitedSec`, `restarts` | Times |
| `key` | The same request, sent twice while it waits, gives the first job back |

### `voicesounds`: music and effects

`name`, `kind` (`music` or `effect`), `file`, `sec`.

## New optional fields

| Collection | Field | Meaning |
|---|---|---|
| `videos` | `scenes[].take`, `scenes[].takeText` | The recording of a scene, and the words it says. When the narration no longer equals `takeText`, the studio voice is used again |
| `characters` | `speech` | The character's voice and habits |
| `settings` | `voiceStudio` | Model, narrator, steps, idle time, pause, use of the AI, use for new videos and films (`forNew`) |
| `videos` | `setup.speech` | `simple` or `feeling` |
| `voicejobs` | `auto` | Started by "Produce video" |
| `movie_projects` | `voice` | `studio`, `ai-voice`, or null for the provider from the settings file |

Older documents without these fields work as before, so there is no migration. Going back to an older version of the app is safe too: it ignores the new fields.

## Files

| Folder | Contents | Can it be reached from the browser? |
|---|---|---|
| `server/.data/voice-studio/takes` | Lines. The name is a hash of everything that decides the sound, so the same line is never made twice | Only through the API, by job |
| `…/references` | Recordings of voices | Only through the API, by voice |
| `…/moods` | Short samples in a mood. Those of a saved voice are deleted together with it. `acted-…` files are of invented voices and shared by all | No |
| `…/finished` | Joined recordings | Only through the API, by job |
| `…/sounds` | Music and effects | Only through the API |
| `…/tmp` | Unfinished work, emptied at every start | No |
| `server/.data/audio/take-*.wav` | The recordings of scenes, next to the studio voices | Yes, under `/audio`, as all scene voices |

All these folders are outside Git. The backup in **System** saves the database. Copy `server/.data` as well to keep the sounds.
