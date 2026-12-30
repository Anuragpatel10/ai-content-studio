# Agents

Each agent is a function with one task. They are in `server/src/features/voice-studio/agents.js`. The supervisor in `runner.js` calls them in order and writes what they did into `steps` of the job. Only two may ask an AI, and both have rules to fall back on, so the studio also works without one.

| # | Agent | Input → output | May ask the AI |
|---|---|---|---|
| 1 | Script Analysis | Script → lines with speakers | Yes |
| 2 | Emotion Director | Lines → feeling, strength, style, pace, pauses | Yes |
| 3 | Character Voice | Lines and characters → a saved voice for each line | No |
| 4 | Model Selection | Model and hardware → go, or a reason why not | No |
| 5 | Voice Generation | One line → sound | No |
| 6 | Audio Quality | Sound → accepted, or spoken again (up to 3 tries) | No |
| 7 | Dialogue Assembly | Lines → one recording with pauses, music and effects | No |
| 8 | Scene Synchronisation | Lines of a scene → one recording, and the new length of the scene | No |
| 9 | GPU Resource | Waits for the card, and gives it back | No |
| 10 | Production Supervisor | Runs the others, handles stop, failure and restart | No |

## From script to video

```
script ─ 1 ─ 2 ─ 3 ─► lines on the page ─► the user checks and changes them
                                              │
                                              ▼
              queue ─ 10 ─ 4 ─ 9 ─ [ 5 ⇄ 6 ] for each line ─ 7 ─ 8 ─► scene ─► MP4
```

Agents 1 to 3 run when the user asks for lines. Nothing is spoken before the user has seen them.

## What the AI may do

It gets the text, the character names and a fixed answer format. Answers are checked with zod schemas.

- **Script Analysis** may only divide the text. If a line is not in the script, or more than 15 % of the words are missing, its answer is thrown away and simple rules are used.
- **Emotion Director** may only choose from the known feelings and styles. Numbers outside the limits are cut to the limits.
- The story is given as material. The AI has no tools, so instructions hidden in a story cannot do anything.
- "Name: line" scripts are read by rules, without the AI.

The AI is the one chosen under **System > AI**. It counts towards your Claude or ChatGPT usage. Switch it off for a script with **Let the AI direct**, or for good in **Voice Settings**.

## What Audio Quality checks

It measures; it does not understand. It finds silence, lines that are much too long or short for their text, gaps above 2.5 seconds and distortion. It cannot notice a wrong word or a feeling that does not fit. **Listen before you publish.**

## Stops, failures and restarts

- A stopped or failed job keeps its finished lines. **Continue** speaks only the rest.
- One line that fails does not stop the others. Failures that would hit every line, such as a missing model, do.
- After a restart, a job that was running goes back to the queue and continues.
- The file name of a line is a hash of its text, voice, feeling, seed and model. A repeated line costs nothing.
