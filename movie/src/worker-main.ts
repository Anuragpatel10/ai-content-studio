/** An extra worker for another process or computer: node movie/src/worker-main.ts render,blender — needs MONGODB_URI, RABBITMQ_URL and the same projects folder. */
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './config.ts';
import { LANES } from './contracts.ts';
import type { Lane } from './contracts.ts';

const env = path.join(REPO, 'server', '.env');
if (fs.existsSync(env)) process.loadEnvFile(env);
if (!process.env.MONGODB_URI || !process.env.RABBITMQ_URL) { console.error('Set MONGODB_URI and RABBITMQ_URL first: workers share both with the studio.'); process.exit(1); }
const lanes = (process.argv[2]?.split(',') ?? [...LANES]) as Lane[];
const wrong = lanes.filter((l) => !LANES.includes(l));
if (wrong.length) { console.error(`Unknown lane: ${wrong.join(', ')}. Use ${LANES.join(', ')}.`); process.exit(1); }
const { connect, disconnect } = await import('../../server/src/core/db.js');
const { Orchestrator } = await import('./orchestrator.ts');
const { watchComputer } = await import('./protection.ts');
const { stopFilmVoices, stopVoices } = await import('./providers/voice.ts');
await connect();
const o = new Orchestrator({ hold: await watchComputer() });
await o.start(lanes);
console.log(`Movie worker ready: ${lanes.join(', ')}`);
const stop = async () => { await o.stop(); stopVoices(); await stopFilmVoices(); await disconnect(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
