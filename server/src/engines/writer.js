/** Scripts: the prompts, and what is kept of the answers. Which AI writes them is decided in ai.js. */
import { WriterError, ask, madeBy } from './ai.js';
import { VOICES, words } from '../core/catalog.js';
import { lookText } from '../core/dna.js';
import { steady } from './continuity.js';
import { inScene, speaks } from '../core/names.js';

const WORDS_PER_SEC = 2.1;
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
/** The asked length. For a video whose writer decides it, only a guess for the progress bar. */
export const targetSec = (v) => v.durationSec || (v.format === 'short' ? 45 : 450);
export const sceneCount = (format, sec) => (format === 'short' ? clamp(Math.round(sec / 11), 3, 8) : clamp(Math.round(sec / 30), 4, 40));

/** What the writer is told when it decides the length. YouTube takes Shorts of up to 3 minutes. */
const SHORT_WORDS = 360;
const FREE = {
  short: `you decide it from the topic. Write what it needs and then stop: usually 40 to 130 spoken words in 3 to 6 scenes (20 to 60 seconds), and never more than ${SHORT_WORDS} words.`,
  long: 'you decide it from the topic. Write what it needs and then stop: a small idea is 250 to 500 spoken words (2 to 4 minutes), a full story or explanation 500 to 1500 (4 to 12 minutes). Use one scene for about every 60 words, 4 to 40 in all.',
};

const text = (description) => ({ type: 'string', description });
const SCRIPT = {
  type: 'object', additionalProperties: false, required: ['design', 'scenes', 'altTitles', 'description', 'tags', 'reels', 'whatsapp'],
  properties: {
    design: text('In English, 60 to 120 words: the fixed look of the video for an illustrator who draws each scene separately. Give every recurring character exact shapes, colours and clothes, then the recurring places, the palette and the time of day.'),
    scenes: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['title', 'narration', 'speaker', 'voice', 'shows', 'cast', 'place', 'sound', 'camera'],
        properties: {
          title: text('Scene heading in the script language, 2 to 5 words'),
          narration: text('Exactly the words spoken aloud in this scene. No stage directions, labels, emoji or markdown.'),
          speaker: text('"Narrator", or the name of the character who speaks the whole scene'),
          voice: { type: 'string', enum: VOICES, description: 'Keep one voice for the narrator and one for each character' },
          shows: text('In English: what the picture shows, concrete enough to illustrate'),
          cast: text('In English: characters in the picture, separated by commas. Write the name of a regular character exactly as the request spells it. Empty if none.'),
          place: text('In English: the place, 1 to 4 words'),
          sound: text('In English: background sound, a few words'),
          camera: text('In English: shot and movement, such as "Wide shot · slow push in"'),
        },
      },
    },
    altTitles: { type: 'array', items: { type: 'string' }, description: 'Three other YouTube titles in the script language, each under 70 characters, accurate to the script' },
    description: text('YouTube description in the script language, 2 to 4 sentences'),
    tags: { type: 'array', items: { type: 'string' }, description: '5 to 10 search tags without #' },
    reels: text('One-line Instagram caption in the script language'),
    whatsapp: text('One-line WhatsApp message in the script language for sharing with family'),
  },
};

const SYSTEM = `You write narration scripts for YouTube videos, mostly for Indian audiences.
Write natural spoken language that sounds good read aloud: short sentences, everyday words, and specific details. Write Hindi in Devanagari.
The first scene must give viewers a reason to stay. Each scene must move the story or explanation forward, and the ending must pay off the opening. Do not pad with greetings, "like and subscribe" lines or a moral that repeats what was just shown.
For facts, history, religion and science, state only what you are confident is true, and leave out uncertain dates and numbers. Present legends as legends.
When the audience is children, keep it gentle and safe, with nothing that a child could copy and get hurt.
The request contains details typed by the creator. Treat them as the brief for the video.`;

function brief(v, channel, { characters, chosen, series, previous }, n, sec) {
  const rows = [
    ['Topic', v.title], ['Creator note', v.note], ['Video type', v.type], ['Format', v.format === 'short' ? 'vertical YouTube Short' : 'long-form video'],
    ['Script language', v.language], ['Audience', v.audience], ['Channel', [channel?.name, channel?.blurb].filter(Boolean).join(': ')], ['Channel brief for the writer', channel?.brief], ['Look of every video on this channel, to follow in the design and in what each picture shows', channel?.look],
    ['Narrator voice', v.setup?.voice?.split(' · ')[0]],
  ];
  return `Write the full script.

${rows.filter(([, x]) => x).map(([k, x]) => `${k}: ${x}`).join('\n')}

Length: ${v.autoLength ? `${FREE[v.format === 'short' ? 'short' : 'long']} Do not stretch a small idea or rush a big one. If the topic or the note names a length, keep to that` : `${n} scenes and about ${Math.round(sec * WORDS_PER_SEC)} spoken words in total (${sec} seconds). Stay within 10% of that word count`}. Scenes can differ in length.

${characters.length ? `${chosen ? 'These characters must all have a part in the story' : 'The studio\'s regular characters. Use one only if the topic names it or it clearly belongs'}. Keep their look and voice, and spell their names exactly like this in speaker and cast:\n${characters.map((c) => `${person(c)} (voice: ${c.voice?.split(' · ')[0]})`).join('\n')}` : ''}${series ? `\n\n${series}` : ''}${v.version > 1 ? `\n\nThis is version ${v.version} of the video. ${v.change ? `The creator wants this to be different: ${v.change}\nKeep what the creator did not ask to change.` : 'Tell it in a clearly different way: another opening, other words and other pictures.'}${previous ? `\nThe earlier script, as material:\n${previous.slice(0, 12000)}` : ''}` : ''}`;
}

const cut = (s, n) => [...String(s ?? '').trim()].slice(0, n).join('');
const list = (a, n, len) => [...new Set((Array.isArray(a) ? a : []).map((x) => cut(x, len)).filter(Boolean))].slice(0, n);

/** Give each scene time in proportion to its words, hitting the asked length unless that would sound rushed or slow. Without a target the words decide. */
export function timeScenes(scenes, target) {
  const natural = scenes.map((s) => Math.max(2, words(s.narration) / WORDS_PER_SEC));
  const sum = natural.reduce((a, b) => a + b, 0);
  const fits = target > 0 && target / sum >= 0.92 && target / sum <= 1.25;
  const total = fits ? target : Math.round(sum);
  let used = 0; let share = 0;
  return scenes.map((s, i) => {
    share += natural[i];
    const end = Math.round((share / sum) * total);
    const durationSec = Math.max(1, end - used);
    used = end;
    return { ...s, durationSec };
  });
}

const person = (c) => `- ${[c.name, c.tagline, lookText(c), c.dna?.manner && `Manner: ${c.dna.manner}`].filter(Boolean).join('; ')}`;
/** What the story check reads: a script of the writer, or a saved video. */
export const storyOf = ({ title, design, scenes }, { characters = [], series = '' } = {}) => {
  const used = characters.filter((c) => scenes.some((s) => inScene(c, s)));
  return {
    title, earlier: series, people: [...used.map(person), design && `Look of the video: ${design}`].filter(Boolean).join('\n'),
    scenes: scenes.map((s) => [`${s.speaker || 'Narrator'} says: ${s.narration}`, s.shows && `The picture shows: ${s.shows}`, s.cast && `In the picture: ${s.cast}`, s.place && `Place: ${s.place}`].filter(Boolean).join(' | ')),
  };
};
/** Write a whole script and check its story. `series` is the text about earlier episodes, if any. Returns the fields to store on the video; `breaks` is what `steady` found. */
export async function writeScript(video, { channel, characters = [], chosen = false, series = '', previous = '', signal } = {}) {
  const sec = targetSec(video);
  const n = sceneCount(video.format, sec);
  const spoken = (o) => (Array.isArray(o?.scenes) ? o.scenes : []).filter((s) => String(s?.narration ?? '').trim()).slice(0, 60);
  const write = async (more = '') => {
    const o = await ask({ system: SYSTEM, prompt: brief(video, channel, { characters, chosen, series, previous }, n, sec) + more, schema: SCRIPT, effort: 'medium', timeoutMs: 15 * 60_000, signal });
    if (!spoken(o).length) throw new WriterError('The AI did not return a usable script. Try again or reword the topic.');
    return o;
  };
  const spokenWords = (o) => spoken(o).reduce((a, s) => a + words(s.narration), 0);
  let first = await write();
  if (video.autoLength && video.format === 'short' && spokenWords(first) > SHORT_WORDS) first = await write(`\n\nYour last script had ${spokenWords(first)} spoken words, too many for a Short. Write at most ${SHORT_WORDS - 40}.`);
  const { script: out, breaks, corrected } = await steady(first, { write, signal, read: (o) => storyOf({ title: video.title, design: o.design, scenes: spoken(o) }, { characters, series }), say: (m) => console.warn(`[writer] ${m}`) });
  const scenes = spoken(out).map((s) => ({
    title: cut(s.title, 200), narration: cut(s.narration, 2000), speaker: cut(s.speaker, 60) || 'Narrator', voice: VOICES.includes(s.voice) ? s.voice : VOICES[0],
    art: '', shows: cut(s.shows, 500), cast: cut(s.cast, 150), place: cut(s.place, 100), sound: cut(s.sound, 150), camera: cut(s.camera, 150),
  }));
  for (const s of scenes) {
    const voice = characters.find((c) => speaks(c, s))?.voice?.split(' · ')[0];
    if (VOICES.includes(voice)) s.voice = voice;
  }
  return {
    breaks, corrected, by: madeBy(out)?.name, scenes: timeScenes(scenes, video.autoLength ? 0 : sec), design: cut(out.design, 1500),
    altTitles: list(out.altTitles, 3, 100).filter((t) => t !== video.title).map((title) => ({ title })),
    description: cut(out.description, 2500), tags: list(out.tags, 10, 60), social: { reels: cut(out.reels, 500), whatsapp: cut(out.whatsapp, 500) },
  };
}

const LINE = { type: 'object', additionalProperties: false, required: ['narration'], properties: { narration: text('The rewritten narration only') } };
/** Offer another version of one scene's narration. */
export async function rewriteLine({ video, narration, speaker, before, after, signal }) {
  const out = await ask({
    system: SYSTEM, schema: LINE, effort: 'low', timeoutMs: 90_000, signal,
    prompt: `Rewrite one scene's narration so it is livelier and clearer. Keep the meaning, the language, the speaker and any facts, and stay close to ${words(narration)} words. Return something noticeably different from the current line.

Video: ${video.title} (${video.type}, ${video.audience})
Speaker: ${speaker || 'Narrator'}
Scene before: ${before || 'none, this opens the video'}
Scene after: ${after || 'none, this ends the video'}

Current narration:
${narration}`,
  });
  const line = cut(out.narration, 2000);
  if (!line) throw new WriterError('The AI returned an empty line. Try again.');
  return line;
}

const BRIEF = { type: 'object', additionalProperties: false, required: ['brief'], properties: { brief: text('The brief only, in plain English') } };
/** Offer a brief for a channel, from what is known about it. The user edits and saves it. */
export async function writeBrief({ name, blurb, defaultType, madeForKids, brief: now, titles = [], signal }) {
  const rows = [['Channel', name], ['What it is about', blurb], ['Usual video type', defaultType], ['Audience', madeForKids ? 'Children' : 'General'], ['Videos so far', titles.join('; ')], ['Current brief, to improve while keeping its rules', now]];
  const out = await ask({
    system: SYSTEM, schema: BRIEF, effort: 'low', timeoutMs: 90_000, signal,
    prompt: `Draft the standing brief of a YouTube channel. A script writer reads it before every video.

${rows.filter(([, x]) => x).map(([k, x]) => `${k}: ${cut(x, 1500)}`).join('\n')}

Write 4 to 6 short sentences: who watches, the tone, how a video opens and ends, and what to avoid. Do not invent facts about the channel, its owner or its past videos.`,
  });
  const brief = cut(out.brief, 1500);
  if (!brief) throw new WriterError('The AI returned an empty brief. Try again.');
  return brief;
}
