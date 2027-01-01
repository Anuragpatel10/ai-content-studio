import { MOODS } from '../../../movie/src/grade.ts';
import mongoose from 'mongoose';
import { NARRATORS, STYLES } from './catalog.js';
import { dnaFields } from './dna.js';
import { EMOTION_IDS, STYLE_IDS } from '../engines/speech/delivery.js';

const { Schema, model } = mongoose;
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name });
const opts = { timestamps: true };

export const VIDEO_STATUS = ['draft', 'writing', 'working', 'review', 'ready', 'published', 'failed'];
export const VISIBILITY = ['private', 'date', 'unlisted', 'public'];

export const Channel = model('Channel', new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  handle: { type: String, trim: true, maxlength: 60 },
  blurb: String,
  art: String,
  /** True when `youtube` points at a real public channel. */
  connected: { type: Boolean, default: false },
  lastSync: Date,
  youtube: { id: String, title: String, url: String, error: String },
  madeForKids: { type: Boolean, default: false },
  brief: { type: String, maxlength: 3000 },
  /** Given to every new video, which can still change them. */
  defaultType: { type: String, default: 'Short story' },
  defaultStyle: { type: String, enum: STYLES, default: STYLES[0] },
  defaultVoice: { type: String, enum: NARRATORS, default: NARRATORS[0] },
  /** What every picture on this channel has in common. The writer and the illustrator follow it. */
  look: { type: String, maxlength: 500 },
  defaultVisibility: { type: String, enum: VISIBILITY, default: 'private' },
  order: { type: Number, default: 0 },
}, opts));

const sceneSchema = new Schema({
  title: { type: String, default: '', maxlength: 200 },
  narration: { type: String, default: '', maxlength: 4000 },
  speaker: { type: String, default: 'Narrator', maxlength: 60 },
  voice: { type: String, default: 'Asha', maxlength: 60 },
  /** A recording from the AI Voice Studio, and the narration it says. It is used in place of `voice` until the narration changes. */
  take: { type: String, default: '', maxlength: 80 },
  takeText: { type: String, default: '', maxlength: 4000 },
  art: String,
  shows: { type: String, default: '', maxlength: 1000 },
  cast: { type: String, default: '', maxlength: 300 },
  place: { type: String, default: '', maxlength: 200 },
  sound: { type: String, default: '', maxlength: 300 },
  camera: { type: String, default: '', maxlength: 300 },
  durationSec: { type: Number, default: 8, min: 1, max: 3600 },
});

const videoSchema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 100 },
  channel: { ...ref('Channel'), required: true, index: true },
  note: { type: String, maxlength: 500 },
  /** Versions made with "Regenerate": the first video, the one this was made from, its number, and what should be different. */
  versionOf: { ...ref('Video'), index: true }, previous: ref('Video'), version: { type: Number, default: 1 }, change: { type: String, maxlength: 1000 },
  /** Regular characters the user wants in the story. Empty: the AI decides. */
  characters: [ref('Character')],
  type: { type: String, default: 'Short story' },
  format: { type: String, enum: ['long', 'short'], default: 'long' },
  durationSec: { type: Number, default: 0 },
  /** The writer decides the length from the topic. `durationSec` is 0 until the script exists. */
  autoLength: { type: Boolean, default: false },
  status: { type: String, enum: VIDEO_STATUS, default: 'draft', index: true },
  /** Uploaded or drawn picture (`/uploads/…`); empty until there is one. */
  art: { type: String, default: '' },
  language: { type: String, default: 'Hindi' },
  /** How characters and colours look, kept the same in every picture. */
  design: { type: String, default: '', maxlength: 1500 },
  setup: {
    style: { type: String, default: 'Storybook' },
    voice: { type: String, default: 'Asha · Hindi' },
    captions: { type: String, default: 'On' },
    /** The colour mood of the finished video. */
    grade: { type: String, enum: [...MOODS], default: 'none' },
    /** Who speaks: the simple studio voices, or the AI Voice Studio with feelings and a voice for each character. */
    speech: { type: String, enum: ['simple', 'feeling'], default: 'simple' },
  },
  mix: {
    voice: { type: Number, default: 100, min: 0, max: 100 },
  },
  scenes: { type: [sceneSchema], validate: [(v) => v.length <= 60, 'A video can have up to 60 scenes'] },
  /** Contradictions the story check left in the script. Missing: it was not checked. `old`: the script was changed since. */
  continuity: { type: new Schema({ at: Date, old: Boolean, found: [{ _id: false, scenes: [Schema.Types.ObjectId], earlier: Boolean, problem: { type: String, maxlength: 400 } }] }, { _id: false }), default: undefined },
  /** Whether the characters look the same in the pictures, 0 to 100 for each. Missing: not compared. `print` tells whether the pictures or looks were changed since. */
  likeness: { type: new Schema({ at: Date, by: String, skipped: Number, print: String, people: [{ _id: false, name: { type: String, maxlength: 100 }, score: Number, scenes: [{ _id: false, scene: Schema.Types.ObjectId, seen: { type: String, enum: ['yes', 'no', 'unclear'] }, score: Number, off: Boolean, note: { type: String, maxlength: 400 } }] }] }, { _id: false }), default: undefined },
  /** How many of the seven stages (Script…Publish) are done. */
  stage: { type: Number, default: 0, min: 0, max: 7 },
  changed: { type: Boolean, default: false },
  changeNote: String,
  error: { title: String, detail: String },
  description: { type: String, default: '', maxlength: 5000 },
  tags: { type: [String], default: [] },
  category: { type: String, default: 'Education' },
  visibility: { type: String, enum: VISIBILITY, default: 'private' },
  scheduledAt: Date,
  audience: { type: String, enum: ['Made for kids', 'Not made for kids'], default: 'Not made for kids' },
  thumbnails: [{ _id: false, art: String, label: String }],
  altTitles: [{ _id: false, title: String }],
  social: { reels: String, whatsapp: String },
  /** The rendered MP4, kept in server/.data/renders. */
  output: { file: String, bytes: Number, sec: Number, width: Number, height: Number, at: Date },
  /** The real YouTube video, once the user has uploaded it and pasted its link. */
  youtube: { id: String, url: String, title: String },
  views: { type: Number, default: 0 },
  publishedAt: Date,
  overnight: { state: { type: String, enum: ['watch', 'approved', 'rejected'] }, at: Date, reason: String },
  activity: [{ _id: false, at: Date, title: String, detail: String, status: String }],
  touchedAt: { type: Date, default: Date.now, index: true },
}, opts);
export const Video = model('Video', videoSchema);

export const Job = model('Job', new Schema({
  video: { ...ref('Video'), required: true, index: true },
  kind: { type: String, enum: ['script', 'produce'], required: true },
  status: { type: String, enum: ['waiting', 'running', 'done', 'cancelled', 'failed'], default: 'waiting', index: true },
  elapsedMs: { type: Number, default: 0 },
  /** Scripts only: an estimate for the progress bar. */
  durationMs: { type: Number, default: 0 },
  pct: { type: Number, default: 0 },
  left: Number,
  scenes: { type: Number, default: 8 },
  priority: { type: Number, default: 0 },
  overnight: { type: Boolean, default: false },
  /** What a render is doing now. */
  phase: { type: String, enum: ['Voice', 'Visuals', 'Render'] },
  scene: { type: Number, default: 0 },
  /** What it waits for, in words. */
  doing: String,
  note: String,
}, opts));

export const Series = model('Series', new Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  channel: { ...ref('Channel'), required: true },
  blurb: { type: String, maxlength: 300 },
  episodes: [ref('Video')],
  /** Regular characters who are chosen for each new episode. */
  cast: [ref('Character')],
}, opts));

const level = (value, min = 0, max = 100) => ({ type: Number, default: value, min, max });
/** How a line is spoken. The names of feelings and styles are in engines/speech/delivery.js. */
const delivery = {
  emotion: { type: String, enum: EMOTION_IDS, default: 'neutral' }, intensity: level(50), style: { type: String, enum: STYLE_IDS, default: 'normal' },
  speed: level(1, 0.6, 1.6), pitch: level(0, -6, 6), energy: level(50), strictness: level(50),
  /** What matters more when a saved voice shows a feeling: sounding like itself, or a strong feeling. */
  acting: { type: String, enum: ['voice', 'feeling'], default: 'voice' },
  accent: { type: String, maxlength: 80 }, instructions: { type: String, maxlength: 200 },
};

export const Character = model('Character', new Schema({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  /** Other spellings, separated by commas, such as the name in English letters. */
  aka: { type: String, maxlength: 120 },
  tagline: { type: String, maxlength: 120 },
  look: { type: String, maxlength: 600 },
  voice: { type: String, default: 'Asha · Hindi' },
  art: { type: String, default: '' },
  /** Figure, body, face, clothes, colours, manner and reference pictures. Videos and films read them from here. */
  dna: { type: new Schema(dnaFields, { _id: false }), default: undefined },
  /** How this character sounds in the AI Voice Studio, everywhere it speaks. */
  speech: { type: new Schema({ profile: ref('VoiceProfile'), ...delivery }, { _id: false }), default: undefined },
}, opts));

export const VoiceSample = model('VoiceSample', new Schema({
  name: { type: String, required: true, maxlength: 120 },
  url: { type: String, required: true },
  consentAt: { type: Date, required: true },
}, opts));

/** A voice for the AI Voice Studio: copied from a recording with permission, or designed from a description. The files are private. */
export const VoiceProfile = model('VoiceProfile', new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, default: '', maxlength: 400 },
  kind: { type: String, enum: ['cloned', 'designed'], required: true },
  status: { type: String, enum: ['making', 'ready', 'failed'], default: 'ready' },
  error: String,
  model: { type: String, default: 'voxcpm2' },
  language: { type: String, default: 'Hindi', maxlength: 40 },
  /** Designed voices: the description the model made it from. */
  design: { type: String, maxlength: 300 },
  starter: String,
  seed: { type: Number, default: 1 },
  /** The prepared recording the model copies, and for cloned voices the file as it was received. */
  file: String, original: String,
  sec: Number,
  info: { codec: String, rate: Number, channels: Number, sec: Number, levelDb: Number, noiseDb: Number, snrDb: Number, clippedPct: Number, silencePct: Number },
  advice: [String],
  consent: { at: Date, who: { type: String, enum: ['me', 'permission'] }, person: { type: String, maxlength: 80 }, statement: String },
}, opts));

const VOICE_STATES = ['queued', 'preparing', 'loading model', 'generating', 'processing audio', 'completed', 'failed', 'cancelled'];
const voiceLine = new Schema({
  speaker: { type: String, default: 'Narrator', maxlength: 60 }, character: ref('Character'), profile: ref('VoiceProfile'),
  /** For models with fixed voices. */
  voice: { type: String, maxlength: 60 },
  text: { type: String, required: true, maxlength: 20000 },
  ...delivery,
  pauseBefore: level(0, 0, 10), pauseAfter: level(0.35, 0, 10),
  gain: level(0, -20, 12), fadeIn: level(0, 0, 10), fadeOut: level(0, 0, 10), trimStart: level(0, 0, 3600), trimEnd: level(0, 0, 3600),
  seed: { type: Number, default: 1 },
  /** Who chose the feeling: the user, the AI, or simple rules. */
  by: { type: String, enum: ['you', 'ai', 'rules'], default: 'you' },
  scene: Schema.Types.ObjectId,
  status: { type: String, enum: ['waiting', 'done', 'failed'], default: 'waiting' }, error: String,
  /** `raw` is what the model made and stays as it is; `file` has the speed, pitch and cuts applied. */
  raw: String, file: String, sec: Number, rawSec: Number, at: Number,
  quality: { ok: Boolean, issues: [String], levelDb: Number, peakDb: Number, noiseDb: Number, silencePct: Number },
  made: { tookSec: Number, rtf: Number, tries: Number, parts: Number, peakVramGb: Number, ramGb: Number, loadSec: Number, device: String, at: Date },
});
/** One piece of work of the AI Voice Studio, and afterwards its entry in the history. Sounds are files; only their names are here. */
export const VoiceJob = model('VoiceJob', new Schema({
  title: { type: String, required: true, maxlength: 160 },
  kind: { type: String, enum: ['speech', 'dialogue', 'video', 'profile', 'preview'], required: true, index: true },
  state: { type: String, enum: VOICE_STATES, default: 'queued', index: true },
  /** What it is waiting for or doing, in words. */
  note: String, error: String,
  model: { type: String, required: true }, modelVersion: String,
  video: { ...ref('Video'), index: true }, profile: ref('VoiceProfile'),
  lines: { type: [voiceLine], validate: [(v) => v.length <= 400, 'A script can have up to 400 lines'] },
  /** Music and effects under the finished speech. */
  mix: { music: { sound: ref('VoiceSound'), volume: level(25), duck: { type: Boolean, default: true } }, effects: [{ _id: false, sound: ref('VoiceSound'), at: level(0, 0, 36000), volume: level(60) }], normalise: { type: Boolean, default: true } },
  output: { file: String, sec: Number, bytes: Number, at: Date },
  /** A video's scenes: one recording for each. */
  scenes: [{ _id: false, scene: Schema.Types.ObjectId, number: Number, text: String, file: String, sec: Number, sent: Date }],
  sendWhenDone: { type: Boolean, default: false },
  /** Started by "Produce video", which waits for it. */
  auto: { type: Boolean, default: false },
  priority: { type: Number, default: 0 },
  /** The same request while the first still waits gives the first one back. */
  key: { type: String, index: true },
  steps: [{ _id: false, agent: String, at: Date, note: String, ok: { type: Boolean, default: true } }],
  queuedAt: { type: Date, default: Date.now }, waitedSec: Number, startedAt: Date, finishedAt: Date, restarts: { type: Number, default: 0 },
}, opts));

/** Music and sound effects for the audio editor. */
export const VoiceSound = model('VoiceSound', new Schema({
  name: { type: String, required: true, maxlength: 120 }, kind: { type: String, enum: ['music', 'effect'], default: 'music' }, file: { type: String, required: true }, sec: Number,
}, opts));

/** The user's own words for a file or a character. `key` names it in the list of files (features/assets). */
export const AssetTag = model('AssetTag', new Schema({
  key: { type: String, required: true, unique: true, maxlength: 300 }, tags: { type: [String], default: [] },
}, opts));

export const Idea = model('Idea', new Schema({
  kind: { type: String, enum: ['idea', 'research'], required: true, index: true },
  title: { type: String, required: true, maxlength: 200 },
  why: String,
  channel: ref('Channel'),
  format: { type: String, enum: ['long', 'short'], default: 'long' },
  source: String,
  art: String,
  date: Date,
  saved: { type: Boolean, default: false },
  status: { type: String, enum: ['open', 'dismissed', 'used'], default: 'open' },
}, opts));

export const Plan = model('Plan', new Schema({
  channel: { ...ref('Channel'), required: true, unique: true },
  /** Publishing days, Monday is 0. */
  shortsDays: { type: [Number], default: [1, 3] },
  longDays: { type: [Number], default: [5] },
  time: { type: String, default: '18:30' },
  /** Monday of the last week that has its slots, and a counter that notices two changes at once. */
  through: String,
  rev: Number,
  items: [{ date: String, kind: { type: String, enum: ['short', 'long'] }, video: ref('Video') }],
}, opts));

/** A public video on a linked YouTube channel, as YouTube's own feed reports it. */
export const YtVideo = model('YtVideo', new Schema({
  channel: { ...ref('Channel'), required: true, index: true },
  ytId: { type: String, required: true },
  title: String,
  thumb: String,
  publishedAt: Date,
  views: { type: Number, default: 0 },
  likes: Number,
  seenAt: Date,
  /** Read once from the public page and the thumbnail (engines/youtube.js). Missing: not known yet. Light, colour and warmth go from 0 to 1, warmth from -1. */
  short: Boolean, durationSec: Number, look: { type: new Schema({ light: Number, colour: Number, warm: Number, at: Date }, { _id: false }), default: undefined },
  tries: Number,
}, opts).index({ channel: 1, ytId: 1 }, { unique: true }));

/** Public view count of one video at the last check of each day; differences give views per day. */
export const ViewCount = model('ViewCount', new Schema({
  channel: { ...ref('Channel'), required: true },
  ytId: { type: String, required: true },
  day: { type: String, required: true },
  views: { type: Number, required: true },
}).index({ channel: 1, day: 1, ytId: 1 }, { unique: true }));

/** Somebody else's public channel, followed for one channel of the user. Only its public list is read. */
export const Rival = model('Rival', new Schema({
  channel: { ...ref('Channel'), required: true },
  youtube: { id: { type: String, required: true }, url: String },
  handle: String, title: String, lastSync: Date, error: String,
}, opts).index({ channel: 1, 'youtube.id': 1 }, { unique: true }));
/** Kept apart from YtVideo, so that other people's views never count as the user's. */
export const RivalVideo = model('RivalVideo', new Schema({
  rival: { ...ref('Rival'), required: true },
  ytId: { type: String, required: true },
  title: String, thumb: String, publishedAt: Date, views: { type: Number, default: 0 }, likes: Number, short: Boolean, seenAt: Date,
}, opts).index({ rival: 1, ytId: 1 }, { unique: true }));

/** Never starts with a dash: it is passed to a command. */
const MODEL_NAME = [/^$|^\w[\w.:/[\]-]{0,79}$/, 'That is not a model name'];
export const Settings = model('Settings', new Schema({
  key: { type: String, default: 'studio', unique: true },
  ideaRun: { on: { type: Boolean, default: false }, time: { type: String, default: '07:30' }, last: String },
  overnight: {
    on: { type: Boolean, default: true },
    from: { type: String, default: '22:30' },
    to: { type: String, default: '06:00' },
    phone: { type: String, default: '' },
  },
  /** Which AI writes and draws. An empty model is the AI's default; `fallback` tries the other AI when the chosen one cannot work. */
  ai: {
    writing: { engine: { type: String, enum: ['claude', 'codex'], default: 'claude' }, model: { type: String, default: '', match: MODEL_NAME } },
    pictures: { engine: { type: String, enum: ['same', 'claude', 'codex'], default: 'same' }, model: { type: String, default: '', match: MODEL_NAME } },
    effort: { type: String, enum: ['auto', 'low', 'medium', 'high'], default: 'auto' },
    fallback: { type: Boolean, default: false },
    /** Look up the claims of AI studio scripts on the web. Off until the user turns it on, because it sends search words to the internet. */
    research: { type: Boolean, default: false },
    /** Compare the characters in the pictures and clips of AI studio films. Off until the user turns it on, because it sends the pictures to the AI. */
    compare: { type: Boolean, default: false },
  },
  films: {
    /** Photographed ground, bark, rock, wood and walls from Poly Haven in new 3D films. Loaded once, about 9 MB. */
    surfaces: { type: Boolean, default: true },
  },
  brand: {
    name: { type: String, default: 'Content Studio', maxlength: 60 },
    mark: { type: String, default: '', maxlength: 60 },
    colors: { type: [String], default: ['#397BFF', '#A78BFA'] },
  },
  voiceStudio: {
    model: { type: String, enum: ['voxcpm2', 'supertonic3'], default: 'voxcpm2' },
    /** Who reads lines that belong to no character. */
    narrator: ref('VoiceProfile'),
    /** Steps of the sound model: more are slower and a little cleaner. */
    steps: { type: Number, default: 10, min: 4, max: 30 },
    idleMin: { type: Number, default: 3, min: 0, max: 60 },
    pause: { type: Number, default: 0.35, min: 0, max: 3 },
    useAi: { type: Boolean, default: true },
    /** New videos and films start with these voices, when the model is installed. */
    forNew: { type: Boolean, default: true },
  },
  pronunciation: { type: [{ _id: false, word: String, say: String }], default: [] },
  protection: {
    gpuLimit: { type: Number, default: 83, min: 50, max: 100 },
    minDiskGb: { type: Number, default: 20, min: 1, max: 10000 },
    pauseOnBattery: { type: Boolean, default: true },
    requireReview: { type: Boolean, default: true },
  },
  backup: { time: { type: String, default: '03:00' }, last: Date, file: String, /** Why the files are not in the last one. */ problem: String, /** The last time a backup was put back on trial. */ checked: { file: String, at: Date, ok: Boolean } },
  appearance: { theme: { type: String, default: 'dark' }, accent: { type: String, default: 'blue' } },
}, opts));

const stored = () => Settings.findOne({ key: 'studio' });
/** The first call makes the record. When two calls do so at once, the later one uses the earlier one's. */
export const settings = async () => (await stored()) ?? Settings.create({ key: 'studio' }).catch((e) => { if (e.code === 11000) return stored(); throw e; });
