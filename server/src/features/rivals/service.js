/**
 * Public channels of others, followed for one channel of the user: which of their videos do unusually well, which topics do well on
 * several of them now, and which of those the user has not made. Only public titles and view counts are used.
 */
import { Channel, Rival, RivalVideo, Video, YtVideo } from '../../core/models.js';
import { HttpError, must } from '../../core/lib.js';
import { YouTubeError, resolveChannel, syncRival } from '../../engines/youtube.js';
import { SIDE, judge, one, scored, stillPublic, topics, wordsOf } from '../analytics/works.js';

const DAY = 864e5;
/** Followed channels per channel, videos before a channel is measured, and the days that count as "now". */
export const MOST = 8; export const FEW = 5; export const NOW = 90;
const text = (x) => (typeof x === 'string' ? x : '');
const channelOf = async (id) => must(await Channel.findById(text(id)), 'Channel');

/** `rivals`: [{ _id, title, videos }]. `mine`: the titles of the user's own channel. */
export function study(rivals, mine, now = new Date()) {
  // Each video is measured against its own channel, so a big channel does not win by its size.
  const pool = rivals.flatMap((r) => { const { l, scores } = scored(r.videos); return l.length < FEW ? [] : l.map((v) => ({ ...v, by: r, score: scores.get(v) })); }).filter((v) => now - v.publishedAt < NOW * DAY);
  const card = (v) => ({ ytId: v.ytId, title: v.title, thumb: v.thumb, views: v.views, publishedAt: v.publishedAt, short: v.short, times: one(v.score), by: v.by.title, url: `https://www.youtube.com/watch?v=${v.ytId}` });
  const ranked = [...pool].sort((a, b) => b.score - a.score);
  const own = mine.map(wordsOf);
  // A word on only one channel is mostly its name or its series.
  const shared = topics(pool.map((v) => v.title ?? ''), 200).map((t) => ({ words: t.words, yes: pool.filter((_, i) => t.at.has(i)), no: pool.filter((_, i) => !t.at.has(i)) })).filter((t) => new Set(t.yes.map((v) => v.by)).size > 1 && t.no.length >= SIDE).slice(0, 60);
  const rank = { clear: 0, hint: 1, none: 2 };
  const found = shared.map(({ words, yes, no }) => {
    const { times, sure } = judge(yes.map((v) => v.score), no.map((v) => v.score), shared.length); const parts = words.split(' ');
    return { words, videos: yes.length, others: no.length, channels: new Set(yes.map((v) => v.by)).size, times: one(times), sure, mine: own.filter((w) => parts.every((x) => w.has(x))).length, examples: [...yes].sort((a, b) => b.score - a.score).slice(0, 3).map(card) };
  }).sort((a, b) => rank[a.sure] - rank[b.sure] || b.times - a.times);
  return { measured: pool.length, hits: ranked.filter((v) => v.score >= 1.5).slice(0, 8).map(card), topics: found };
}

export async function look(id) {
  const c = await channelOf(id);
  const [list, made, seen] = await Promise.all([Rival.find({ channel: c._id }).sort('createdAt').lean(), Video.find({ channel: c._id }).distinct('title'), YtVideo.find({ channel: c._id }).distinct('title')]);
  const all = await RivalVideo.find({ rival: { $in: list.map((r) => r._id) } }).sort('-publishedAt').lean();
  const rivals = list.map((r) => ({ ...r, videos: stillPublic(all.filter((v) => String(v.rival) === String(r._id)), r.lastSync).kept }));
  return {
    most: MOST, few: FEW, days: NOW, own: new Set([...made, ...seen]).size,
    rivals: rivals.map((r) => ({ _id: r._id, title: r.title || r.handle || r.youtube.id, url: r.youtube.url, lastSync: r.lastSync ?? null, error: r.error ?? '', videos: r.videos.length, measured: scored(r.videos).l.length, lastAt: r.videos[0]?.publishedAt ?? null })),
    ...study(rivals, [...new Set([...made, ...seen])]),
  };
}

/** Follow a public channel. Nothing on YouTube changes, and its owner is not told. */
export async function follow({ channel, url } = {}) {
  const c = await channelOf(channel);
  if ((await Rival.countDocuments({ channel: c._id })) >= MOST) throw new HttpError(409, `You can follow ${MOST} channels for ${c.name}. Remove one first.`);
  let found;
  try { found = await resolveChannel(text(url)); } catch (e) { throw e instanceof YouTubeError ? new HttpError(400, e.message) : e; }
  const own = await Channel.findOne({ 'youtube.id': found.id });
  if (own) throw new HttpError(409, `That is your own channel ${own.name}. Its numbers are under Analytics.`);
  let r;
  try { r = await Rival.create({ channel: c._id, youtube: { id: found.id, url: found.url }, handle: found.handle }); } catch (e) { throw e.code === 11000 ? new HttpError(409, 'You already follow that channel') : e; }
  const out = await syncRival(r);
  if (!out) throw new HttpError(409, 'The channel was removed meanwhile');
  if (out.error) { await unfollow(r._id); throw new HttpError(502, out.error); } // an address that never gave a list is not kept
  return out;
}

/** Read the lists again now. Says what failed and keeps the old numbers. */
export async function check(channel) {
  const c = await channelOf(channel); const out = [];
  for (const r of await Rival.find({ channel: c._id })) out.push(await syncRival(r));
  const bad = out.filter((r) => r?.error);
  if (bad.length && bad.length === out.length) throw new HttpError(502, bad[0].error);
  return { checked: out.length - bad.length, failed: bad.length };
}

export async function unfollow(id) {
  const r = must(await Rival.findByIdAndDelete(id), 'Channel');
  await RivalVideo.deleteMany({ rival: r._id });
}
