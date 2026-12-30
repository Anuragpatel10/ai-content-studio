# Editor

An edit is a list of changes on top of a finished film; the film stays as it is. Open the film, tab *Edit*. The format is `Edit` in `movie/src/media.ts`, an example is `templates/edit.json`.

- `clips`: scenes in playing order with `from` and `to` in seconds of that scene, the volume, and a cut or fade before it. A scene that is not listed is left out.
- `subtitles`: on or off, or your own cues in film time before the edit.
- `music.gain`: 0 is silent, 1 as made. Films made before the stems existed cannot change it.
- `grade`: `mood` (`none`, `warm`, `cool`, `bright`, `soft`, `cinema`, `vintage`, `mono`) and `amount` from 0 to 1, for the whole film. Subtitles keep their colours. Left out: no change. The moods are in `movie/src/grade.ts`.
- `shape`: 16:9, 9:16 or 1:1. The other shapes crop the middle; check that nothing important is at the sides.

Saving makes a new version; exporting makes `<slug>-edit.vN.mp4`. Every export is made from the original frames, so quality does not drop.
Not built: free tracks for your own clips and pictures, keyframes, colours for each scene.
