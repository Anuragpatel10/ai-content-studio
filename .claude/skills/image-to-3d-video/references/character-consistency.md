# Character consistency

One identity goes through the film in this order: script `cast` → `CharacterDesign` → pictures → one GLB → every scene.

- **The design is the source.** Species, height, head size and five colours (`body`, `belly`, `accent`, `clothes`, `eyes`) are data, not prose. Start from `templates/character.json`.
- **The same model file in every scene.** The quality agent fails a film in which a character uses two different models.
- **ComfyUI:** all views share a seed, and the first view is the reference for the others. This helps, but it does not guarantee identical clothes or markings. Look at the back view in particular.
- **Claude drawings:** all views are drawn on one sheet and then cut apart, so they match by construction.
- **Changes:** reject the pictures with a concrete note ("ears twice as long, scarf red"). That repeats the design with the note; pictures, model, rig and scenes follow.
- **Several characters:** they must differ in silhouette and main colour, not only in details. Similar species need different heights.

Check by eye before approving: same ear and tail shape, same clothes, same colours in all views, both eyes alike, nothing cut off.
