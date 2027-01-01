# Content Studio

A local studio for planning, writing and making Hindi videos.
MongoDB, Express, React and Node.js.

New here? [docs/GUIDE.md](docs/GUIDE.md) explains how to use the application. The other documents are [listed below](#documents).

## Set it up on another computer

On Ubuntu, Debian, or Windows with WSL 2:

```bash
git clone https://github.com/Anuragpatel10/ai-content-studio.git
cd ai-content-studio
./setup.sh
```

It installs Node.js, MongoDB, the packages, Claude Code, the browser and Blender for films, and the speech model. It asks before each large part, and leaves alone what is there already. `./setup.sh --check` shows what is missing, and `--basic` leaves out films and the speech model.

Your own data is not in git. On the old computer, stop the app and run `./setup.sh --pack`. Copy the file to the new computer and run `./setup.sh --data <file>` there. The file holds your voices, films and texts, so keep it private.

## Run it

```bash
npm install
npm run dev      # development: http://localhost:5173 (API on port 4000)
```

Or as one server:

```bash
npm run build
npm start        # http://localhost:4000
```

The studio starts empty and never adds sample data. Add a channel first, then make a video.

`npm test` runs the tests of the server and the AI studio on a separate temporary database.

## Database

Install [MongoDB](https://www.mongodb.com/docs/manual/administration/install-community/) with its database tools and start it. The app uses the database `content_studio` on `127.0.0.1:27017`.
To use another MongoDB, copy `server/.env.example` to `server/.env` and set `MONGODB_URI`.

## Scripts, ideas and pictures

Scripts, video ideas, scene pictures and the **Rewrite** button use [Claude Code](https://claude.com/claude-code) or Codex on this computer, with your own sign-in and usage limits.
Choose under **System > AI**. Claude is used until you change it. Sign in once: run `claude` and type `/login`, or run `codex login`.

- The topic, note, channel brief, script and studio characters are sent to the AI you chose. Pictures are sent only when you ask it to compare the characters in them, or turn that on for films. Claude gets no tools, except a web search for the facts of a film if you turn that on. Codex runs with its tools switched off, in an empty read-only folder.
- If `ANTHROPIC_API_KEY` is set where the server runs, Claude Code may bill that API account instead of your subscription.
- `CLAUDE_MODEL` in `server/.env` sets Claude's default model. **System > AI** can choose another.
- Check facts before publishing. The AI can be wrong.
- Each scene picture takes about one to two minutes and counts towards your usage limits. A picture you upload yourself is never replaced.
- The daily idea run is off until you turn it on under **Ideas**, because it uses the AI every day.

The code is in `server/src/engines/` (`ai.js`, `writer.js`, `pictures.js`) and `server/src/features/ideas/finder.js`.

## Voices

Narration is recorded on this computer with [Supertonic 3](https://huggingface.co/Supertone/supertonic-3), on the CPU. No account is needed, and the voice step sends no text anywhere.
The model (145 MB) is downloaded once, on first use, to `server/.data/voices`. Recordings are kept in `server/.data/audio`.

- Asha, Mohan and Neel speak Hindi and English. Other languages stop with a message.
- Numbers are read as Hindi words. Fix other words under **Network > Words the voices say wrongly**, written in Devanagari.
- **Video & YouTube > Download voice track** gives one WAV timed to the scenes, for any video editor.
- The model's licence (OpenRAIL-M) allows commercial use, but you must tell viewers the voice is machine-made. The studio adds a line to the video description. Keep it.
- Voice samples under **Characters** are only stored. Voice cloning is in the AI Voice Studio.

The code is in `server/src/engines/`: `voice.js`, `voice-engine.js` and `hindi.js`.

## AI Voice Studio

Voices with feeling, copied voices, a voice for each character, and dialogue, in Hindi and English. It uses [VoxCPM2](https://huggingface.co/openbmb/VoxCPM2) (Apache-2.0) on your own graphics card, without a paid service.
Install it with `npm run voice:install` or under **AI Voice Studio > Model Manager**: about 8 GB to download, 15 GB on the disk, and an NVIDIA card with 8 GB. Without it, the rest of the studio works as before.
See [docs/INSTALLATION.md](docs/INSTALLATION.md#voices-with-feeling).

## Finished videos

**Produce video** records the voices, draws missing pictures and makes an MP4 with ffmpeg: 1080p, a slow move over each picture, burned-in Hindi captions and AAC sound.
Files are kept in `server/.data/renders`, newest version only. There is no music: add it in YouTube Studio or a video editor.

The code is in `server/src/worker.js` and `server/src/engines/render.js`.

## AI studio

**AI studio** turns one sentence into a finished MP4: a 3D anime film, an explainer with animated diagrams, an advertisement or a 2D illustrated story. Agents write, draw, build, animate, record, render, check and repair. You choose how often it asks you, and what it may spend (nothing, unless you allow it).
It needs a headless Chromium, and Blender 5 for anime films. See [docs/FILMS.md](docs/FILMS.md).

## YouTube

- Link a channel by its handle or address. The studio reads YouTube's public feed: the latest 15 public videos with their view counts. It checks every six hours while running, so views per day appear from the second day.
- Watch time, retention, subscribers and comments need a Google sign-in, which is not built. See them in YouTube Studio.
- The studio does not upload. Download the MP4, upload it yourself, then paste the link. The studio confirms the link with YouTube.
- **Searches** under Ideas shows YouTube's own search suggestions. They come without numbers.

## Not built

Uploading to YouTube.

## Security

There is no login, so the server only listens on this computer (`127.0.0.1`). Add a login before changing `HOST`.

## Documents

All are in `docs/`.

| Document | About |
|---|---|
| [GUIDE](docs/GUIDE.md) | Using the app, your files and backups, privacy |
| [INSTALLATION](docs/INSTALLATION.md) | Installing by hand: AI studio, Blender, voices, more workers |
| [SETTINGS](docs/SETTINGS.md) | Every setting, and the tools for pictures, 3D, video and voices |
| [TROUBLESHOOTING](docs/TROUBLESHOOTING.md) | Problems in the AI studio and the AI Voice Studio |
| [HOW_IT_WORKS](docs/HOW_IT_WORKS.md) | Everything that is built, and how it works |
| [FILMS](docs/FILMS.md) | Inside the AI studio: agents, steps, 3D engine, frames, Blender |
| [VOICES](docs/VOICES.md) · [VOICE_MODELS](docs/VOICE_MODELS.md) | Inside the AI Voice Studio · speech models compared |
| [GPU](docs/GPU.md) | Sharing the graphics card, and what was measured |
| [API](docs/API.md) | Every HTTP address |
| [CONTRACTS](docs/CONTRACTS.md) | Interfaces between the parts of the AI studio, for its development agents |
| [SKILL_USAGE](docs/SKILL_USAGE.md) | The Claude Code skills for models and films, for testing the film engine, for reviewing a film, for testing the dashboard, and for Hindi stories |
| [TODO](TODO.md) | What is done and what is open |
