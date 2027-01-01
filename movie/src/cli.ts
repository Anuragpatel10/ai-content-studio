/**
 * Make a film from the terminal. Uses the studio's database, so the film also shows up in the dashboard.
 *   node movie/src/cli.ts demo                          Rabbit Adventure, 20 seconds
 *   node movie/src/cli.ts make "A bear finds a lantern" --title "Lantern" --seconds 20 --language Hindi --height 720
 *   node movie/src/cli.ts make "Why is the sky blue?" --mode explainer       or advert, animation-2d, anime-3d; without it the studio chooses
 *   node movie/src/cli.ts version <slug> ["what should be different"]   the same film once more, next to the first
 *   node movie/src/cli.ts resume <slug> | list
 * Approvals are automatic here, unless you add --ask and decide in the dashboard. --supervised stops for the brief, the script and the finished film.
 * Limits: --max-usd 0 --max-credits 0 --max-calls 60 --max-minutes 240 --repairs 2. Paid services stay off while the first two are 0.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { REPO } from './config.ts';

const env = path.join(REPO, 'server', '.env');
if (fs.existsSync(env)) process.loadEnvFile(env);
const { values: v, positionals: [command = 'help', ...rest] } = parseArgs({ allowPositionals: true, options: { title: { type: 'string' }, seconds: { type: 'string' }, language: { type: 'string', default: 'Hindi' }, height: { type: 'string', default: '1080' }, fps: { type: 'string', default: '24' }, ask: { type: 'boolean', default: false }, supervised: { type: 'boolean', default: false }, mode: { type: 'string', default: 'auto' }, 'max-usd': { type: 'string' }, 'max-credits': { type: 'string' }, 'max-calls': { type: 'string' }, 'max-minutes': { type: 'string' }, repairs: { type: 'string' } } });

const { connect, disconnect } = await import('../../server/src/core/db.js');
const { Orchestrator } = await import('./orchestrator.ts');
const { watchComputer } = await import('./protection.ts');
const { Log, Project, Task } = await import('./db.ts');
const { projectDir } = await import('./storage.ts');
const { latest } = await import('./orchestrator.ts');
const { stopFilmVoices, stopVoices } = await import('./providers/voice.ts');
const { messageOf } = await import('./errors.ts');
const { DEFAULT_LIMITS, isOffered, Limits, OFFERED } = await import('./media.ts');

const DEMO = { title: 'Rabbit Adventure', prompt: 'A cute rabbit walks through a beautiful forest, discovers a butterfly, follows it and reaches a small magical river.' };
await connect();
const o = new Orchestrator({ hold: await watchComputer() });
let code = 0;
try {
  if (command === 'list') for (const p of await Project.find().sort({ createdAt: -1 }).lean()) console.log(`${p.slug.padEnd(42)} ${p.status.padEnd(22)} ${p.title}`);
  else if (['demo', 'make', 'version', 'resume'].includes(command)) {
    let id: unknown; let slug: string;
    if (command === 'resume') {
      const p = await Project.findOne({ slug: rest[0] }).lean(); if (!p) throw new Error(`There is no film "${rest[0]}"`);
      id = p._id; slug = p.slug; await o.start();
      if (p.status === 'paused') await o.resume(id); else if (['draft', 'cancelled'].includes(p.status)) await o.begin(id);
      else if (p.status === 'failed') for (const t of await Task.find({ project: id as any, status: { $in: ['failed', 'cancelled'] }, superseded: false }).lean()) await o.retry(id, t.taskId);
    } else if (command === 'version') {
      const old = await Project.findOne({ slug: rest[0] }).lean(); if (!old) throw new Error(`There is no film "${rest[0]}"`);
      const p = await o.newVersion(old._id, { change: rest.slice(1).join(' ') }); id = p._id; slug = p.slug; await o.start(); await o.begin(id);
    } else {
      const text = command === 'demo' ? DEMO.prompt : rest.join(' '); if (!text) throw new Error('Describe the film, for example: make "A bear finds a lantern"');
      if (v.mode !== 'auto' && !isOffered(v.mode)) throw new Error(`This kind of film cannot be made. Use auto or one of: ${OFFERED.join(', ')}`);
      const num = (x: string | undefined, other: number | null) => (x === undefined ? other : Number(x));
      const limits = Limits.parse({ usd: num(v['max-usd'], DEFAULT_LIMITS.usd), credits: num(v['max-credits'], DEFAULT_LIMITS.credits), calls: num(v['max-calls'], DEFAULT_LIMITS.calls), minutes: num(v['max-minutes'], DEFAULT_LIMITS.minutes), repairs: num(v.repairs, DEFAULT_LIMITS.repairs) });
      const p = await o.create({ title: v.title ?? (command === 'demo' ? DEMO.title : text.split(/\s+/).slice(0, 5).join(' ')), prompt: text, language: v.language, durationSec: v.seconds ? Number(v.seconds) : command === 'demo' ? 20 : null, fps: Number(v.fps) as 24 | 30, height: Number(v.height), auto: !v.ask && !v.supervised, autonomy: v.ask ? 'manual' : v.supervised ? 'supervised' : 'autonomous', mode: v.mode === 'auto' ? null : (v.mode as any), limits });
      id = p._id; slug = p.slug; await o.start(); await o.begin(id);
    }
    console.log(`Making ${slug}`);
    const stop = async () => { console.log('Stopping. Continue later with: resume ' + slug); await o.stop(); stopVoices(); await stopFilmVoices(); await disconnect(); process.exit(130); };
    process.on('SIGINT', stop); process.on('SIGTERM', stop);
    let last: any = null; let said = '';
    for (;;) {
      for (const l of await Log.find({ project: id as any, ...(last ? { _id: { $gt: last } } : {}) }).sort({ _id: 1 }).lean()) { last = l._id; console.log(`${l.at.toTimeString().slice(0, 8)} ${l.level === 'info' ? ' ' : l.level === 'warn' ? '!' : 'x'} ${l.agentId.padEnd(20)} ${l.message}`); }
      const run = await Task.findOne({ project: id as any, status: 'running', note: { $ne: '' } }).sort({ stage: 1 }).lean(); if (run && `${run.title}${run.note}` !== said && /frames/.test(run.note)) { said = `${run.title}${run.note}`; console.log(`           ${run.title}: ${run.note}`); }
      const p = await Project.findById(id as string).lean();
      if (!p || ['completed', 'failed', 'cancelled'].includes(p.status) || (p.status === 'paused' && p.error)) {
        if (p?.status === 'completed') console.log(`Done: ${path.join(projectDir(p), (await latest(p._id, 'video', p.slug))!.file!)}`); else { console.error(p?.error || p?.status); code = 1; }
        break;
      }
      await new Promise((ok) => setTimeout(ok, 1500));
    }
  } else { console.log(fs.readFileSync(import.meta.filename, 'utf8').split('*/')[0].replace(/^\/\*\*?|^ \* ?/gm, '').trim()); }
} catch (e) { console.error(messageOf(e)); code = 1; }
await o.stop(); stopVoices(); await stopFilmVoices(); await disconnect();
process.exit(code);
