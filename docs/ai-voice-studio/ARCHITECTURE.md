# Architecture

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
