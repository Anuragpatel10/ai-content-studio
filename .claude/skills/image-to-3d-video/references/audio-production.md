# Audio production

| Part | Made by |
|---|---|
| Voices | `MOVIE_VOICE_PROVIDER`: `studio` (default), `command`, `none` |
| Ambience, steps, flutter, chimes, music | code in `movie/src/sound.ts`, always the same for the same film |
| Mix, subtitles | the audio agent |

- **Studio voices** run on this computer (Supertonic 3, Hindi and English, 145 MB on first use). The narrator is Asha; characters get Neel, Mohan, Asha in turn. The licence asks you to tell viewers that the voice is made by AI.
- **Your own program:** `MOVIE_VOICE_PROVIDER=command` and `MOVIE_VOICE_COMMAND='["my-tts","--text","{text}","--voice","{voice}","--out","{out}"]'`. It must write a 16-bit WAV.
- `none` gives subtitles without voices.

## Timing
Voices are recorded first. The timeline moves time from scenes that have room to those that need it; the film only gets longer when that is not enough, and the log says so. To hit a length exactly, plan at most 1.5 spoken words per second.

## Mix
48 kHz stereo WAV. Music and ambience get quieter under speech, and the peak stays below clipping. The mix is one file for the whole film.

Music and effects are simple and synthetic. For a release, replace the mix: `python3 scripts/assemble-video.py movie.json --frames DIR --audio my-mix.wav --out film.mp4`. Only use music you have the rights to.
