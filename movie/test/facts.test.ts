/** The fact check: off until it is turned on, sources only from real search results, one correction, and never a film that stops because of it. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { testDb } from './helpers.ts';

let db: Awaited<ReturnType<typeof testDb>>; let F: typeof import('../src/facts.ts'); let AI: any; let M: any; let A: typeof import('../src/agents/index.ts');
const file = (n: string) => path.join(db.tmp, n); const says = (...x: unknown[]) => fs.writeFileSync(file('says.json'), JSON.stringify(x)); const asked = () => (fs.existsSync(file('asked.txt')) ? fs.readFileSync(file('asked.txt'), 'utf8').split('\n====\n').filter(Boolean).map((x) => JSON.parse(x)) : []);
const page = (url: string, title = 'A "good" page') => ({ url, title });
before(async () => {
  db = await testDb('facts'); process.env.CLAUDE_BIN = file('claude'); process.env.MOVIE_LLM = 'claude';
  // Answers in order. One with `pages` is a search: it is written as the events of Claude Code.
  fs.writeFileSync(file('claude'), `#!${process.execPath}
const fs = require('fs'); const args = process.argv.slice(2); if (args[0] === 'auth') { console.log('{"loggedIn":true}'); process.exit(0); } let input = '';
process.stdin.on('data', (d) => { input += d; }).on('end', () => { if (input.startsWith('Check this script')) return console.log('{"is_error":false,"structured_output":{"breaks":[]}}'); fs.appendFileSync(${JSON.stringify(file('asked.txt'))}, JSON.stringify({ args, input }) + '\\n====\\n'); const f = ${JSON.stringify(file('says.json'))}; const list = JSON.parse(fs.readFileSync(f)); const x = list.shift(); fs.writeFileSync(f, JSON.stringify(list));
  const say = (o) => console.log(JSON.stringify(o)); if (!args.includes('stream-json')) return say({ is_error: false, structured_output: x }); if (x.broken) return console.log('oops'); if (x.limit) return say({ type: 'result', is_error: true, api_error_status: 429, result: 'Usage limit reached' });
  say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'WebSearch', input: {} }, { type: 'text', text: 'Links: [{"title":"Invented","url":"https://invented.example/"}]' }] } });
  say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'Links: ' + JSON.stringify(x.pages) }, { type: 'tool_result', tool_use_id: 'other', content: 'Links: [{"title":"Other tool","url":"https://other.example/"}]' }] } }); say({ type: 'result', is_error: false, structured_output: { claims: x.claims } }); });
`, { mode: 0o755 });
  [F, AI, M, A] = await Promise.all([import('../src/facts.ts'), import('../../server/src/engines/ai.js'), import('../../server/src/core/models.js'), import('../src/agents/index.ts')]);
});
after(() => db.stop());
const turn = async (on: boolean) => { const s = await M.settings(); s.set('ai.research', on); await s.save(); };
const claim = (n: number, verdict: string, urls: string[] = [], more: object = {}) => ({ n, claim: '', verdict, urls, note: 'It says so.', ...more });
const script = (facts: string[], narration = 'Rain falls.') => ({ title: 'Rain', language: 'English', logline: 'Rain', palette: { background: '#0f1b3d', surface: '#1c2c5b', text: '#ffffff', accent: '#ffc247', second: '#5fd0e6' }, facts: facts.map((c) => ({ claim: c, source: 'general knowledge, unchecked' })), scenes: [{ id: 's1', title: 'S', duration: 10, narration, slide: { template: 'title', heading: 'Rain', text: '', items: [], form: 'none', unit: '', visual: '', effect: 'none' } }] });
/** The real step that writes a script, by itself. */
async function write() {
  const saved: any[] = []; const logs: string[] = []; let calls = 0; const ctx: any = { project: { _id: '6b341194f2a8cdfae755c466', title: 'Rain', prompt: 'Rain', language: 'English', durationSec: 10, mode: 'explainer', version: 1 }, task: { history: [] }, feedback: '', signal: new AbortController().signal, recall: async () => '', progress() {}, log: (m: string) => logs.push(m), cost: async (c: any) => { calls += c.calls ?? 0; }, save: async (x: any) => { saved.push(x); return { ...x, version: 1, file: 'x' }; } };
  const before = asked().length; const out: any = await (A.AGENTS['script-writer'].actions['write-motion-script'] as any).run({}, ctx); assert.deepEqual(saved[0].data, out.script); return { facts: out.script.facts, script: out.script, logs: logs.join('\n'), calls, asked: asked().slice(before) };
}
const states = (l: any[]) => l.map((x) => x.check?.state);

test('only a page that the search returned is a source', () => {
  const facts = ['a', 'b', 'c', 'd', 'e'].map((x) => ({ claim: x, source: 's' })); const found = [page('https://www.usgs.gov/water/'), page('https://x.org/a?id=1')];
  const out = F.judge(facts, { claims: [claim(1, 'supported', ['http://usgs.gov/water#top']), claim(2, 'supported', ['https://nasa.gov/']), claim(3, 'contradicted', ['https://x.org/a?id=1', 'https://x.org/a?id=1']), claim(4, 'unclear', ['https://x.org/a?id=1']), claim(0, 'supported', ['https://x.org/a?id=1'], { claim: 'new one' }), claim(0, 'supported', [], { claim: 'a' })] } as any, found);
  assert.deepEqual(states(out), ['sourced', 'unproven', 'disputed', 'unproven', 'unproven', 'sourced']); assert.deepEqual(out[0].check!.sources, [page('https://www.usgs.gov/water/')]); assert.equal(out[2].check!.sources.length, 1); assert.match(out[1].check!.note, /No page/); assert.match(out[4].check!.note, /not checked/); assert.equal(out[5].claim, 'new one');
  assert.equal(F.judge([], { claims: [claim(1, 'supported', ['javascript:alert(1)'])] } as any, [page('javascript:alert(1)')]).length, 0); assert.deepEqual(AI.pagesIn('[{"title":"x","url":"javascript:alert(1)"},{"title":"q\\"q","url":"https://a.b/c"}]'), [{ title: 'q"q', url: 'https://a.b/c' }]);
  assert.equal(F.judge(Array(20).fill(facts[0]), { claims: [claim(0, 'supported', [], { claim: 'more' })] } as any, []).length, 20);
});
test('nothing is looked up until it is turned on', async () => {
  assert.equal((await M.settings()).ai.research, false); says(script(['Rain is water'])); const r = await write(); assert.equal(r.asked.length, 1); assert.equal(r.calls, 1); assert.ok(!r.asked[0].args.includes('WebSearch')); assert.deepEqual(r.facts, [{ claim: 'Rain is water', source: 'general knowledge, unchecked' }]);
});
test('turned on, every claim gets a source or is unproven, and the search is the only tool', async () => {
  await turn(true); says(script(['Rain is water', 'We are the best']), { pages: [page('https://a.org/rain')], claims: [claim(1, 'supported', ['https://a.org/rain']), claim(2, 'supported', ['https://invented.example/', 'https://other.example/'])] });
  const r = await write(); assert.deepEqual(states(r.facts), ['sourced', 'unproven'], 'addresses in the answer or from another tool are no sources'); assert.equal(r.calls, 2); const { args, input } = r.asked[1]; assert.equal(args[args.indexOf('--tools') + 1], 'WebSearch'); assert.equal(args[args.indexOf('--allowedTools') + 1], 'WebSearch'); assert.ok(args.includes('--safe-mode')); assert.match(input, /1\. Rain is water\n2\. We are the best[\s\S]*Rain falls/); assert.match(r.logs, /with 1 search: 1 with a source/);
});
test('a contradicted claim is corrected once and checked again', async () => {
  const no = { pages: [page('https://a.org/rain')], claims: [claim(1, 'contradicted', ['https://a.org/rain'], { note: 'Rain is water.' })] };
  says(script(['Rain is milk'], 'Milk falls.'), no, script(['Rain is water']), { pages: [page('https://a.org/rain')], claims: [claim(1, 'supported', ['https://a.org/rain'])] });
  let r = await write(); assert.deepEqual([r.calls, r.script.scenes[0].narration, states(r.facts)], [4, 'Rain falls.', ['sourced']]); assert.match(r.asked[2].input, /"Rain is milk": Rain is water\. \(https:\/\/a\.org\/rain\)[\s\S]*Milk falls/);
  says(script(['Rain is milk']), no, script(['Rain is milk']), no); r = await write(); assert.equal(r.asked.length, 4, 'no endless loop'); assert.deepEqual(states(r.facts), ['disputed']);
  says(script(['Rain is milk'], 'Milk falls.'), no, { bad: 1 }, { bad: 2 }); r = await write(); assert.deepEqual(states(r.facts), ['disputed']); assert.match(r.logs, /could not be corrected/);
});
test('a search that fails marks the claims as unproven, and the film goes on', async () => {
  for (const x of [{ broken: true }, { limit: true }, { pages: [], claims: 'x' }]) { says(script(['Rain is water']), x); const r = await write(); assert.deepEqual(states(r.facts), ['unproven']); assert.match(r.logs, /could not be looked up/); }
  await turn(false);
});
