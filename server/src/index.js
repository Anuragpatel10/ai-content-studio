import fs from 'node:fs';
import path from 'node:path';
import { ROOT, UPLOADS } from './lib.js';

const env = path.join(ROOT, '.env');
if (fs.existsSync(env)) process.loadEnvFile(env);

const { connect, disconnect } = await import('./db.js');
const { createApp } = await import('./app.js');
const { startWorker, stopMakers, stopWriters } = await import('./worker.js');
const { AUDIO, stopVoices } = await import('./voice.js');

fs.mkdirSync(UPLOADS, { recursive: true });
fs.mkdirSync(AUDIO, { recursive: true });
await connect();
const stopWorker = startWorker();
const port = Number(process.env.PORT) || 4000;
const host = process.env.HOST || '127.0.0.1';
const server = createApp().listen(port, host, (err) => {
  if (err) { console.error(err.message); process.exit(1); }
  console.log(`API on http://${host}:${port}`);
});

let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  stopWorker();
  stopVoices();
  await Promise.all([stopWriters(), stopMakers()]);
  server.close();
  server.closeAllConnections();
  await disconnect().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
