/** Web addresses for series. */
import { Router } from 'express';
import * as series from './service.js';

const r = Router();

r.get('/series', async (req, res) => res.json(await series.listSeries()));
r.post('/series', async (req, res) => res.status(201).json(await series.addSeries(req.body)));
r.patch('/series/:id', async (req, res) => res.json(await series.changeSeries(req.params.id, req.body)));
r.delete('/series/:id', async (req, res) => { await series.deleteSeries(req.params.id); res.json({ ok: true }); });
r.get('/series/:id/suggest', async (req, res) => res.json(await series.suggestEpisode(req.params.id)));

export default r;
