# Troubleshooting

| What you see | What to do |
|---|---|
| "VoxCPM2 is not installed yet" | **Model Manager > Install**. It continues a stopped download |
| The installation stops again and again | A slow connection. Press **Continue**; finished parts are kept. In a terminal: `npm run voice:install` |
| "…did not match its checksum" | The file was damaged on the way and was removed. Install again |
| "There was not enough video memory" | Close games, browsers with many tabs and other AI programs. Then press **Continue** |
| "The graphics card cannot be used by the voice engine" | Update the NVIDIA driver in Windows, then run `wsl --shutdown` and start again. `nvidia-smi` must work in the terminal |
| It waits for "…needs 6 GB of video memory" | Another program holds the memory. `nvidia-smi` shows how much. It starts by itself when there is room |
| It waits for pictures, 3D models or a film | One heavy job uses the card at a time. It starts when the other one ends |
| "Paused: …" | A protection rule: heat, disk space or battery. See **System > Protection** |
| "The voice engine was stopped, probably because the computer ran out of memory" | Close other programs, or give WSL more memory in `.wslconfig`. Then press **Continue** |
| "The voice engine stopped unexpectedly" | Press **Try again**. The reason is in the terminal of the server, in lines that start with `[voxcpm]` |
| A word is read wrongly | Add it under **Network > Words the voices say wrongly**, in Devanagari. Then speak the line again |
| A feeling is too weak | Choose **A stronger feeling** under **More important**. The line then sounds less like the saved voice |
| A line sounds like another person | Choose **The same voice** under **More important** |
| A feeling is still not right | Move **How strong**, or raise **Follow the voice and feeling**. Then press **Again**: every try is a little different |
| The voice buzzes or sounds strained | Lower **Follow the voice and feeling**, and use shorter lines |
| A copied voice is not similar | Record 8 to 20 seconds in a quiet room without music, one person, close to the microphone |
| "Listen to this line: it may be…" | The measurement found something odd and three tries did not fix it. Listen, then press **Again** or change the words |
| The browser does not let you record | Allow the microphone for this page. Without one, upload a file |
| The scene still has the old voice in the MP4 | Produce the video again |
| A scene went back to its studio voice | Its words changed after the recording. Record it again |

Where to look:

- `curl localhost:4000/api/voice-studio/health` shows the models, the card and the queue.
- `server/.data/crash.log` has the reason if the whole server stopped.
- Every job lists what happened in `steps` (`GET /api/voice-studio/jobs/<id>`).
