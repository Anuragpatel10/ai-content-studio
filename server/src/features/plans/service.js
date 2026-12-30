/** The launch plan: publishing slots for four weeks, one plan per channel. */
import mongoose from 'mongoose';
import { Channel, Plan, Video } from '../../core/models.js';
import { HttpError, TIME, dayKey, monday, must, pick } from '../../core/lib.js';
import { upcoming } from '../../core/festivals.js';

export const WEEKS = 4;
const KEEP_WEEKS = 4; // how long planned videos of past weeks are kept
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDays = (l) => Array.isArray(l) && l.every((d) => Number.isInteger(d) && d >= 0 && d <= 6);
const channelOf = async (id) => must(await Channel.findById(id), 'Channel')._id;
const same = (a, b) => !!a && String(a) === String(b);

// Noon, so that a change to summer time never moves the day.
const at = (key) => new Date(`${key}T12:00`);
export function addDays(key, n) { const d = at(key); d.setDate(d.getDate() + n); return dayKey(d); }
const weekOf = (key) => dayKey(monday(at(key)));
const firstWeek = () => dayKey(monday());
const lastDay = () => addDays(firstWeek(), WEEKS * 7 - 1);

/** Add the slots that the publishing days ask for in one week, counting those that are there already. */
function addSlots(p, week) {
  for (const [kind, days] of [['short', p.shortsDays], ['long', p.longDays]]) {
    const have = p.items.filter((i) => i.kind === kind && weekOf(i.date) === week);
    let need = days.length - have.length;
    for (const date of days.map((d) => addDays(week, d))) {
      if (need <= 0) break;
      if (date < dayKey() || have.some((i) => i.date === date)) continue;
      p.items.push({ _id: new mongoose.Types.ObjectId(), date, kind });
      need--;
    }
  }
}
const weeks = () => Array.from({ length: WEEKS }, (_, i) => addDays(firstWeek(), i * 7));

/** Bring a stored plan to today: new weeks get their slots, and empty slots of past days go. */
function refresh(p) {
  if (!p.through) { // saved when a plan was one week, with a day number for each item
    p.longDays ??= [p.longDay ?? 5];
    p.items = p.weekStart ? p.items.filter((i) => i.kind !== 'task').map(({ _id, kind, video, day }) => ({ _id, kind, video, date: addDays(p.weekStart, day) })) : [];
    p.through = p.weekStart ?? addDays(firstWeek(), -7);
  }
  for (const w of weeks()) if (w > p.through) addSlots(p, w);
  if (p.through < weeks().at(-1)) p.through = weeks().at(-1);
  const oldest = addDays(firstWeek(), -7 * KEEP_WEEKS);
  p.items = p.items.filter((i) => (i.video ? i.date >= oldest : i.date >= dayKey()));
}

/** Change a plan with `fn`, starting again if something else changed it meanwhile. Null when there is no plan. */
async function change(channel, fn = () => {}) {
  for (let i = 0; i < 10; i++) {
    const p = await Plan.findOne({ channel }).lean();
    if (!p) return null;
    const before = JSON.stringify(p);
    refresh(p);
    await fn(p);
    if (JSON.stringify(p) === before) return p;
    const { shortsDays, longDays, time, through, items } = p;
    const done = await Plan.updateOne({ _id: p._id, rev: p.rev ?? null }, { $set: { shortsDays, longDays, time, through, items, rev: (p.rev ?? 0) + 1 }, $unset: { longDay: 1, weekStart: 1 } }, { strict: false });
    if (done.matchedCount) return p;
  }
  throw new HttpError(409, 'The plan is being changed somewhere else. Try again.');
}
const changed = async (channel, fn) => must(await change(channel, fn), 'Plan');

async function view(p) {
  const videos = await Video.find({ _id: { $in: p.items.map((i) => i.video).filter(Boolean) } }).select('title art status format durationSec').lean();
  const start = firstWeek();
  return {
    channel: p.channel, shortsDays: p.shortsDays, longDays: p.longDays, time: p.time, start, today: dayKey(), weeks: WEEKS,
    items: p.items.map((i) => ({ _id: i._id, date: i.date, kind: i.kind, video: videos.find((v) => same(v._id, i.video)) ?? null }))
      .filter((i) => i.video || i.date >= dayKey()).sort((a, b) => a.date.localeCompare(b.date)),
    festivals: upcoming(monday(), WEEKS * 7 - 1).map((f) => ({ date: dayKey(f.date), title: f.title })),
  };
}

const START = { shortsDays: [1, 3], longDays: [5], time: '18:30' };
export async function getPlan(id) {
  const channel = await channelOf(id);
  const p = await change(channel);
  return p ? view(p) : { ...(await view({ channel, ...START, items: [] })), isNew: true };
}

/** Save the publishing days. Slots with a video keep their day; empty ones are laid out again. */
export async function saveRhythm(id, input) {
  const body = pick(input, ['shortsDays', 'longDays', 'time']);
  if (body.time !== undefined && !TIME.test(body.time)) throw new HttpError(400, 'Use a time such as 18:30');
  for (const k of ['shortsDays', 'longDays']) {
    if (body[k] === undefined) continue;
    if (!isDays(body[k])) throw new HttpError(400, 'Pick valid days');
    body[k] = [...new Set(body[k])].sort();
  }
  const { shortsDays, longDays, time } = body;
  const channel = await channelOf(id);
  if (shortsDays && longDays && !shortsDays.length && !longDays.length) throw new HttpError(400, 'Pick at least one day');
  const isNew = !(await Plan.exists({ channel }));
  if (isNew) await Plan.updateOne({ channel }, { $setOnInsert: { ...START, through: addDays(firstWeek(), -7), items: [] } }, { upsert: true });
  const p = await changed(channel, (x) => {
    const days = JSON.stringify([x.shortsDays, x.longDays]);
    x.shortsDays = shortsDays ?? x.shortsDays; x.longDays = longDays ?? x.longDays; x.time = time ?? x.time;
    if (!x.shortsDays.length && !x.longDays.length) throw new HttpError(400, 'Pick at least one day');
    if (days === JSON.stringify([x.shortsDays, x.longDays])) return;
    x.items = x.items.filter((i) => i.video);
    for (const w of weeks()) addSlots(x, w);
  });
  return isNew ? fillPlan(channel) : view(p);
}

const READY = ['ready', 'review', 'working', 'draft', 'writing'];
/** Put unfinished and ready videos into the empty slots, those nearest to done first. */
export async function fillPlan(id) {
  const channel = await channelOf(id);
  let filled = 0;
  const p = await changed(channel, async (x) => {
    filled = 0;
    const found = await Video.find({ channel, status: { $in: READY }, _id: { $nin: x.items.map((i) => i.video).filter(Boolean) } }).select('format status').sort('-touchedAt').lean();
    found.sort((a, b) => READY.indexOf(a.status) - READY.indexOf(b.status));
    for (const i of x.items.filter((s) => !s.video).sort((a, b) => a.date.localeCompare(b.date))) {
      const n = found.findIndex((v) => v.format === i.kind);
      if (n >= 0) { i.video = found.splice(n, 1)[0]._id; filled++; }
    }
  });
  return { ...(await view(p)), filled };
}

function checkDate(date) {
  if (typeof date !== 'string' || !DAY.test(date) || date < firstWeek() || date > lastDay()) throw new HttpError(400, 'Pick a day in these four weeks');
  return date;
}
export async function addSlot(id, { date, kind } = {}) {
  const channel = await channelOf(id);
  if (!['short', 'long'].includes(kind)) throw new HttpError(400, 'Pick a Short or a long video');
  if (checkDate(date) < dayKey()) throw new HttpError(400, 'That day is over');
  return view(await changed(channel, (p) => { p.items.push({ _id: new mongoose.Types.ObjectId(), date, kind }); }));
}
/** Move a slot, put a video in it, or take the video out with `video: null`. */
export async function changeSlot(channelId, id, { date, video } = {}) {
  const channel = await channelOf(channelId);
  if (date !== undefined) checkDate(date);
  const v = video ? must(await Video.findOne({ _id: video, channel }).select('format'), 'Video') : null;
  return view(await changed(channel, (p) => {
    const slot = must(p.items.find((i) => same(i._id, id)), 'Slot');
    if (date !== undefined) slot.date = date;
    if (video === null) delete slot.video;
    if (v) {
      for (const i of p.items) if (same(i.video, v._id)) delete i.video; // a video is planned once
      slot.video = v._id; slot.kind = v.format;
    }
  }));
}
export async function removeSlot(channelId, id) {
  const channel = await channelOf(channelId);
  return view(await changed(channel, (p) => { must(p.items.find((i) => same(i._id, id)), 'Slot'); p.items = p.items.filter((i) => !same(i._id, id)); }));
}

/** Check that a new video can go into this slot. */
export async function freeSlot(channel, id) {
  const slot = must((await change(channel))?.items.find((i) => same(i._id, id)), 'Slot');
  if (slot.video && (await Video.exists({ _id: slot.video }))) throw new HttpError(409, 'That slot already has a video');
}
/** When a video is planned: `{ date, time }` or null. */
export async function plannedFor(video) {
  const p = await Plan.findOne({ 'items.video': video }).lean();
  const date = p?.items.find((i) => same(i.video, video))?.date;
  return date ? { date, time: p.time } : null;
}
