/** The story check of films: contradictions are corrected once, what is left is shown, and the film goes on in any case. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { testDb } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>; let A: typeof import('../src/agents/index.ts'); const at = (n: string) => path.join(db.tmp, n);
const says = (...x: unknown[]) => fs.writeFileSync(at('says.json'), JSON.stringify(x)); const asked = () => (fs.existsSync(at('asked.txt')) ? fs.readFileSync(at('asked.txt'), 'utf8').split('\n====\n').filter(Boolean) : []);
before(async () => {
  db = await testDb('story'); process.env.CLAUDE_BIN = at('claude'); process.env.MOVIE_LLM = 'claude';
  fs.writeFileSync(at('claude'), `#!${process.execPath}
const fs = require('fs'); if (process.argv[2] === 'auth') { console.log('{"loggedIn":true}'); process.exit(0); } let s = '';
process.stdin.on('data', (d) => { s += d; }).on('end', () => { fs.appendFileSync(${JSON.stringify(at('asked.txt'))}, s + '\\n====\\n'); const f = ${JSON.stringify(at('says.json'))}; const l = JSON.parse(fs.readFileSync(f)); const x = l.shift(); fs.writeFileSync(f, JSON.stringify(l)); console.log(JSON.stringify(x === 'fail' ? { is_error: true, result: 'Broken' } : { is_error: false, structured_output: Array.isArray(x) ? { breaks: x } : x })); });
`, { mode: 0o755 });
  A = await import('../src/agents/index.ts');
});
after(() => db.stop());
const solid = (action: string, more: object = {}) => ({ title: 'Mia', language: 'English', logline: 'x', cast: [{ id: 'mia', name: 'Mia', species: 'fox', role: 'hero', look: 'Red coat' }], places: [{ id: 'wood', name: 'Wood', kind: 'forest', look: 'Green' }], props: [], scenes: ['s1', 's2'].map((id) => ({ id, title: id, place: 'wood', duration: 5, action, cast: ['mia'], props: [], lines: [{ speaker: 'narrator', text: 'Hello.' }] })), ...more });
const flat = (narration: string) => ({ title: 'Rain', language: 'English', logline: 'x', palette: { background: '#0f1b3d', surface: '#1c2c5b', text: '#ffffff', accent: '#ffc247', second: '#5fd0e6' }, facts: [], scenes: ['s1', 's2'].map((id) => ({ id, title: id, duration: 5, narration, slide: { template: 'title', heading: 'Rain', text: '', items: [], form: 'none', unit: '', visual: '', effect: 'none' } })) });
async function write(action: 'write-script' | 'write-motion-script', signal = new AbortController().signal) {
  const logs: string[] = []; let calls = 0; const saved: any[] = []; const n = asked().length; const ctx: any = { project: { _id: '6b341194f2a8cdfae755c466', title: 'T', prompt: 'P', language: 'English', durationSec: 10, mode: 'explainer', version: 1, library: [] }, dep: () => ({ scenes: 2, words: 20 }), feedback: '', signal, recall: async () => '', progress() {}, log: (m: string) => logs.push(m), cost: async (c: any) => { calls += c.calls ?? 0; }, save: async (x: any) => { saved.push(x); return { ...x, version: 1, file: 'x' }; } };
  const def: any = A.AGENTS['script-writer'].actions[action]; const out = await def.run({}, ctx); assert.deepEqual(def.output.parse({ ...out, ref: { kind: 'script', name: 's', version: 1, file: 'x', procedural: false, label: 'x' } }).script, out.script, 'the result of the check is kept in the task'); assert.deepEqual(saved[0].data, out.script);
  return { script: out.script, c: out.script.continuity, logs: logs.join('\n'), calls, asked: asked().slice(n) };
}
const wrong = (...scenes: number[]) => ({ scenes, earlier: false, problem: 'The coat changes.', fix: 'Keep it red.' });

test('both kinds of script are checked, corrected once and checked again', async () => {
  for (const [action, make] of [['write-script', solid], ['write-motion-script', flat]] as const) {
    says(make('Blue coat'), [wrong(1, 2)], make('Red coat'), []); let r = await write(action); assert.deepEqual([r.c, r.calls], [{ checked: true, corrected: 1, left: [] }, 4]); assert.match(JSON.stringify(r.script), /Red coat/); assert.doesNotMatch(JSON.stringify(r.script), /Blue coat/); assert.match(r.asked[1], /Scene 1\. .*Blue coat/); assert.match(r.asked[2], /Scenes 1, 2: The coat changes\.[\s\S]*Blue coat/);
    says(make('Red coat'), []); r = await write(action); assert.deepEqual([r.c, r.calls], [{ checked: true, corrected: 0, left: [] }, 2]);
    says(make('Blue coat'), [wrong(2)], make('Blue coat'), [wrong(2)]); r = await write(action); assert.deepEqual(r.c.left, [{ scenes: ['s2'], problem: 'The coat changes.' }]); assert.equal(r.asked.length, 4, 'no endless loop'); assert.match(r.logs, /0 corrected, 1 left/);
  }
});
test('a check or a correction that fails keeps the script', async () => {
  says(solid('Walks'), 'fail'); let r = await write('write-script'); assert.deepEqual(r.c, { checked: false, corrected: 0, left: [] }); assert.match(r.logs, /could not be checked: Broken/);
  says(solid('Walks'), [wrong(1)], 'fail'); r = await write('write-script'); assert.equal(r.c.left.length, 1); assert.match(r.logs, /could not be corrected/);
  says(solid('Walks'), [wrong(1)], solid('Runs'), 'fail'); r = await write('write-script'); assert.equal(r.c.checked, false); assert.equal(r.script.scenes[0].action, 'Runs');
  says(solid('Walks'), [wrong(9), { scenes: 'x' }, null, { ...wrong(1), problem: '' }]); r = await write('write-script'); assert.equal(r.calls, 2, 'findings without a scene or a reason are ignored'); assert.deepEqual(r.c.left, []);
});
test('scripts of the built-in rules are not sent to an AI', async () => {
  process.env.MOVIE_LLM = 'off'; try { const n = asked().length; const r = await write('write-script'); assert.equal(r.c, undefined); assert.equal(asked().length, n); } finally { process.env.MOVIE_LLM = 'claude'; }
});
