---
name: publish-pack
description: "Prepares a finished film of this repository's AI studio for YouTube: Hindi title, description, tags, chapters, a thumbnail with Hindi text made from a good moment of the film, and the facts for the questions \"made for kids\" and \"AI use\", in one folder ready to paste, checked against YouTube's rules. It never uploads. Use it when a film in projects/ is finished and the user wants to publish or upload it, asks for a title, description, tags, hashtags, chapters or a thumbnail for a film, says \"make it ready for YouTube\", or asks whether a film is made for kids or must be marked as AI."
---

# Publish pack

One folder with everything the upload page asks for. The user uploads. Never upload, publish or sign in anywhere, also when asked to "publish it": make the pack, and say that the last step is theirs.

This is for films in `projects/`. The *Videos* part of the app writes its own title, description and tags.

## 1. Collect the facts

From the repository folder:

```bash
node .claude/skills/publish-pack/scripts/pack.mjs facts projects/<slug>
```

It writes to `projects/<slug>/publish`; `--out DIR` chooses another place, and then every later command needs the same `--out`. For an edit of the film, add `--video projects/<slug>/output/<file>.mp4`. It needs no server, database or AI call.

Read `facts.md`. If checks failed or claims were not looked up, tell the user before you go on. If the film has not been watched yet, offer `film-review` first.

## 2. Write the text

Write from what the film shows, not from what it was meant to show. All of it in the language of the film.

| File | What goes in |
|---|---|
| `title.txt` | One line |
| `titles-more.txt` | Two or three other titles, one per line, each with another idea |
| `description.txt` | Text, then chapters, then hashtags |
| `tags.txt` | One line, separated by commas |

**Title.** Up to 60 letters; the first 40 must be enough, because phones cut off the rest. Say who and what happens, and leave the end open. Everyday spoken Hindi. No capitals that shout, no rows of `!!!`, nothing the film does not show. The working title of the film ("Test: …") is not a title.

**Description.** The first two lines are seen without a tap: say there what happens and for whom, with the words a parent would type. Then what a child can take from it, in one or two sentences. Never invent awards, numbers, links or a channel name; leave out what you do not know. No list of tags.

**Chapters.** Only the times that `facts.md` lists, with names in the language of the film: `00:00 मिनी को गेंद मिली`. If it lists none, there are none.

**Hashtags.** Two or three at the end, such as `#हिंदीकहानी`. A Short may have `#Shorts`; it is not needed.

**Tags.** 5 to 12: the subject, the kind of video, names people misspell, Hindi in Latin letters (`hindi kahani`). They do little, so spend no time on them.

## 3. Make the thumbnail

Open `look/moments.jpg` and choose: a feeling that can be seen, one or two figures, open eyes, room for text. Then:

```bash
node .claude/skills/publish-pack/scripts/pack.mjs thumbnail projects/<slug> --time 27.1 --text "प्यारा|तोहफ़ा!" --side top-left
```

- `--text`: two to four words, `|` starts a new line. The last line is coloured (`--color "#ffe14d"`). They add to the title and do not repeat it.
- `--side`: `left`, `right`, `top`, `bottom`, `top-left`, `top-right`. The corner at the bottom right belongs to YouTube's clock.
- `--zoom 1.5 --focus 0,65`: enlarges, and the point of the focus (percent across and down) stays where it is. A figure in the middle moves to the right with `--focus 0,…` and to the left with `--focus 100,…`.
- `--large` makes 3840×2160, the size YouTube recommends; without it the picture has 1280×720.

The engine draws the moment again without captions. For an edit it takes the picture from the video, captions included; choose a moment without them.

A Short gets 1080×1920. Its text goes to the top or bottom.

**Always look** at `thumbnail.jpg` and `look/thumbnail-small.jpg`. Make it again if text covers a face or an important thing, if eyes are closed, or if you cannot read it small.

## 4. The two questions

`answers.md` lists what the files of the film say about "made for kids" and "AI use". Show the user the facts and where they lead, also when the answer is unwelcome: a cartoon for children is made for kids, though comments are off then. Ask about the lines "only you know". **The user decides.** Write their answer behind `Your decision …:` only after they gave it.

## 5. Check

```bash
node .claude/skills/publish-pack/scripts/pack.mjs check projects/<slug>
```

`MUST FIX`: YouTube refuses or ignores it, or the pack is unfinished. `LOOK`: decide with your eyes. `DECIDE`: a question for the user. Repeat until nothing must be fixed.

The rules are from the date in [youtube-rules.md](references/youtube-rules.md). If that is more than six months ago, read the pages again and update that file and `LIMIT` in `scripts/rules.mjs`.

## 6. Report

Begin with "ready to upload" or what is missing. Show the title and the other ideas, the thumbnail and the folder, then the two open questions with the facts. End with what you did not check: whether the title or music is taken, how many people search for the words, and anything you can only hear.

After changes to the scripts: `node --test .claude/skills/publish-pack/tests/pack.test.mjs`
