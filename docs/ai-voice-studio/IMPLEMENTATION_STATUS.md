# Status

30 December 2026.

| Section | State |
|---|---|
| Dashboard, Text to Speech, Voice Library, Character Voice Manager | Done |
| Multi-Speaker Dialogue, Script to Voice, Scene Audio Manager | Done |
| Audio Editor | Done: cuts, fades, volume, speed, pitch, pauses, order, music, effects, export |
| Voice Cloning | Done. Not yet tried with a real microphone recording |
| Emotional Voice Studio | Done, with a limit of the model: for each line you choose between the same voice with gentle feelings, and stronger feelings in a less similar voice |
| Model Manager, Generation History, Voice Settings | Done |
| 10 agents | Done. Two may ask the AI; their use with a real AI answer was only tested with prepared answers |
| Videos to MP4 | Done and tested with the real model |
| Films in the AI studio | Done. Chosen for each film. The recording step was tested with the real model, not yet a whole film |
| Voices as part of "Produce video" | Done and tested with the real model. Chosen for each video |

## Not possible with this model

- Stressing a single word.
- Reliable whisper, shout, crying, laughter or singing. They are asked for, but may be only a hint.
- Several voices in one take. Dialogue is joined from single lines.

## Open

1. Listen, and decide for each character whether the voice or the feeling matters more.
2. Try voice cloning with your own recording.
3. If the feelings are not enough, try Chatterbox Multilingual (Hindi) as another adapter.

## Files

New: `server/src/engines/speech/`, `server/src/features/voice-studio/`, `client/src/pages/voice/`, `server/test/voice-studio.test.js`, `server/test/helpers/`, `docs/ai-voice-studio/`.

Changed on the server: `app.js`, `index.js`, `worker.js`, `core/models.js`, `core/web.js`, `engines/voice.js`, `engines/render.js`, `features/system/backup.js`, `features/videos/service.js`, `features/videos/shared.js`, `features/voices/service.js`, `.env.example`.

Changed in the AI studio: `providers/voice.ts`, `providers/registry.ts`, `agents/output.ts`, `cli.ts`, `worker-main.ts`, `PROVIDER_CONFIGURATION.md`.

Changed in the pages: `Shell.jsx`, `main.jsx`, `api.js`, `Player.jsx`, `styles.css`, `Characters.jsx`, `Guide.jsx`, `movies/Providers.jsx`, `tabs/ScriptTab.jsx`.

New packages: `zod` on the server (the AI studio already used it), and the private Python environment in `.tools/voice`.
