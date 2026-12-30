# AI Voice Studio

How the voices with feeling work inside. What the studio can do is in the [technical reference](HOW_IT_WORKS.md#7-ai-voice-studio), and how to use it in the [guide](GUIDE.md).
Related: [installation](INSTALLATION.md#voices-with-feeling) · [settings](SETTINGS.md#ai-voice-studio) · [API](API.md#voice-studio-apivoice-studio) · [graphics card](GPU.md#voxcpm2-measured) · [models compared](VOICE_MODELS.md) · [troubleshooting](TROUBLESHOOTING.md#ai-voice-studio)

[Parts](#parts) · [How a line is spoken](#how-a-line-is-spoken) · [Agents](#agents) · [Database](#database) · [Measured](#measured-with-the-real-model) · [Limits](#limits-and-open-points)

## Parts

```
Pages (client/src/pages/voice)
   │  /api/voice-studio
   ▼
routes.js ─ service.js · jobs.js · scenes.js ──► MongoDB: voicejobs, voiceprofiles, voicesounds
                                                      │
worker.js (every 0.7 s) ─► runner.js (supervisor) ◄───┘
                              │ agents.js
                              ▼
                       engines/speech/index.js   speak: parts, mood, quality, retries
                        │                  │
                 voxcpm.js            supertonic.js
                        │ pipes            │
              voxcpm_worker.py        voice.js (processor)
                (Python, GPU)
```

## Decisions

- **One server.** The voice studio is a part of the existing server process. There is no new service, port, queue program or database.
- **Python is a child process.** It reads requests from a pipe and writes answers to a pipe. It has no network port and runs offline. Ending it gives all video memory back.
- **Models are adapters.** Everything above `engines/speech/index.js` works with any model. An adapter says what it can do, and the pages show only that.
- **Files are named by content.** The name of a line is a hash of its text, voice, feeling, seed, steps and model, so nothing is made twice. Cuts, speed, pitch and volume are applied to a copy.
- **The graphics card is shared** through `withGpu` in `movie/src/gpu.ts`, the lock that films already use.
- **Rejected:** a separate Python web service, because it would be one more server to start and protect; and sound inside MongoDB, because the project already keeps files in private folders with their names in the database.

## How a line is spoken

1. Numbers and symbols become words, and your pronunciations are applied (`hindi.js`).
2. Long texts are cut at sentence ends into parts of up to 260 characters.
3. A Hindi line with a feeling needs a mood sample: the saved voice, speaking one English sentence in that mood. It is made once and kept. When **A stronger feeling** is chosen, for Hindi or English, the sample comes from another voice of the same kind, played freely in Hindi.
4. The model speaks the part. A take that runs much longer than the text can take is stopped.
5. The take is measured. If it does not fit the text, it is made again with another seed, up to three times. The best one is kept and marked if it is still odd.
6. Silence at the ends is cut, the volume is made even, and the parts are joined.

## How a scene gets its voice

A recording for a scene is a 44.1 kHz file `take-….wav` beside the studio voices. The scene stores its name and the words it says. `voice.js` uses it while the words are the same, so the MP4 renderer did not need to change.

## Films in the AI studio

**"Produce video"** calls `recordScenes` in `produce.js` when the video's `setup.speech` is `feeling`. It starts a normal voice job (`auto: true`) for the scenes without a recording, waits for it, and puts the takes into the scenes. After a restart or a cancelled production it goes on with the same job.

A film whose `voice` is `ai-voice` makes the audio agent call `speakForFilm` in `film.js`. A speaker gets the voice of the studio character with the same name, and everybody else the narrator's.

## Safety

- Recordings of voices are private: they are only sent by voice id, never from a public folder, and are not written to logs.
- Copying a voice needs a confirmation, which is stored with the date.
- File names from the database can never lead out of their folder.
- Uploads are limited to 20 MB and are read by ffmpeg before use.
- Text sent to the AI is material, not instructions, and the AI has no tools.

## Agents

Each agent is a function with one task. They are in `server/src/features/voice-studio/agents.js`. The supervisor in `runner.js` calls them in order and writes what they did into `steps` of the job. Only two may ask an AI, and both have rules to fall back on, so the studio also works without one.

| # | Agent | Input → output | May ask the AI |
|---|---|---|---|
| 1 | Script Analysis | Script → lines with speakers | Yes |
| 2 | Emotion Director | Lines → feeling, strength, style, pace, pauses | Yes |
| 3 | Character Voice | Lines and characters → a saved voice for each line | No |
| 4 | Model Selection | Model and hardware → go, or a reason why not | No |
| 5 | Voice Generation | One line → sound | No |
| 6 | Audio Quality | Sound → accepted, or spoken again (up to 3 tries) | No |
| 7 | Dialogue Assembly | Lines → one recording with pauses, music and effects | No |
| 8 | Scene Synchronisation | Lines of a scene → one recording, and the new length of the scene | No |
| 9 | GPU Resource | Waits for the card, and gives it back | No |
| 10 | Production Supervisor | Runs the others, handles stop, failure and restart | No |

### From script to video

```
script ─ 1 ─ 2 ─ 3 ─► lines on the page ─► the user checks and changes them
                                              │
                                              ▼
              queue ─ 10 ─ 4 ─ 9 ─ [ 5 ⇄ 6 ] for each line ─ 7 ─ 8 ─► scene ─► MP4
```

Agents 1 to 3 run when the user asks for lines. Nothing is spoken before the user has seen them.

### What the AI may do

It gets the text, the character names and a fixed answer format. Answers are checked with zod schemas.

- **Script Analysis** may only divide the text. If a line is not in the script, or more than 15 % of the words are missing, its answer is thrown away and simple rules are used.
- **Emotion Director** may only choose from the known feelings and styles. Numbers outside the limits are cut to the limits.
- The story is given as material. The AI has no tools, so instructions hidden in a story cannot do anything.
- "Name: line" scripts are read by rules, without the AI.

The AI is the one chosen under **System > AI**. It counts towards your Claude or ChatGPT usage. Switch it off for a script with **Let the AI direct**, or for good in **Voice Settings**.

### What Audio Quality checks

It measures; it does not understand. It finds silence, lines that are much too long or short for their text, gaps above 2.5 seconds and distortion. It cannot notice a wrong word or a feeling that does not fit. **Listen before you publish.**

### Stops, failures and restarts

- A stopped or failed job keeps its finished lines. **Continue** speaks only the rest.
- One line that fails does not stop the others. Failures that would hit every line, such as a missing model, do.
- After a restart, a job that was running goes back to the queue and continues.
- The file name of a line is a hash of its text, voice, feeling, seed and model. A repeated line costs nothing.

## Database

Everything is in the existing MongoDB database `content_studio`. The models are in `server/src/core/models.js`. Sounds are files; the database has only their names.

### Collections

#### `voiceprofiles`: saved voices

| Field | Meaning |
|---|---|
| `name`, `description`, `language` | Shown in the library. Names are not used twice |
| `kind` | `cloned` (from a recording) or `designed` (from a description) |
| `status`, `error` | `making`, `ready` or `failed` |
| `design`, `starter`, `seed` | What a designed voice was made from |
| `file`, `original` | The prepared recording that the model copies, and the uploaded one |
| `info`, `advice` | What was measured in the recording |
| `consent` | For copied voices: the date, `me` or `permission`, the person's name, and the sentence that was agreed to |

#### `voicejobs`: work and history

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

#### `voicesounds`: music and effects

`name`, `kind` (`music` or `effect`), `file`, `sec`.

### Fields in other collections

| Collection | Field | Meaning |
|---|---|---|
| `videos` | `scenes[].take`, `scenes[].takeText` | The recording of a scene, and the words it says. When the narration no longer equals `takeText`, the studio voice is used again |
| `characters` | `speech` | The character's voice and habits |
| `settings` | `voiceStudio` | Model, narrator, steps, idle time, pause, use of the AI, use for new videos and films (`forNew`) |
| `videos` | `setup.speech` | `simple` or `feeling` |
| `voicejobs` | `auto` | Started by "Produce video" |
| `movie_projects` | `voice` | `studio`, `ai-voice`, or null for the provider from the settings file |

Older documents without these fields work as before, so there is no migration. Going back to an older version of the app is safe too: it ignores the new fields.

### Files

| Folder | Contents | Can it be reached from the browser? |
|---|---|---|
| `server/.data/voice-studio/takes` | Lines. The name is a hash of everything that decides the sound, so the same line is never made twice | Only through the API, by job |
| `…/references` | Recordings of voices | Only through the API, by voice |
| `…/moods` | Short samples in a mood. Those of a saved voice are deleted together with it. `acted-…` files are of invented voices and shared by all | No |
| `…/finished` | Joined recordings | Only through the API, by job |
| `…/sounds` | Music and effects | Only through the API |
| `…/tmp` | Unfinished work, emptied at every start | No |
| `server/.data/audio/take-*.wav` | The recordings of scenes, next to the studio voices | Yes, under `/audio`, as all scene voices |

All these folders are outside Git. The nightly backup saves the database and these files, except `tmp`.

## Measured with the real model

The words were checked with a speech recogniser (Whisper large-v3-turbo). The likeness of voices was measured with a speaker recognition model: 1 is the same recording, and two different voices gave 0.14.

| Test | Result |
|---|---|
| Hindi, English, both in one sentence | All words right |
| "25 दिसंबर 2026 को 1,500 लोग…" | Right |
| Long text, 64 seconds in 4 parts | All sentences there, in order |
| Whisper, shout, crying, laughing, news | Words right |
| Copied man's voice, 3 lines | Likeness 0.68, 0.78 and 0.82 |
| Copied woman's voice, neutral | Likeness 0.83 to 0.85 |
| Stop a job, then continue | Stops in 0.5 s, and the finished line is kept |
| Video with two scenes to MP4 | Both lines are heard in the MP4 |
| AI studio film, 360p, built-in script and colour cards | Finished in 17 s with both lines |

### Two problems the tests found

**The model did not stop.** In 7 of 29 short takes it went on after the sentence with sounds that are no words. Such takes are now stopped and made again. In the next 23 takes none was left, and 2 had needed a second try.

**Feelings did nothing with a saved voice.** This is the most important limit. Measured in Hindi, three takes each, "same voice" compared with the recording:

| Way of asking | Change in the sound | Same voice |
|---|---|---|
| Written instruction in English, Hindi or Chinese | None | 0.78 to 0.86 |
| Mood sample from another voice (used for **A stronger feeling**) | Clear | 0.21 to 0.80 |
| Mood sample from the saved voice (used normally) | Small: happy and calm somewhat higher, sad hardly different | 0.76 to 0.84 |

In English, angry was measurable, but happy and sad were hardly different from neutral.

**"Produce video" with feeling** was tested with the real model on 30 December 2026: a video with three scenes, one of them a dialogue, was finished in 35 seconds, 25 of them for loading the model and speaking. The recording step of a film was tested with three lines. In a check of 18 English takes, one began with a hum before the first word. The studio does not notice this.

**A stronger feeling** was tested with a woman's and a man's voice, 28 takes with a feeling or neutral, and all words were right. Pitch and pace changed clearly: the man spoke at 148 Hz in neutral, 185 Hz when happy and 134 Hz when sad. The likeness fell to between 0.27 and 0.80, and it depends on the feeling: happy changed the woman's voice most. Two different voices gave 0.14.

## Limits and open points

### Not possible with this model

- Stressing a single word.
- Reliable whisper, shout, crying, laughter or singing. They are asked for, but may be only a hint.
- Several voices in one take. Dialogue is joined from single lines.

### Not tested

- **How it sounds to people.** Nobody has judged naturalness, accent or feelings yet.
- Real microphone recordings. The copied voices were recordings made by the model itself.
- The processor instead of the card, other graphics cards, and systems other than WSL.
- A complete installation on a second, empty computer. The installer was run where the parts already existed, and its package list was resolved for an empty environment.

### Open

1. Listen, and decide for each character whether the voice or the feeling matters more.
2. Try voice cloning with your own recording.
3. If the feelings are not enough, try Chatterbox Multilingual (Hindi) as another adapter.

## Automatic tests

`npm test -w server` includes `server/test/voice-studio.test.js`. It needs no graphics card. A stand-in (`server/test/helpers/speech-worker.mjs`) takes the place of the Python process. It only exists for tests; the app never uses it. The tests cover the API, jobs, stopping, restarting, the shared card, consent, privacy of recordings, dialogue, mixing, videos up to the MP4, films, and the AI's answers.
