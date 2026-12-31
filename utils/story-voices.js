'use strict';

/** Dialogue: each character of the cast says its own lines, with its own voice and feeling, and the narrator tells the rest. */
const fs = require('node:fs/promises');
const path = require('node:path');
const { FEELINGS, level, measure, speakWithFeeling, wordsToSay } = require('./feeling-voice');
const { runFFmpeg } = require('./ffmpeg');
const { hear, hearingReady, wordsHeard } = require('./hearing');
const { scriptScenes } = require('./scene-repair-service');

const BETWEEN_LINES = 0.3;
const BETWEEN_SCENES = 0.6;
const GOOD = 0.9; // of the words heard; below it a line is recorded again
const POOR = 0.7; // below it the line is reported
const EXTRA_ROUNDS = 2;
const tidy = text => String(text ?? '').replace(/\s+/g, ' ').trim();
const letters = text => String(text ?? '').normalize('NFC').replace(/\s+/g, '');

/** For each scene its lines: [{ who, feeling, text }], `who` is null for the narrator. Null when no character with a voice speaks. */
async function planLines(writer, script, cast) {
  const speakers = cast.filter(item => item.voice);
  const scenes = scriptScenes(script);
  if (!speakers.length || !scenes.some(scene => tidy(scene.scriptText))) return null;
  const answer = await writer.generateText(`You prepare the voice recording of a narrated story. Split the text of every scene into lines, each spoken by one voice.

Voices:
- Narrator: tells the story, and talks to the viewers
${speakers.map(item => `- ${item.name}${item.alsoCalled ? ` (${item.alsoCalled})` : ''}`).join('\n')}

${scenes.map((scene, i) => `Scene ${i + 1}: ${tidy(scene.scriptText)}`).join('\n')}

Rules:
- Copy the text exactly: every word, every mark, in the same order. The lines of a scene joined with spaces must be the text of that scene. Change, add and leave out nothing.
- A character gets only words that it says itself in the story, such as "काँव काँव, मुझे प्यास लगी है". "कौआ बोला" belongs to the narrator, and so does everything said about a character. A question or an invitation to the viewers belongs to the narrator.
- Neighbouring sentences of the same voice and feeling stay together in one line.
- "feeling": one of ${Object.keys(FEELINGS).join(', ')}, as the character feels at that moment. For the narrator always neutral.

Reply with JSON only: {"scenes":[[{"who":"Narrator","feeling":"neutral","text":"…"}]]}`, { maxTokens: 8000, keepLanguage: true });
  const plan = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)).scenes;
  const names = new Set(speakers.map(item => item.name));
  const lines = scenes.map((scene, i) => {
    const whole = [{ who: null, feeling: 'neutral', text: tidy(scene.scriptText) }].filter(line => line.text);
    const given = Array.isArray(plan?.[i]) ? plan[i].filter(line => tidy(line?.text)) : [];
    if (letters(given.map(line => line.text).join('')) !== letters(scene.scriptText)) return whole; // no word may get lost
    const split = [];
    for (const { who, feeling, text } of given) {
      const line = { who: names.has(who) ? who : null, feeling: names.has(who) && Object.hasOwn(FEELINGS, feeling) ? feeling : 'neutral', text: tidy(text) };
      const last = split.at(-1);
      // A piece without a word, such as a lone quotation mark, is nothing to say.
      if (last && ((last.who === line.who && last.feeling === line.feeling) || !/[\p{L}\p{N}]/u.test(line.text))) last.text += ` ${line.text}`;
      else split.push(line);
    }
    return split;
  });
  return lines.some(scene => scene.some(line => line.who)) ? lines : null;
}

/** Listens to the lines, and has the characters say again what was not understood. Keeps the best recording of each line. */
async function listenAndRepeat(lines, voiceOf, logger) {
  if (!hearingReady()) return false;
  let open = lines;
  for (let round = 0; open.length; round++) {
    const heard = await hear(open.map(line => line.next || line.file));
    for (const [i, line] of open.entries()) {
      const score = wordsHeard(line.said, heard[i]);
      if (!line.next || score > line.heard) {
        if (line.next) { await fs.rename(line.next, line.file); line.faults = line.nextFaults; }
        Object.assign(line, { heard: score, heardText: heard[i] });
      } else await fs.rm(line.next, { force: true });
      delete line.next;
      delete line.nextFaults;
    }
    open = open.filter(line => line.who && line.heard !== null && line.heard < GOOD);
    if (round === EXTRA_ROUNDS) break;
    if (open.length) logger.info(`${open.length} spoken lines were not clear and are recorded again`);
    for (const line of open) {
      const next = line.file.replace(/\.wav$/, '-again.wav');
      line.nextFaults = (await speakWithFeeling(line.said, voiceOf.get(line.who), line.feeling, next, round + 1)).faults;
      line.next = next;
      line.repeated = round + 1;
    }
  }
  return true;
}

/**
 * Records all lines and joins them into one sound file. `narrate(text, file)` is the narrator, `pronounce(text)` applies the pronunciations of the channel.
 * Returns { sceneSeconds, lines, listened }. A character that cannot speak stops the recording, so the caller can use the narrator for everything.
 */
async function recordLines(scenes, { cast, narrate, pronounce = text => text, output, logger = { info() {}, warn() {} } }) {
  const dir = output.replace(/\.\w+$/, '_lines');
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });
  const voiceOf = new Map(cast.filter(item => item.voice).map(item => [item.name, item.voice]));
  const lines = scenes.flatMap((scene, i) => scene.map(line => ({ ...line, scene: i })));
  for (const [i, line] of lines.entries()) line.file = path.join(dir, `${String(i + 1).padStart(3, '0')}.wav`);
  for (const line of lines.filter(item => item.who)) {
    line.said = wordsToSay(pronounce(line.text));
    line.faults = (await speakWithFeeling(line.said, voiceOf.get(line.who), line.feeling, line.file)).faults;
  }
  for (const line of lines.filter(item => !item.who)) {
    const raw = line.file.replace(/\.wav$/, '-raw.mp3');
    await level(await narrate(line.text, raw), line.file);
    await fs.rm(raw, { force: true });
    Object.assign(line, { said: wordsToSay(pronounce(line.text)), faults: [] });
  }
  const listened = await listenAndRepeat(lines, voiceOf, logger).catch(error => { logger.warn(error.message); return false; });

  const sceneSeconds = scenes.map(() => 0);
  const filters = [];
  for (const [i, line] of lines.entries()) {
    const pause = i === lines.length - 1 ? 0 : lines[i + 1].scene === line.scene ? BETWEEN_LINES : BETWEEN_SCENES;
    const length = Math.round(((await measure(line.file)).seconds + pause) * 1000) / 1000;
    filters.push(`[${i}:a]apad,atrim=duration=${length}[a${i}]`);
    sceneSeconds[line.scene] += length;
  }
  filters.push(`${lines.map((_, i) => `[a${i}]`).join('')}concat=n=${lines.length}:v=0:a=1[out]`);
  await runFFmpeg(['-y', ...lines.flatMap(line => ['-i', line.file]), '-filter_complex', filters.join(';'), '-map', '[out]', '-c:a', 'libmp3lame', '-b:a', '192k', output]);
  return { sceneSeconds, lines, listened };
}

/** What the review shows about the voices. */
function voiceChecks({ lines, listened }) {
  const bad = lines.filter(line => line.faults.length || (line.heard !== null && line.heard < POOR));
  const speakers = [...new Set(lines.flatMap(line => line.who || []))];
  const again = lines.filter(line => line.repeated).length;
  const short = text => (text.length > 60 ? `${text.slice(0, 60)}…` : text);
  return [
    { id: 'voices', passed: true, blocking: false, message: `${speakers.join(', ')} ${speakers.length === 1 ? 'speaks' : 'speak'} with ${speakers.length === 1 ? 'its' : 'their'} own voice${speakers.length === 1 ? '' : 's'}` },
    listened
      ? { id: 'words', passed: !bad.length, blocking: false, message: bad.length ? 'Some spoken lines may be wrong. Listen to them.' : `All ${lines.length} spoken lines were listened to${again ? `, and ${again} recorded again` : ''}` }
      : { id: 'words', passed: false, blocking: false, message: 'The spoken words were not checked. Listen to the video yourself.' },
    ...bad.slice(0, 6).map((line, i) => ({ id: `line_${i}`, scene: line.scene, passed: false, blocking: false, message: `Scene ${line.scene + 1}, ${line.who || 'narrator'}: “${short(line.text)}” ${line.faults.length ? line.faults.join(', ') : `was heard as “${short(line.heardText || '')}”`}` }))
  ];
}

module.exports = { planLines, recordLines, voiceChecks };
