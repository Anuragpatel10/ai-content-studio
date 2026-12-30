/** Web addresses for the night queue. */
import { Router } from 'express';
import * as night from './service.js';

const r = Router();

r.get('/overnight', async (req, res) => res.json(await night.getNight()));
r.put('/overnight', async (req, res) => res.json(await night.changeNight(req.body)));
r.put('/overnight/queue', async (req, res) => { await night.orderQueue(req.body?.ids); res.json({ ok: true }); });
r.delete('/overnight/queue/:id', async (req, res) => { await night.removeFromQueue(req.params.id); res.json({ ok: true }); });

export default r;
