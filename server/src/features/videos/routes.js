/** Web addresses for videos. Each reads the request, calls one function and sends the answer. */
import { Router } from 'express';
import { pipeline } from 'node:stream/promises';
import { HttpError } from '../../lib.js';
import * as videos from './service.js';
import * as production from './production.js';
import * as scenes from './scenes.js';
import * as publishing from './publishing.js';

const r = Router();

/** Send what the AI makes, and stop it when the page is closed. */
async function whileOpen(res, work) {
  const stop = new AbortController();
  res.on('close', () => stop.abort());
  try { res.json(await work({ signal: stop.signal })); } catch (e) { if (!stop.signal.aborted) throw e; }
}

r.get('/', async (req, res) => res.json(await videos.listVideos(req.query)));
r.post('/', async (req, res) => res.status(201).json(await videos.createVideo(req.body)));
r.post('/join', async (req, res) => res.status(201).json(await videos.joinShorts(req.body)));
r.get('/:id', async (req, res) => res.json(await videos.getVideo(req.params.id)));
r.patch('/:id', async (req, res) => res.json(await videos.changeVideo(req.params.id, req.body)));
r.delete('/:id', async (req, res) => { await videos.deleteVideo(req.params.id); res.json({ ok: true }); });
r.post('/:id/derive', async (req, res) => res.status(201).json(await videos.copyVideo(req.params.id, req.body)));

r.post('/:id/write', async (req, res) => res.json(await production.writeAgain(req.params.id)));
r.post('/:id/produce', async (req, res) => res.json(await production.produce(req.params.id, { overnight: req.body?.overnight === true })));
r.post('/:id/cancel', async (req, res) => res.json(await production.cancel(req.params.id)));
r.post('/:id/first', async (req, res) => res.json(await production.makeFirst(req.params.id)));
r.post('/:id/decide', async (req, res) => res.json(await production.decide(req.params.id, req.body)));

r.post('/:id/scenes/suggest', (req, res) => whileOpen(res, (o) => scenes.suggest(req.params.id, req.body, o)));
r.post('/:id/scenes/:scene/picture', (req, res) => whileOpen(res, (o) => scenes.drawPicture(req.params.id, req.params.scene, o)));

r.post('/:id/publish', async (req, res) => res.json(await publishing.publish(req.params.id, req.body)));
r.get('/:id/voice.wav', async (req, res) => {
  const { name, bytes, stream } = await publishing.voiceTrack(req.params.id);
  res.attachment(name).set({ 'Content-Type': 'audio/wav', 'Content-Length': bytes });
  await pipeline(stream, res).catch(() => {}); // the download was stopped
});
r.get('/:id/video.mp4', async (req, res) => {
  const { root, file, name } = await publishing.finishedVideo(req.params.id);
  // no-cache: the address stays the same when the video is made again
  const opts = { root, dotfiles: 'allow', headers: { 'Cache-Control': 'no-cache' } };
  await new Promise((ok, no) => {
    const done = (e) => { if (!e || res.headersSent) ok(); else no(e.statusCode === 404 ? new HttpError(404, 'The video file is missing. Produce it again.') : e); };
    if (req.query.download) res.download(file, name, opts, done); else res.sendFile(file, opts, done);
  });
});

export default r;
