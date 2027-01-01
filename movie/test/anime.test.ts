/** Anime films: what the stage can play, the clock of the shots, and the pictures of Blender 5 when it is there. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { AnimeScript, ACTIONS, checkAnime, figureIn, PALETTE, PLACES, signLayers, soundsOf, stageVersion, timeScene } from '../src/anime.ts';
import type { AnimeShot } from '../src/anime.ts';
import { blender } from '../src/blender.ts';
import { checkBrief } from '../src/brief.ts';
import { animeBlender, MOVIE } from '../src/config.ts';
import { MotionFilm, MotionScene } from '../src/media.ts';
import { routeByRules } from '../src/router.ts';
import { EFFECTS, rng } from '../src/sound.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'anime-')); after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const shot = (line: number, who: string, place: AnimeShot['place'], action: AnimeShot['action'], more: Partial<AnimeShot> = {}): AnimeShot => ({ line, who, place, action, feeling: 'happy', holds: 'none', camera: 'medium', mate: null, pot: false, mark: false, water: 0.2, pebbles: 0, drops: 0, rise: 0, sign: 'none', text: '', ...more });
const mate = (who: string, more = {}) => ({ who, action: 'stand' as const, feeling: 'sad' as const, holds: 'none' as const, ...more });
const script = (shots: AnimeShot[], lines = ['narrator', 'kho', 'narrator', 'narrator']): AnimeScript => AnimeScript.parse({ title: 'T', language: 'Hindi', logline: '', cast: [{ id: 'kalu', name: 'Kalu', figure: 'crow' }, { id: 'gilu', name: 'Gilu', figure: 'squirrel' }, { id: 'kho', name: 'Kho', figure: 'rabbit' }], scenes: [{ id: 's1', title: 'One', duration: 12, lines: lines.map((speaker) => ({ speaker, text: 'टप टप' })), shots }] });
const placed = (list: [number, string, number, number][], more = {}) => list.map(([index, speaker, at, sec]) => ({ sceneId: 's1', index, speaker, at, sec, ...more }));

test('only what the stage has is accepted, and the writer is told what is wrong', () => {
  const pair = shot(2, 'gilu', 'garden', 'stand', { mate: mate('kho') });
  assert.deepEqual(checkAnime(script([shot(1, 'kalu', 'sky', 'stand'), pair])), []);
  const wrong = (shots: AnimeShot[], lines?: string[]) => checkAnime(script(shots, lines)).join('; '); const quiet = ['narrator', 'narrator'];
  assert.match(wrong([shot(1, 'gilu', 'sky', 'stand')], quiet), /only the crow can be in the place "sky"/);
  assert.match(wrong([shot(1, 'gilu', 'garden', 'fly-in')], quiet), /only the crow can fly/);
  assert.match(wrong([shot(1, 'kalu', 'sky', 'drop', { drops: 1 })], quiet), /not possible in the place/);
  assert.match(wrong([shot(1, 'kalu', 'glass', 'stand', { mate: mate('kho') })], quiet), /only be together in garden and dry-pond/);
  assert.match(wrong([shot(1, 'kalu', 'pot', 'drink')], quiet), /only drink when/);
  assert.match(wrong([shot(1, 'kalu', 'pot', 'drop', { water: 0.8, drops: 4, rise: 0.1 })], quiet), /run over/);
  assert.match(wrong([shot(1, 'kalu', 'glass', 'drop', { pebbles: 10, drops: 5 })], quiet), /no room/);
  assert.match(wrong([shot(1, 'kalu', 'sky', 'stand')]), /kho speaks and is not in the picture/);
  assert.match(wrong([shot(2, 'kalu', 'sky', 'stand')], quiet), /starts at line 1/);
  assert.match(wrong([shot(1, 'lion', 'garden', 'stand')], quiet), /"lion" is not in the cast/);
  assert.match(wrong([shot(1, 'kalu', 'garden', 'stand', { sign: 'word' })], quiet), /needs a text/);
});
test('the request and the brief know the three figures', () => {
  for (const [text, figure] of [['एक प्यासा कौआ', 'crow'], ['Gilahri aur nut', 'squirrel'], ['a small hare', 'rabbit'], ['share the bread with a lion', null]] as const) assert.equal(figureIn(text), figure, text);
  assert.equal(routeByRules('An anime film about a crow').mode, 'anime-3d'); assert.equal(routeByRules('A cute rabbit walks through a forest').mode, 'animation-2d');
  const who = (id: string, look: string) => ({ id, name: id, species: null, look, voice: 'Asha' as const });
  const bad = (...characters: ReturnType<typeof who>[]) => checkBrief({ mode: 'anime-3d', reason: '', audience: 'x', look: 'x', scenes: [{ title: 'x', what: 'x' }], characters, narrator: 'Asha', music: 'calm', reuse: [], checks: [] }, { sec: 20, items: [] }).join('; ');
  assert.equal(bad(who('chutki', 'a squirrel')), ''); assert.match(bad(), /at least one/); assert.match(bad(who('sheru', 'a lion')), /cannot be seen/); assert.match(bad(who('a', 'a crow'), who('b', 'a crow')), /only one character/);
});
test('shots follow the voices, pebbles fall on their sound, and the two keep their sides', () => {
  const s = script([shot(1, 'gilu', 'garden', 'hop', { mate: mate('kho'), sign: 'title', text: 'T' }), shot(2, 'kho', 'garden', 'nod', { mate: mate('gilu') }), shot(3, 'kalu', 'pot', 'drop', { drops: 2, rise: 0.1 }), shot(4, 'kalu', 'sky', 'stand')]);
  const lines = placed([[0, 'narrator', 10.35, 2], [1, 'kho', 12.6, 2], [2, 'narrator', 15, 2.5], [3, 'narrator', 18, 2]]); Object.assign(lines[1], { mouth: [[0, 'rest'], [0.5, 'open']] }); Object.assign(lines[2], { words: [{ text: 'टप!', from: 1, to: 1.3 }] });
  const t = timeScene(s, 's1', 10, 11, 24, lines, 5);
  assert.deepEqual(t.shots.map((x) => x.id), [5, 6, 7, 8]); assert.equal(t.shots[0].from, 0); assert.equal(t.shots.at(-1)!.to, 11);
  t.shots.slice(1).forEach((x, i) => { assert.equal(x.from, t.shots[i].to); assert.ok(Math.abs(x.from * 24 - Math.round(x.from * 24)) < 0.03, 'a cut is on a picture'); });
  assert.ok(Math.abs(t.shots[1].from - 2.4) < 0.05); assert.deepEqual([t.shots[1].who, t.shots[1].mate!.who, t.shots[1].mate!.action], ['Squirrel', 'Rabbit', 'nod']);
  assert.deepEqual(t.shots[1].mate!.talk, [[2.6, 4.6]]); assert.deepEqual(t.shots[1].talk, [], 'only the rabbit speaks');
  assert.equal(t.voice[Math.round(2.8 * 24)], 0); assert.equal(t.voice[Math.round(3.5 * 24)], 1); assert.equal(t.voice[Math.round(6 * 24)], 0, 'the narrator moves no mouth');
  assert.equal(t.shots[2].hits.length, 2); assert.ok(Math.abs(t.shots[2].hits[0] - 6.05) < 0.01); assert.ok(t.shots[2].hits[1] > 6.1 && t.shots[2].hits[1] < t.shots[2].to);
  const sounds = soundsOf(t.shots, t.signs); assert.deepEqual(sounds.map((x) => x.kind), ['hop', 'plop', 'plop', 'flutter', 'sparkle']); for (const x of sounds) assert.ok(EFFECTS[x.kind](rng(1), x.sec).some((v) => Math.abs(v) > 0.05), x.kind);
  MotionScene.parse({ sceneId: 's1', title: 'x', duration: 11, background: { from: '#000000', to: '#000000', pattern: 'none' }, transition: { type: 'cut', duration: 0 }, sounds, ambience: 'meadow', layers: signLayers(t.signs) });
  const quick = timeScene(s, 's1', 0, 4, 24, placed([[0, 'narrator', 0.3, 0.5], [1, 'kho', 0.9, 0.5], [2, 'narrator', 1.6, 0.5], [3, 'narrator', 3.6, 0.3]])); assert.ok(quick.shots.every((x) => x.to - x.from >= 1), 'no shot is too short to be seen');
});
test('words stand on a plate of their own, so the engine never darkens the picture', () => {
  for (const kind of ['title', 'word', 'count', 'message'] as const) for (const two of [false, true]) for (const text of ['3', 'कौवा और गिलहरी', 'word '.repeat(12).trim()]) {
    const [plate, words] = signLayers([{ kind, text, two, at: 1, until: 2 }] as any); assert.deepEqual([plate.kind, words.kind], ['panel', 'text']); assert.ok(plate.z < words.z && plate.w > words.w && plate.h > words.h); assert.deepEqual([plate.x, plate.y, plate.at, plate.until], [words.x, words.y, words.at, words.until]);
    assert.ok(plate.x - plate.w / 2 >= 0 && plate.x + plate.w / 2 <= 100 && plate.y - plate.h / 2 >= 0, `${kind} is inside the picture`);
  }
});
test('the version of the drawing code is known without Blender', () => { assert.match(stageVersion(path.join(MOVIE, 'workers', 'blender')), /^[0-9a-f]{12}$/); MotionFilm.shape.palette.parse(PALETTE); });

test('Blender builds every place with every action, and keeps the pictures that are there', { skip: !animeBlender() && 'Blender 5.1 is not installed' }, async () => {
  const s = script([shot(1, 'kalu', 'sky', 'stand')], ['narrator']); let at = 0;
  const one = (x: AnimeShot) => { const [y] = timeScene({ ...s, scenes: [{ ...s.scenes[0], shots: [x] }] }, 's1', 0, 2, 24, []).shots; const from = at; at += 2; return { ...y, from, to: at, hits: y.hits.map((h) => h + from) }; };
  const shots = [...Object.keys(PLACES).flatMap((place) => ACTIONS[place as AnimeShot['place']].map((action) => one(shot(1, 'kalu', place as AnimeShot['place'], action, action === 'drop' ? { drops: 1, rise: 0.1 } : action === 'drink' ? { water: 0.92 } : {})))),
    one(shot(1, 'gilu', 'garden', 'walk-away', { holds: 'nut', mate: mate('kho', { action: 'wave', holds: 'carrot' }) })), one(shot(1, 'kho', 'dry-pond', 'walk-in', { mate: mate('kalu') }))];
  const ask = { voice: [], fps: 24, count: at * 24, width: 64, height: 36, samples: 1, out: path.join(tmp, 'f') }; const o = { tmp, signal: AbortSignal.timeout(100_000) };
  const r = await blender<{ made: number }>('anime', { ...ask, shots, check: true, only: shots.map((x) => Math.round((x.from + 1) * 24)) }, o); assert.equal(r.made, shots.length);
  const small = { ...ask, shots: shots.slice(-1).map((x) => ({ ...x, from: 0, to: 2 })), count: 2 };
  assert.equal((await blender<{ made: number }>('anime', { ...small, count: 1 }, o)).made, 1); const first = fs.readFileSync(path.join(tmp, 'f', 'f000000.png')); const next = await blender<{ made: number; kept: number }>('anime', small, o); assert.deepEqual([next.made, next.kept], [1, 1]);
  assert.ok(first.equals(fs.readFileSync(path.join(tmp, 'f', 'f000000.png')))); const png = fs.readFileSync(path.join(tmp, 'f', 'f000001.png')); assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [64, 36]);
});
