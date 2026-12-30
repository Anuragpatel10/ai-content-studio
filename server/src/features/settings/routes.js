/** Web addresses for the settings and the choice of AI. */
import { Router } from 'express';
import { whileOpen } from '../../core/web.js';
import * as settings from './service.js';

const r = Router();

r.get('/settings', async (req, res) => res.json(await settings.getSettings()));
r.patch('/settings', async (req, res) => res.json(await settings.changeSettings(req.body)));

r.get('/ai', async (req, res) => res.json(await settings.aiChoice({ fresh: !!req.query.fresh })));
r.post('/ai/test', (req, res) => whileOpen(res, (o) => settings.testAi(req.body, o)));

export default r;
