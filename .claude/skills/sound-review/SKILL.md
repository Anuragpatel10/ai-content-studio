---
name: sound-review
description: "Listens to a film or video made in this repository's studio and says where a person should listen: a line that is missing or says other words than the script, music that covers the voice, silence, sudden loudness, crackling, subtitles that come too early or too late. Turns the Hindi voice back into text on this computer and compares it with the script. Use it after a film is made or before it is published, after a change to voices, music, mixing or subtitles, or when the user asks to check the sound, voice, narration, pronunciation, volume, music or subtitles, or says that something cannot be heard or understood."
---

# Sound review

You cannot hear. This skill measures the sound and writes down what is said, so that a person has to listen to a few places instead of the whole film. It changes neither the film nor the code. The picture belongs to `film-review`.

## 1. Run it

From the repository folder:

```bash
node .claude/skills/sound-review/scripts/sound.mjs projects/<slug>
```

It writes `renders/review/sound.md` in the film's folder and prints the same. It needs no server, no database and no internet; about 40 seconds for a short film with the graphics card, 3 minutes without.

| Also | |
|---|---|
| `--video FILE` | An edited version of the film |
| `sound.mjs video.mp4 --script words.txt --srt subs.srt` | Any video. Without a script the subtitles are the words to compare; without both only the levels are checked |
| `--no-words` | Only measure, about 2 seconds. Enough after a change to music or volume |
| `--device cpu` | Leave the graphics card to the studio, for example while it makes a film |
| `--out DIR` | Put the report somewhere else |

If it says that the speech model is missing, tell the user that `scripts/install.mjs` downloads it once (Whisper large-v3-turbo, free, 1.6 GB) and ask before you do it.

## 2. Judge

1. Read **Heard** at the end: written and heard side by side. Do the differences look like a mistake of the voice or like a spelling?
2. Look at each place with the table in [places](references/places.md). It says what usually causes it and what is harmless.
3. A name that was heard differently is most often a mistake of the program. The same ordinary word wrong in two lines is most often the voice.
4. One cause can make several entries. A missing line, for example, also leaves a long silence.

## 3. Report

The list is a list of questions. Write "listen at 0:14", never "the voice is wrong at 0:14", unless it is a measurement (no sound at all, the subtitle 1.2 s after the voice).

Begin with one sentence: nothing stands out, or how many places to listen to. Then a table, at most eight rows, worst first:

| Time | Listen for | Why |
|---|---|---|

Leave out what you can explain as a spelling, and say how many you left out. Finding nothing is a valid result.

Always end with what was not checked: whether the voice sounds warm or fits the character, whether the feeling is right, whether the music suits the story, and small mistakes of pronunciation, which the program silently corrects.

## After the review

Ask before you change anything.
- **One line sounds wrong:** record that line again in the film, or correct how the word is spelled in the script.
- **Music, silence, subtitles:** a fault in one film is repaired in its editor; the same fault in every film belongs to the studio. [Places](references/places.md) names the file.

After a change to this skill, or to how the studio mixes sound, check that it still finds what it should:

```bash
node --test .claude/skills/sound-review/tests/compare.test.mjs
node .claude/skills/sound-review/tests/faults.mjs projects/<slug>
```

The second needs about 7 minutes, or 20 seconds with `--no-words`. It puts ten faults into copies of a finished film, in a temporary folder, and looks whether each one is found.
