/** Web addresses for finding files. */
import { Router } from 'express';
import * as assets from './service.js';

const r = Router();

r.get('/assets', async (req, res) => res.json(await assets.findAssets(req.query)));
r.put('/assets/tags', async (req, res) => res.json(await assets.setTags(req.body)));

export default r;
