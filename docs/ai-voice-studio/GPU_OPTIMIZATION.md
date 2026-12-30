# Graphics card

Measured on 30 December 2026 with an NVIDIA RTX 4060 Laptop (8 GB), PyTorch 2.8 for CUDA 12.8, VoxCPM2 2.0.3 in bfloat16.

## Results

| | |
|---|---|
| Loading | 5 to 6 seconds |
| Video memory after loading | 4.75 GB |
| Highest video memory while speaking | 5.5 GB, also for a text of 64 seconds |
| Free video memory before and after | 7.46 GB, so all of it is given back |
| Normal memory of the process | 5.7 GB at its highest |
| Stopping a line | 0.5 seconds |

| Steps | Work for one second of sound |
|---|---|
| 6 | 0.65 s |
| 10 (default) | 0.9 s |
| 20 | 1.5 s |

Two takes for each. The first line after loading is slower, about 1.4 s. Whether more steps sound better was not judged.

## What was done to make it fit

- **The model is built directly on the card.** The library first makes a full copy in normal memory (about 9 GB), which does not fit in WSL here.
- **Shorter longest part.** The library reserves memory for 8,192 steps. The studio uses 2,048, because long texts come in parts anyway.
- **The compiler is off** (`torch.compile`). It needs extra memory and time at every start.
- **Runaway takes are stopped.** The model sometimes misses the end of a sentence and goes on for up to 30 seconds.

## Sharing the card

- One heavy job at a time: voices, pictures, 3D models and video clips take the same lock.
- The studio asks for 6 GB, plus 0.7 GB that stay free for the desktop. If less is free, it waits and says why.
- The model stays loaded for 3 minutes after the last line. It leaves earlier when other work needs the card, also while the next voice job waits in line.
- A job that loses the card, for example because the computer slept, goes back in line and keeps its finished lines.
- If the memory runs out, the process is ended, started again, and the line is tried once more.

## Without a card

`VOXCPM_DEVICE=cpu` is possible, but **was not tested**. Supertonic 3 is the better choice then.
