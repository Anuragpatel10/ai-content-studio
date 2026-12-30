# Configuration

## In the app

**AI Voice Studio > Settings**:

| Setting | Default | Meaning |
|---|---|---|
| Model | VoxCPM2 | What every page starts with |
| Narrator | Storyteller | Reads every line without a voice of its own. Made at the first use if you choose none |
| Care | 10 steps | 4 to 30. More steps take longer. 10 is what the makers suggest |
| Pause between lines | 0.35 s | For new lines |
| Keep the model in graphics memory | 3 minutes | After the last line. It leaves earlier when other work needs the card |
| Let the AI direct scripts | On | Uses your Claude or Codex plan. Off: simple rules |

Pronunciations are shared with the studio voices: **Network > Words the voices say wrongly**. The protection rules for heat, disk and battery are under **System > Protection**.

## In `server/.env`

All are optional. Restart the app after a change.

| Variable | Default | Meaning |
|---|---|---|
| `VOXCPM_DEVICE` | graphics card | `cpu` works without a card, but much slower, and needs more memory |
| `VOXCPM_VRAM_GB` | measured value, see [GPU_OPTIMIZATION.md](GPU_OPTIMIZATION.md) | Video memory it asks the scheduler for |
| `VOXCPM_STEPS` | `2048` | Longest part in model steps. More needs more video memory |
| `VOXCPM_PYTHON` | `.tools/voice/env/bin/python` | Another Python |
| `VOICE_STUDIO_DIR` | `server/.data/voice-studio` | Voices and recordings |
| `VOICE_MODELS_DIR` | `server/.data/voice-models` | The model |
| `VOICE_TOOLS_DIR` | `.tools/voice` | Python and PyTorch |
| `MOVIE_VOICE_PROVIDER` | `studio` | Only for films where nobody chose the voices. When it is set, new films use it unless you choose |
| `MOVIE_VRAM_RESERVE_GB` | `0.7` | Video memory that all heavy jobs leave for the desktop |

## Add another speech model

Write an adapter next to `server/src/engines/speech/voxcpm.js` with the same methods and add it to `ADAPTERS` in `index.js`:

`getCapabilities`, `needs`, `validateInput`, `prepare`, `loadModel`, `unloadModel`, `generateSpeech`, `cloneVoice`, `healthCheck`, `getResourceUsage`.

The pages read `getCapabilities()` and show only what the model can do. Also add its name to `voiceStudio.model` in `server/src/core/models.js`.
