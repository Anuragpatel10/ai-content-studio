import { Router } from 'express';
import { Channel, Idea, Job, Plan, Series, Settings, Video, settings } from '../models.js';
import { HttpError, TIME, dayKey, monday, must, pick } from '../lib.js';
import { describe } from '../worker.js';
import { WriterError } from '../ai.js';
import { ideasRunning, nextEpisode, runIdeas, searches } from '../ideas.js';
import { upcoming } from '../festivals.js';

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
const TASKS = { 0: 'Write scripts', 2: 'Review drafts', 4: 'Make visuals', 6: 'Rest' };

async function buildWeek(plan) {
  const queue = await Video.find({ channel: plan.channel, status: { $in: ['ready', 'review', 'working', 'draft'] } }).select('title format').sort('-touchedAt').lean();
  const take = (format) => { const i = queue.findIndex((v) => v.format === format); return i < 0 ? null : queue.splice(i, 1)[0]; };
  const items = [];
  for (let day = 0; day < 7; day++) {
    const kind = day === plan.longDay ? 'long' : plan.shortsDays.includes(day) ? 'short' : 'task';
    if (kind === 'task') { if (TASKS[day]) items.push({ day, kind, label: TASKS[day] }); continue; }
    const v = take(kind);
    items.push({ day, kind, label: v?.title ?? (kind === 'long' ? 'New story' : 'New Short'), video: v?._id });
  }
  return items;
}

const planView = async (plan) => (await plan.populate('items.video', 'title art status')).toObject();

r.get('/plans/:channel', async (req, res) => {
  const channel = must(await Channel.findById(req.params.channel), 'Channel');
  const plan = await Plan.findOne({ channel: channel._id });
  if (!plan) return res.json({ channel: channel._id, isNew: true, hours: 6, shortsDays: [1, 3], longDay: 5, time: '18:30', weekStart: dayKey(monday()), items: [] });
  if (plan.weekStart !== dayKey(monday())) { plan.weekStart = dayKey(monday()); plan.items = await buildWeek(plan); await plan.save(); }
  res.json(await planView(plan));
});
r.put('/plans/:channel', async (req, res) => {
  const channel = must(await Channel.findById(req.params.channel), 'Channel');
  const body = pick(req.body, ['hours', 'shortsDays', 'longDay', 'time']);
  if (body.time !== undefined && !TIME.test(body.time)) throw new HttpError(400, 'Use a time such as 18:30');
  if (body.shortsDays && (!Array.isArray(body.shortsDays) || body.shortsDays.some((d) => !Number.isInteger(d) || d < 0 || d > 6))) throw new HttpError(400, 'Pick valid Shorts days');
  const plan = (await Plan.findOne({ channel: channel._id })) ?? new Plan({ channel: channel._id });
  const rhythm = JSON.stringify([plan.shortsDays, plan.longDay]);
  plan.set(body);
  plan.shortsDays = [...new Set(plan.shortsDays)].filter((d) => d !== plan.longDay).sort();
  // Keep hand-moved items unless the publishing days themselves changed.
  if (plan.isNew || rhythm !== JSON.stringify([plan.shortsDays, plan.longDay]) || plan.weekStart !== dayKey(monday())) {
    plan.weekStart = dayKey(monday());
    plan.items = await buildWeek(plan);
  }
  await plan.save();
  res.json(await planView(plan));
});
r.post('/plans/:channel/move', async (req, res) => {
  const plan = must(await Plan.findOne({ channel: req.params.channel }), 'Plan');
  const { item, day } = req.body ?? {};
  if (!Number.isInteger(day) || day < 0 || day > 6) throw new HttpError(400, 'Pick a day of the week');
  const it = must(plan.items.id(item), 'Plan item');
  it.day = day;
  await plan.save();
  res.json(await planView(plan));
});

/* ---- Overnight ---- */
r.get('/overnight', async (req, res) => {
  const [s, watch, decided, jobs] = await Promise.all([
    settings(),
    Video.find({ 'overnight.state': 'watch' }).select('-activity').sort('overnight.at').populate('channel', 'name'),
    Video.find({ 'overnight.state': { $in: ['approved', 'rejected'] } }).select('title status overnight').sort('-overnight.at').limit(6),
    Job.find({ kind: 'produce', status: { $in: ['running', 'waiting'] } }).sort({ status: 1, priority: -1, createdAt: 1 }).populate('video', 'title art'),
  ]);
  const queued = await Job.distinct('video', { status: { $in: ['running', 'waiting'] } });
  const addable = await Video.find({ status: { $in: ['draft', 'failed', 'review'] }, _id: { $nin: queued }, 'scenes.0': { $exists: true }, $or: [{ status: { $ne: 'review' } }, { changed: true }] }).select('title art status').sort('-touchedAt');
  res.json({ settings: s.overnight, watch, decided, addable, queue: jobs.filter((j) => j.video).map((j) => ({ ...describe(j), video: j.video })) });
});
r.put('/overnight', async (req, res) => {
  const body = pick(req.body, ['on', 'from', 'to']);
  for (const k of ['from', 'to']) if (body[k] !== undefined && !TIME.test(body[k])) throw new HttpError(400, 'Use a time such as 22:30');
  await settings();
  res.json(await Settings.findOneAndUpdate({ key: 'studio' }, { $set: Object.fromEntries(Object.entries(body).map(([k, v]) => [`overnight.${k}`, v])) }, { returnDocument: 'after', runValidators: true }));
});

export default r;
