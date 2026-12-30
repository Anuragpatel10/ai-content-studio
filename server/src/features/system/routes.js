/** Web addresses for the state of the studio, backups and clean-up. */
import { Router } from 'express';
import * as system from './service.js';

const r = Router();

r.get('/summary', async (req, res) => res.json(await system.getSummary()));
r.get('/system', async (req, res) => res.json(await system.getSystem()));
r.post('/system/voices', (req, res) => res.status(202).json(system.downloadVoices()));
r.post('/system/backup', async (req, res) => res.json(await system.backup()));
r.post('/system/cleanup', async (req, res) => res.json(await system.cleanUp()));

export default r;
