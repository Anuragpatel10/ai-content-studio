# Installation

## What you need

| | |
|---|---|
| Content Studio | Working, with its MongoDB. See the main [README](../../README.md) |
| System | Linux or Windows with WSL 2, 64-bit Intel or AMD |
| Graphics card | NVIDIA with 8 GB. Its driver must support CUDA 12.8 (`nvidia-smi` shows the version) |
| Memory | 8 GB or more free for Linux |
| Disk | About 15 GB |
| Also | `python3` of any version, only to unpack one file. No administrator rights |

Without an NVIDIA card you can still use **Supertonic 3** (three fixed voices, no feelings) on the processor.

## Install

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

## Check it

1. **Model Manager** shows **Ready**.
2. Open **Text to Speech**, write a sentence and press **Try the beginning**. The first time takes longer, because the model is loaded and a narrator voice is made.

## Other systems

The automatic installation is for Linux and WSL. On another system, make a Python 3.12 environment yourself and put the model files in the folder above:

```sh
python -m venv voice-env
voice-env/bin/pip install torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cu128
voice-env/bin/pip install voxcpm==2.0.3
```

Then set `VOXCPM_PYTHON` in `server/.env` to its Python. This was not tested.

## Free some space, or remove it

- `.tools/voice/cache` is only the download cache and can be deleted after the installation.
- To remove the model, stop the app and delete `.tools/voice` and `server/.data/voice-models`. Your voices and recordings are in `server/.data/voice-studio` and stay.
