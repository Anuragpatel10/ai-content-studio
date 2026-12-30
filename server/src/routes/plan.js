import { Router } from 'express';
import { Channel, Idea, Job, Series, Settings, Video, settings } from '../models.js';
import { HttpError, TIME, dayKey, inWindow, must, pick } from '../lib.js';
import { describe } from '../worker.js';
import { WriterError } from '../ai.js';
import { ideasRunning, nextEpisode, runIdeas, searches } from '../ideas.js';
import { upcoming } from '../festivals.js';
import { addSlot, changeSlot, fillPlan, getPlan, removeSlot, saveRhythm } from '../planner.js';

const r = Router();

/** Messages from the writer are fit to show, so pass them on. */
const viaAi = async (work) => { try { return await work; } catch (e) { throw e instanceof WriterError ? new HttpError(502, e.message) : e; } };

r.get('/ideas', async (req, res) => {
  const kind = ['idea', 'research', 'date'].includes(req.query.kind) ? req.query.kind : 'idea';
  const status = ['dismissed', 'used'].includes(req.query.status) ? req.query.status : 'open';
  const s = await settings();
  const items = kind === 'date' ? upcoming()
    : await Idea.find({ kind, status, ...(req.query.saved === '1' && { saved: true }) }).sort('-createdAt').populate('channel', 'name');
  res.json({ items, run: s.ideaRun, running: ideasRunning() });
});
const SOURCES = ['YouTube search', 'Your channel', 'Research'];
r.post('/ideas', async (req, res) => {
  const { title, why, channel, format, source } = req.body ?? {};
  if (typeof title !== 'string' || !title.trim()) throw new HttpError(400, 'Write the idea first');
  if (channel) must(await Channel.findById(channel), 'Channel');
  const kind = req.body.kind === 'research' ? 'research' : 'idea';
  const old = await Idea.findOne({ kind, title: title.trim(), status: 'open' });
  if (old) return res.json(await old.set({ saved: true }).save());
  return res.status(201).json(await Idea.create({
    kind, title: title.trim(), saved: true, why: typeof why === 'string' ? why.trim().slice(0, 500) : '', channel: channel || undefined,
    format: format === 'short' ? 'short' : 'long', source: SOURCES.includes(source) ? source : 'You',
  }));
});
r.post('/ideas/run', async (req, res) => {
  const channelId = typeof req.body?.channel === 'string' && req.body.channel ? req.body.channel : undefined;
  const { about, format, count } = req.body ?? {};
  res.json({ added: (await viaAi(runIdeas({ channelId, about: typeof about === 'string' ? about : '', format, count }))).length });
});
r.patch('/ideas/:id', async (req, res) => {
  const i = must(await Idea.findById(req.params.id), 'Idea');
  i.set(pick(req.body, ['status', 'title', 'why', 'saved', 'format']));
  if (typeof i.title === 'string') i.title = i.title.trim();
  if (i.why) i.why = i.why.slice(0, 500);
  if (req.body?.channel !== undefined) i.channel = req.body.channel ? must(await Channel.findById(req.body.channel), 'Channel')._id : undefined;
  res.json(await i.save());
});
r.delete('/ideas/:id', async (req, res) => { must(await Idea.findByIdAndDelete(req.params.id), 'Idea'); res.json({ ok: true }); });
r.get('/searches', async (req, res) => res.json({ items: await searches(typeof req.query.q === 'string' ? req.query.q : '') }));
r.get('/series/:id/suggest', async (req, res) => {
  const s = must(await Series.findById(req.params.id).populate('channel').populate('episodes', 'title scenes.narration'), 'Series');
  must(s.channel, 'Channel');
  res.json({ ...(await viaAi(nextEpisode(s))), channel: s.channel._id });
});

/* ---- Launch plan ---- */
const channelOf = async (req) => must(await Channel.findById(req.params.channel), 'Channel')._id;
const isDays = (l) => Array.isArray(l) && l.every((d) => Number.isInteger(d) && d >= 0 && d <= 6);

r.get('/plans/:channel', async (req, res) => res.json(await getPlan(await channelOf(req))));
r.put('/plans/:channel', async (req, res) => {
  const body = pick(req.body, ['shortsDays', 'longDays', 'time']);
  if (body.time !== undefined && !TIME.test(body.time)) throw new HttpError(400, 'Use a time such as 18:30');
  for (const k of ['shortsDays', 'longDays']) {
    if (body[k] === undefined) continue;
    if (!isDays(body[k])) throw new HttpError(400, 'Pick valid days');
    body[k] = [...new Set(body[k])].sort();
  }
  res.json(await saveRhythm(await channelOf(req), body));
});
r.post('/plans/:channel/fill', async (req, res) => res.json(await fillPlan(await channelOf(req))));
r.post('/plans/:channel/slots', async (req, res) => res.status(201).json(await addSlot(await channelOf(req), req.body ?? {})));
r.patch('/plans/:channel/slots/:slot', async (req, res) => res.json(await changeSlot(await channelOf(req), req.params.slot, req.body ?? {})));
r.delete('/plans/:channel/slots/:slot', async (req, res) => res.json(await removeSlot(await channelOf(req), req.params.slot)));

/* ---- Overnight ---- */
/** Waiting and running videos, in the order they will be made. */
const lineUp = () => Job.find({ kind: 'produce', status: { $in: ['running', 'waiting'] } }).sort({ status: 1, priority: -1, createdAt: 1 });
const toDraw = (v) => v.scenes.filter((x) => !x.art?.startsWith('/uploads/')).length;
/** A video as a list row: what is still to be drawn, without its scenes. */
const row = (v) => ({ ...pick(v, ['_id', 'title', 'art', 'status', 'format', 'durationSec', 'error']), draw: toDraw(v) });
const ROW = 'title art status format durationSec error scenes.art';

r.get('/overnight', async (req, res) => {
  const [s, watch, decided, jobs, busy, fails] = await Promise.all([
    settings(),
    Video.find({ 'overnight.state': 'watch' }).select('-activity').sort('overnight.at').populate('channel', 'name'),
    Video.find({ 'overnight.state': { $in: ['approved', 'rejected'] } }).select('title art status overnight').sort('-overnight.at').limit(6),
    lineUp().populate('video', ROW),
    Job.distinct('video', { status: { $in: ['running', 'waiting'] } }),
    Job.distinct('video', { kind: 'produce', status: 'failed', overnight: true }),
  ]);
  const [addable, failed] = await Promise.all([
    Video.find({ status: { $in: ['draft', 'failed', 'review'] }, _id: { $nin: busy }, 'scenes.0': { $exists: true }, $or: [{ status: { $ne: 'review' } }, { changed: true }] }).select(ROW).sort('-touchedAt'),
    Video.find({ _id: { $in: fails, $nin: busy }, status: 'failed' }).select(ROW).sort('-touchedAt').limit(6),
  ]);
  res.json({
    settings: s.overnight, open: s.overnight.on && inWindow(s.overnight.from, s.overnight.to), watch, decided,
    addable: addable.map(row), failed: failed.map(row),
    queue: jobs.filter((j) => j.video).map((j) => ({ ...describe(j), video: row(j.video) })),
  });
});
/** Put the waiting videos in this order. Any that are not named keep their place after them. */
r.put('/overnight/queue', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
  const waiting = (await lineUp()).filter((j) => j.status === 'waiting');
  const at = (j) => { const i = ids.indexOf(j.id); return i < 0 ? ids.length : i; };
  const next = [...waiting].sort((a, b) => at(a) - at(b));
  if (next.length) await Job.bulkWrite(next.map((j, i) => ({ updateOne: { filter: { _id: j._id, status: 'waiting' }, update: { priority: next.length - i } } })));
  res.json({ ok: true });
});
/** Take a waiting video out of the queue. The video itself stays as it was. */
r.delete('/overnight/queue/:id', async (req, res) => {
  const job = must(await Job.findOne({ _id: req.params.id, kind: 'produce' }), 'Queued video');
  if (!(await Job.updateOne({ _id: job._id, status: 'waiting' }, { status: 'cancelled' })).modifiedCount) throw new HttpError(409, 'This video is no longer waiting');
  await Video.updateOne({ _id: job.video, status: { $in: ['working', 'failed'] } }, { status: 'draft' });
  res.json({ ok: true });
});
r.put('/overnight', async (req, res) => {
  const body = pick(req.body, ['on', 'from', 'to']);
  for (const k of ['from', 'to']) if (body[k] !== undefined && !TIME.test(body[k])) throw new HttpError(400, 'Use a time such as 22:30');
  const { from, to } = { ...pick((await settings()).overnight, ['from', 'to']), ...body };
  if ((body.from || body.to) && from === to) throw new HttpError(400, 'The start and the end must be different');
  res.json(await Settings.findOneAndUpdate({ key: 'studio' }, { $set: Object.fromEntries(Object.entries(body).map(([k, v]) => [`overnight.${k}`, v])) }, { returnDocument: 'after', runValidators: true }));
});

export default r;
