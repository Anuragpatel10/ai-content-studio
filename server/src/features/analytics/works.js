/**
 * What the videos that did well on a channel have in common: topics, titles, thumbnails and lengths, from public numbers only.
 * Every video is measured against what is usual on its own channel at its age, because older videos had more time to collect views.
 */
import { Channel, Video, YtVideo } from '../../core/models.js';
import { TRIES } from '../../engines/youtube.js';

const DAY = 864e5;
/** So many videos before anything is compared, so many on each side of a comparison, and the days before a video is counted. */
export const NEED = 8; export const SIDE = 3; export const YOUNG = 2; const LATEST = 120;
const sum = (l) => l.reduce((a, b) => a + b, 0);
export const middle = (l) => { const s = [...l].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const one = (n) => Math.round(n * 10) / 10;

/** How each video did: 1 is usual for its age, 2 twice as much. A straight line through the logarithms, found with medians, so that one hit does not bend it. */
export function measure(videos) {
  const p = videos.map((v) => [Math.log(Math.max(0.5, (v.seenAt - v.publishedAt) / DAY)), Math.log(v.views + 1)]);
  const slopes = p.flatMap(([x, y], i) => p.slice(i + 1).filter(([u]) => Math.abs(u - x) > 0.1).map(([u, w]) => (w - y) / (u - x)));
  const slope = slopes.length ? Math.min(1, Math.max(0, middle(slopes))) : 0;
  const base = p.length ? middle(p.map(([x, y]) => y - slope * x)) : 0;
  return p.map(([x, y]) => Math.exp(y - slope * x - base));
}

/** The chance of a difference this big, either way, when the two groups are really alike (rank test of Mann and Whitney). Exact, or with the normal curve when counting every order would take too long. */
export function chance(a, b) {
  const [n, m] = [a.length, b.length]; if (!n || !m) return 1; if (n > m) return chance(b, a);
  const u = sum(a.flatMap((x) => b.map((y) => (x > y ? 1 : x === y ? 0.5 : 0)))); const far = Math.floor(Math.max(u, n * m - u));
  if (n * n * m * (n + m) > 3e6) { const z = Math.max(0, far - 0.5 - (n * m) / 2) / Math.sqrt((n * m * (n + m + 1)) / 12); const t = 1 / (1 + 0.3275911 * (z / Math.SQRT2)); return Math.min(1, t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp((-z * z) / 2)); }
  // ways[i][k]: how often i of the values seen so far beat k others.
  let ways = Array.from({ length: n + 1 }, (_, i) => (i ? [] : [1]));
  for (let seen = 1; seen <= n + m; seen++) {
    ways = ways.map((row, i) => {
      const out = seen - i <= m ? [...row] : [];
      if (i) { const below = seen - i; if (below <= m) for (const [k, w] of ways[i - 1].entries()) if (w) out[k + below] = (out[k + below] ?? 0) + w; }
      return Array.from(out, (w) => w ?? 0);
    });
  }
  const all = sum(ways[n]); return Math.min(1, (2 * sum(ways[n].slice(far))) / all);
}

const COMMON = new Set(`the and for with from this that are was his her our your you all how what why who when where can not one new let lets its into out about video videos official full short shorts watch
के का की को में से है हैं और एक यह वह पर ने तो भी कि जो इस उस हो था थी थे कर नहीं क्या कैसे अपने लिए साथ वाला वाली वाले`.split(/\s+/));
const EMOJI = /\p{Extended_Pictographic}/u;
/** The words of a title that say what it is about. */
export const wordsOf = (t) => new Set((String(t ?? '').toLowerCase().match(/[\p{L}\p{M}][\p{L}\p{M}\p{N}'’-]*/gu) ?? []).map((x) => x.replace(/['’]s$|['’-]+$/g, '')).filter((w) => [...w].length >= 3 && !COMMON.has(w)));
/** Words that several titles share. Words that always come together are one topic. */
export function topics(titles, most = 12) {
  const where = new Map();
  for (const [i, t] of titles.entries()) for (const w of wordsOf(t)) where.set(w, [...(where.get(w) ?? []), i]);
  const groups = new Map();
  for (const [w, at] of where) if (at.length >= SIDE && at.length <= titles.length - SIDE) { const k = at.join(); groups.set(k, { words: [...(groups.get(k)?.words ?? []), w], at }); }
  return [...groups.values()].sort((a, b) => b.at.length - a.at.length).slice(0, most).map((g) => ({ words: g.words.slice(0, 3).join(' '), at: new Set(g.at) }));
}

const clock = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}`) + `:${String(Math.round(s) % 60).padStart(2, '0')}`;

/** Everything to compare: a name for the videos that have it and for the others, and yes, no or unknown for each video. */
function questions(l, types) {
  const out = [];
  const add = (group, key, label, other, has, scores) => out.push({ group, key, label, other, has: l.map(has), scores });
  // In two halves at the channel's own middle, because "long" or "bright" means something else on every channel.
  const halves = (group, key, value, more, less, scores) => { const known = l.map(value).filter((x) => x !== undefined); if (known.length < NEED) return; const m = middle(known); add(group, key, more(m), less(m), (v) => { const x = value(v); return x === undefined ? undefined : x > m; }, scores); };
  for (const t of topics(l.map((v) => v.title ?? ''))) add('topic', `word:${t.words}`, `“${t.words}”`, 'Other topics', (v) => t.at.has(l.indexOf(v)));
  for (const t of new Set(types.values())) add('topic', `type:${t}`, t, 'Other kinds made here', (v) => (types.has(v.ytId) ? types.get(v.ytId) === t : undefined));
  add('title', 'question', 'Asks a question', 'No question', (v) => /[?？]/.test(v.title));
  add('title', 'number', 'Has a number', 'No number', (v) => /\p{Nd}/u.test(v.title));
  add('title', 'emoji', 'Has an emoji', 'No emoji', (v) => EMOJI.test(v.title));
  add('title', 'shout', 'Has an exclamation mark', 'No exclamation mark', (v) => /[!！]/.test(v.title));
  halves('title', 'long', (v) => [...(v.title ?? '')].length, (m) => `Longer than ${Math.floor(m)} letters`, (m) => `Up to ${Math.floor(m)} letters`);
  halves('thumbnail', 'light', (v) => v.look?.light, () => 'Brighter than most of yours', () => 'Darker');
  halves('thumbnail', 'colour', (v) => v.look?.colour, () => 'Stronger colours than most of yours', () => 'Softer colours');
  halves('thumbnail', 'warm', (v) => v.look?.warm, () => 'Warmer colours (red, yellow)', () => 'Cooler colours (blue, green)');
  add('length', 'short', 'Short', 'Long video', (v) => v.short, 'all'); // against all videos: within Shorts there is nothing to compare
  for (const [short, name] of [[false, 'Long videos'], [true, 'Shorts']]) halves('length', short ? 'short-sec' : 'long-sec', (v) => (v.short === short && v.durationSec ? v.durationSec : undefined), (m) => `${name} over ${clock(m)}`, (m) => `${name} up to ${clock(m)}`);
  return out;
}

/** The latest videos that are old enough to count, and how each did. Shorts collect views in their own way, so they are measured against Shorts as soon as there are enough of both. */
export function scored(videos) {
  const l = videos.filter((v) => v.seenAt - v.publishedAt >= YOUNG * DAY).sort((a, b) => b.publishedAt - a.publishedAt).slice(0, LATEST); const all = measure(l);
  const kinds = [true, false].map((s) => l.filter((v) => (v.short ?? false) === s)); const scores = new Map(l.map((v, i) => [v, all[i]]));
  if (l.length >= NEED && kinds.every((k) => k.length >= SIDE + 2)) for (const k of kinds) { const s = measure(k); k.forEach((v, i) => scores.set(v, s[i])); }
  return { l, all, scores };
}
/** How sure a difference is when `asked` things are compared at once: some differ by luck, and "clear" allows for that. */
export function judge(yes, no, asked) {
  const times = middle(yes) / Math.max(1e-6, middle(no)); const p = chance(yes, no); const big = times >= 1.25 || times <= 0.8;
  return { times, sure: big && p * asked < 0.05 ? 'clear' : big && p < 0.05 ? 'hint' : 'none' };
}
/** The public list holds the latest videos. One that is missing between them was deleted or hidden; an older one only dropped out, and its last numbers count. `every`: newest first. */
export function stillPublic(every, lastSync) {
  const listed = every.filter((v) => +v.seenAt === +(lastSync ?? 0)); const oldest = listed.at(-1)?.publishedAt ?? Infinity;
  return { listed, kept: every.filter((v) => +v.seenAt === +(lastSync ?? 0) || v.publishedAt < oldest) };
}

/** The comparison for one channel. `types` says what kind of video the studio made, by YouTube id. */
export function compare(videos, types = new Map()) {
  const { l, all, scores } = scored(videos); if (l.length < NEED) return { measured: l.length, traits: [], best: [] };
  const asked = questions(l, types).map((q) => {
    const score = (v, i) => (q.scores === 'all' ? all[i] : scores.get(v)); const side = (is) => l.map((v, i) => [v, score(v, i), q.has[i]]).filter((x) => x[2] === is);
    return { ...q, yes: side(true), no: side(false) };
  }).filter((q) => q.yes.length >= SIDE && q.no.length >= SIDE);
  const traits = asked.map(({ group, key, label, other, yes, no }) => {
    const { times, sure } = judge(yes.map((x) => x[1]), no.map((x) => x[1]), asked.length);
    return { group, key, label, other, videos: yes.length, others: no.length, times: one(times), sure, examples: [...yes].sort((x, y) => (times >= 1 ? y[1] - x[1] : x[1] - y[1])).slice(0, 3).map(([v, s]) => ({ ytId: v.ytId, title: v.title, times: one(s) })) };
  });
  const rank = { clear: 0, hint: 1, none: 2 }; traits.sort((a, b) => rank[a.sure] - rank[b.sure] || Math.abs(Math.log(b.times || 0.01)) - Math.abs(Math.log(a.times || 0.01)));
  const best = l.map((v) => [v, scores.get(v)]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([v, s]) => ({ ytId: v.ytId, title: v.title, thumb: v.thumb, views: v.views, publishedAt: v.publishedAt, times: one(s) }));
  return { measured: l.length, traits, best };
}

/** The comparison for one linked channel or for each of them. */
export async function works(id) {
  const linked = await Channel.find({ connected: true }).sort('order createdAt').select('name lastSync').lean();
  const chosen = typeof id === 'string' && id ? linked.filter((c) => String(c._id) === id) : linked;
  return { connected: chosen.length > 0, need: NEED, young: YOUNG, channels: await Promise.all(chosen.map(async (c) => {
    const every = await YtVideo.find({ channel: c._id }).sort('-publishedAt').lean();
    const { listed, kept } = stillPublic(every, c.lastSync);
    const own = await Video.find({ 'youtube.id': { $in: kept.map((v) => v.ytId) } }).select('youtube.id type').lean();
    const waiting = listed.filter((v) => (!v.durationSec || !v.look) && (v.tries ?? 0) < TRIES).length;
    return { channel: { _id: c._id, name: c.name }, checkedAt: c.lastSync ?? null, known: kept.length, waiting, ...compare(kept, new Map(own.map((v) => [v.youtube.id, v.type]))) };
  })) };
}
