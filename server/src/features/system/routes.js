/** Web addresses for the state of the studio, backups and clean-up. */
import { Router } from 'express';
import * as system from './service.js';
import { backupFile, getStorage } from './storage.js';

const r = Router();

r.get('/summary', async (req, res) => res.json(await system.getSummary()));
r.get('/system', async (req, res) => res.json(await system.getSystem()));
r.get('/system/storage', async (req, res) => res.json(await getStorage()));
r.get('/system/backups/:file', async (req, res) => res.download(await backupFile(req.params.file)));
r.post('/system/voices', (req, res) => res.status(202).json(system.downloadVoices()));
r.post('/system/backup', async (req, res) => res.json(await system.backup()));
r.post('/system/cleanup', async (req, res) => res.json(await system.cleanUp()));

export default r;
