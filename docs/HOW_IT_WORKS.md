# Content Studio: what is built and how it works

This is the technical reference for the whole repository, as the code was on 30 December 2026.
To learn how to *use* the app, read [GUIDE.md](GUIDE.md). To install it, read the [README](../README.md).

**Contents**

1. [What it is](#1-what-it-is)
2. [What is built, and what is not](#2-what-is-built-and-what-is-not)
3. [The system at a glance](#3-the-system-at-a-glance)
4. [How a video is made](#4-how-a-video-is-made)
5. [The engines](#5-the-engines)
6. [Planning and growing](#6-planning-and-growing)
7. [AI Voice Studio](#7-ai-voice-studio)
8. [AI studio (films)](#8-ai-studio-films)
9. [The web pages](#9-the-web-pages)
10. [Data and files](#10-data-and-files)
11. [HTTP API](#11-http-api)
12. [Safety and recovery](#12-safety-and-recovery)
13. [Settings](#13-settings)
14. [Commands and tests](#14-commands-and-tests)
15. [Where to change what](#15-where-to-change-what)

---

## 1. What it is

Content Studio runs on your own computer and turns ideas into finished videos for YouTube channels, mainly in Hindi and English. It has three ways to make something:

| Part | What goes in | What comes out |
|---|---|---|
| **Videos** | A topic, or your own script | A narrated picture video (MP4) with captions |
| **AI studio** | One sentence | A film (MP4): 3D animation, explainer, advert, 2D story or AI video clips |
| **AI Voice Studio** | Text, a dialogue or a script | Voices with feelings (WAV or MP3), also for the other two parts |

Around these are tools for planning (ideas, series, launch plan, night production) and for following the channels (public YouTube numbers).

Writing and drawing use Claude Code or Codex with your own sign-in. The built-in voices, the rendering and the database run locally.

## 2. What is built, and what is not

### Built

| Area | What it does |
|---|---|
| Scripts | AI writes the script from a topic, the channel brief and the characters. You can also paste your own |
| Pictures | AI draws every scene as a vector picture, or you upload your own |
| Voices | Three simple voices on the processor, or voices with 20 feelings on the graphics card |
| Rendering | 1080p MP4 with slow camera moves, burned-in captions and even loudness |
| Copies | A Short, another format, another language label, joined Shorts, and new versions with **Regenerate** |
| Characters and series | Regular characters keep their look, manner and voice, in videos and in films. Episodes know the earlier ones |
| Ideas | AI ideas for each channel, festival dates, YouTube search suggestions, your own questions |
| Launch plan and Overnight | Four weeks of slots, and production at night inside a time window |
| Channels and analytics | Public YouTube data without an API key or sign-in |
| AI studio | 21 agents that plan, make, check and repair a film, with approvals and spending limits |
| Editor | Reorder, trim and fade a finished film, change its sound, subtitles and shape, and export again |
| Asset library | Keep a 3D character or place and use it in other films |
| Protection | Work waits when the card is hot, the disk is nearly full or the battery is in use. Daily backups |
| Setup | `setup.sh` installs everything on another computer and moves your data |

### Not built

- **Uploading to YouTube.** You download the MP4, upload it yourself and paste the link.
- **Google sign-in.** Watch time, retention, subscribers and comments are not available.
- **A login.** Keep the server on `127.0.0.1`.
- **A restore button.** Backups are made and checked by the app, but restored with commands or with `setup.sh`.
- **Translation.** A copy in another language keeps the original text until you change it.
- **Lip-sync for 3D models made from a picture**, and facial expressions such as sad or angry. Characters from the built-in kit do move their mouths and blink.
- **Music in Videos**. Films and the Audio Editor do have music.

### Built, but not proven with the real service

The connections to ComfyUI (pictures and video), Hunyuan3D, TRELLIS, Runway and Gemini were tested only against stand-in servers. Copying a voice was tested with recordings made by the model itself, not with a microphone. A film with AI Voice Studio voices was tested in its recording step, not from start to end.

## 3. The system at a glance

```mermaid
flowchart TD
  B[Browser: React pages] -->|HTTP, pages ask again every few seconds| A[API: Express, port 4000]
  A <--> D[(MongoDB)]
  subgraph One Node.js process
    A
    W[Worker: scripts, videos, voices, chores]
    O[Orchestrator: AI studio films]
  end
  W <--> D
  O <--> D
  W --> AI[Claude Code or Codex]
  O --> AI
  W --> S[Supertonic voices, processor]
  W --> V[VoxCPM2 voices, Python, graphics card]
  O --> V
  O --> BL[Blender]
  O --> C[Headless Chromium]
  W --> F[ffmpeg]
  O --> F
```

It is one repository with three npm workspaces:

| Folder | Contents |
|---|---|
| `client/` | The web pages: React, React Router, TanStack Query, Vite |
| `server/` | The API, the database models, the worker and the engines: Express and Mongoose |
| `movie/` | The AI studio: orchestrator, agents, Blender scripts, 3D and motion engines, in TypeScript that Node runs directly |

The main ideas behind the design:

- **One process.** [server/src/index.js](../server/src/index.js) connects to MongoDB, then starts the worker, the orchestrator and the API. If the AI studio cannot start, the rest still works.
- **The database is the queue.** Jobs are documents. After a restart, the worker finds them and continues.
- **Heavy tools are child processes.** AI, voices, Blender, Chromium, ffmpeg and picture conversion run outside the server, so a crash there does not stop it.
- **Finished pieces are kept.** Voice lines, pictures and film frames are reused, so continuing or repeating a job only does what is missing.
- **No WebSockets.** Pages ask the API again at short intervals.

### Structure of the server

```
server/src/
  index.js      start and shutdown
  app.js        HTTP rules, routes and errors
  worker.js     everything that runs in the background
  core/         database models, system measurements, festivals, names, web helpers
  engines/      AI, writer, pictures, voices, renderer, YouTube
  features/     one folder for each area
```

Each feature has `routes.js` (HTTP only) and `service.js` (data and rules). [structure.test.js](../server/test/structure.test.js) fails if a route file touches the database.

## 4. How a video is made

### Status and stages

```mermaid
stateDiagram-v2
  [*] --> writing: New topic
  [*] --> draft: Own script or a copy
  writing --> draft: Script ready, please read it
  draft --> working: Produce video
  working --> review: MP4 finished, please watch it
  review --> ready: Night video approved
  ready --> review: Edited afterwards
  review --> published: YouTube link pasted
  ready --> published: YouTube link pasted
  writing --> failed
  working --> failed
  failed --> writing: Try again without a script
  failed --> working: Try again with a script
```

A finished video can also be produced again at any time. Stopping a job returns the video to `draft`.

A video also stores `stage`, how many of seven steps are done: 2 when the script is ready, 6 when the MP4 is made, 7 when it is published. An edit that affects a finished file moves it back to 3 and marks the video as changed, so that you know to produce it again.

### Step by step

1. **Create.** You choose the channel, topic, format, length, style, voice and characters. The channel's defaults are filled in. You can also paste a finished script, which is split into scenes.
2. **Write.** The worker asks the AI for a script in a fixed JSON format: scenes with narration, speaker and a description of the picture, plus the look of the video, a description, tags and other titles. Up to two scripts are written at once.
3. **Read.** You read and change the script. A single line can be rewritten by the AI.
4. **Produce.** One video is made at a time, in three phases:

   | Phase | Progress | What happens |
   |---|---|---|
   | Voice | 0 to 8% | Each scene is recorded. A scene becomes longer when its voice needs it (voice + 0.3 seconds, rounded up). At the first production, scenes also become shorter to remove silence |
   | Visuals | 8 to 80% | Missing pictures are drawn, two at a time |
   | Render | 80 to 100% | ffmpeg makes the MP4 |

5. **Watch and publish.** Check the video, download the MP4, upload it to YouTube and paste the link. The studio confirms the link with YouTube.

Stopping keeps every finished line and picture. When something is missing or not allowed, the job waits and shows why.

### Scene lengths

The writer plans with 2.1 spoken words a second. The usual length is 45 seconds for a Short and 450 seconds for a long video. A Short gets 3 to 8 scenes, a long video 4 to 40. A video can hold up to 60 scenes.

### Copies and versions

- **Make copies** creates a new video from this one: a Short (at most 180 seconds), the other format, or another language. The copy is separate.
- **Regenerate** makes a new version and leaves the old one alone. You say what should be different. A new script waits for you to read it. When only pictures or voices are new, production starts at once. The versions are linked by `versionOf`, `previous` and `version`.
- **Join** puts two or more Shorts together into one long video, with at most 60 scenes.

## 5. The engines

All are in [server/src/engines](../server/src/engines).

### AI: `ai.js`

One function, `ask()`, sends a question to Claude Code or Codex and returns an answer in a required JSON format.

- **Claude** runs as `claude -p` without tools, without other settings or servers, and without saving the session. The default model is `claude-opus-5-6`.
- **Codex** runs as `codex exec` in an empty temporary folder with a read-only sandbox and its tools switched off.
- Under **System > AI** you choose the AI and model for writing and for pictures separately, how hard it thinks, and whether the other AI takes over. It takes over only when the first cannot be used, not when an answer is bad.
- Each result remembers which AI made it.

### Pictures: `pictures.js`

The AI does not make photos. It writes an **SVG drawing**. The studio then:

1. Refuses drawings with scripts, outside links or embedded images, or larger than 400 kB. It asks once more and says what was wrong.
2. Turns the drawing into a PNG of 1920×1080, or 1080×1920 for Shorts.

The second step runs in a process of its own ([movie/src/raster.ts](../movie/src/raster.ts)), because some drawings crash the drawing library. A known kind of crash is avoided by drawing with a wide border and cutting it off. A drawing that still fails is kept in the system's temporary folder for inspection.

### Simple voices: `voice.js`, `voice-engine.js`, `hindi.js`

- The model is Supertonic 3. It runs on the processor and speaks Hindi and English with three voices: Asha, Mohan and Neel.
- Its 145 MB are downloaded at the first use and checked with a checksum.
- Before speaking, numbers, times and your own pronunciations are turned into words.
- A recording's file name is a hash of its text and voice, so the same line is never recorded twice.
- The voice process ends after 3 minutes without work.

A scene can also use a recording from the AI Voice Studio. It is used only while the narration is exactly the text that was recorded.

### Renderer: `render.js`

1. Each scene becomes a clip: the picture with one of four slow moves.
2. Captions are drawn in Noto Sans Devanagari. Their times come from `speech/timing.js`.
3. The clips are joined, and the voice track is brought to −15 LUFS.
4. The result is H.264 at 30 frames a second with AAC sound. The short side is 1080 pixels, or 720 with `RENDER_SIZE`.

### Word timing: `speech/timing.js`

It finds when each word of a recording is spoken, with its sounds and the shape of the mouth. The words are known, so nothing is guessed from the sound alone.

1. The text becomes spoken words, as for the voices: "20" is "बीस". `speech/sounds.js` turns Hindi letters into sounds; English comes from the model's dictionary.
2. A small model (`english_mfa` 3.1.0 of the Montreal Forced Aligner, through sherpa-onnx) finds these sounds in the recording. It runs on the processor in a process of its own, `speech/timing-engine.js`. Nothing leaves the computer.
3. The answer is checked. When too many sounds are squeezed, or speech is left without words, it is thrown away.
4. Times go back to the words as they are written, and are kept in `server/.data/timing`. That folder can be deleted.

The model is optional (48 MB, **System > Engines > Word timing**) and is never downloaded without a click. Without it, or when the check fails, captions share the time by their length, as before. Videos use the times for captions, films for subtitles, and the AI Voice Studio for its subtitle file. Videos and films that are already finished do not change.

Measured on 69 words in eight Hindi and English sentences, joined from single words so that the right times were known: a word start was wrong by 20 ms in the middle case and 350 ms at worst. By length it was 89 ms and 331 ms. On real recordings only the plausibility was checked. The check accepted the right text for all 39 film recordings and the wrong text for 6 of 39, so it is a safety net and no proof.

The model is by the Montreal Forced Aligner project, under the [CC BY 4.0 licence](https://creativecommons.org/licenses/by/4.0/). It was trained on English; Hindi sounds use the nearest ones it knows.

### Mouths and eyes in 3D films

1. The character maker in Blender writes down where the mouth and the eyes are. A bird gets a jaw bone for the lower half of its beak.
2. When a character's line is recorded, its mouth shapes are kept with it: ten shapes, from the sounds of the recording. Without the Word timing model the mouth follows the loudness, which still looks like speech but does not show an "m" or an "o".
3. The timeline gives every scene the lines that its characters speak (`speech` in the scene file). The narrator moves nobody's mouth.
4. The engine ([Face.ts](../movie/engine/Face.ts)) draws the open mouth over the painted one, on the surface of the finished model, and lets everybody blink about every four seconds. Any frame can be drawn alone and looks the same.

Films and characters made before this, also those in the library, keep their faces as they were. Make the character again to give it a moving mouth.

### YouTube: `youtube.js`

It uses only public pages, without a key: the channel page to find the channel, the RSS feed for the latest 15 videos and their views, and oEmbed to confirm a link. Channels are read every six hours. Each reading is stored, so gains compare only what was really counted.

## 6. Planning and growing

| Feature | How it works |
|---|---|
| **Channels** | Name, brief, look, and defaults for new videos. The AI can draft the brief. Only a channel without videos can be deleted |
| **Characters** | Name, other spellings, look, portrait and voice. Optional: figure, height, body, face, clothes, colours, manner and up to 8 reference pictures. Videos and films read the same record. A name in the script is recognised in either spelling, and that character then has its own voice |
| **Series** | Ordered episodes and a regular cast. The writer gets all earlier titles, the text of the last three episodes and the last look. The AI can suggest the next episode |
| **Ideas** | 1 to 6 ideas per channel, never repeated. You can also add your own. A daily run is off until you turn it on (07:30). The tab **Other channels** (`features/rivals`) follows up to eight public channels per channel, read with your own every six hours. Each video is measured against its own channel with the rules of `works.js`; topics must be shared by two channels |
| **Festivals** | 15 festivals. Those that follow the moon have dates for 2027 only |
| **Searches** | YouTube's own search suggestions, without numbers, kept for an hour |
| **Launch plan** | Four weeks of upload slots per channel that can be filled, moved and emptied. A change made in an old tab is refused |
| **Overnight** | A queue that runs only in a time window (22:30 to 06:00 at first). Results wait for your decision in the morning |
| **Analytics** | Views and gains from the public numbers. "What works" compares the videos of your linked channels and needs at least five. The tab **What works** (`features/analytics/works.js`) compares topics, titles, thumbnails and lengths from eight videos on: each video is measured against the usual views for its age, and an exact rank test decides between clear, only a hint and no real difference. Lengths and thumbnails are read once from the public pages |

## 7. AI Voice Studio

Code: [features/voice-studio](../server/src/features/voice-studio) and [engines/speech](../server/src/engines/speech). Full documents: [ai-voice-studio](ai-voice-studio/ARCHITECTURE.md).

### What it can do

Text to speech, dialogues with several speakers, 20 feelings and 14 styles, voices designed from a description, copied voices, one fixed voice for each character, voices for all scenes of a video, an audio editor with music and effects, and export as WAV or MP3.

### The two models

| | VoxCPM2 | Supertonic 3 |
|---|---|---|
| Runs on | NVIDIA card, about 6 GB of video memory | Processor |
| Feelings, copied and designed voices | Yes | No |
| Installation | `npm run voice:install`, about 15 GB on the disk | Downloads itself |

VoxCPM2 runs in a Python process that talks to the server through pipes. It opens no network port and leaves the card after 3 minutes without work.

### From text to voice

`queued → preparing → loading model → generating → processing audio → completed` (or `failed`, `cancelled`)

1. The text is divided into lines, and each line gets a speaker, a feeling and a style. The AI may help here, but it cannot change the words. Without AI, fixed rules do it.
2. Long texts are cut at sentence ends.
3. The model speaks. For a feeling in Hindi it first hears a **mood sample**, a short recording in that mood.
4. Each take is measured for silence, length, gaps and distortion. A bad take is made again, up to three tries. The best is kept, and marked if it is still odd.
5. Loudness is made even, and the parts are joined.

One job runs at a time. Changing one line of a dialogue makes only that line again.

Ten roles share this work: script, emotion, character, model, voice, quality, dialogue, scene, GPU and supervisor. They are steps in the code, and only the first two may ask the AI.

### Copied voices

You must confirm that you have permission, and the date is stored. At least 3 seconds of clean speech are needed. Recordings are private and never in a public folder.

### Its known limit

With a saved voice, feelings are weak: written instructions change almost nothing, and mood samples change the sound only a little. **A stronger feeling** is clearer, but the voice sounds less like itself. The measurements are in [TESTING.md](ai-voice-studio/TESTING.md).

### Use in the other parts

- **Videos:** with `setup.speech` set to `feeling`, **Produce video** records its scenes here ([produce.js](../server/src/features/voice-studio/produce.js)).
- **Films:** with the voice `ai-voice`, each speaker gets the voice of its record under Characters, or else of the character with the same name. All others get the narrator's voice ([film.js](../server/src/features/voice-studio/film.js)).

## 8. AI studio (films)

Code: [movie/](../movie). More detail: [ARCHITECTURE.md](../movie/ARCHITECTURE.md) and [AGENT_ARCHITECTURE.md](../movie/AGENT_ARCHITECTURE.md).

### Five kinds of film

| Mode | Result | Drawn by |
|---|---|---|
| `animation-3d` | Story with 3D characters and places | Three.js engine |
| `explainer` | Lesson with diagrams, charts and pictures | Motion engine |
| `advert` | Product film with clips and text | Motion engine |
| `animation-2d` | Story in illustrated pictures | Motion engine |
| `realistic` | AI video clips | Motion engine |

### Your characters in a film

A record under **Characters** is the one truth about a character ([dna.js](../server/src/core/dna.js), [cast.ts](../movie/src/cast.ts)).

- Choose up to six for a film. All of them get a part. Without a choice, a character is used only when your text means it; the keyword rules look for its name.
- The brief, script, designs, pictures and voices take name, look, figure, manner and voice from the record. A change of the record counts for every step that runs after it.
- What the record leaves open is designed for that film.
- **Reference pictures** go to an image model that can look at pictures. Today that is only ComfyUI. With the others the log says that the pictures are not used.
- **3D models.** A model kept in the library knows whose it is. The next 3D film with that character uses it, as long as the looks in the record are the same. If they changed, a new model is made. You can link a model yourself, or make a new character from it, in the library.
- A note that you send back with a design comes before the record, for that film only.
- When a record is deleted, films keep what their brief says.

### Production steps have versions

The list of steps, with their order and approvals, has a version number ([steps.ts](../movie/src/steps.ts)). A film keeps the version it began with, so redoing a step in an old film plans the same steps as before. **Regenerate** makes a new film with the newest version. The film's overview shows the number, under **Kind and limits**. Only the steps are kept: the tools and prompts are always those of the installed studio.

### The creative brief

Every film begins with a brief ([brief.ts](../movie/src/brief.ts)). The Media Router turns your request into the kind of film, audience, look, scenes, characters, voices, music, things to reuse from the library, and what must be right. It uses one AI call, or keyword rules when no AI is ready. What you chose in the form stays.

- In `manual` and `supervised` the film waits. You approve the brief, send it back with a note, or change it yourself. Your change is saved as a new version and approved in the same step.
- In `autonomous` the brief is only recorded.
- The plan, script, designs, pictures, voices and music follow the newest approved brief. A script must have the same scenes and characters, unless you sent the script or the film back with a note.
- The points under "Must be right" go to the writer and come back in the quality report. Nothing measures them.
- A butterfly that only flies by belongs in the scenes: no character can look like one, but the studio has it as a thing. The AI is told once when it makes it a character, and may keep it if it must speak.
- The quality report of a 3D film has the check **Facing**: whoever looks at someone must be turned to them, and two friends in one shot must not stand back to back, and a sleeper must not have their back to the camera. **In sight** says who does something, such as pointing, while another hides them. **Paths** says who walks through whom, and **Actions of the script** says which movement the script names, such as a cheer, that no shot has. **Things of the script** says which single thing the script names, such as the tree somebody sleeps under, that was not built.
- The voices in the brief are the simple ones. With the AI Voice Studio, characters keep their saved voice.
- For one of your own characters, name, looks and voice cannot be typed over in the brief. Choose "Change only for this film" to remove the link first.
- `lessons` are chosen in the form from [works.js](../server/src/features/analytics/works.js) and saved with the film as text (`POST /api/movies`, at most 12, each `{ key, text, sure }`). The AI reads them as data and cannot add or change one; the request always wins. Only topics and thumbnails are offered, because no agent writes titles or chooses the length. The keyword rules cannot use them, and the log says so; the script writer still gets them.
- A lesson can be removed in the brief, not written there. The next run of the brief and new versions of the film start from what is left. Normal videos do not use lessons.
- Redo the task "Write the creative brief" to begin again. Films from before the brief work as they did.

### How much it asks you

| Setting | Stops for your approval |
|---|---|
| `autonomous` | Never |
| `supervised` | The brief, the script and the finished film |
| `manual` | Every checkpoint: brief, script, character design, place design, 3D character, animation, finished film |

Rejecting with a note repeats the step that caused the problem and passes your note on. Approved work is not replaced unless you allow it.

### Limits

The defaults are 0 USD, 0 credits, 60 AI calls, 240 minutes and 2 repairs. At a limit the film pauses, and goes on when you raise it. Paid services are never chosen automatically: you must name one in the settings **and** set a limit above 0.

### How a 3D film is made

```mermaid
flowchart LR
  P[Plan] --> S[Script] --> AS[Assign]
  AS --> D[Design characters] --> I[Reference pictures] --> M[3D model] --> T[Clean] --> R[Rig] --> AN[Animate]
  AS --> E[Design and build places and props] --> CH[Check]
  D --> SB[Storyboard] --> CA[Cameras]
  AS --> VO[Voices]
  AN --> SC[Build scenes]
  CH --> SC
  CA --> SC
  SC --> TL[Timeline]
  VO --> TL
  TL --> SO[Sound]
  TL --> RE[Render scenes]
  SO --> AM[Assemble]
  RE --> AM
  AM --> QA[Quality check] --> DE[Deliver]
```

The other four modes are shorter: plan → script → voices and pictures or clips → lay out the slides → timeline → sound and rendering → assemble → check → deliver.

The Director creates these tasks after the script is ready ([story.ts](../movie/src/agents/story.ts) for 3D, [universal.ts](../movie/src/agents/universal.ts) for the others). Whatever does not wait for something else runs side by side.

### The 21 agents

An agent is a named part of the program with fixed actions, checked inputs and outputs, a time limit and a number of tries. It is not a chat bot. Many never use AI.

| Group | Agents |
|---|---|
| Lead | Director, Media Router |
| Story | Script Writer, Storyboard Artist, Cinematographer |
| Design | Character Designer, Environment Designer, Image Generation |
| 3D | Image to 3D, 3D Technical Artist, Rigging, Animation, Scene Builder, Animation Director |
| Motion | Motion Designer, Video Generation |
| Finish | Audio, Rendering, Quality Assurance, Film Editor |
| Reuse | Asset Library |

The **Team** page shows 52 specialist roles that are mapped to these agents. It says honestly which are only partly there or planned.

### The orchestrator

[orchestrator.ts](../movie/src/orchestrator.ts) runs the tasks:

- Tasks are stored in MongoDB with what they wait for. A task starts when all of these are finished.
- Tasks run in five **lanes** with their own limits: `llm` 3, `cpu` 3, `gpu` 1, `blender` 1, `render` 1.
- A worker claims a task in one database step, so two workers never run the same one. It reports every 4 seconds. After 45 seconds of silence the task is given out again.
- A failed task is tried again after a growing pause. Errors that cannot heal are not repeated.
- When the quality check finds a problem, the task that caused it is repaired, at most as often as the limit allows. Work that a person approved is never replaced this way.
- The queue is inside the process. With `RABBITMQ_URL`, more workers can help, also on other computers that share the database and the projects folder.
- One lock in the database gives the graphics card to one heavy job at a time. The Voice Studio uses the same lock. A job that lost the lock is stopped and done again, and a voice job that waits gives its model's memory back. After a stopped job or a crash, the next job first waits until ComfyUI, Hunyuan3D or TRELLIS is really idle.

### When a tool is missing

`auto` takes the best one that is ready:

| Step | Order | Last resort |
|---|---|---|
| Pictures | ComfyUI → AI vector drawing | Coloured placeholder card |
| 3D models | Hunyuan3D → TRELLIS | Figure built from code in Blender |
| Video clips | Wan 2.2 in ComfyUI | A still picture with a slow camera move |
| Text | Claude or Codex | Built-in rules |

Measurements can change this order. A tool that failed twice in a row, or needs more memory than the card has, is passed over. Hunyuan3D and TRELLIS count as equal, so heat, free memory and past speed decide between them. A film keeps the tool it began with. A tool you named is never replaced, and the last resort is only used when nothing better is ready. The rules are in [PROVIDER_CONFIGURATION.md](../movie/PROVIDER_CONFIGURATION.md).

Every file stores who made it, and results from code are labelled as such. They are never presented as AI work. The **Providers** page shows what is ready and what a film would use now.

### Rendering

[render.ts](../movie/src/render.ts) opens each scene in a headless browser and saves every frame as a PNG.

- Each picture depends only on the film's data and the time, not on the speed of the computer.
- Frames have a fingerprint of the scene, its files and the engine. If nothing changed, they are reused. This also makes an interrupted render continue where it stopped.
- A frame that fails is tried again in a new browser. The MP4 is refused if a single frame is missing.
- 3D films are drawn through the graphics driver when it works, and otherwise in software. Motion films always use the processor.
- Films have 24 or 30 frames a second, and a height of up to 2160 pixels.

Music, effects and ambience are made by code ([sound.ts](../movie/src/sound.ts)). The music gets quieter while someone speaks.

### Checks

Quality Assurance measures things: the length, codec and size, black or frozen pictures, sound level, voice timing, subtitles, models, whether characters stay in the picture, and where each part came from. Claims in the film's script are listed for you to check.

**Story check** ([continuity.js](../server/src/engines/continuity.js)), before any picture is made. After a script is written, the AI reads it once more and lists contradictions: changed clothes, somebody in two places, a thing that is used before it is found, or words that do not fit the picture. The writer corrects them once, and the result is checked again.

- It is the same for AI studio films and for **Videos**. An episode of a series is also compared with the earlier episodes.
- What is left is shown with the script, and in the quality report of a film. It does not stop anything.
- It adds one AI call to a script, or three with a correction. If it does not work, the script is kept and marked as not checked.
- Scripts from the built-in rules and pasted scripts are not checked by themselves. For a video, choose **Script > Story > Check the story**.

**Same looks** ([likeness.js](../server/src/engines/likeness.js)), after the pictures are made. The AI that draws gets small copies of the pictures, in groups of 8 scenes and at most 40 scenes, with the look and up to two pictures of each character. For every character and scene it grades the figure, face, clothes and colours as same, slightly different, different or hidden. Code makes the score: the figure counts 4, the others 2 each, and hidden parts do not count. A picture stands out when a part is "different". In Videos the user starts it, and the result is marked as old when a picture, a name or a look changes. In films it is the check "Character consistency" of the existing last step, off until `ai.compare` is turned on, and what stands out goes to the normal repair.

**Fact check** ([facts.ts](../movie/src/facts.ts)), off until you turn it on under **System > AI**. It is part of writing the script of every kind of film except 3D, so the script you approve already shows the result.

- Claude gets one tool, the web search. It also adds claims that the writer did not list.
- A source counts only if its address is in the results that the search tool returned. Otherwise the claim is unproven, whatever the AI says.
- If a source contradicts a claim, the script is corrected once and checked again. What is still wrong becomes a warning in the quality report.
- If the search does not work, the claims are marked as unproven and the film goes on.
- It adds one AI call, or three with a correction.

### After the film

- **Editor:** reorder, trim and fade scenes, change volumes, music, subtitles and the colour mood, or export upright or square. The moods are in [grade.ts](../movie/src/grade.ts): the export turns them into a colour table for ffmpeg, and the browser shows them with the same numbers. Videos use the same file (`setup.grade`). It uses the finished frames, and the original film stays. If something cannot be done exactly, it says so.
- **Library:** keep a finished character or place and use it in other films.
- **Regenerate:** a new version. The writer gets the old script and your change.
- **Memory:** decisions and lessons stay with their own film. Only the times that tools needed are shared.

## 9. The web pages

The routes are in [main.jsx](../client/src/main.jsx), and the frame around the pages in [Shell.jsx](../client/src/Shell.jsx).

| Menu | Pages |
|---|---|
| **Home** | What needs your attention, and what is running |
| **Make** | Videos, AI studio, AI Voice Studio, Series, Characters |
| **Plan** | Ideas, Launch plan, Overnight |
| **Grow** | Channels, Network, Analytics |
| **Studio** | System, Guide, Theme |

- **A video** has the tabs Script, Setup, Timeline, Video & YouTube, Make copies and Activity.
- **A film** has the tabs Overview, Video, Editor, Assets, Scene preview, Tasks and Log.
- **System** has the tabs Overview, Engines, AI, Protection, and Storage & backups.
- [api.js](../client/src/api.js) has the helpers for all pages: `useGet` reads, and `useAct` changes something, refreshes the page and shows errors.
- The theme is light, dark or like the device, with five main colours. Each browser keeps its own choice.

## 10. Data and files

### Database

MongoDB, database `content_studio` on this computer unless `MONGODB_URI` says otherwise.

| Models | Contents |
|---|---|
| `Channel`, `Series`, `Character` | Who and what the videos are for |
| `Video` | The video with its scenes, setup, status, result and YouTube link |
| `Job` | Scripts and productions that wait, run or ended |
| `Idea`, `Plan` | Ideas and launch plans |
| `YtVideo`, `ViewCount` | Public YouTube videos and their counted views |
| `Rival`, `RivalVideo` | Followed channels of others and their public videos, kept apart from your own numbers |
| `VoiceSample`, `VoiceProfile`, `VoiceJob`, `VoiceSound` | Voices, voice jobs, music and effects |
| `Settings` | One document with all studio settings |

The AI studio has its own collections, which begin with `movie_`: projects, tasks, agents, render jobs, approvals, logs, repairs, memory, library, locks, and one for each group of results, such as scripts, scenes and videos. The models are in [server/src/core/models.js](../server/src/core/models.js) and [movie/src/db.ts](../movie/src/db.ts).

### Folders

None of these are in git.

| Folder | Contents |
|---|---|
| `server/uploads/` | Uploaded and drawn pictures |
| `server/.data/audio/` | Recorded lines |
| `server/.data/renders/` | Finished videos, newest version only |
| `server/.data/voice-studio/`, `voice-samples/` | Private recordings and results of the Voice Studio |
| `server/.data/voices/`, `voice-models/` | Speech models |
| `server/backups/` | Backups of the database and the files |
| `projects/<film>/` | All files of a film. A new result gets a new version number and never overwrites an old one |
| `library/` | Characters and places kept for other films |
| `.tools/` | Blender, the Python for voices, and system libraries |

## 11. HTTP API

Everything is JSON under `http://127.0.0.1:4000/api`. An error is `{ "error": "message" }` with a fitting status.

### Videos: `/api/videos`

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

### Studio: `/api`

| Area | Paths |
|---|---|
| Channels | `GET, POST /channels` · `GET, PATCH, DELETE /channels/:id` · `POST …/brief`, `…/youtube`, `…/sync` · `DELETE …/youtube` |
| Characters | `GET, POST /characters` · `POST /characters/draw` · `GET, PATCH, DELETE /characters/:id` |
| Series | `GET, POST /series` · `PATCH, DELETE /series/:id` · `GET /series/:id/suggest` |
| Ideas | `GET, POST /ideas` · `POST /ideas/run` · `PATCH, DELETE /ideas/:id` · `GET /searches` |
| Launch plan | `GET, PUT /plans/:channel` · `POST …/fill`, `…/slots` · `PATCH, DELETE …/slots/:slot` |
| Overnight | `GET, PUT /overnight` · `PUT /overnight/queue` · `DELETE /overnight/queue/:id` |
| Analytics | `GET /analytics`, `/patterns`, `/what-works` |
| Simple voices | `GET, POST /voices` · `DELETE /voices/:id` · `POST /speech` |
| Files | `GET /assets?q=&kind=&tag=&only=unused\|copies\|tagged&page=` · `PUT /assets/tags`. The list is worked out from the records each time; only tags are stored (`AssetTag`) |
| Settings and AI | `GET, PATCH /settings` · `GET /ai` · `POST /ai/test` |
| System | `GET /summary`, `/system`, `/system/storage`, `/system/backups/:file` · `POST /system/voices`, `/system/backup`, `/system/backups/:file/check`, `/system/cleanup` |
| Uploads | `POST /uploads` |

### Films: `/api/movies`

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
| `GET, POST /library` · `GET /library/:item/:name` · `DELETE /library/:item` | Library |
| `GET /memory` · `DELETE /memory/times`, `/memory/:item` | Memory |

### Voice Studio: `/api/voice-studio`

See [API_REFERENCE.md](ai-voice-studio/API_REFERENCE.md).

## 12. Safety and recovery

**Privacy and access**

- The server listens only on `127.0.0.1`. Changes sent from another website are refused, by comparing `Origin` with `Host`.
- The AI gets no tools, except web search in the fact check, and text from you or from the web is treated as material, not as instructions. AI answers are checked against a schema.
- The topic, note, channel brief, script and characters are sent to the AI you chose. Pictures are sent only for the comparison of characters, which the user starts or turns on. Cloud video services are used only when you name one and allow the cost.
- Uploads are limited to 20 MB and checked by type. File paths cannot leave their folder.

**Protection of the computer**

- Production waits when the graphics card reaches 83 °C, when less than 20 GB are free, or when the computer runs on battery. You can change this under **System > Protection**. In films this holds back new tasks for the graphics card, Blender and rendering; writing goes on, and tasks that already run may finish.
- On Windows with WSL, the free space of drive C: counts as well.

**After a stop or crash**

| What | What happens |
|---|---|
| Server | Crashes are written to `server/.data/crash.log`. Jobs continue at the next start |
| Video without a job | Returned to draft after 30 seconds |
| Film task | Given out again after 45 seconds without a sign of life. What it had saved is used again when the content is the same, and tasks it had added keep their work |
| Clip at Runway or Gemini | A job that was accepted is followed after the restart and not paid for again. If the stop came while the clip was being sent, its price is counted and the task stops: press Retry to send it again |
| Speech process | Started again, and the line is tried once more |

**Backups**

- `mongodump` saves the database daily at 03:00. A missed backup is made later. The newest 14 are kept.
- The files are saved too (`features/system/files.js`): each content once in `server/backups/files/`, under its SHA-256, and a list for each backup. `projects/*/renders/` is left out.
- When the files do not fit above the disk limit, the database is still saved, and System says that the files are missing.
- **Check** restores the database under a temporary name, removes it again, and compares every saved file with its SHA-256.
- `npm run restore-files -w server` puts lost files back and never changes one that exists. `server/.env` is never in a backup. `./setup.sh --pack` puts all your data into one file.
- **Clean-up** removes only files that nothing uses and that are older than 24 hours.

## 13. Settings

Most settings are in the app, under **System**, **Overnight**, **Ideas** and the Voice Studio. The file `server/.env` is only needed for special cases. Copy it from [.env.example](../server/.env.example), which explains every line.

| Variable | Default | Purpose |
|---|---|---|
| `MONGODB_URI` | This computer | Another database |
| `PORT`, `HOST` | `4000`, `127.0.0.1` | Address. Add a login before changing `HOST` |
| `CLAUDE_MODEL` | `claude-opus-5-6` | Default model of Claude |
| `CLAUDE_BIN`, `CODEX_BIN` | Found automatically | Paths to the AI commands |
| `RENDER_SIZE` | `1080` | Short side of videos, or `720` |
| `MOVIE_LLM` | `claude` | `off` makes films with built-in rules. `claude` means the AI chosen in the app |
| `MOVIE_IMAGE_PROVIDER`, `MOVIE_MODEL3D_PROVIDER`, `MOVIE_VIDEO_PROVIDER` | `auto` | Fixed choice of a tool |
| `MOVIE_VOICE_PROVIDER` | Each film chooses | One voice engine for all films |
| `MOVIE_LANE_*`, `MOVIE_RENDER_WORKERS` | See above | How much runs at once |
| `RABBITMQ_URL` | Empty | Extra workers |
| `COMFYUI_*`, `HUNYUAN3D_*`, `TRELLIS_*` | Local addresses | Local AI servers |
| `RUNWAYML_API_SECRET`, `GEMINI_API_KEY` | Empty | Paid video services |

More: [PROVIDER_CONFIGURATION.md](../movie/PROVIDER_CONFIGURATION.md) for films and [CONFIGURATION.md](ai-voice-studio/CONFIGURATION.md) for voices.

## 14. Commands and tests

| Command | Purpose |
|---|---|
| `./setup.sh` | Install everything. `--check` only looks, `--basic` installs only what Videos need |
| `./setup.sh --pack`, `--data <file>` | Move your data to another computer |
| `npm run dev` | Development: pages on port 5173, API on 4000 |
| `npm run build`, then `npm start` | Everything on port 4000 |
| `npm run voice:install` | Install the speech model with feelings |
| `npm run movie -- make "A bear finds a lantern" --seconds 20` | Make a film in the terminal |
| `npm run movie -- list`, `resume <film>`, `demo` | List films, continue one, make the example |
| `npm run worker -w movie -- render,blender` | Extra worker, needs RabbitMQ and `MONGODB_URI` |
| `npm run typecheck -w movie` | Check the TypeScript |
| `npm test` | All tests, on a temporary database |

Result on 30 December 2026:

| Tests | Passed | Skipped | Failed |
|---|---|---|---|
| Server | 67 | 0 | 0 |
| AI studio | 99 | 7 | 0 |

The seven skipped tests need a running RabbitMQ (`RABBITMQ_TEST_URL`). Tests use stand-ins for the AI, the voice model and outside services, so they show that the program works, not how good a film or voice is.

## 15. Where to change what

| To change | Look in |
|---|---|
| How scripts are written | [server/src/engines/writer.js](../server/src/engines/writer.js) |
| How scene pictures are drawn | [server/src/engines/pictures.js](../server/src/engines/pictures.js) |
| When words are spoken, sounds and mouth shapes | [server/src/engines/speech/timing.js](../server/src/engines/speech/timing.js), [sounds.js](../server/src/engines/speech/sounds.js) |
| Captions, camera moves, video quality | [server/src/engines/render.js](../server/src/engines/render.js) |
| Order and limits of background work | [server/src/worker.js](../server/src/worker.js) |
| How Hindi numbers and words are read | [server/src/engines/hindi.js](../server/src/engines/hindi.js) |
| Database fields | [server/src/core/models.js](../server/src/core/models.js), [movie/src/db.ts](../movie/src/db.ts) |
| Feelings and styles | [server/src/engines/speech/delivery.js](../server/src/engines/speech/delivery.js) |
| Steps of a film | [movie/src/agents/](../movie/src/agents) |
| Look of 3D films | [movie/engine/](../movie/engine) and [movie/workers/blender/](../movie/workers/blender) |
| Look of slides and diagrams | [movie/motion/](../movie/motion) and [movie/src/layout.ts](../movie/src/layout.ts) |
| A new picture, 3D, voice or video tool | [movie/src/providers/](../movie/src/providers) |
| Pages and colours | [client/src/pages/](../client/src/pages) and [client/src/styles.css](../client/src/styles.css) |
