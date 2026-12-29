# FFmpeg export

`encode()` in `movie/src/render.ts` makes the MP4 with the `ffmpeg-static` package (`FFMPEG_BIN` for another one).

- H.264 High, `yuv420p`, BT.709, CRF 18, `faststart`; AAC 192 kbit/s at 48 kHz. It plays everywhere and is ready for YouTube.
- It refuses to start when a frame is missing or damaged, and checks the finished file: frame count and length must match the film.
- Subtitles are drawn into the picture with Noto Sans Devanagari. `--no-subtitles` leaves them out; the `.srt` file is in the project's `audio` folder.
- Sound that is too short is filled with silence, and too long is cut at the end of the film.

```bash
python3 scripts/assemble-video.py projects/x/scenes/movie.v1.json --frames projects/x/renders/frames --audio projects/x/audio/mix.v1.wav --out film.mp4
```
For frames of another size add the same `--height`.

To look inside a file without ffprobe, use `probe(file)` in `movie/src/ffmpeg.ts`; it decodes every frame. For a smaller copy, re-encode the MP4. Never render again for a change of format.
