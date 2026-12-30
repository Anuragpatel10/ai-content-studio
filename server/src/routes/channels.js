import { Router } from 'express';
import { Channel, Idea, Plan, Series, Video, ViewCount, YtVideo } from '../models.js';
import { HttpError, dayKey, must, pick } from '../lib.js';
import { WriterError } from '../ai.js';
import { writeBrief } from '../writer.js';
import { YouTubeError, resolveChannel, syncChannel } from '../youtube.js';

const r = Router();
const FIELDS = ['name', 'handle', 'blurb', 'art', 'brief', 'defaultType', 'defaultStyle', 'defaultVoice', 'look', 'defaultVisibility', 'madeForKids'];
const load = async (id) => must(await Channel.findById(id), 'Channel');
function fields(body) {
  const f = pick(body, FIELDS);
  if (f.name !== undefined && !String(f.name).trim()) throw new HttpError(400, 'Give the channel a name');
  if (f.art && !/^\/uploads\/[\w-]+\.\w+$/.test(f.art)) throw new HttpError(400, 'Upload the picture first');
  return f;
}

const COUNTS = ['videos', 'published', 'review', 'ready', 'failed', 'busy'];
const tally = (...status) => ({ $sum: { $cond: [{ $in: ['$status', status] }, 1, 0] } });
/** Channels with what the studio has for each: video counts, the newest picture and the next planned video. */
async function overview(channels) {
  const own = { channel: { $in: channels.map((c) => c._id) } };
  const [counts, covers, plans] = await Promise.all([
    Video.aggregate([{ $match: own }, { $group: { _id: '$channel', videos: { $sum: 1 }, published: tally('published'), review: tally('review'), ready: tally('ready'), failed: tally('failed'), busy: tally('writing', 'working') } }]),
    Video.aggregate([{ $match: { ...own, art: { $nin: ['', null] } } }, { $sort: { touchedAt: -1 } }, { $group: { _id: '$channel', art: { $first: '$art' } } }]),
    Plan.find(own).populate('items.video', 'title status').lean(),
  ]);
  const of = (list, c, key = '_id') => list.find((x) => String(x[key]) === String(c._id));
  return channels.map((c) => {
    const plan = of(plans, c, 'channel');
    const next = plan?.items.filter((i) => i.date >= dayKey() && i.video && i.video.status !== 'published').sort((a, b) => a.date.localeCompare(b.date))[0];
    return {
      ...c, ...Object.fromEntries(COUNTS.map((k) => [k, of(counts, c)?.[k] ?? 0])),
      cover: of(covers, c)?.art ?? '', // shown while the channel has no picture of its own
      next: next ? { date: next.date, time: plan.time, title: next.video.title, video: next.video._id } : null,
    };
  });
}
r.get('/channels', async (req, res) => res.json(await overview(await Channel.find().sort('order createdAt').lean())));
r.post('/channels', async (req, res) => {
  const body = fields({ ...req.body, name: req.body?.name ?? '' });
  const last = await Channel.findOne().sort('-order').select('order');
  res.status(201).json(await Channel.create({ ...body, order: last ? last.order + 1 : 0 }));
});
r.get('/channels/:id', async (req, res) => {
  const c = (await load(req.params.id)).toObject();
  const own = { channel: c._id };
  const [[seen], recent, series, public_] = await Promise.all([
    overview([c]),
    Video.find(own).sort('-touchedAt').limit(4).select('title art status format durationSec touchedAt'),
    Series.countDocuments(own),
    YtVideo.aggregate([{ $match: own }, { $group: { _id: null, videos: { $sum: 1 }, views: { $sum: '$views' } } }]),
  ]);
  res.json({ ...seen, recent, series, public: c.connected ? pick(public_[0] ?? { videos: 0, views: 0 }, ['videos', 'views']) : null });
});
/** Draft a brief with the AI from what is on screen, saved or not. Nothing is stored. */
r.post('/channels/:id/brief', async (req, res) => {
  const c = await load(req.params.id);
  const stop = new AbortController();
  res.on('close', () => stop.abort()); // the page was closed: do not keep the AI running
  const titles = (await Video.find({ channel: c._id }).sort('-touchedAt').limit(10).select('title')).map((v) => v.title);
  try {
    res.json({ brief: await writeBrief({ ...c.toObject(), ...pick(req.body, ['name', 'blurb', 'brief', 'defaultType', 'madeForKids']), titles, signal: stop.signal }) });
  } catch (e) {
    if (!stop.signal.aborted) throw e instanceof WriterError ? new HttpError(502, e.message) : e;
  }
});
r.patch('/channels/:id', async (req, res) => res.json(await (await load(req.params.id)).set(fields(req.body)).save()));
r.delete('/channels/:id', async (req, res) => {
  const c = await load(req.params.id);
  const n = await Video.countDocuments({ channel: c._id });
  if (n) throw new HttpError(409, `${c.name} still has ${n} ${n === 1 ? 'video' : 'videos'}. Delete them first.`);
  const own = { channel: c._id };
  await Promise.all([Plan.deleteMany(own), Series.deleteMany(own), YtVideo.deleteMany(own), ViewCount.deleteMany(own), Idea.updateMany(own, { $unset: { channel: 1 } })]);
  await c.deleteOne();
  res.json({ ok: true });
});

const forget = (c) => Promise.all([YtVideo.deleteMany({ channel: c._id }), ViewCount.deleteMany({ channel: c._id })]);

/** Link a public YouTube channel and read its numbers. Nothing on YouTube changes. */
r.post('/channels/:id/youtube', async (req, res) => {
  const c = await load(req.params.id);
  let found;
  try { found = await resolveChannel(req.body?.url); } catch (e) { throw e instanceof YouTubeError ? new HttpError(400, e.message) : e; }
  const other = await Channel.findOne({ _id: { $ne: c._id }, 'youtube.id': found.id });
  if (other) throw new HttpError(409, `That YouTube channel is already linked to ${other.name}`);
  if (c.youtube?.id !== found.id) await forget(c);
  c.set({ connected: true, lastSync: undefined, youtube: { id: found.id, url: found.url }, ...(!c.handle && found.handle && { handle: found.handle }) });
  await c.save();
  const out = await syncChannel(c);
  // An address that never gave a video list is not worth keeping as a link.
  if (out?.youtube?.error) {
    await forget(c);
    await Channel.updateOne({ _id: c._id }, { $set: { connected: false }, $unset: { youtube: 1, lastSync: 1 } });
    throw new HttpError(502, out.youtube.error);
  }
  res.json(out);
});
r.post('/channels/:id/sync', async (req, res) => {
  const c = await load(req.params.id);
  if (!c.connected) throw new HttpError(409, `Link ${c.name} to YouTube first`);
  const out = must(await syncChannel(c), 'Channel');
  if (out.youtube?.error) throw new HttpError(502, out.youtube.error);
  res.json(out);
});
r.delete('/channels/:id/youtube', async (req, res) => {
  const c = await load(req.params.id);
  c.set({ connected: false, lastSync: undefined, youtube: undefined });
  await c.save();
  await forget(c);
  res.json(c);
});

export default r;
