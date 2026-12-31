# The image-to-3d-video skill

The skill lives in `.claude/skills/image-to-3d-video/` in the repository. It lets Claude Code work on models, scenes and films with the same renderer and Blender workers as the app. The scripts also work by hand, without Claude, the server, MongoDB or a queue.

## Use it in Claude Code

Start `claude` in the repository folder. Claude Code finds project skills by the `SKILL.md` file in their folder; without that file the skill is not listed. Then type `/image-to-3d-video` followed by what you want, or describe the task and let Claude choose the skill.

## Files

- `SKILL.md`: the instructions Claude reads
- `references/`: longer notes that Claude reads when it needs them
- `templates/`: example JSON for a project, character, environment, scene, shot and animation
- `scripts/`: the commands below

## Before you run the scripts

You need Node, Python 3 and the npm packages, plus Chromium for rendering and Blender for `process-model.py`. See [INSTALLATION.md](INSTALLATION.md). The Python scripts use only the standard library.

Run the examples from the repository folder, after:

```bash
S=.claude/skills/image-to-3d-video/scripts
```

The scripts find the studio by looking upwards from their own folder. If you copy the skill somewhere else, set `MOVIE_REPO` to the repository folder. Every Python command has `--help`.

## Commands

In these examples `$P` is a project folder, and the file names are examples.

### Check JSON

```bash
node $S/check-templates.mjs                       # the six templates
node $S/check-templates.mjs scene my-scene.json   # your own file
```

The kinds are `project`, `character`, `environment`, `scene`, `shot`, `animation`, `movie` and `script`. All except `project` and `animation` use the schemas in `src/contracts.ts`; `project` uses the database model, and `animation` has a small check of its own.

### Check models

```bash
python3 $S/validate-glb.py rabbit.glb --require-rig --clips idle,walk --max-triangles 50000
```

Checks structure, buffers, textures, skeleton, clips and size without 3D software. Prints JSON; exit code 1 means a file has errors.

### Clean, rig and animate a model

```bash
python3 $S/process-model.py rabbit.glb --out work/ --height 1.0 --rig biped --clips idle,walk --preview
```

Runs Blender. The input file is not changed. Results are named after the input: `.processed.glb`, `.optimized.glb`, then `.rigged.glb`, `.animated.glb` and `.png` if you asked for them. Files with those names in the output folder are replaced. `--rig` is `biped` or `bird`; `--clips` needs `--rig` or a model that already has a skeleton.

### Render frames

```bash
python3 $S/render-scene.py $P/scenes/movie.v1.json --project $P --stills 1,3.5             # a few moments
python3 $S/render-scene.py $P/scenes/movie.v1.json --project $P --scene scene-1 --height 360  # one scene, small
python3 $S/render-scene.py $P/scenes/movie.v1.json --project $P                            # everything
```

Accepts a film file or a single scene file. An interrupted render continues where it stopped. Full-size frames go to `renders/frames` in the project; another size or `--stills` gets its own folder, and `--frames` chooses one. Each extra `--workers` browser needs about 1 GB of memory.

### Make the MP4

```bash
python3 $S/assemble-video.py $P/scenes/movie.v1.json --frames $P/renders/frames --audio mix.wav --out film.mp4
```

Stops if a frame is missing or damaged. Without `--audio` the video is silent. If you rendered with `--height`, pass the same value here. An existing file is replaced only with `--force`.

### Check a project folder

```bash
python3 $S/validate-assets.py $P
```

Checks the models used by the newest scene and film files, every GLB, gaps in version numbers, and missing frames. `--no-frames` skips the frames. Exit code 1 means there are errors.

## Skill or app

The scripts do single steps on files. They do not create tasks, ask for approval or record versions in the database. Use the app or its API for a whole film with script, pictures, voices, approvals and quality checks; see [FILMS.md](FILMS.md).

`studio.py` and `render-glue.mjs` are helpers for the other scripts, not commands.

# The film-review skill

`.claude/skills/film-review/` lets Claude Code watch a finished film and report what the automatic checks cannot judge, such as someone with their back to the viewer or a ball that jumps. Type `/film-review` and the name of the film, or ask for a review in your own words.

```bash
node .claude/skills/film-review/scripts/review.mjs projects/SLUG
```

This prepares the pictures: three for each shot, on one or more sheets per scene, with a text beside them in `renders/review/`. It changes nothing else in the film. It works on 3D films, explainers and adverts, with or without a finished video. Claude cannot hear the film: `sound-review` lists places to listen to, and you judge voices and music yourself.

# The film-test skill

`.claude/skills/film-test/` makes the same eight short 3D films after a change to the film engine and compares them with the last accepted pictures. Type `/film-test`, or run it yourself:

```bash
node .claude/skills/film-test/scripts/film-test.mjs run
node .claude/skills/film-test/scripts/film-test.mjs accept
```

The first command reports new faults, known faults that are gone, and every shot that looks different, with pictures before and after. The second one makes the last run the good version. It needs Blender the first time, but no AI, database or voices, and it does not touch your films. It does not test what the AI writes.

# The dashboard-test skill

`.claude/skills/dashboard-test/` lets Claude Code try the dashboard in a real browser after a change. Type `/dashboard-test`, or run it yourself:

```bash
node .claude/skills/dashboard-test/scripts/dashboard.mjs pages
node .claude/skills/dashboard-test/scripts/dashboard.mjs run .claude/skills/dashboard-test/tests/delete.mjs
```

The first command opens every page on a large and a small screen and reports what is broken. The second one clicks. Both start a studio of their own with an empty temporary database and temporary folders, so your videos and films are never touched.

# The hindi-story-script skill

`.claude/skills/hindi-story-script/` lets Claude Code write and check Hindi stories for children. Type `/hindi-story-script` and what the story is about, or ask for one. Its rules for language and story are in `references/`: change them where your taste differs.

```bash
node .claude/skills/hindi-story-script/scripts/check.mjs story.txt --seconds 45
node .claude/skills/hindi-story-script/scripts/check.mjs story.txt --voice Asha --out some-folder
```

The first command counts words and points to long sentences, bookish words, mixed तुम and आप, and a spoken moral. The second one also records the story with a studio voice, so that you can listen before you make a video.

# The sound-review skill

`.claude/skills/sound-review/` finds the places in a film where you should listen: a missing line, other words than the script, music over the voice, silence, sudden loudness, crackling, and subtitles at the wrong time. Type `/sound-review` and the name of the film, or run it yourself:

```bash
node .claude/skills/sound-review/scripts/install.mjs   # once: free speech model, 1.6 GB
node .claude/skills/sound-review/scripts/sound.mjs projects/SLUG
```

It needs the studio's voices to be installed (`npm run voice:install`). Everything runs on this computer. The result is a list of places to listen to, not a verdict: the program mishears Hindi sometimes, and only you can say whether a voice sounds right.

# The kit-character skill

`.claude/skills/kit-character/` holds the steps for adding a character or a place to the 3D model kit, and checks one. Type `/kit-character` and what you want to add, or run the check yourself:

```bash
node .claude/skills/kit-character/scripts/kit.mjs list
node .claude/skills/kit-character/scripts/kit.mjs character bear
node .claude/skills/kit-character/scripts/kit.mjs place river
```

The first command shows whether every character and place is entered in all the files that need it. The others build one in Blender, measure it (size, feet on the ground, face and hands visible, movements, a free and flat stage) and draw a sheet of pictures from all sides and in the main poses. They need Blender, but no AI, database or running studio, and do not touch your films. The check cannot say whether a character is beautiful: look at the sheet.

# The publish-pack skill

`.claude/skills/publish-pack/` prepares a finished film for YouTube: title, description, tags, chapters, a thumbnail with Hindi text, and the facts for "made for kids" and "AI use". It never uploads. Type `/publish-pack` and the name of the film, or run the steps yourself:

```bash
node .claude/skills/publish-pack/scripts/pack.mjs facts projects/SLUG
node .claude/skills/publish-pack/scripts/pack.mjs thumbnail projects/SLUG --time 12.5 --text "पहली पंक्ति|दूसरी पंक्ति"
node .claude/skills/publish-pack/scripts/pack.mjs check projects/SLUG
```

The files are in `projects/SLUG/publish`. Claude writes the texts between the first and the last step; you answer the two questions in `answers.md`.
