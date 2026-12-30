/** Web addresses for characters. */
import { Router } from 'express';
import { whileOpen } from '../../core/web.js';
import * as characters from './service.js';

const r = Router();

r.get('/characters', async (req, res) => res.json(await characters.listCharacters()));
r.post('/characters', async (req, res) => res.status(201).json(await characters.addCharacter(req.body)));
r.post('/characters/draw', (req, res) => whileOpen(res, (o) => characters.portrait(req.body, o)));
r.get('/characters/:id', async (req, res) => res.json(await characters.getCharacter(req.params.id)));
r.patch('/characters/:id', async (req, res) => res.json(await characters.changeCharacter(req.params.id, req.body)));
r.delete('/characters/:id', async (req, res) => { await characters.deleteCharacter(req.params.id); res.json({ ok: true }); });

export default r;
