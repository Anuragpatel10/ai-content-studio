/** YouTube's rules as code, and what a film's own files say about the two upload questions. No network, no browser. Sources and date: references/youtube-rules.md */
import fs from 'node:fs';
import path from 'node:path';

export const CHECKED = '2026-12-31';
export const LIMIT = { title: 100, titleShown: 60, description: 5000, tags: 500, tag: 100, hashtags: 60, thumbMb: 50, thumbGoalMb: 2, thumbSide: 640, chapters: 3, chapterSec: 10, shortSec: 180 };

/** Square or upright and up to three minutes: YouTube files it under Shorts. */
export const kindOf = ({ width, height, sec }) => (height >= width && sec <= LIMIT.shortSec ? 'short' : 'video');
export const thumbSize = (kind) => (kind === 'short' ? [1080, 1920] : [1280, 720]);
export const clock = (t) => { const s = Math.floor(t + 1e-6); const h = Math.floor(s / 3600); const m = Math.floor(s / 60) % 60; return `${h ? `${h}:` : ''}${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const letters = (s) => [...new Intl.Segmenter('hi').segment(s)].length;

/** Join scenes until each part has ten whole seconds. Empty when YouTube would not show the chapters. */
export function chaptersOf(scenes, sec) {
  const out = [];
  for (const s of scenes) {
    const at = Math.floor(s.at + 1e-6); const last = out.at(-1);
    if (!last || (at - last.at >= LIMIT.chapterSec && Math.floor(sec) - at >= LIMIT.chapterSec)) out.push({ at, titles: [s.title] }); else last.titles.push(s.title);
  }
  return out.length >= LIMIT.chapters ? out : [];
}

/** The size of a JPEG or PNG, from its header. */
export function pictureSize(b) {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { type: 'PNG', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
      const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { type: 'JPEG', width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}

export const tagsLength = (tags) => tags.reduce((n, t) => n + t.length + (/\s/.test(t) ? 2 : 0), 0) + Math.max(0, tags.length - 1);
const STAMP = /^\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?!\d)\s*[-–—:|.)]?\s*(.*)$/;
export const readChapters = (text) => text.split('\n').map((l) => l.match(STAMP)).filter(Boolean).map((m) => ({ at: Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]), name: m[4].trim(), text: m[0].trim() }));

/** Look at a finished pack. `error`: YouTube refuses or ignores it, or it is unfinished. `warning`: allowed, but worth another look. */
export function checkPack(dir) {
  const found = []; const say = (level) => (file, text) => found.push({ level, file, text }); const error = say('error'); const warning = say('warning');
  const read = (name) => { const f = path.join(dir, name); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim() : null; };
  let facts = null; try { facts = JSON.parse(read('facts.json')); } catch { /* reported below */ }
  if (!facts) { error('facts.json', 'is missing or damaged. Run "facts" first'); return found; }
  const kind = facts.kind; const hindi = /hindi|hinglish/i.test(facts.language ?? '');
  if (facts.video && !fs.existsSync(facts.video.file)) warning('facts.json', 'the video it was made from is gone');
  else if (facts.video && fs.statSync(facts.video.file).size !== facts.video.bytes) error('facts.json', 'the video has changed since. Run "facts" again');

  const title = read('title.txt'); const description = read('description.txt'); const tagText = read('tags.txt');
  for (const [name, text] of [['title.txt', title], ['description.txt', description], ['tags.txt', tagText]]) {
    if (!text) { error(name, 'is missing or empty'); continue; }
    if (/[<>]/.test(text)) error(name, 'has < or >, which YouTube refuses');
    if (/\bTODO\b|\bXXX\b|\{\{|\[(?:your|add|link|insert|यहाँ)[^\]]*\]/i.test(text)) error(name, 'still has a placeholder');
    if (/(?:\/home\/|\/Users\/|[A-Z]:\\)|[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(text)) warning(name, 'has an email address or a path of this computer. Should everybody see it?');
  }
  const titles = [['title.txt', title], ...(read('titles-more.txt') ?? '').split('\n').filter((l) => l.trim()).map((l) => ['titles-more.txt', l.trim()])].filter(([, t]) => t);
  for (const [name, t] of titles) {
    if (t.includes('\n')) error(name, 'must be one line');
    if (t.length > LIMIT.title) error(name, `has ${t.length} characters; ${LIMIT.title} are allowed: "${t.slice(0, 40)}…"`);
    else if (letters(t) > LIMIT.titleShown) warning(name, `is long (${letters(t)} letters), and phones cut it off: "${t.slice(0, 40)}…"`);
    if (hindi && !/\p{Script=Devanagari}/u.test(t)) warning(name, `the film is in Hindi and this title has no Hindi letters: "${t}"`);
    if (/^\s*test\b/i.test(t)) warning(name, 'begins with "Test"');
    if (/[!?]{3,}/.test(t) || /\b[A-Z]{4,}\b.*\b[A-Z]{4,}\b/.test(t)) warning(name, `shouts: "${t}"`);
  }
  if (description) {
    if (description.length > LIMIT.description) error('description.txt', `has ${description.length} characters; ${LIMIT.description} are allowed`);
    else if (Buffer.byteLength(description) > LIMIT.description) warning('description.txt', `has ${Buffer.byteLength(description)} bytes. YouTube's page says 5,000 characters, but some of its documents say bytes, and a Hindi letter has three`);
    if (/#\s/.test(description)) warning('description.txt', 'has a # followed by a space, which is no hashtag');
    if (description.split('\n').some((l) => l.split(/[,،|]/).length >= 9)) warning('description.txt', 'looks as if it has a list of tags in it. YouTube counts that as spam; tags belong in tags.txt');
    const ch = readChapters(description);
    if (ch.length) {
      if (ch[0].at !== 0) error('description.txt', `chapters: the first time must be 00:00, not "${ch[0].text}"`);
      if (ch.length < LIMIT.chapters) error('description.txt', `chapters: ${ch.length} found, at least ${LIMIT.chapters} are needed`);
      ch.forEach((c, i) => {
        const end = ch[i + 1]?.at ?? Math.floor(facts.sec);
        if (!c.name) error('description.txt', `chapters: "${c.text}" has no name`);
        if (c.at >= facts.sec) error('description.txt', `chapters: "${c.text}" is after the end of the video (${clock(facts.sec)})`);
        else if (end <= c.at) error('description.txt', `chapters: the times after "${c.text}" do not go up`);
        else if (end - c.at < LIMIT.chapterSec) error('description.txt', `chapters: "${c.text}" is ${end - c.at} s long; at least ${LIMIT.chapterSec} are needed`);
      });
    }
  }
  const hashtags = `${title ?? ''}\n${description ?? ''}`.match(/#[\p{L}\p{M}\p{N}_]+/gu) ?? [];
  if (hashtags.length > LIMIT.hashtags) error('description.txt', `${hashtags.length} hashtags: above ${LIMIT.hashtags} YouTube ignores all of them`);
  else if (hashtags.length > 5) warning('description.txt', `${hashtags.length} hashtags. Three are shown at most, and more make each one count less`);

  if (tagText) {
    const tags = tagText.split(/[,\n]/).map((t) => t.trim()).filter(Boolean); const n = tagsLength(tags);
    if (n > LIMIT.tags) error('tags.txt', `has ${n} characters as YouTube counts them; ${LIMIT.tags} are allowed`);
    const seen = new Set();
    for (const t of tags) {
      if (t.length > LIMIT.tag) error('tags.txt', `one tag is longer than ${LIMIT.tag} characters and would be dropped: "${t.slice(0, 40)}…"`);
      if (/^[\u0000-\u00ff]$/.test(t)) error('tags.txt', `"${t}" is one letter and would be dropped`);
      if (seen.has(t.toLowerCase())) error('tags.txt', `"${t}" is there twice`); seen.add(t.toLowerCase());
      if (t.startsWith('#')) warning('tags.txt', `"${t}": tags are written without #`);
    }
  }

  const name = ['thumbnail.jpg', 'thumbnail.png'].find((f) => fs.existsSync(path.join(dir, f)));
  if (!name) error('thumbnail.jpg', 'is missing');
  else {
    const b = fs.readFileSync(path.join(dir, name)); const p = pictureSize(b); const mb = b.length / 1e6;
    if (!p) error(name, 'is not a JPEG or PNG picture');
    else {
      const want = kind === 'short' ? 9 / 16 : 16 / 9;
      if (Math.abs(p.width / p.height / want - 1) > 0.01) error(name, `is ${p.width}×${p.height}. A ${kind === 'short' ? 'Short needs 9:16' : 'video needs 16:9'}`);
      if (Math.min(p.width, kind === 'short' ? p.height : p.width) < LIMIT.thumbSide) error(name, `is too small (${p.width}×${p.height}); at least ${LIMIT.thumbSide} pixels are needed`);
      else if (kind === 'video' && p.width < 1280) warning(name, `is only ${p.width} pixels wide`);
    }
    if (mb > LIMIT.thumbMb) error(name, `is ${mb.toFixed(1)} MB; ${LIMIT.thumbMb} are allowed`);
    else if (mb > LIMIT.thumbGoalMb) warning(name, `is ${mb.toFixed(1)} MB. Allowed now, but older apps refuse more than ${LIMIT.thumbGoalMb}`);
    let made = null; try { made = JSON.parse(read('look/thumbnail.json')); } catch { /* made by hand */ }
    if (made?.text) {
      const words = made.text.replaceAll('|', ' ').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
      if (words.length > 5) warning(name, `has ${words.length} words; up to 4 can be read in a list`);
      if (made.share < 0.1) warning(name, `letters are ${Math.round(made.share * 100)}% of the height, too small on a phone. Use fewer words`);
      if (title && words.join(' ') === (title.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(' ')) warning(name, 'says the same as the title');
    }
  }

  const answers = read('answers.md');
  if (!answers) error('answers.md', 'is missing');
  else for (const line of answers.matchAll(/^Your decision \(([^)]+)\):[ \t]*(.*)$/gm)) if (!line[2].trim()) found.push({ level: 'open', file: 'answers.md', text: `${line[1]}: the user has not decided yet` });
  return found;
}

/** What the film's files say about the two questions. Evidence only: the user decides. */
export function evidence(f) {
  const kids = []; const ai = [];
  if (f.audience) kids.push(`${/child|kid|toddler|preschool|nursery|बच्च/i.test(f.audience) ? 'YES' : 'no'} | The plan of the film names its viewers: "${f.audience}"`);
  const animals = f.cast.filter((c) => c.species && !/human|man|woman|person|adult/i.test(c.species));
  if (f.cast.length) kids.push(`${f.mode !== 'realistic' ? 'YES' : '?'} | Characters: ${f.cast.map((c) => `${c.name}${c.species ? ` (${c.species})` : ''}`).join(', ')}${animals.length && f.mode !== 'realistic' ? '. Animated animals are characters that appeal to children' : ''}`);
  if (/animation/.test(f.mode)) kids.push('YES | It tells a story with cartoon figures');
  if (f.mode === 'explainer' || f.mode === 'advert') kids.push(`? | It is an ${f.mode}. Whether it is for children depends on the subject and on whom you made it for`);
  if (/child|kid|बच्च/i.test(f.prompt)) kids.push('YES | The request for the film speaks of children');

  ai.push(f.mode === 'realistic' ? 'YES | It is made of AI video clips that try to look real' : 'no | It is animation, which does not look like something that was filmed');
  const by = (re) => f.origins.filter((o) => re.test(`${o.kind} ${o.label}`));
  for (const o of by(/clip/i)) if (f.mode !== 'realistic') ai.push(`? | ${o.count} video clips: ${o.label}. Do they look like real footage?`);
  for (const o of by(/AI voice|MOVIE_VOICE_COMMAND/)) ai.push(`${o.provider === 'studio' ? 'no' : '?'} | ${o.count} spoken lines: ${o.label}${o.provider === 'studio' ? ', a voice of the program and not of a known person' : '. If it copies a voice: only your own is exempt, another person\'s is not'}`);
  for (const o of by(/^audio .*\bmusic\b/i).sort((a, b) => /^the mix|^voices/i.test(a.label) - /^the mix|^voices/i.test(b.label)).slice(0, 1)) ai.push(`${o.procedural ? 'no' : '?'} | Music: ${o.label}${o.procedural ? '. Not made by AI' : '. AI music that is the main thing in a video must be named'}`);
  for (const c of f.cast.filter((x) => x.record)) ai.push(`? | ${c.name} comes from your character library. Is it made from the photo of a real person?`);
  ai.push('? | Not visible in the files: does it show or imitate a real person, a real place or a real event as if it had happened?');
  return { kids, ai };
}
