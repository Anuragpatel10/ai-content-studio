# Testing

## Automatic tests

```sh
npm test
```

| Suite | Tests | Result on 30 December 2026 |
|---|---|---|
| `server/test/voice-studio.test.js` | 14 | Pass |
| Other server tests | 50 | Pass |
| AI studio (`movie/test`) | 99 | Pass |

They need no graphics card. A stand-in (`server/test/helpers/speech-worker.mjs`) takes the place of the Python process. It only exists for tests; the app never uses it. They cover the API, jobs, stopping, restarting, the shared card, consent, privacy of recordings, dialogue, mixing, videos up to the MP4, films, and the AI's answers.

## With the real model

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

## Two problems the tests found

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

## Not tested

- **How it sounds to people.** Nobody has judged naturalness, accent or feelings yet.
- Real microphone recordings. The copied voices were recordings made by the model itself.
- The processor instead of the card, other graphics cards, and systems other than WSL.
- A complete installation on a second, empty computer. The installer was run where the parts already existed, and its package list was resolved for an empty environment.
