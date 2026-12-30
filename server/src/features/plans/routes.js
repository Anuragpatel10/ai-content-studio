/** Web addresses for the launch plan of a channel. */
import { Router } from 'express';
import * as plans from './service.js';

const r = Router();

r.get('/plans/:channel', async (req, res) => res.json(await plans.getPlan(req.params.channel)));
r.put('/plans/:channel', async (req, res) => res.json(await plans.saveRhythm(req.params.channel, req.body)));
r.post('/plans/:channel/fill', async (req, res) => res.json(await plans.fillPlan(req.params.channel)));
r.post('/plans/:channel/slots', async (req, res) => res.status(201).json(await plans.addSlot(req.params.channel, req.body)));
r.patch('/plans/:channel/slots/:slot', async (req, res) => res.json(await plans.changeSlot(req.params.channel, req.params.slot, req.body)));
r.delete('/plans/:channel/slots/:slot', async (req, res) => res.json(await plans.removeSlot(req.params.channel, req.params.slot)));

export default r;
