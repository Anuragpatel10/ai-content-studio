import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { HttpError, ROOT, UPLOADS } from './core/lib.js';
import { AUDIO } from './engines/voice.js';
import videos from './features/videos/routes.js';
import series from './features/series/routes.js';
import characters from './features/characters/routes.js';
import voices from './features/voices/routes.js';
import voiceStudio from './features/voice-studio/routes.js';
import uploads from './features/uploads/routes.js';
import channels from './features/channels/routes.js';
import ideas from './features/ideas/routes.js';
import rivals from './features/rivals/routes.js';
import plans from './features/plans/routes.js';
import overnight from './features/overnight/routes.js';
import analytics from './features/analytics/routes.js';
import settings from './features/settings/routes.js';
import system from './features/system/routes.js';
import assets from './features/assets/routes.js';

/** `movies` is the running movie studio (see movie/). Without it, as in the older tests, the app works as before. */
export function createApp({ movies } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    // The studio has no login, so other websites must not be able to send it changes.
    const { origin, host } = req.headers;
    if (origin && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && URL.parse(origin)?.host !== host) {
      return next(new HttpError(403, 'Requests from other sites are not allowed'));
    }
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use('/uploads', express.static(UPLOADS, { fallthrough: false }));
  // File names depend on the content, so a recording never changes.
  app.use('/audio', express.static(AUDIO, { fallthrough: false, immutable: true, maxAge: '30d' }));
  if (movies) {
    app.use('/movie-files', express.static(movies.files, { fallthrough: false, maxAge: '1h' }));
    app.use('/api/movies', movies.routes);
  }
  app.use('/api/videos', videos);
  app.use('/api/voice-studio', voiceStudio);
  app.use('/api', series, characters, voices, uploads, channels, ideas, rivals, plans, overnight, analytics, settings, system, assets);
  app.use('/api', (req, res, next) => next(new HttpError(404, 'Not found')));

  const dist = path.join(ROOT, '..', 'client', 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get('/*path', (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    let { status = err.statusCode ?? 500, message } = err;
    if (err.name === 'ValidationError') { status = 400; message = Object.values(err.errors)[0]?.message ?? message; }
    else if (err.name === 'CastError') { status = 400; message = `Invalid ${err.path}`; }
    else if (err.name === 'MulterError') { status = 400; message = err.code === 'LIMIT_FILE_SIZE' ? 'That file is larger than 20 MB' : err.message; }
    else if (err.code === 11000) { status = 409; message = 'That already exists'; }
    // 502 and 503 carry a message written for the user (the AI or the voices are unavailable).
    if (status >= 500 && !(err instanceof HttpError)) { console.error(err); message = 'Something went wrong on the server'; }
    res.status(status).json({ error: message });
  });
  return app;
}
