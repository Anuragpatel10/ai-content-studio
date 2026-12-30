/** The Ideas page: ideas that are kept, and asking for more. How the AI and YouTube are asked is in finder.js. */
import { Channel, Idea, Series, settings } from '../../models.js';
import { HttpError, must, pick } from '../../lib.js';
import { WriterError } from '../../ai.js';
import { upcoming } from '../../festivals.js';
import * as finder from './finder.js';

export { searches } from './finder.js';

const SOURCES = ['YouTube search', 'Your channel', 'Research'];
const text = (x) => (typeof x === 'string' ? x : '');
const channelOf = async (id) => must(await Channel.findById(id), 'Channel');
/** Messages from the writer are fit to show, so pass them on. */
const viaAi = async (work) => { try { return await work; } catch (e) { throw e instanceof WriterError ? new HttpError(502, e.message) : e; } };

export async function listIdeas({ kind, status, saved } = {}) {
  const k = ['idea', 'research', 'date'].includes(kind) ? kind : 'idea';
  const st = ['dismissed', 'used'].includes(status) ? status : 'open';
  const s = await settings();
  const items = k === 'date' ? upcoming()
    : await Idea.find({ kind: k, status: st, ...(saved && { saved: true }) }).sort('-createdAt').populate('channel', 'name');
  return { items, run: s.ideaRun, running: finder.ideasRunning() };
}

/** Keep an idea. One that is already open is saved instead of added again. */
export async function addIdea(input = {}) {
  const { title, why, channel, format, source } = input;
  if (!text(title).trim()) throw new HttpError(400, 'Write the idea first');
  if (channel) await channelOf(channel);
  const kind = input.kind === 'research' ? 'research' : 'idea';
  const old = await Idea.findOne({ kind, title: title.trim(), status: 'open' });
  if (old) return { idea: await old.set({ saved: true }).save(), isNew: false };
  const idea = await Idea.create({
    kind, title: title.trim(), saved: true, why: text(why).trim().slice(0, 500), channel: channel || undefined,
    format: format === 'short' ? 'short' : 'long', source: SOURCES.includes(source) ? source : 'You',
  });
  return { idea, isNew: true };
}

export async function changeIdea(id, input) {
  const i = must(await Idea.findById(id), 'Idea');
  i.set(pick(input, ['status', 'title', 'why', 'saved', 'format']));
  if (typeof i.title === 'string') i.title = i.title.trim();
  if (i.why) i.why = i.why.slice(0, 500);
  if (input?.channel !== undefined) i.channel = input.channel ? (await channelOf(input.channel))._id : undefined;
  return i.save();
}

export const deleteIdea = async (id) => { must(await Idea.findByIdAndDelete(id), 'Idea'); };

/** Ask the AI for new ideas. Returns how many were added. */
export async function findIdeas({ channel, about, format, count } = {}) {
  return (await viaAi(finder.runIdeas({ channelId: text(channel) || undefined, about: text(about), format, count }))).length;
}

/** Ask the AI what the next episode of a series could be. */
export async function suggestEpisode(seriesId) {
  const s = must(await Series.findById(seriesId).populate('channel').populate('episodes', 'title scenes.narration'), 'Series');
  must(s.channel, 'Channel');
  return { ...(await viaAi(finder.nextEpisode(s))), channel: s.channel._id };
}
