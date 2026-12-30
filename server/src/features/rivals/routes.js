/** Web addresses for the public channels of others that the user follows. */
import { Router } from 'express';
import * as rivals from './service.js';

const r = Router();

r.get('/rivals', async (req, res) => res.json(await rivals.look(req.query.channel)));
r.post('/rivals', async (req, res) => res.status(201).json(await rivals.follow(req.body)));
r.post('/rivals/check', async (req, res) => res.json(await rivals.check(req.body?.channel)));
r.delete('/rivals/:id', async (req, res) => { await rivals.unfollow(req.params.id); res.json({ ok: true }); });

export default r;
