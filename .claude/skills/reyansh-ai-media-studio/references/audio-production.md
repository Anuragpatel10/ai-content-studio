# Sound

- **Voices** come from the local voice program with Hindi and English voices (`providers/voice.ts`); one job at a time. Speech sets the length of a scene.
- **Music and effects** are made by code (`src/sound.ts`), so there are no licence questions. Simple, and labelled as made by code.
- The mix has voices in front and music below them. Two stems are kept so that the editor can change the music.
- **Subtitles** come from the lines and are split to two rows.

Lip-sync: each character line keeps `mouth`, from the sounds (Word timing installed) or from the loudness.

Not built: dubbing, voice cloning, AI music. Cloning needs the written consent of the speaker before anything is built or run.
The user's own music is only used when they say they may use it.
More: [audio-production](../../image-to-3d-video/references/audio-production.md).
