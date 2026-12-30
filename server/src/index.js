import fs from 'node:fs';
import path from 'node:path';

// Before anything of the studio is loaded: its folders are worked out on loading.
const env = path.join(import.meta.dirname, '..', '.env');
if (fs.existsSync(env)) process.loadEnvFile(env);
const { ROOT, UPLOADS } = await import('./core/lib.js');

const { connect, disconnect } = await import('./core/db.js');
const { createApp } = await import('./app.js');
const { currentHold, startWorker, stopMakers, stopWriters } = await import('./worker.js');
const { stopSpeech } = await import('./features/voice-studio/runner.js');
const { AUDIO, stopVoices } = await import('./engines/voice.js');
const { Orchestrator, movieRoutes, config: movieConfig } = await import('../../movie/src/index.ts');

// The reason of a crash is easily lost in the terminal, so it is also kept in a file. This does not change how a crash ends.
process.on('uncaughtExceptionMonitor', (e, origin) => {
  try { fs.mkdirSync(path.join(ROOT, '.data'), { recursive: true }); fs.appendFileSync(path.join(ROOT, '.data', 'crash.log'), `${new Date().toISOString()} ${origin}: ${e?.stack ?? e}\n`); } catch { /* nothing more can be done */ }
});

fs.mkdirSync(UPLOADS, { recursive: true });
fs.mkdirSync(AUDIO, { recursive: true });
await connect();
const stopWorker = startWorker();
const movies = new Orchestrator({ hold: currentHold }); // films keep to the same limits for heat, disk space and battery
fs.mkdirSync(movieConfig.projects, { recursive: true });
const moviesReady = movies.start().catch((e) => console.error('[movie] could not start:', e.message)); // the rest of the studio works without it
const port = Number(process.env.PORT) || 4000;
const host = process.env.HOST || '127.0.0.1';
const server = createApp({ movies: { routes: movieRoutes(movies), files: movieConfig.projects } }).listen(port, host, (err) => {
  if (err) { console.error(err.message); process.exit(1); }
  console.log(`API on http://${host}:${port}`);
});

let closing = false;
const shutdown = async () => {
  if (closing) return;
  closing = true;
  stopWorker();
  stopVoices();
  await moviesReady;
  await Promise.all([stopWriters(), stopMakers(), stopSpeech(), movies.stop()]);
  server.close();
  server.closeAllConnections();
  await disconnect().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
