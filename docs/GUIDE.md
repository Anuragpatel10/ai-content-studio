# How Content Studio works

Content Studio runs on your own computer. It helps you plan, write and make videos, mainly in Hindi, and keeps track of them after you upload them to YouTube.

This guide is for using the app. What happens inside is in [HOW_IT_WORKS.md](HOW_IT_WORKS.md).

[Overview](#overview) · [Start the app](#start-the-app) · [First video](#make-your-first-video) · [Video workspace](#the-video-workspace) · [AI studio](#ai-studio) · [Planning](#planning) · [Channels and numbers](#channels-and-numbers) · [System](#system) · [Problems](#when-something-goes-wrong) · [Data and files](#data-and-files) · [Privacy and security](#privacy-and-security)

---

## Overview

There are two separate ways to make a video:

| | Videos | AI studio |
|---|---|---|
| Good for | Narrated picture stories for a channel | Animated films, explainers and adverts |
| You start with | A topic or your own script | One sentence or a full script |
| What you get | Still pictures with a slow camera move, voice and captions | Moving scenes with voice, music, effects and subtitles |
| Shape | 16:9 or 9:16 | 16:9; the editor can export 9:16 or 1:1 |
| Belongs to a channel | Yes | No |
| Can run at night by schedule | Yes | No |
| Helps with YouTube title, tags and link | Yes | No |

The menu on the left:

| Group | Page | What it is for |
|---|---|---|
| | **Home** | What to do next, work in progress, what comes out soon and your latest work. Type a topic to start a video |
| Make | **Videos** | All your videos, by status, with the next step for each |
| | **AI studio** | Films made by agents |
| | **AI Voice Studio** | Voices with feeling, copied voices and dialogue |
| | **Series** | Episodes in order, written to fit the ones before them |
| | **Characters** | People and animals who return in your stories |
| | **Files** | Every picture, clip, sound, model and character in one list, with tags and where it is used |
| Plan | **Ideas** | Topics, festival dates, YouTube searches and research |
| | **Launch plan** | Which video comes out on which day, four weeks ahead |
| | **Overnight** | Videos to make while you sleep |
| Grow | **Channels** | Your channels, their briefs and YouTube links |
| | **Network** | What every channel still needs, words the voices say wrongly, and the studio name |
| | **Analytics** | Public views of your YouTube videos, what stands out and what to make next. **What works** compares topics, titles, thumbnails and lengths. You can link a channel here |
| Studio | **System** | Computer health, engines, limits and backups |
| | **Guide** | First steps, short explanations and fixes, what is wrong right now, and a search that understands questions |
| | **Theme** | Light or dark, and the main colour |

## Start the app

On a new computer with Ubuntu, Debian or WSL 2, `./setup.sh` installs everything below ([README](../README.md)).

You need Node.js, [MongoDB](https://www.mongodb.com/docs/manual/administration/install-community/) running on this computer, and [Claude Code](https://claude.com/claude-code) or Codex. Sign in once: run `claude` in a terminal and type `/login`, or run `codex login`.

```bash
npm install
npm run dev
```

Open <http://localhost:5173>.

To run it as one server without the development tools:

```bash
npm run build
npm start
```

Then open <http://localhost:4000>.

- The voices (145 MB) download once, the first time they are needed.
- Optional: **System > Engines > Word timing** (48 MB) lets captions and subtitles follow the voice word by word. Without it they share the time by their length.
- AI studio also needs a headless Chromium, and Blender for 3D films. See [INSTALLATION.md](INSTALLATION.md).
- **System > Engines** shows what is ready for **Videos**. **AI studio > Providers** shows the same for AI studio.

Keep the computer on and the app running while it works. If it stops, start it again: unfinished jobs continue.

## Make your first video

1. **Add a channel** under **Channels**. Give it a name, say whether it is made for kids, and write a short brief. The AI reads the brief every time it writes for this channel.
2. **Choose New video.** Type a topic or pick one of your saved ideas. The channel sets the video type, art style and narrator, and you can change them for this video. Choose the format and length. If you have your own script, choose **I have a script** and leave a blank line between scenes.
3. **Wait for the script.** Claude writes the scenes, and also suggests a description, tags and other titles. A pasted script skips this step.
4. **Read it.** Correct the lines and check the facts. Claude can be wrong.
5. **Choose Produce video.** The app records the voices, draws the missing pictures and makes the MP4. Pictures take longest, about one to two minutes each.
6. **Watch it to the end** under **Video & YouTube**.
7. **Upload it yourself.** Download the video, copy the title, description and tags, and upload it in YouTube Studio.
8. **Paste the YouTube link** back into the app. The app checks that the video exists and marks it as published. This does not work while the video is private on YouTube.

### What each status means

| Status | Meaning | Next step |
|---|---|---|
| Draft | There is a script, or an empty draft | Read it, then produce |
| Writing | Claude is writing the script | Wait |
| Working | The video is being made | Wait |
| Needs review | The video is finished, or was changed after it was made | Watch it, or produce the changes |
| Ready | You approved it on the **Overnight** page | Upload it |
| Published | You pasted a YouTube link | |
| Failed | A step stopped | Read the message, then **Try again** |

### Find and manage your videos

The **Videos** page shows where each video stands and one button for its next step.

- The tabs show videos by status. You can also search, filter by format or channel, and change the order.
- **Tonight** puts a draft with a script, or a video you changed, in the night queue.
- A failed video shows the reason and **Try again**.
- The bin, or **Delete** at the top of a video's page, deletes the video, its script and its finished file, after you confirm. A video already on YouTube stays there.
- **Join Shorts** makes one landscape video from two or more Shorts. The button appears when you have at least two.

## The video workspace

Every video has six tabs. **Undo** and **Save** work across all of them.

| Tab | What you do there |
|---|---|
| **Script** | **Whole script** shows every line, to read and correct. **Scene by scene** has everything about one scene: words, voice, picture, characters, place and order. Rewrite a line with AI, listen to it, or draw or upload a picture |
| **Setup** | Video type, art style, voices, narrator, captions and format |
| **Timeline** | A timeline to split or trim scenes, and the voice volume |
| **Video & YouTube** | Watch, download, choose a title and thumbnail, and add the YouTube link |
| **Make copies** | Make a Short from chosen scenes, change the format, or make a copy for another language |
| **Activity** | What happened to this video |

Good to know:

- **Changes after production need a new video.** If you change the words, voice, picture, length or order of scenes, the captions, the format or the voice volume, the app asks you to produce again before publishing. Other changes, such as a picture description, the art style or the title, do not need that.
- **The thumbnail stands for the video everywhere in the app.** Choose it under **Video & YouTube**. Until you do, the app shows the first scene that has a picture, or the first letter of the title.
- **Finished work is reused.** Producing again records only the lines that changed and draws only missing pictures. To replace a picture, make a new one in the **Script** tab.
- **Regenerate makes a new version.** The button is on every video that has a script. Choose what should be new: the script, the pictures or the voices. For a new script you can say what should be different, and you read it before producing. Otherwise the new version is made at once. Earlier versions stay as they are; switch between them under **Versions**.
- **A new art style affects only new pictures.** Pictures you already have stay as they are.
- **Scene lengths follow the voice.** A scene that is too short for its line is made longer. On the first production, extra silence is removed.
- **Another language is a copy, not a translation.** You replace the lines yourself. The voices speak Hindi and English.
- **Voices: with feeling or simple.** Choose it under **New video** or **Setup**. With feeling, producing the video records every scene in the [AI Voice Studio](#ai-voice-studio), and a scene can have several speakers. Simple voices are quicker.
- **There is no music** in these videos. Add it in a video editor or in YouTube Studio.
- **The description gets a line saying that the voice is AI-made.** The voice model's licence asks for this, so keep it.

### Check the story

The AI reads each script it wrote once more and corrects contradictions between scenes, such as clothes that change or a thing that is used before it is found. In a series it also compares the earlier episodes. What it could not correct is in the **Script** tab under **Story**. After you change or paste a script, choose **Check the story** or **Check again** there. It takes a little of your AI limits and changes nothing in the script. It can miss things, so read the script too.

**Same looks.** When a video has pictures, open **Same looks** in the **Script** tab and choose **Compare the pictures**. The AI that draws compares every character named under **Characters** in the scenes with its saved look, its own pictures and the other scenes. Each character gets a score from 0 to 100, and every picture that stands out is listed with the reason. Nothing is changed: draw a new picture for that scene if you agree. This sends small copies of the pictures to that AI, so it only happens when you press the button. In AI studio films made of pictures or clips it is part of the last check, if you turn it on under **System > AI**. There, a picture in which a character looks wrong is made again, within the film's limits, except clips from a paid service. The score is a judgement by an AI: another AI can be stricter, so do not compare scores between them.

### Characters and pronunciation

A character has a name, a look and a voice, so that they look and sound alike in every video.

- **Choose who is in a video** under **Who is in it** in the New video form. The AI then gives each of them a part. If you choose nobody, it uses a character only when the topic fits.
- **A series can have a regular cast.** It is chosen for each new episode, and you can change it for one video.
- **Add other spellings.** If the name is in Hindi, add it in English letters too, because a script may use that for the pictures. A picture gets the saved look only when the scene names the character by one of these spellings.
- **More about the character** has room for figure, height, body, face, clothes, colours, manner and reference pictures. All of it is optional. What you fill in is used in videos and in the films of the AI studio.
- **Draw portrait** shows you the look before you make a video. The AI draws each scene from the description, not from the portrait.
- **Save as character** is in the **Script** tab of a video, under **Characters and places**. It fills in what the video already says about that character.
- **Voice samples** here are only stored. To copy a voice, use **Voice Cloning** in the [AI Voice Studio](#ai-voice-studio).

### Files

**Files** in the menu lists everything in one place: pictures, clips, finished videos, sounds, 3D models and characters.

- **Search** looks in names, tags, descriptions, the words that are said, and the names of films and videos. Every word must be found. Results with the words in the name or a tag come first.
- **Used in** shows the videos, films and characters that need a file. **Not used anywhere** lists the rest.
- **Tags** are your own words, such as "jungle" or "season 2". They are saved with the studio's data, and in its backups.
- **Identical copies** have exactly the same content. Pictures that only look alike are not found.
- Of each film file you see the newest version. Voice samples and cloned voices are private, so they are not in the list.

The page changes and deletes no files. To remove unused uploads, go to **System > Storage & backups**.

### Series

A series keeps the episodes of one channel in order. Say under **What ties it together** who returns and whether the story continues, because the AI reads this for every episode.

- **New episode** opens the New video form with the series already chosen. The video joins the series as soon as you create it. You can also choose a series in the form yourself.
- **The AI reads the earlier episodes first**: all their titles, what is said in the last three that have a script, and the look of the last one. It is asked to keep names, characters and looks the same and not to repeat a story. Check this when you read the script.
- **Suggest next** gives you a topic that follows from the earlier episodes.
- **Order matters.** Only episodes above the new one count. Changing the order does not rewrite scripts you already have.

If a word is spoken wrongly, add it under **Network > Words the voices say wrongly** and write how it sounds in Hindi letters. Press **Listen** to hear it first. It applies to every video made after that.

## AI studio

### Make a film

1. Open **AI studio**, describe the film in one sentence and choose **New film**.
2. Choose the kind of film, or let the studio choose.
3. Choose the length, the language and how much you want to decide.
4. The title, picture size and limits already have sensible values. Open **Title, quality and limits** to change them.
5. Choose **Make the film**, or **Save as draft** to start it later.

The studio first writes a **creative brief**: kind of film, audience, look, scenes, characters, voices, music and what must be right. Unless the film is Autonomous, it waits for you. Choose **Approve**, **Ask for changes** to send a note, or **Change it myself** to edit it and approve in one step. The whole film follows this brief.

**Lessons from your channel** appears in the form when a YouTube channel is linked. It lists the topics and the light and colours of thumbnails that stand out under Analytics, **What works**. Clear results are ticked already, hints are not. The ticked ones go into the brief, where you see them again. Choose **Change it myself** and **Do not use** to remove one: it stays out of this film and its new versions. Lessons about titles and length are only shown to you, because you choose those yourself.

On the **AI studio** page every film shows where it stands and one button for its next step. Films that need you come first. **Regenerate** makes the whole film again as a new version, with your note about what should be different. The earlier film stays, and **Versions** on the film's page switches between them. **Make a similar one** opens the form with the same idea and settings.

| Kind | Best for | Note |
|---|---|---|
| 3D animation | Stories with characters | Needs Blender |
| Explainer | Teaching, with diagrams and charts | The claims are listed for you to check. They can be [looked up on the web](#check-the-facts) |
| Advertisement | Products | Without a video model, clips are pictures with a camera move |
| 2D illustrated story | Drawn stories | Pictures move as a whole; characters have no moving joints |
| Realistic video | Shots from an AI video model | Needs a video model, such as ComfyUI, Runway or Gemini |

A **3D animation** is built from these characters and places. Name them in your idea, in any language, and say what is special about them:

- **Characters:** rabbit, bear, cat, fox, dog, mouse, lion, elephant, monkey, bird, tiger, cow, tortoise, crocodile, child and adult. For another animal the studio takes the one that is most like it.
- **Places:** forest, river, village, house (from outside), mountains, room, meadow, school (a classroom) and market.
- **Things:** butterfly, bird, flower, lantern, treasure, tree, rock, mushroom, ball, star and a finish line for a race.

| Level | When it stops for you |
|---|---|
| Autonomous | Never |
| Supervised | For the creative brief, the script and the final video |
| Manual | At every checkpoint |

### Limits

A film pauses and tells you why when it reaches a limit.

| Limit | At the start |
|---|---|
| Money (USD) | 0 |
| Provider credits | 0 |
| AI calls | 60 |
| Working minutes | 240 |
| Repairs after a failed check | 2 |

With money and credits at 0, no paid service can run.

### Check the facts

An explainer, advert, 2D story or realistic video lists its claims under its script. Turn on **System > AI > Look up the claims of a film on the web**, and Claude searches for a source for each one. It is off at first, because it sends search words about your topic to the internet.

- **Source found**: a page from the search says the same. Its link is shown.
- **A source says otherwise**: the script is corrected once and checked again. If this still appears, change the claim or leave it out.
- **Unproven**: no page proves it, or only you can know it.

Claude judges the pages, so open the source of anything that matters. Stories in 3D and the scripts under **Videos** are not looked up.

### Follow and change a film

| Tab | What it shows |
|---|---|
| **Overview** | While it is made: what is happening now, progress, limits and anything waiting for your approval. When it is done: the film, and buttons to download it, edit it or make a similar one |
| **Video** | The finished film, its quality checks, your exports and earlier versions |
| **Editor** | Cut, reorder and fade scenes, change subtitles and volume, choose a colour mood, and export 16:9, 9:16 or 1:1 |
| **Assets** | The script, characters, pictures, voices and sound. Save a character or place to the library here. Technical files are under **Working files** |
| **Scene preview** | The scenes in the browser before they are rendered. Only for 3D films |
| **Tasks** | Every task, grouped by step. Finished steps are folded. Retry a failed task, or redo a finished one |
| **Log** | The main events. Choose **Everything** for all details, and **Copy** to share them when something fails |

- If you **reject** something, the step that caused it runs again with your note, and so does everything built on it.
- **Redo** also repeats the later steps. Older versions of files are kept.
- The editor makes a new version. It never changes the original film.
- **Colour mood** gives all scenes the same feeling: warm, cool, bright and colourful, soft, cinema, old photo, or black and white, as strong as you like. The preview shows the colours of the export. Subtitles keep their colours; text that is part of the picture changes too. For a normal video, choose it under **Setup**; captions, your pictures and the thumbnails are not changed. It changes every scene in the same way, so a scene that is much darker than the others stays darker.
- **Remove** takes a film out of the app, but its files stay in `projects/`. Delete them under **System > Storage & backups**, **Deleted films**.

**Library** keeps 3D characters and places, so that they look the same in every film. Choose one or more, then **Make a film with these**. Select a picture to turn the model around, read its description and see which films used it. Saving the same character again keeps the earlier version too.

**Characters can hold things.** Say in your story who picks up, carries or gives away a ball, flower, lantern, treasure, mushroom or star. They cannot throw or eat it yet.

**For a race**, say who wins at the finish line. It has two poles and a chequered banner, and whoever wins goes through it first.

**Real surfaces in new 3D films**, below the library, gives ground, bark, rock, wood and walls the grain of photographs from [Poly Haven](https://polyhaven.com). They are free, also for videos that earn money. The first 3D film loads them once, about 9 MB; without internet that film gets smooth surfaces and its log says so. Films you already have do not change. A new version of an old film follows the switch.

**Who is in it** in the New film form lets you choose up to six of your **Characters**. They look and sound as you saved them. To use the same 3D model each time, save it to the library: a model that was made from one of your characters is linked to it by itself. For another model, open it in the library and choose **Link**, or **Save as a new character**. If you change the looks of a character later, the next film makes a new model.

**Studio team** shows who is working now, what each agent does in the order of a film, and what the studio can and cannot do yet.

**Providers** shows which tool makes each part of a film now, whether it works, what it costs, why it was chosen and how its last jobs went. Under **Other choices** you find the steps to set up another tool, such as an AI video model.

**Memory** keeps the notes you write when you send work back, and notes about problems the studio repaired. The AI reads the newest ones when it writes the script or plans the shots of that film again. Notes never go to another film. Below them you see how long each step takes on average. You can delete all of it.

## AI Voice Studio

Voices with feeling in Hindi and English, made on your own computer. Install the speech model once under **Model Manager**: about 8 GB to download and 15 GB on the disk. It needs an NVIDIA graphics card with 8 GB.

| Page | What you do there |
|---|---|
| **Text to Speech** | Speak one text. **Try the beginning** is quick |
| **Feelings** | Hear one line in up to six feelings and choose |
| **Voice Cloning** | Copy your own voice, or one you have permission for, from 8 to 20 seconds of speech |
| **Voice Library** | All saved voices. Make new ones from a description, and choose the narrator |
| **Characters** | Give each character a voice of its own, for every video |
| **Dialogue** | Several speakers in one recording, written as "Name: words" |
| **Script to Voice** | From a story or one of your videos to finished voices |
| **Scene Audio** | Which voice each scene of a video has, and going back to the studio voice |
| **Audio Editor** | Cut, fade, move, change pauses, and add music |
| **Model Manager, History, Settings** | Speech models, everything you made, and how it works |

**Videos and films use these voices by themselves.** Choose **With feeling** under **Voices** when you make a video or a film in the AI studio. New ones start with it when the speech model is installed; turn that off under **Settings**. Videos and films you already have keep their voices until you change them.

- **Narrator and characters.** The narrator from the Voice Library reads the story; without one, the app makes "Storyteller". Characters speak with the voice you gave them under **Characters**. The narrator reads for all others, and the video's activity tells you who they are.
- **Two people in one scene:** write "Name: words" lines.
- **To check or change single lines of a video:** open the recording under **History**, press **Again** on a line, then send it to the video. To check everything before producing, use **Script to Voice**: **Prepare the lines**, then **Speak all lines**.

- **Listen before you publish.** The app notices silence, gaps and lines that are cut off, but not a wrong word, a wrong feeling or a hum before the first word. Press **Again** for another try.
- **Changed words need a new recording.** Until then the scene uses its studio voice again.
- **Voice or feeling?** A saved voice shows feelings only gently. Choose **A stronger feeling** under **More important** for a line or a character. It then sounds less like the saved voice, sometimes like another person.
- **Whisper, shout, crying, laughing and singing** are only hinted at.
- **Copy only voices you may copy.** The app asks for this and saves your answer with the date.

If something does not work, see [TROUBLESHOOTING.md](TROUBLESHOOTING.md#ai-voice-studio).

## Planning

**Ideas** has six tabs:

| Tab | What it is for |
|---|---|
| Ideas | Ask the AI for topics, and keep your own. Say what they should be about, or leave it empty and the AI chooses from your briefs, earlier videos and coming festivals |
| Festivals and dates | Festivals and national days |
| Searches | What people type on YouTube, from YouTube's own suggestions, without numbers |
| What works | Videos on your linked channels with more views than usual. Needs at least five public videos |
| Other channels | Up to eight public channels of others that you follow for a channel of yours: which of their videos do unusually well, which topics do well on several of them, and which of those you have not made |
| Questions | What viewers ask, and things to check |

The last five can each start a request to the AI for ideas on that subject.

**Other channels** needs no key and no sign-in, and the owners are not told. Choose channels of about your size, for the same viewers. A topic counts only when at least two of them share it, from the last 90 days. "Not made" means that no title of yours on that channel has the words, so the same word in another script or language counts as new. Take the subject, not the story: titles, pictures and scripts of others are theirs.

- **Edit** an idea to change its topic, notes, channel or format. The notes are filled in under **Notes for the writer** when you choose **Make video**, and the AI reads them for the script.
- **Show** switches between all ideas, saved ones, those made into a video and those you dismissed. **Bring back** returns a dismissed idea.

Daily ideas are off until you turn them on, because they use Claude every day.

**Launch plan** shows this week and the next three for one channel. You choose the days for Shorts and for long videos, and it lays out a slot for each.

- **An empty slot** lets you make a new video, choose one you already have, or start from one of your ideas. A new video made from a slot is planned for that day.
- **Fill empty slots** uses the channel's videos that are not published yet, those nearest to done first.
- **Move a video** by dragging it to another day, or select it and pick the day.
- **If a planned day passes** and the video is not published, the page tells you, so that you can pick a new day.
- **Change days** lays out the empty slots again. Videos keep their day.

It is only a plan: it does not make or publish anything.

**Overnight** makes queued videos between the hours you set (22:30 to 06:00 at first). The top of the page says when the night starts, how many videos are waiting and about how long the drawing takes.

- **In the evening:** choose **Add videos** and pick one or more. Use the arrows to change the order. The cross takes a video out of the queue and keeps the video. **Make it now** starts it without waiting for the night.
- **In the morning:** play each finished video, then approve or reject it. Approved videos get an **Upload** button. Videos that could not be made are listed with the reason and **Try again tonight**.
- A video that is still being made when the hours end is finished first.

## Channels and numbers

**Channels** shows what each channel has, what comes out next and the one thing it needs most. Open a channel to change:

- **What the AI knows:** what the channel is about, the brief and the look. The AI reads them for scripts and pictures, and the first two for ideas. **Draft it with AI** writes a brief for you to check; nothing is kept until you choose **Save**.
- **Every new video starts with:** the video type, art style, narrator, audience and visibility. Videos you already have do not change.

Link a channel with its handle, such as `@yourchannel`, or its address. The app then reads YouTube's public list of its latest 15 videos and their views. It checks every six hours while it is running, so views per day appear from the second day.

Watch time, retention, subscribers and comments are not available, because the app does not sign in to YouTube. See them in YouTube Studio.

You can delete a channel only after deleting its videos in the app.

## System

| Tab | What it does |
|---|---|
| **Overview** | What a video needs and whether it is all right, how busy the computer is, and the video being made |
| **Engines** | Whether the AI, the voices and the video encoder are ready |
| **AI** | Choose Claude or Codex, and the model |
| **Protection** | When to pause work |
| **Storage & backups** | What uses the space, remove unused files and the files of deleted films, back up and download a backup |

**AI** decides who writes and draws. Claude does both until you change it. You can:

- choose Claude or Codex for writing, and another one for pictures
- choose the model, and how much it thinks
- let the other AI take over when the chosen one cannot work, for example at a usage limit (off at first)
- test each AI with one small question

The choice also applies to AI studio. Where this guide says Claude writes or draws, it means the AI you chose.

**Protection** pauses production when the graphics card reaches 83°C, less than 20 GB of disk is free, or the computer runs on battery. You can change all three. They apply to **Videos**, the AI Voice Studio and AI studio. A film finishes the task it is on, goes on with writing, and starts its next heavy task when the reason is over; **Tasks** shows what it waits for. On Windows (WSL) the free space of drive C: counts when it is the smaller one, because the Linux disk is a file on that drive.

**Backups** run every night at 03:00, and the newest 14 are kept. If the app is closed then, the backup is made the next time it runs. They contain the database and your files: pictures, recordings, voices, finished videos, films and the library. Single film frames are left out, because rendering makes them again. A file that did not change is stored only once. **Check** puts a backup back on trial under another name and reads every saved file. The app has no restore button; [Data and files](#data-and-files) shows the commands. The backups are on this same computer, so copy the folder `server/backups` to another drive now and then, or set `BACKUPS_DIR` in `server/.env` to a folder there.

## When something goes wrong

| Problem | What to do |
|---|---|
| "Claude Code is not signed in" | Run `claude` in a terminal, type `/login`, then try again |
| "Codex is not signed in" | Run `codex login` in a terminal, then try again |
| A usage limit is reached | Wait, or switch the AI under **System > AI** |
| "Claude Code is not installed" | Install it, or set `CLAUDE_BIN` in `server/.env` |
| The voices do not download | Check the internet connection, then **System > Engines > Try again** |
| Captions come too early or too late | Download **Word timing** under **System > Engines**, then produce the video again |
| "Videos are paused" | **System** gives the reason: heat, disk space or battery |
| "There was not enough video memory" | Close games and other programs that use the graphics card, then press **Continue** |
| A video does not start | Open it: the page gives the reason when work is paused. Otherwise another video is being made first |
| A night video does not start | Check that **Overnight** is on and that it is within the hours |
| "The studio is working on this video" | Wait, or cancel the job. The script is kept |
| "The video file is missing" | Produce the video again |
| YouTube will not confirm the link | Set the video to Unlisted or Public on YouTube, and allow embedding |
| An AI studio film does nothing | Look for an approval under **Overview**, or check whether it is paused |
| The app will not start because the database port is in use | Another copy is running. Close it first |

More for AI studio and the AI Voice Studio: [TROUBLESHOOTING.md](TROUBLESHOOTING.md). If the server crashes, the reason is in `server/.data/crash.log`.

## Data and files

| Where | What | In the nightly backup |
|---|---|---|
| MongoDB, database `content_studio` | All texts, plans and settings. MongoDB keeps its files in `/var/lib/mongodb` | Yes |
| `server/uploads` | Pictures and voice samples | Yes |
| `server/.data/audio` | Recorded lines | Yes |
| `server/.data/renders` | Finished videos, newest version only | Yes |
| `server/.data/voices` | The voice model and the word timing model; they download again if missing (word timing with a click) | No |
| `server/.data/timing` | When words are spoken; worked out again if missing | No |
| `server/.data/voice-studio` | AI Voice Studio: voices, lines and finished recordings | Yes |
| `server/.data/voice-models`, `.tools/voice` | Its speech model and Python; they can be installed again | No |
| `server/backups` | The backups: one database file and one list of files each, and the contents in `files/` | |
| `server/.data/voice-samples` | Voice samples kept private | Yes |
| `projects/` | AI studio films and all their files | Yes, without `renders/` |
| `library/` | AI studio characters and places to use again, and the surfaces for 3D films | Yes |

`.tools/` holds the installed programs: Blender, Python for the voices and system libraries. None of these folders are in git. To take them and the database to another computer, stop the app and run `./setup.sh --pack` here, then `./setup.sh --data <file>` there. `server/.env` is left out, because it can hold keys.

To put a backup back, stop the app and run this in the project folder with the name of the backup. It replaces what is in the database now:

```bash
mongorestore --drop --gzip --archive=server/backups/studio-….archive.gz
```

To put back files that are gone, run this. It never changes a file that exists. Without `--yes` it only shows what it would do; without a name it takes the newest backup:

```bash
npm run restore-files -w server -- studio-….archive.gz --yes
```

**Delete unused files** under **System > Storage & backups** deletes pictures, recordings and renders that nothing uses and that are more than a day old. An AI studio film can fill the disk through `projects/<slug>/renders/frames`. You can delete that folder once the film is finished.

**Deleted films** on the same page lists films you removed from AI studio whose files are still in `projects/`. Delete one or all of them. This cannot be undone.

## Privacy and security

- **There is no login.** The server listens only on your own computer and refuses changes sent from other websites. Do not change `HOST` without adding a login.
- **The AI you chose** (Claude from Anthropic, or Codex from OpenAI) receives your topics, notes, briefs, scripts and character descriptions. It gets pictures only when you choose **Compare the pictures** in a video, or turn on **Same looks** for films under System > AI. Then it receives small copies of the scene pictures, two pictures from each clip, and your characters' reference pictures or portrait, also those you uploaded. A new episode of a series also sends the earlier episodes. For ideas it also gets your video titles and public view counts. This counts towards your usage there. If you turn on the fact check, Claude also searches the web with words about your topic. With Claude, if `ANTHROPIC_API_KEY` is set, it may be billed to that account instead.
- **Google receives** the words you type under **Searches**, and YouTube sees requests for the channels and videos you link.
- **Voices and video files** are made on your computer.
- **Cloud services in AI studio**, such as Runway or Gemini, receive what they need to make a clip. They need a key, and a limit above 0 in the film.
- **The app never publishes anything.** It has no access to your YouTube account.
