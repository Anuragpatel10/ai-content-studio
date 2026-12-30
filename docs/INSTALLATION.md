# Installation

`./setup.sh` in the main folder installs everything on Ubuntu, Debian and WSL 2 ([README](../README.md)). This page is for doing it by hand, and for what the script cannot do.

[AI studio](#ai-studio) · [Blender](#blender) · [RabbitMQ](#rabbitmq-optional) · [Voices with feeling](#voices-with-feeling)

## AI studio

Developed on Ubuntu in WSL 2 with Node 26. **Native Windows has not been tested.**

| Needed | Version | Notes |
|---|---|---|
| Node.js | 26 used here | Runs the TypeScript files directly. Node has done that by default since 22.18, but older versions than 26 are untested here |
| Blender | 4.5 LTS used here | See [Blender](#blender) |
| Chromium headless shell | the one Playwright asks for | Draws the frames |
| ffmpeg | none to install | Comes with the `ffmpeg-static` package |
| MongoDB | a running server | On this computer, port 27017, unless `MONGODB_URI` names another |
| RabbitMQ | optional | Only for more than one worker process |
| Claude Code or Codex | optional | Scripts, designs and drawings. Without it, built-in rules are used |

### Ubuntu and WSL

```bash
npm install
npx playwright-core install --with-deps chromium-headless-shell   # asks for sudo
```

Then install Blender ([Blender](#blender)), copy `server/.env.example` to `server/.env` if you need other settings, and sign in to Claude once: run `claude`, then `/login`.

Check it with `npm run typecheck -w movie` and `npm test -w movie`. **AI studio > Providers** in the app lists every tool and says what is missing.

### Without root

This is how this machine is set up. Download the browser without its system libraries:

```bash
npx playwright-core install chromium-headless-shell
```

Then unpack the libraries it lacks into `.tools/syslibs`:

```bash
ldd ~/.cache/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell | grep 'not found'
mkdir -p .tools/debs .tools/syslibs && cd .tools/debs
apt-get download libnspr4 libnss3 libasound2t64      # the packages with the missing files
for d in *.deb; do dpkg -x "$d" ../syslibs; done
```

`libasound2t64` is the name on recent Ubuntu releases; older ones call it `libasound2`. If Blender lacks libraries as well (`ldd .tools/blender/blender | grep 'not found'`), add their packages the same way.

The studio adds `.tools/syslibs/usr/lib/x86_64-linux-gnu` to the library path of Blender and Chromium by itself. To start either by hand, first run `. .tools/env.sh`. `.tools` is not in git; `env.sh` only sets `LD_LIBRARY_PATH` to that folder.

### WSL memory

Rendering, Blender and MongoDB together need several GB. If WSL runs out, raise `memory` under `[wsl2]` in `%UserProfile%\.wslconfig` and run `wsl --shutdown`.

### Windows (not tested)

```powershell
npm install
npx playwright-core install chromium-headless-shell
```

Install Blender from blender.org. The studio looks in `C:\Program Files\Blender Foundation\` and on the `PATH`; otherwise set `BLENDER_BIN`. Everything else is as above.

## Blender

Tested with Blender 4.5.18 LTS on Linux. The workers need nothing besides Blender: numpy and openvdb come with it.

Portable, without root:

```bash
mkdir -p .tools/dl && cd .tools/dl
curl -fLO https://download.blender.org/release/Blender4.5/blender-4.5.18-linux-x64.tar.xz
curl -fL  https://download.blender.org/release/Blender4.5/blender-4.5.18.sha256 | grep linux-x64 | sha256sum -c -
tar -xf blender-4.5.18-linux-x64.tar.xz && mv blender-4.5.18-linux-x64 ../blender
```

The studio looks in this order: `BLENDER_BIN`, `.tools/blender`, the `PATH`, `/usr/local/bin`, `/snap/bin`, and on Windows `C:\Program Files\Blender Foundation\` (newest first). In WSL, use a Linux Blender.

If it does not start, look for missing libraries: `ldd .tools/blender/blender | grep 'not found'`, then see [Without root](#without-root).

## RabbitMQ (optional)

Without `RABBITMQ_URL` the queue runs inside the server. Use RabbitMQ to spread work over processes or computers.

- Docker: `docker run -it --rm --name rabbitmq -p 5672:5672 -p 15672:15672 rabbitmq:4-management`
- Ubuntu: use the [RabbitMQ team's apt repository](https://www.rabbitmq.com/docs/install-debian); Erlang in Ubuntu's own packages can be too old.
- Windows: installer or Chocolatey, see [Installing RabbitMQ](https://www.rabbitmq.com/docs/download).

Then set `RABBITMQ_URL=amqp://guest:guest@127.0.0.1:5672` in `server/.env`. Change the default account before the port can be reached from other computers.

### Extra workers

```bash
node movie/src/worker-main.ts render,blender     # these lanes only; no argument takes all lanes
```

A worker needs the same `MONGODB_URI`, `RABBITMQ_URL` and project files (`MOVIE_PROJECTS_DIR`) as the server. On the same computer that is `mongodb://127.0.0.1:27017/content_studio`.

Lanes: `llm`, `cpu`, `gpu`, `blender`, `render`. Limits count per process, except for the GPU lock.

## Voices with feeling

The speech model VoxCPM2 of the AI Voice Studio.

### What you need

| | |
|---|---|
| Content Studio | Working, with its MongoDB. See the main [README](../README.md) |
| System | Linux or Windows with WSL 2, 64-bit Intel or AMD |
| Graphics card | NVIDIA with 8 GB. Its driver must support CUDA 12.8 (`nvidia-smi` shows the version) |
| Memory | 8 GB or more free for Linux |
| Disk | About 15 GB |
| Also | `python3` of any version, only to unpack one file. No administrator rights |

Without an NVIDIA card you can still use **Supertonic 3** (three fixed voices, no feelings) on the processor.

### Install the model

In the app: **AI Voice Studio > Model Manager > VoxCPM2 > Install**. Or in a terminal, in the project folder:

```sh
npm install
npm run voice:install
npm run dev
```

It shows the size and the folders, and then downloads:

| What | Size | Where |
|---|---|---|
| Python 3.12, PyTorch 2.8 for CUDA 12.8 and the VoxCPM library | About 3 GB to download, 7.5 GB on disk | `.tools/voice` |
| The model VoxCPM2 | 5 GB | `server/.data/voice-models/voxcpm2` |

You can stop it at any time. The next start continues where it was. Versions are fixed in `server/src/engines/speech/requirements.txt`, and the model files are checked against their checksums. Nothing is downloaded at any other time: the speech process runs offline.

The first start of the app after an update also needs `npm install`, because the server uses the package `zod`.

### Check the model

1. **Model Manager** shows **Ready**.
2. Open **Text to Speech**, write a sentence and press **Try the beginning**. The first time takes longer, because the model is loaded and a narrator voice is made.

### Other systems than Linux

The automatic installation is for Linux and WSL. On another system, make a Python 3.12 environment yourself and put the model files in the folder above:

```sh
python -m venv voice-env
voice-env/bin/pip install torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cu128
voice-env/bin/pip install voxcpm==2.0.3
```

Then set `VOXCPM_PYTHON` in `server/.env` to its Python. This was not tested.

### Free some space, or remove it

- `.tools/voice/cache` is only the download cache and can be deleted after the installation.
- To remove the model, stop the app and delete `.tools/voice` and `server/.data/voice-models`. Your voices and recordings are in `server/.data/voice-studio` and stay.
