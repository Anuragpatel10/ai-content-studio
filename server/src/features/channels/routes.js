/** Web addresses for channels. Reads the request, calls the service, sends the answer. */
import { Router } from 'express';
import { whileOpen } from '../../core/web.js';
import * as channels from './service.js';

const r = Router();

r.get('/channels', async (req, res) => res.json(await channels.listChannels()));
r.post('/channels', async (req, res) => res.status(201).json(await channels.addChannel(req.body)));
r.get('/channels/:id', async (req, res) => res.json(await channels.getChannel(req.params.id)));
r.patch('/channels/:id', async (req, res) => res.json(await channels.changeChannel(req.params.id, req.body)));
r.delete('/channels/:id', async (req, res) => { await channels.deleteChannel(req.params.id); res.json({ ok: true }); });

r.post('/channels/:id/brief', (req, res) => whileOpen(res, (o) => channels.draftBrief(req.params.id, req.body, o)));
r.post('/channels/:id/youtube', async (req, res) => res.json(await channels.linkYouTube(req.params.id, req.body?.url)));
r.post('/channels/:id/sync', async (req, res) => res.json(await channels.checkYouTube(req.params.id)));
r.delete('/channels/:id/youtube', async (req, res) => res.json(await channels.unlinkYouTube(req.params.id)));

export default r;
