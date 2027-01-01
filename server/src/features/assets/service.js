/**
 * Everything the studio has made or was given, in one list: search, tags, where it is used, and identical copies.
 * The list is worked out from the records each time, so it cannot disagree with them. Only the tags are stored here. No file is ever changed.
 * Voice samples and voices are private recordings of people, so they are not in it.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { LibraryItem, Project, artifactStores } from '../../../../movie/src/db.ts';
import { AssetTag, Channel, Character, Video, VoiceJob, VoiceSound } from '../../core/models.js';
import { HttpError, UPLOADS } from '../../core/lib.js';
import { lookText } from '../../core/dna.js';
import { inScene } from '../../core/names.js';
import { inside } from '../../engines/speech/paths.js';
import { LIBRARY } from '../system/files.js';

const PAGE = 60; const MAX_TAGS = 20; const TAG_LENGTH = 30;
export const KINDS = ['picture', 'video', 'sound', 'model', 'character'];
const PICTURE = /\.(png|jpe?g|webp)$/i;
const plain = (s) => String(s ?? '').normalize('NFC').toLowerCase();
const nice = (s) => { const t = String(s ?? '').replace(/[-_]+/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
const text = (v) => (typeof v === 'string' ? v : '');

/** Pictures in the uploads folder. Their records are the videos, characters and channels that show them. */
async function pictures(videos, characters) {
  const found = new Map(); const at = (url) => { if (!url?.startsWith('/uploads/') || !PICTURE.test(url)) return null; const x = found.get(url) ?? { url, titles: [], words: [], used: new Map() }; found.set(url, x); return x; };
  const uses = (url, use, title, ...words) => { const x = at(url); if (!x) return; x.used.set(use.to, use); if (title) x.titles.push(title); x.words.push(...words); };
  for (const c of characters) { const use = { label: c.name, to: `/characters/${c._id}` }; uses(c.art, use, c.name, 'portrait', c.look, c.aka); for (const r of c.dna?.refs ?? []) uses(r.url, use, `${c.name}${r.view ? `, ${r.view}` : ''}`, 'reference', c.look, c.aka); }
  for (const v of videos) {
    const use = { label: v.title, to: `/videos/${v._id}/script` };
    for (const s of v.scenes ?? []) uses(s.art, use, s.title, s.shows, s.cast, s.place, v.title);
    uses(v.art, use, '', v.title); for (const t of v.thumbnails ?? []) uses(t.art, use, '', v.title, t.label, 'thumbnail');
  }
  for (const c of await Channel.find().select('name art').lean()) uses(c.art, { label: c.name, to: `/channels/${c._id}` }, c.name, 'channel');
  for (const name of await fs.readdir(UPLOADS).catch(() => [])) at(`/uploads/${name}`);
  return Promise.all([...found.values()].map(async (x) => {
    const file = path.join(UPLOADS, path.basename(x.url)); const st = await fs.stat(file).catch(() => null);
    return { key: `upload:${path.basename(x.url)}`, kind: 'picture', title: x.titles.find(Boolean) || [...x.used.values()][0]?.label || 'Picture that is not used', from: null, origin: '', url: x.url, preview: x.url, used: [...x.used.values()], words: [...x.titles, ...x.words], at: st?.mtime ?? null, bytes: st?.size ?? 0, file: st ? file : null, missing: !st };
  }));
}

const STAGES = ['original', 'processed', 'optimized'];
/** Pictures, clips, sounds, models and videos of AI studio films: the newest version of each. */
async function films() {
  const [projects, lists] = await Promise.all([Project.find().select('title slug').lean(), Promise.all(artifactStores().map((M) => M.find({ kind: { $in: ['image', 'clip', 'audio', 'model', 'animation', 'video'] }, file: { $ne: null } })
    .select('project kind name version file bytes sha256 label createdAt meta.prompt meta.text meta.speaker meta.role meta.stage meta.subject').lean()))]);
  const film = new Map(projects.map((p) => [String(p._id), p])); const last = new Map();
  for (const a of lists.flat()) { if (!film.has(String(a.project))) continue; const k = `${a.project}/${a.kind}/${a.name}`; const old = last.get(k); if (!old || old.a.version < a.version) last.set(k, { a, n: (old?.n ?? 0) + 1 }); else old.n++; }
  // A model is saved after every step of its making. Only the finished one counts.
  const base = (a) => a.name.replace(/-(processed|optimized)$/, ''); const rank = (a) => (a.kind === 'animation' ? 9 : Math.max(0, STAGES.indexOf(a.meta?.stage ?? a.name.match(/-(processed|optimized)$/)?.[1]))); const best = new Map(); const shots = new Map(); const posters = new Map();
  for (const { a } of last.values()) {
    if (['model', 'animation'].includes(a.kind)) { const k = `${a.project}/${base(a)}`; if (!best.has(k) || rank(best.get(k)) < rank(a)) best.set(k, a); }
    if (a.kind === 'image' && a.meta?.role === 'poster') posters.set(String(a.project), a);
    if (a.kind === 'image' && a.name.endsWith('-model')) shots.set(`${a.project}/${a.name.slice(0, -6)}`, a);
  }
  const KIND = { image: 'picture', clip: 'video', video: 'video', audio: 'sound', model: 'model', animation: 'model' };
  return [...last.values()].flatMap(({ a, n }) => {
    const p = film.get(String(a.project)); const solid = KIND[a.kind] === 'model'; const of = `${a.project}/${base(a)}`; if (solid && best.get(of) !== a) return [];
    const url = `/movie-files/${p.slug}/${a.file}`; const shot = solid ? shots.get(of) : a.kind === 'video' && posters.get(String(a.project)); const m = a.meta ?? {};
    const title = a.kind === 'video' ? `${p.title}${m.role === 'edit' ? ', edited' : ''}` : m.role === 'poster' ? `${p.title}, poster` : text(m.text) || nice(solid ? base(a) : a.name);
    return [{ key: `film:${a.project}/${solid ? 'model' : a.kind}/${solid ? base(a) : a.name}`, kind: KIND[a.kind], title: title.slice(0, 200), from: { label: p.title, to: `/movies/${p._id}/assets` }, origin: a.label, url, preview: a.kind === 'image' ? url : shot ? `/movie-files/${p.slug}/${shot.file}` : null, versions: n,
      used: [{ label: p.title, to: `/movies/${p._id}/overview` }], words: [a.name, p.title, text(m.prompt), text(m.speaker), text(m.role), text(m.subject)], at: a.createdAt, bytes: a.bytes, sha: a.sha256 || null }];
  });
}

/** Models kept from 3D animations. They have no page of their own any more, so one whose file is gone is left out: nothing could be done with it. */
async function library() {
  const [items, users] = await Promise.all([LibraryItem.find().lean(), Project.find({ 'library.0': { $exists: true } }).select('title library').lean()]); const last = new Map();
  for (const x of items) { const k = `${x.kind}/${x.key}`; const old = last.get(k); last.set(k, { x: !old || old.x.version < x.version ? x : old.x, ids: [...(old?.ids ?? []), String(x._id)] }); }
  return (await Promise.all([...last].map(async ([k, { x, ids }]) => {
    const file = path.join(LIBRARY, x.dir, x.model); const st = await fs.stat(file).catch(() => null); const url = (n) => `/api/movies/library/${x._id}/${n}`;
    return { key: `library:${k}`, kind: 'model', title: x.name || nice(x.key), from: null, origin: x.label, url: url(x.model), preview: x.preview ? url(x.preview) : null, versions: ids.length, words: [x.key, x.kind === 'character' ? 'character' : 'place', x.design?.description, x.source?.title],
      used: users.filter((p) => p.library.some((id) => ids.includes(String(id)))).map((p) => ({ label: p.title, to: `/movies/${p._id}/overview` })), at: x.createdAt, bytes: st?.size ?? 0, file };
  }))).filter((x) => x.bytes > 0);
}

async function sounds() {
  const [list, jobs] = await Promise.all([VoiceSound.find().lean(), VoiceJob.find({ 'output.file': { $ne: null }, kind: { $in: ['speech', 'dialogue'] } }).select('title output lines.text lines.speaker mix').lean()]);
  const page = (j) => ({ label: j.title, to: `/voice-studio/history/${j._id}` });
  return [...await Promise.all(list.map(async (s) => {
    const file = inside('assets', s.file); const st = await fs.stat(file).catch(() => null); const has = (j) => [j.mix?.music?.sound, ...(j.mix?.effects ?? []).map((e) => e.sound)].some((id) => String(id) === String(s._id));
    return { key: `sound:${s._id}`, kind: 'sound', title: s.name, from: { label: 'AI Voice Studio', to: '/voice-studio' }, origin: s.kind === 'music' ? 'Your music' : 'Your sound effect', url: `/api/voice-studio/sounds/${s._id}/audio`, preview: null, used: jobs.filter(has).map(page), words: [s.kind], at: s.createdAt, bytes: st?.size ?? 0, file: st ? file : null, missing: !st };
  })), ...await Promise.all(jobs.map(async (j) => ({ key: `speech:${j._id}`, kind: 'sound', title: j.title, from: { label: 'AI Voice Studio', to: '/voice-studio' }, origin: 'AI voice made on this computer', url: `/api/voice-studio/jobs/${j._id}/audio`, preview: null, used: [], own: true, words: [...j.lines.map((l) => l.text), ...j.lines.map((l) => l.speaker), 'speech'], at: j.output.at, bytes: j.output.bytes ?? 0, missing: !(await fs.stat(inside('out', j.output.file)).catch(() => null)) })))];
}

async function people(videos, characters) {
  const [projects, models] = await Promise.all([Project.find({ 'characters.0': { $exists: true } }).select('title characters').lean(), LibraryItem.find({ character: { $ne: null } }).select('name character').lean()]);
  const cast = videos.map((v) => ({ v, cast: (v.scenes ?? []).map((s) => `${s.cast ?? ''}, ${s.speaker ?? ''}`).join(', ') }));
  return characters.map((c) => ({
    key: `character:${c._id}`, kind: 'character', title: c.name, from: { label: 'Characters', to: `/characters/${c._id}` }, origin: 'Your character', url: null, preview: c.art || c.dna?.refs?.[0]?.url || null, words: [c.aka, c.tagline, lookText(c), c.dna?.species], at: c.updatedAt, bytes: 0,
    used: [...cast.filter(({ v, cast }) => (v.characters ?? []).some((id) => String(id) === String(c._id)) || inScene(c, { cast })).map(({ v }) => ({ label: v.title, to: `/videos/${v._id}/script` })),
      ...projects.filter((p) => p.characters.map(String).includes(String(c._id))).map((p) => ({ label: p.title, to: `/movies/${p._id}/overview` })), ...models.filter((m) => String(m.character) === String(c._id)).map((m) => ({ label: `3D model ${m.name}`, to: '/files?kind=model' }))],
  }));
}
const finished = (videos) => videos.filter((v) => v.output?.file).map((v) => ({ key: `video:${v._id}`, kind: 'video', title: v.title, from: { label: 'Videos', to: `/videos/${v._id}/script` }, origin: 'Made from pictures and voices on this computer', url: `/api/videos/${v._id}/video.mp4`, preview: v.art || null, used: [], own: true, words: [v.description, ...(v.tags ?? [])], at: v.output.at, bytes: v.output.bytes ?? 0 }));

const sums = new Map(); // file, size and time -> SHA-256
async function shaOf(file, st) {
  const k = `${file}|${st.size}|${st.mtimeMs}`; if (sums.has(k)) return sums.get(k);
  const h = createHash('sha256'); await pipeline(createReadStream(file), h); const sha = h.digest('hex'); if (sums.size > 5000) sums.clear(); sums.set(k, sha); return sha;
}
/** Mark files with exactly the same content. Only files of the same size are read. */
async function markCopies(list) {
  const sizes = Map.groupBy(list.filter((x) => x.bytes && (x.sha || x.file)), (x) => x.bytes);
  for (const same of sizes.values()) if (same.length > 1) for (const x of same) if (!x.sha) x.sha = await fs.stat(x.file).then((st) => shaOf(x.file, st)).catch(() => null);
  for (const same of Map.groupBy(list.filter((x) => x.sha), (x) => x.sha).values()) if (same.length > 1) for (const x of same) x.copies = same.filter((y) => y !== x).map((y) => ({ key: y.key, title: y.title, label: y.from?.label ?? 'Pictures' }));
}

async function everything() {
  const [videos, characters, tags] = await Promise.all([Video.find().select('title description tags art characters thumbnails output scenes.title scenes.shows scenes.cast scenes.speaker scenes.place scenes.art').lean(), Character.find().lean(), AssetTag.find().lean()]);
  const list = (await Promise.all([pictures(videos, characters), films(), library(), sounds(), people(videos, characters), finished(videos)])).flat(); await markCopies(list);
  const of = new Map(tags.map((t) => [t.key, t.tags])); for (const x of list) x.tags = of.get(x.key) ?? [];
  return list;
}
const unused = (x) => !x.used.length && !x.own;
const FILTERS = { all: () => true, unused, copies: (x) => !!x.copies, tagged: (x) => x.tags.length > 0 };

/** `q`: every word must be somewhere in the entry. Results with a word in the title or a tag come first, then the newest. */
export async function findAssets(query = {}) {
  const [q, kind, tag, only] = ['q', 'kind', 'tag', 'only'].map((k) => text(query[k]).trim());
  if (kind && !KINDS.includes(kind)) throw new HttpError(400, 'Unknown kind of file');
  if (only && !Object.hasOwn(FILTERS, only)) throw new HttpError(400, 'Unknown filter');
  const page = Math.min(1000, Math.max(0, Math.floor(Number(query.page)) || 0)); const words = plain(q.slice(0, 200)).split(/\s+/).filter(Boolean); const list = await everything();
  const fits = list.flatMap((x) => {
    const top = plain([x.title, ...x.tags].join(' ')); const all = `${top} ${plain([...x.words, x.origin, x.from?.label, ...x.used.map((u) => u.label)].join(' '))}`;
    if (!words.every((w) => all.includes(w)) || (tag && !x.tags.some((t) => plain(t) === plain(tag))) || !FILTERS[only || 'all'](x)) return [];
    return [{ x, rank: words.length && words.every((w) => top.includes(w)) ? 1 : 0 }];
  }).sort((a, b) => b.rank - a.rank || (b.x.at ?? 0) - (a.x.at ?? 0) || a.x.key.localeCompare(b.x.key));
  const counts = Object.fromEntries(KINDS.map((k) => [k, fits.filter((f) => f.x.kind === k).length])); const shown = kind ? fits.filter((f) => f.x.kind === kind) : fits;
  const byTag = Map.groupBy(list.flatMap((x) => x.tags), plain);
  return {
    items: shown.slice(page * PAGE, (page + 1) * PAGE).map(({ x: { words: _, file, sha, own, ...x } }) => ({ ...x, unused: unused({ ...x, own }), copies: x.copies ?? [] })), page, pages: Math.ceil(shown.length / PAGE), total: shown.length, all: list.length, counts,
    tags: [...byTag.values()].map((l) => ({ tag: l[0], n: l.length })).sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag)),
  };
}

export async function setTags({ key, tags } = {}) {
  if (typeof key !== 'string' || !Array.isArray(tags) || tags.some((t) => typeof t !== 'string')) throw new HttpError(400, 'Say which file, and its tags');
  const clean = [...new Map(tags.map((t) => t.normalize('NFC').replace(/[\s,]+/g, ' ').trim()).filter(Boolean).map((t) => [plain(t), t])).values()];
  if (clean.length > MAX_TAGS) throw new HttpError(400, `A file can have up to ${MAX_TAGS} tags`);
  if (clean.some((t) => [...t].length > TAG_LENGTH)) throw new HttpError(400, `A tag can have up to ${TAG_LENGTH} letters`);
  if (!(await everything()).some((x) => x.key === key)) throw new HttpError(404, 'This file is not there any more');
  if (clean.length) await AssetTag.updateOne({ key }, { $set: { tags: clean } }, { upsert: true }); else await AssetTag.deleteOne({ key });
  return { key, tags: clean };
}
