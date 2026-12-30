/**
 * Real public YouTube numbers, without an API key or sign-in: the public channel page gives the channel id,
 * the channel's feed gives its latest 15 public videos, a video's page and thumbnail give its length and look, and oEmbed confirms that a pasted video link works.
 * Only addresses built here are ever fetched, whatever the user typed.
 */
import { Channel, Rival, RivalVideo, Video, ViewCount, YtVideo } from '../core/models.js';
import { dayKey } from '../core/lib.js';
import { ffmpeg } from './speech/audio.js';

const base = () => process.env.YOUTUBE_URL || 'https://www.youtube.com';
const HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'];
const CHANNEL_ID = /^UC[\w-]{22}$/;
const VIDEO_ID = /^[\w-]{11}$/;
const LIMIT = 6 * 1024 * 1024;

/** A failure whose message is fit to show in the studio. */
export class YouTubeError extends Error {}

/** Read a YouTube address as text. `until` stops early once it matches, because channel pages are megabytes long. */
async function read(path, until) {
  let url = new URL(path, base());
  const { host } = url;
  const signal = AbortSignal.timeout(20_000);
  try {
    for (let hop = 0; hop < 4; hop++) {
      const res = await fetch(url, { signal, redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ContentStudio/1.0)', 'Accept-Language': 'en' } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        await res.body?.cancel();
        url = new URL(res.headers.get('location'), url);
        if (url.host !== host) throw new YouTubeError('YouTube asked for a sign-in or consent page instead of answering. Try the channel’s UC… id.');
        continue;
      }
      let text = '';
      let size = 0;
      const decoder = new TextDecoder();
      for await (const chunk of res.body ?? []) {
        size += chunk.length;
        if (size > LIMIT) throw new YouTubeError('YouTube sent more data than expected. Try again later.');
        text += decoder.decode(chunk, { stream: true });
        if (until?.test(text)) break;
      }
      return { status: res.status, text };
    }
    throw new YouTubeError('YouTube kept redirecting. Try again later.');
  } catch (e) {
    if (e instanceof YouTubeError) throw e;
    throw new YouTubeError('YouTube could not be reached. Check your internet connection and try again.');
  }
}

const parse = (input) => {
  const text = String(input ?? '').trim();
  return URL.parse(/^https?:\/\//i.test(text) ? text : `https://${text}`);
};

const CANONICAL = /<link rel="canonical" href="https?:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/;
/** Find a channel from its @handle, address or UC… id. Returns { id, url, handle }. */
export async function resolveChannel(input) {
  const text = String(input ?? '').trim();
  const wrong = new YouTubeError('Enter a channel handle such as @yourchannel, or the address of the channel page.');
  const done = (id, handle) => ({ id, handle, url: `https://www.youtube.com/channel/${id}` });
  if (CHANNEL_ID.test(text)) return done(text);
  let path;
  if (/^@[^\s/?#]{2,60}$/.test(text)) path = text;
  else {
    const url = parse(text);
    if (!url || !HOSTS.includes(url.hostname)) throw wrong;
    let parts;
    try { parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent); } catch { throw wrong; }
    if (parts[0] === 'channel' && CHANNEL_ID.test(parts[1] ?? '')) return done(parts[1]);
    if (/^@[^\s/?#]{2,60}$/.test(parts[0] ?? '')) [path] = parts;
    else if (['c', 'user'].includes(parts[0]) && /^[^\s/?#]{1,100}$/.test(parts[1] ?? '')) path = `${parts[0]}/${parts[1]}`;
    else throw wrong;
  }
  const { status, text: page } = await read(`/${path.split('/').map(encodeURIComponent).join('/').replace('%40', '@')}`, CANONICAL);
  if (status === 404) throw new YouTubeError(`YouTube has no channel at ${path}. Check the spelling.`);
  const id = page.match(CANONICAL)?.[1];
  if (!id) throw new YouTubeError('YouTube did not say which channel this is. Try the channel’s UC… id, from its advanced settings.');
  return done(id, path.startsWith('@') ? path : undefined);
}

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s = '') => s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (all, hex, dec, name) => {
  if (name) return ENTITY[name.toLowerCase()];
  const n = hex ? parseInt(hex, 16) : Number(dec);
  return n <= 0x10ffff ? String.fromCodePoint(n) : all;
}).trim();
const tag = (xml, name) => plain(xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)</${name}>`))?.[1]);
const attr = (xml, name, key) => plain(xml.match(new RegExp(`<${name}\\s[^>]*\\b${key}="([^"]*)"`))?.[1]);

/** The channel's name and its latest public videos (YouTube lists at most 15). */
export async function readFeed(channelId) {
  if (!CHANNEL_ID.test(channelId ?? '')) throw new YouTubeError('That is not a YouTube channel id.');
  let res;
  // The feed now and then answers with a passing error, so ask twice.
  for (let i = 0; i < 2; i++) {
    res = await read(`/feeds/videos.xml?channel_id=${channelId}`);
    if (res.status === 200 && res.text.includes('<feed')) break;
    if (i) throw new YouTubeError(res.status === 404 ? 'YouTube has no public video list for this channel.' : `YouTube did not send the video list (error ${res.status}). Try again later.`);
    await new Promise((ok) => setTimeout(ok, 500));
  }
  const [head, ...entries] = res.text.split('<entry>');
  const videos = entries.map((e) => {
    const views = attr(e, 'media:statistics', 'views');
    const likes = attr(e, 'media:starRating', 'count');
    const page = attr(e, 'link', 'href');
    return {
      ytId: tag(e, 'yt:videoId'), title: tag(e, 'title'), thumb: attr(e, 'media:thumbnail', 'url'),
      publishedAt: new Date(tag(e, 'published')), views: Number(views) || 0, likes: likes === '' ? undefined : Number(likes), ...(page && { short: page.includes('/shorts/') }),
    };
  }).filter((v) => VIDEO_ID.test(v.ytId) && !Number.isNaN(+v.publishedAt)).slice(0, 15);
  return { title: tag(head, 'title'), videos };
}

/** Refresh one linked channel. On failure the old numbers stay and the reason is stored on the channel. */
export async function syncChannel(channel, now = new Date()) {
  const { id } = channel.youtube;
  const linked = { _id: channel._id, 'youtube.id': id };
  let feed;
  try { feed = await readFeed(id); } catch (e) {
    if (!(e instanceof YouTubeError)) throw e;
    return Channel.findOneAndUpdate(linked, { $set: { 'youtube.error': e.message } }, { returnDocument: 'after' });
  }
  if (!(await Channel.exists(linked))) return Channel.findById(channel._id); // unlinked meanwhile
  const ops = feed.videos.map((v) => ({ updateOne: { filter: { channel: channel._id, ytId: v.ytId }, update: { $set: { ...v, seenAt: now } }, upsert: true } }));
  const counts = feed.videos.map((v) => ({ updateOne: { filter: { channel: channel._id, ytId: v.ytId, day: dayKey(now) }, update: { $set: { views: v.views } }, upsert: true } }));
  const own = feed.videos.map((v) => ({ updateMany: { filter: { 'youtube.id': v.ytId }, update: { $set: { views: v.views } }, timestamps: false } }));
  if (ops.length) await Promise.all([YtVideo.bulkWrite(ops), ViewCount.bulkWrite(counts), Video.bulkWrite(own)]);
  return Channel.findOneAndUpdate(linked, { $set: { lastSync: now, 'youtube.title': feed.title }, $unset: { 'youtube.error': 1 } }, { returnDocument: 'after' });
}

/** Refresh one followed channel. On failure the old numbers stay and the reason is stored. */
export async function syncRival(rival, now = new Date()) {
  let feed;
  try { feed = await readFeed(rival.youtube.id); } catch (e) {
    if (!(e instanceof YouTubeError)) throw e;
    return Rival.findByIdAndUpdate(rival._id, { $set: { error: e.message } }, { returnDocument: 'after' });
  }
  if (!(await Rival.exists({ _id: rival._id }))) return null; // removed meanwhile
  if (feed.videos.length) await RivalVideo.bulkWrite(feed.videos.map((v) => ({ updateOne: { filter: { rival: rival._id, ytId: v.ytId }, update: { $set: { ...v, seenAt: now } }, upsert: true } })));
  return Rival.findByIdAndUpdate(rival._id, { $set: { lastSync: now, title: feed.title }, $unset: { error: 1 } }, { returnDocument: 'after' });
}

const LENGTH = /itemprop="duration" content="PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?"/;
async function readLength(ytId) {
  const { status, text } = await read(`/watch?v=${ytId}`, LENGTH); const m = text.match(LENGTH);
  if (status === 429) throw new YouTubeError('YouTube asked the studio to slow down.');
  return m ? (Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0) || undefined : undefined;
}
/** How light, how colourful and how warm a picture is on average. The upright picture of a Short stands between two bars, which do not count. */
export async function readLook(picture, short = false) {
  const { out } = await ffmpeg(['-loglevel', 'error', '-i', 'pipe:0', '-frames:v', '1', '-vf', `${short ? 'crop=ih*9/16:ih,' : ''}scale=32:18:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { input: picture, signal: AbortSignal.timeout(20_000) });
  const n = Math.floor(out.length / 3); if (!n) return undefined; let light = 0; let colour = 0; let warm = 0;
  for (let i = 0; i < n * 3; i += 3) { const [r, g, b] = [out[i], out[i + 1], out[i + 2]]; light += 0.2126 * r + 0.7152 * g + 0.0722 * b; colour += Math.max(r, g, b) - Math.min(r, g, b); warm += r - b; }
  const share = (x) => Math.round((x / n / 255) * 1000) / 1000; return { light: share(light), colour: share(colour), warm: share(warm) };
}
async function thumbnail(ytId) {
  const res = await fetch(new URL(`/vi/${ytId}/mqdefault.jpg`, process.env.YOUTUBE_URL || 'https://i.ytimg.com'), { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (!res.ok || Number(res.headers.get('content-length')) > 1024 * 1024) { await res.body?.cancel(); return undefined; }
  return Buffer.from(await res.arrayBuffer());
}
const WEEK = 7 * 864e5; export const TRIES = 4;
const learning = new Set();
/** Read the length and the look of listed videos that do not have them yet, two at a time. Thumbnails are looked at again each week, because they can be changed. */
export async function learnDetails(channel, now = new Date()) {
  const key = String(channel._id); if (learning.has(key)) return; learning.add(key);
  try {
    const c = await Channel.findById(channel._id).select('lastSync').lean(); if (!c?.lastSync) return;
    const list = await YtVideo.find({ channel: c._id, seenAt: c.lastSync, $or: [{ $and: [{ $or: [{ durationSec: null }, { look: null }] }, { $or: [{ tries: null }, { tries: { $lt: TRIES } }] }] }, { 'look.at': { $lt: new Date(now - WEEK) } }] }).lean();
    let slow = false;
    const worker = async () => {
      for (let v = list.shift(); v && !slow; v = list.shift()) {
        const failed = (e) => { if (/slow down/.test(e.message)) slow = true; console.error('[youtube]', v.ytId, e.message); };
        const durationSec = v.durationSec ?? await readLength(v.ytId).catch(failed);
        const picture = v.look && now - v.look.at < WEEK ? undefined : await thumbnail(v.ytId).then((p) => p && readLook(p, v.short)).catch(failed);
        const missing = !durationSec || !(picture ?? v.look);
        await YtVideo.updateOne({ _id: v._id }, { $set: { ...(durationSec && { durationSec }), ...(picture && { look: { ...picture, at: now } }) }, ...(missing && !slow && { $inc: { tries: 1 } }) });
      }
    };
    await Promise.all([worker(), worker()]);
  } finally { learning.delete(key); }
}

/** Refresh every linked and every followed channel, one after another. */
export async function syncAll() {
  for (const c of await Channel.find({ connected: true, 'youtube.id': { $exists: true } })) {
    try { await syncChannel(c); await learnDetails(c); } catch (e) { console.error('[youtube]', e); }
  }
  for (const x of await Rival.find()) { try { await syncRival(x); } catch (e) { console.error('[youtube]', e); } }
}

function videoId(input) {
  const url = parse(input);
  if (!url) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  let id = null;
  if (url.hostname === 'youtu.be') [id] = parts;
  else if (HOSTS.includes(url.hostname)) id = parts[0] === 'watch' ? url.searchParams.get('v') : ['shorts', 'live', 'embed'].includes(parts[0]) ? parts[1] : null;
  return VIDEO_ID.test(id ?? '') ? id : null;
}

/** Confirm that a pasted link is a video YouTube will show. Returns { id, url, title, authorUrl }. */
export async function checkVideo(input) {
  const id = videoId(input);
  if (!id) throw new YouTubeError('Paste the link of one YouTube video, such as https://youtu.be/…');
  const url = `https://www.youtube.com/watch?v=${id}`;
  const { status, text } = await read(`/oembed?format=json&url=${encodeURIComponent(url)}`);
  if (status === 401 || status === 403) throw new YouTubeError('YouTube will not confirm this video. It is private, or embedding is turned off. Set it to Unlisted or Public, then try again.');
  if (status === 400 || status === 404) throw new YouTubeError('YouTube has no video at this link. Check the link, or wait until the upload has finished.');
  let info;
  try { info = JSON.parse(text); } catch { /* handled below */ }
  if (status !== 200 || !info?.title) throw new YouTubeError(`YouTube could not check this video (error ${status}). Try again later.`);
  return { id, url, title: String(info.title), authorUrl: String(info.author_url ?? '') };
}
