---
name: hindi-story-script
description: "Writes, improves and checks Hindi stories for children in this repository's studio: natural spoken Hindi, short sentences for the voice, a strong first line, a story told by what happens, and the right number of words for the length. Use it when the user wants a Hindi story, kahani, script, narration or dialogue for a video, Short or film, says that Hindi sounds bookish, stiff, translated or too long, or asks to check or shorten a Hindi script before it is produced."
---

# Hindi story script

The studio's own writer makes a usable script. This skill is for a story that sounds as if somebody at home were telling it. The result is a text file that the user reads before anything is produced.

## 1. Know the job

Take these from the request, and choose the usual value for what is missing. Ask only when the story itself is unclear.

| | Usual |
|---|---|
| Age | 3 to 7 |
| Length | Short: 45 s, 4 to 6 scenes. Long: as asked |
| For | **Videos** (drawn pictures), or a **3D film** in AI studio |
| Voices | one narrator |

If the channel has a brief or regular characters, follow them. If the user showed scripts that they like, those come before every rule here: read them for sentence length, words, humour and how they end, and say in two lines what you took from them.

## 2. Find the story

Read [story](references/story.md). Before writing, put down in one line each: who wants what, what goes wrong, what changes, and the last picture. If the last picture does not answer the first, the story is not ready.

## 3. Write

Read [spoken Hindi](references/spoken-hindi.md). Write directly in Hindi. A script that is thought in English and translated can be heard in every sentence.

One scene is one block, with an empty line between scenes. See [the example](examples/bhalu-ki-chheenk.txt).

**Lines of characters** are written "मिनी: भोलू, उठो!". Where that works:

| Made with | "Name: words" |
|---|---|
| Videos, voices **with feeling** | Each speaks with an own voice. At least two names in the scene |
| Videos, **simple** voices | **No.** One voice reads the whole scene, the name too. Let the narrator tell it: मिनी बोली, "उठो!" |
| 3D film | The AI studio writes its own script from a brief. Give it the story, and correct its lines at the script approval |

In a 3D film every scene must be playable by the kit: the animals, places, things and movements in `movie/src/contracts.ts` (`SPECIES`, `PLACES`, `PROP_KINDS`, `CLIPS`). Small things (ball, flower, lantern, treasure, mushroom, star) can be held, carried and given away, but not thrown, caught or eaten.

## 4. Check

```bash
C=.claude/skills/hindi-story-script/scripts/check.mjs
node $C story.txt --seconds 45                 # length and language
node $C story.txt --voice Asha --out DIR       # also records it: the real length, and files to listen to
```

It also reads a script of the AI studio (`projects/<slug>/script/script.vN.json`). `--pace 1.5` is for 3D films, `--adult` for older viewers.

The hints are questions. Keep a "wrong" word that belongs to a king, a teacher or a joke, and say so. Do not write for the checker: a script without hints can still be dull. Then read the whole text once as a child who hears it only one time, and mark where you would get lost.

## 5. Hand over

Give the script in the reply, its words and seconds, and what you are unsure of: a regional word, a joke, a fact. Offer two other first lines. You can judge spelling and rhythm, but not how it sounds: ask the user to listen or to read it aloud. Sounds such as आक्छूँ and फुर्र need this most.

To make it: **New video**, then **I have a script**, and paste. The empty lines become scenes. Produce nothing without being asked.

When the user corrects a line, look for the rule behind it. If it holds for the next story too, offer to add it to [spoken Hindi](references/spoken-hindi.md).
