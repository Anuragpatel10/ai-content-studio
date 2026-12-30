# Installation

Developed on Ubuntu in WSL 2 with Node 26. **Native Windows has not been tested.**

| Needed | Version | Notes |
|---|---|---|
| Node.js | 26 used here | Runs the TypeScript files directly. Node has done that by default since 22.18, but older versions than 26 are untested here |
| Blender | 4.5 LTS used here | See [BLENDER_SETUP.md](BLENDER_SETUP.md) |
| Chromium headless shell | the one Playwright asks for | Draws the frames |
| ffmpeg | none to install | Comes with the `ffmpeg-static` package |
| MongoDB | a running server | On this computer, port 27017, unless `MONGODB_URI` names another |
| RabbitMQ | optional | Only for more than one worker process |
| Claude Code or Codex | optional | Scripts, designs and drawings. Without it, built-in rules are used |

`./setup.sh` in the main folder does all of this on Ubuntu, Debian and WSL. By hand:

## Ubuntu and WSL

```bash
npm install
npx playwright-core install --with-deps chromium-headless-shell   # asks for sudo
```

Then install Blender ([BLENDER_SETUP.md](BLENDER_SETUP.md)), copy `server/.env.example` to `server/.env` if you need other settings, and sign in to Claude once: run `claude`, then `/login`.

Check it with `npm run typecheck -w movie` and `npm test -w movie`. **3D movies > Agents** in the dashboard lists every tool and says what is missing.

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

## Windows (not tested)

```powershell
npm install
npx playwright-core install chromium-headless-shell
```

Install Blender from blender.org. The studio looks in `C:\Program Files\Blender Foundation\` and on the `PATH`; otherwise set `BLENDER_BIN`. Everything else is as above.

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
