import { Router } from 'express';
import { Channel, Idea, Plan, Series, Video, ViewCount, YtVideo } from '../models.js';
import { HttpError, must, pick } from '../lib.js';
import { YouTubeError, resolveChannel, syncChannel } from '../youtube.js';

const r = Router();
const FIELDS = ['name', 'handle', 'blurb', 'art', 'brief', 'defaultType', 'look', 'sound', 'defaultVisibility', 'madeForKids'];
const load = async (id) => must(await Channel.findById(id), 'Channel');
function fields(body) {
  const f = pick(body, FIELDS);
  if (f.name !== undefined && !String(f.name).trim()) throw new HttpError(400, 'Give the channel a name');
  if (f.art && !/^\/uploads\/[\w-]+\.\w+$/.test(f.art)) throw new HttpError(400, 'Upload the picture first');
  return f;
}

/** Channels with the number of studio videos in each. */
r.get('/channels', async (req, res) => {
  const [channels, counts, covers] = await Promise.all([
    Channel.find().sort('order createdAt').lean(),
    Video.aggregate([{ $group: { _id: '$channel', videos: { $sum: 1 }, published: { $sum: { $cond: [{ $eq: ['$status', 'published'] }, 1, 0] } }, review: { $sum: { $cond: [{ $eq: ['$status', 'review'] }, 1, 0] } } } }]),
    Video.aggregate([{ $match: { art: { $nin: ['', null] } } }, { $sort: { touchedAt: -1 } }, { $group: { _id: '$channel', art: { $first: '$art' } } }]),
  ]);
  const by = new Map(counts.map((c) => [String(c._id), c]));
  const cover = new Map(covers.map((c) => [String(c._id), c.art]));
  // `cover` is the newest video's picture, shown while the channel has no picture of its own.
  res.json(channels.map((c) => ({ ...c, cover: cover.get(String(c._id)) ?? '', videos: 0, published: 0, review: 0, ...pick(by.get(String(c._id)) ?? {}, ['videos', 'published', 'review']) })));
});
r.post('/channels', async (req, res) => {
  const body = fields({ ...req.body, name: req.body?.name ?? '' });
  const last = await Channel.findOne().sort('-order').select('order');
  res.status(201).json(await Channel.create({ ...body, order: last ? last.order + 1 : 0 }));
});
r.get('/channels/:id', async (req, res) => res.json(await load(req.params.id)));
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
