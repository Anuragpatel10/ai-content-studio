/** Public YouTube numbers of the linked channels, and what works on them. */
import { Channel, ViewCount, YtVideo } from '../../core/models.js';
import { dayKey } from '../../core/lib.js';

const sum = (l) => l.reduce((a, b) => a + b, 0);
const median = (l) => { const s = [...l].sort((a, b) => a - b); const m = s.length >> 1; return s.length ? Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
const url = (v) => `https://www.youtube.com/watch?v=${v.ytId}`;

/** Linked channels, and the videos each had in its public list at the last check. */
async function latest(id) {
  const channels = await Channel.find({ connected: true }).sort('order createdAt').select('name lastSync youtube').lean();
  const chosen = typeof id === 'string' && id ? channels.filter((c) => String(c._id) === id) : channels;
  const lists = await Promise.all(chosen.map((c) => (c.lastSync ? YtVideo.find({ channel: c._id, seenAt: c.lastSync }).sort('-publishedAt').lean() : [])));
  return { channels, chosen, lists };
}

/** Views gained between daily checks. Only videos counted at both ends, or published in between, are compared. */
export function gains(counts, videos) {
  const published = new Map(videos.map((v) => [v.ytId, dayKey(v.publishedAt)]));
  const days = new Map();
  for (const c of counts) { if (!days.has(c.day)) days.set(c.day, new Map()); days.get(c.day).set(c.ytId, c.views); }
  const order = [...days.keys()].sort();
  return order.slice(1).map((to, i) => {
    const from = order[i];
    let views = 0;
    for (const [id, n] of days.get(to)) {
      if (days.get(from).has(id)) views += n - days.get(from).get(id);
      else if (published.get(id) > from) views += n; // new since the last check; same-day uploads are ambiguous
    }
    return { from, to, views };
  });
}

/** Totals, views per day and the videos, for one channel or all. */
export async function analytics(channel) {
  const { channels, chosen, lists } = await latest(channel);
  if (!chosen.length) return { connected: false, channels };
  const videos = lists.flatMap((l, i) => l.map((v) => ({ _id: v._id, ytId: v.ytId, url: url(v), title: v.title, thumb: v.thumb, publishedAt: v.publishedAt, views: v.views, likes: v.likes, channel: { _id: chosen[i]._id, name: chosen[i].name } })))
    .sort((a, b) => b.publishedAt - a.publishedAt);
  const from = new Date(); from.setDate(from.getDate() - 30);
  const perDay = new Map();
  for (const c of chosen) {
    const [counts, all] = await Promise.all([ViewCount.find({ channel: c._id, day: { $gte: dayKey(from) } }).lean(), YtVideo.find({ channel: c._id }).select('ytId publishedAt').lean()]);
    for (const g of gains(counts, all)) {
      const at = perDay.get(g.to);
      perDay.set(g.to, at ? { from: g.from < at.from ? g.from : at.from, to: g.to, views: at.views + g.views } : g);
    }
  }
  const weekdays = Array(7).fill(0);
  for (const v of videos) weekdays[(v.publishedAt.getDay() + 6) % 7]++;
  const views = videos.map((v) => v.views);
  const likes = videos.filter((v) => v.likes !== undefined);
  return {
    connected: true, channels, checkedAt: chosen.map((c) => c.lastSync).filter(Boolean).sort((a, b) => a - b)[0] ?? null,
    errors: chosen.filter((c) => c.youtube?.error).map((c) => ({ channel: c.name, error: c.youtube.error })),
    totals: { videos: videos.length, views: sum(views), median: median(views), likes: likes.length ? sum(likes.map((v) => v.likes)) : null },
    gained: [...perDay.values()].sort((a, b) => a.to.localeCompare(b.to)), weekdays,
    best: [...videos].sort((a, b) => b.views - a.views).slice(0, 5), videos,
  };
}

const ENOUGH = 5;
/** What works: a channel's own videos that beat its usual views. Needs a few videos to mean anything. */
export async function patterns(channel) {
  const { chosen, lists } = await latest(channel);
  return { connected: chosen.length > 0, enough: ENOUGH, channels: chosen.map((c, i) => {
    const l = lists[i];
    const usual = median(l.map((v) => v.views));
    const top = l.length < ENOUGH || !usual ? [] : l.filter((v) => v.views > usual).sort((a, b) => b.views - a.views).slice(0, 5)
      .map((v) => ({ ytId: v.ytId, url: url(v), title: v.title, thumb: v.thumb, views: v.views, publishedAt: v.publishedAt, times: Math.round((v.views / usual) * 10) / 10 }));
    return { channel: { _id: c._id, name: c.name }, basedOn: l.length, median: usual, checkedAt: c.lastSync ?? null, top };
  }) };
}
