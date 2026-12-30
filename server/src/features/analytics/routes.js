/** Web addresses for public numbers. */
import { Router } from 'express';
import * as numbers from './service.js';

const r = Router();

r.get('/analytics', async (req, res) => res.json(await numbers.analytics(req.query.channel)));
r.get('/patterns', async (req, res) => res.json(await numbers.patterns(req.query.channel)));

export default r;
