/** Web addresses for voice samples and for saying one line. */
import { Router } from 'express';
import { accept } from '../../core/web.js';
import * as voices from './service.js';

const r = Router();

r.get('/voices', async (req, res) => res.json(await voices.listSamples()));
r.post('/voices', ...accept('audio'), async (req, res) => res.status(201).json(await voices.addSample(req.file?.filename, req.body)));
r.delete('/voices/:id', async (req, res) => { await voices.deleteSample(req.params.id); res.json({ ok: true }); });
r.post('/speech', async (req, res) => res.json(await voices.say(req.body)));

export default r;
