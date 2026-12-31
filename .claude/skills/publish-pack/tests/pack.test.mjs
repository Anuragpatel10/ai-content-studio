/** The rules, without a film, a browser or the network: node --test .claude/skills/publish-pack/tests/pack.test.mjs */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { chaptersOf, checkPack, evidence, kindOf, pictureSize, readChapters, tagsLength } from '../scripts/rules.mjs';

const png = (w, h, bytes = 100) => { const b = Buffer.alloc(bytes); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const GOOD = {
  'facts.json': JSON.stringify({ kind: 'video', language: 'Hindi', sec: 65.4 }), 'title.txt': 'मिनी की लाल गेंद किसे मिली?\n', 'tags.txt': 'hindi kahani, मिनी, भालू की कहानी\n',
  'description.txt': 'मिनी को एक गेंद मिली।\n\n00:00 गेंद\n00:20 नदी\n00:45 दोस्त\n\n#हिंदीकहानी #बच्चे\n', 'thumbnail.png': png(1280, 720),
  'answers.md': 'Your decision (made for kids): yes\nYour decision (AI use): no\n',
};
function check(change = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-test-'));
  try { for (const [f, x] of Object.entries({ ...GOOD, ...change })) if (x !== null) fs.writeFileSync(path.join(dir, f), x); return checkPack(dir); } finally { fs.rmSync(dir, { recursive: true }); }
}
const finds = (change, level, re) => { const found = check(change); assert.ok(found.some((x) => x.level === level && re.test(`${x.file}: ${x.text}`)), `${re} not in ${JSON.stringify(found)}`); };
const about = (text) => ({ 'description.txt': text });

test('a good pack has nothing to say', () => assert.deepEqual(check(), []));

test('every broken rule is found', () => {
  for (const f of Object.keys(GOOD)) finds({ [f]: null }, 'error', /missing/);
  finds({ 'title.txt': 'क'.repeat(101) }, 'error', /101 characters/);
  finds({ 'title.txt': 'मिनी <3 भोलू' }, 'error', /</);
  finds({ 'title.txt': 'मिनी\nभोलू' }, 'error', /one line/);
  finds(about('क'.repeat(5001)), 'error', /5001 characters/);
  finds(about('कहानी [your channel link]'), 'error', /placeholder/);
  finds(about('00:05 क\n00:20 ख\n00:40 ग'), 'error', /first time must be 00:00/);
  finds(about('00:00 क\n00:30 ख'), 'error', /2 found/);
  finds(about('00:00 क\n00:08 ख\n00:40 ग'), 'error', /8 s long/);
  finds(about('00:00 क\n00:20 ख\n01:00 ग'), 'error', /5 s long/);
  finds(about('00:00 क\n00:40 ख\n00:20 ग'), 'error', /do not go up/);
  finds(about('00:00 क\n00:20 ख\n02:00 ग'), 'error', /after the end/);
  finds(about(Array.from({ length: 61 }, (_, i) => `#क${i}`).join(' ')), 'error', /61 hashtags/);
  finds({ 'tags.txt': Array.from({ length: 60 }, (_, i) => `कहानी नंबर ${i}`).join(',') }, 'error', /are allowed/);
  finds({ 'tags.txt': 'Mini, mini' }, 'error', /twice/);
  finds({ 'tags.txt': 'a, मिनी' }, 'error', /one letter/);
  finds({ 'thumbnail.png': png(1080, 1920) }, 'error', /needs 16:9/);
  finds({ 'thumbnail.png': png(320, 180) }, 'error', /too small/);
  finds({ 'thumbnail.png': png(1280, 720, 51e6) }, 'error', /51\.0 MB/);
  finds({ 'thumbnail.png': Buffer.from('no picture') }, 'error', /not a JPEG or PNG/);
  finds({ 'facts.json': JSON.stringify({ kind: 'short', language: 'Hindi', sec: 65 }) }, 'error', /Short needs 9:16/);
});

test('doubtful things are warnings, and open questions stay open', () => {
  finds({ 'title.txt': 'The red ball' }, 'warning', /no Hindi letters/);
  finds({ 'title.txt': 'Test: मिनी' }, 'warning', /begins with "Test"/);
  finds(about('क'.repeat(2000)), 'warning', /6000 bytes/);
  finds(about('कहानी, मिनी, भोलू, गेंद, नदी, भालू, चूहा, हिंदी, बच्चे'), 'warning', /spam/);
  finds(about('someone@example.com'), 'warning', /email/);
  finds({ 'answers.md': 'Your decision (made for kids):\nYour decision (AI use): no\n' }, 'open', /made for kids/);
});

test('chapters are joined until each has ten seconds, or left out', () => {
  const scenes = (...at) => at.map((x) => ({ at: x, title: `s${x}` }));
  assert.deepEqual(chaptersOf(scenes(0, 5, 12.4, 25, 38), 45).map((c) => c.at), [0, 12, 25]);
  assert.deepEqual(chaptersOf(scenes(0, 5, 10, 16, 23), 30), []);
  assert.deepEqual(readChapters('कहानी 10:30 बजे\n1:02:03 - अंत').map((c) => [c.at, c.name]), [[3723, 'अंत']]);
});

test('tags, sizes and Shorts are measured as YouTube does', () => {
  assert.equal(tagsLength(['Foo Baz', 'Foo']), 9 + 1 + 3);
  assert.deepEqual(pictureSize(png(12, 34)), { type: 'PNG', width: 12, height: 34 });
  assert.equal(kindOf({ width: 720, height: 1280, sec: 180 }), 'short'); assert.equal(kindOf({ width: 720, height: 1280, sec: 181 }), 'video'); assert.equal(kindOf({ width: 1280, height: 720, sec: 30 }), 'video');
});

test('the facts for the two questions lead the right way', () => {
  const film = { mode: 'animation-3d', audience: 'Young children', prompt: '', cast: [{ name: 'Mini', species: 'mouse' }], origins: [{ kind: 'audio', provider: 'studio', label: 'AI voice made on this computer', count: 2 }, { kind: 'audio', provider: 'synthesiser', label: 'Music made from code', procedural: true, count: 1 }] };
  const cartoon = evidence(film); assert.ok(cartoon.kids.every((x) => x.startsWith('YES'))); assert.ok(!cartoon.ai.some((x) => x.startsWith('YES')));
  assert.ok(evidence({ ...film, mode: 'realistic' }).ai.some((x) => x.startsWith('YES')));
  assert.ok(evidence({ ...film, origins: [{ ...film.origins[0], provider: 'ai-voice' }] }).ai.some((x) => x.startsWith('?') && /only your own/.test(x)));
});
