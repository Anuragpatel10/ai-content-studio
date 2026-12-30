/** Web addresses for ideas and search suggestions. */
import { Router } from 'express';
import * as ideas from './service.js';

const r = Router();

r.get('/ideas', async (req, res) => res.json(await ideas.listIdeas({ ...req.query, saved: req.query.saved === '1' })));
r.post('/ideas', async (req, res) => {
  const { idea, isNew } = await ideas.addIdea(req.body);
  res.status(isNew ? 201 : 200).json(idea);
});
r.post('/ideas/run', async (req, res) => res.json({ added: await ideas.findIdeas(req.body) }));
r.patch('/ideas/:id', async (req, res) => res.json(await ideas.changeIdea(req.params.id, req.body)));
r.delete('/ideas/:id', async (req, res) => { await ideas.deleteIdea(req.params.id); res.json({ ok: true }); });

r.get('/searches', async (req, res) => res.json({ items: await ideas.searches(typeof req.query.q === 'string' ? req.query.q : '') }));
r.get('/series/:id/suggest', async (req, res) => res.json(await ideas.suggestEpisode(req.params.id)));

export default r;
