# Places to listen to

| Entry | Limit | What it can be | What is harmless | Where to look in the studio |
|---|---|---|---|---|
| **missing** | The recording is not in the film, and its words were not heard | The line was lost in the mix; the film is older than a new recording | A scene that was cut on purpose in an edited version | `mix-sound` in `movie/src/agents/output.ts`; `fitLengths` in `movie/src/agents/staging.ts` |
| **words: written …, heard …** | Less than 60 % of a word's letters were heard, in the film and in the recording alone | The voice left the word out, read it wrongly, or read a number or an abbreviation another way | Names, sounds such as "छपाक", rare words, words from English | `server/src/engines/hindi.js` (numbers, abbreviations); else the spelling in the script |
| **words: more is said** | Two or more words that nobody wrote | The voice repeated itself or made sounds at the end | "Thank you" or "धन्यवाद" in a silence: Whisper invents these | The recording of that line |
| **words: clear in the recording, hard to understand in the film** | Understood alone, not in the film | Music or a loud effect at that moment | Very short lines | The levels in `mix-sound` |
| **music** | Under 10 dB between the voice and everything else, from 250 to 4000 Hz | Music, river or effects too loud | A song, a crowd | `mixdown` in `movie/src/sound.ts` (how far music steps back), the gains in `mix-sound`, the music volume in an edit |
| **level** | A line 6 dB from the others; a moment 7 dB above the voices; the film under -26 or over -9 LUFS | Two voices with different volume; an effect without a limit | A whisper or a shout that the script asks for | `server/src/engines/speech/audio.js` (one level for all voices) |
| **silence** | No sound for 1 s; 1.5 s inside a line; nobody speaks for 7 s | A hole in the mix; a scene longer than its words | A pause that the story needs | `movie/src/agents/staging.ts` |
| **distortion** | Many samples at the top of the scale | The mix was too loud before it was saved | Music from outside that was made this loud | `mixdown` in `movie/src/sound.ts` |
| **subtitles** | 0.5 s from the voice at the start of a line, 0.8 s inside it | Times were not moved after an edit; the voice was recorded again | A subtitle that stands there half a second early: recordings begin with a breath | `subtitlesOf` in `movie/src/agents/staging.ts`, `moveCues` in `movie/src/edit.ts` |

## How it works

- **Where a line lies** is not guessed from words. The recording is searched in the film by its shape, which is exact to a few milliseconds.
- **Music against voice:** the known recording is taken out of the film; what remains is music, ambience and effects. Only the moments with speech count.
- **Words:** each line is written down twice, from the film and from the recording alone. A word counts as said when it was understood once.
- **Spelling:** nukta, chandrabindu, half nasals, short and long i and u, ये/यह, गये/गए and numbers count as the same. That also hides a voice that says a short i for a long one.
- **A film without separate recordings**, such as any other video, is written down as a whole. Its times are then exact to about half a second, and music against voice cannot be measured.
