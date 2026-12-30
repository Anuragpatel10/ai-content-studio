/** Web addresses of the AI Voice Studio, all under /api/voice-studio. */
import { Router } from 'express';
import { accept, whileOpen } from '../../core/web.js';
import { DIRS } from '../../engines/speech/paths.js';
import * as jobs from './jobs.js';
import { placeInVideo, sendToVideo } from './scenes.js';
import * as studio from './service.js';

const r = Router();
/** Sounds change under the same address when a line is made again, so the browser has to ask each time. */
const play = (res, file) => res.sendFile(file, { headers: { 'Cache-Control': 'private, no-cache' }, dotfiles: 'allow' });

r.get('/', async (req, res) => res.json(await studio.overview()));
r.get('/health', async (req, res) => res.json(await studio.health()));
r.get('/options', (req, res) => res.json(studio.options()));
r.get('/settings', async (req, res) => res.json(await studio.getSettings()));
r.patch('/settings', async (req, res) => res.json(await studio.changeSettings(req.body)));

r.get('/usual', async (req, res) => res.json(await studio.usual()));

r.get('/models', async (req, res) => res.json(await studio.listModels()));
r.post('/models/:id/install', async (req, res) => res.status(202).json(await studio.installModel(req.params.id, req.body)));
r.post('/models/:id/install/cancel', async (req, res) => res.json(await studio.cancelInstall(req.params.id)));
r.post('/models/:id/unload', async (req, res) => res.json(await studio.unloadModel(req.params.id)));

r.get('/voices', async (req, res) => res.json(await studio.listProfiles()));
r.post('/voices/check', ...accept('audio', DIRS.refs), async (req, res) => res.json(await studio.checkRecording(req.file?.filename)));
r.post('/voices/clone', ...accept('audio', DIRS.refs), async (req, res) => res.status(201).json(await studio.cloneVoice(req.file?.filename, req.body)));
r.post('/voices/design', async (req, res) => res.status(202).json(await studio.designVoice(req.body)));
r.post('/voices/:id/again', async (req, res) => res.status(202).json(await studio.redesign(req.params.id)));
r.patch('/voices/:id', async (req, res) => res.json(await studio.changeProfile(req.params.id, req.body)));
r.delete('/voices/:id', async (req, res) => { await studio.deleteProfile(req.params.id); res.json({ ok: true }); });
r.get('/voices/:id/audio', async (req, res) => play(res, await studio.profileSound(req.params.id)));

r.get('/characters', async (req, res) => res.json(await studio.listCast()));
r.put('/characters/:id', async (req, res) => res.json(await studio.setCharacterVoice(req.params.id, req.body)));

r.get('/sounds', async (req, res) => res.json(await studio.listSounds()));
r.post('/sounds', ...accept('audio', DIRS.assets), async (req, res) => res.status(201).json(await studio.addSound(req.file?.filename, req.body)));
r.delete('/sounds/:id', async (req, res) => { await studio.deleteSound(req.params.id); res.json({ ok: true }); });
r.get('/sounds/:id/audio', async (req, res) => play(res, await studio.soundFile(req.params.id)));

r.post('/speech', async (req, res) => res.status(202).json(await jobs.createSpeech(req.body)));
r.post('/analyse', (req, res) => whileOpen(res, (o) => jobs.analyse(req.body, o)));
r.post('/dialogue', async (req, res) => res.status(202).json(await jobs.createDialogue(req.body)));
r.post('/videos/:id/lines', (req, res) => whileOpen(res, (o) => jobs.sceneLines(req.params.id, { ai: req.body?.ai, only: Array.isArray(req.body?.scenes) ? req.body.scenes.map(String) : undefined, ...o })));
r.post('/videos/:id/voices', async (req, res) => res.status(202).json(await jobs.createVideoVoices(req.params.id, req.body)));

r.get('/jobs', async (req, res) => res.json(await jobs.listJobs(req.query)));
r.get('/jobs/:id', async (req, res) => res.json(await jobs.getJob(req.params.id)));
r.patch('/jobs/:id', async (req, res) => res.status(202).json(await jobs.changeJob(req.params.id, req.body)));
r.delete('/jobs/:id', async (req, res) => { await jobs.deleteJob(req.params.id); res.json({ ok: true }); });
r.post('/jobs/:id/cancel', async (req, res) => res.json(await jobs.cancelJob(req.params.id)));
r.post('/jobs/:id/retry', async (req, res) => res.status(202).json(await jobs.retryJob(req.params.id)));
r.post('/jobs/:id/send', async (req, res) => res.json(await sendToVideo(req.params.id, Array.isArray(req.body?.scenes) ? req.body.scenes.map(String) : undefined)));
r.post('/jobs/:id/place', async (req, res) => res.json(await placeInVideo(req.params.id, req.body)));
r.post('/jobs/:id/lines/:line/again', async (req, res) => res.status(202).json(await jobs.againLine(req.params.id, req.params.line, req.body)));
const which = (req) => ({ line: typeof req.query.line === 'string' ? req.query.line : undefined, scene: typeof req.query.scene === 'string' ? req.query.scene : undefined });
r.get('/jobs/:id/audio', async (req, res) => play(res, (await jobs.soundOf(req.params.id, which(req))).file));
r.get('/jobs/:id/peaks', async (req, res) => res.json(await jobs.drawing(req.params.id, which(req))));
r.get('/jobs/:id/subtitles', async (req, res) => {
  const line = which(req).line; const f = await jobs.subtitles(req.params.id, line ? { line } : {});
  res.attachment(f.name).type('application/x-subrip; charset=utf-8').send(f.text);
});
r.get('/jobs/:id/download', async (req, res) => {
  const f = await jobs.download(req.params.id, which(req), req.query);
  res.download(f.file, f.name, { dotfiles: 'allow' }, () => f.done());
});

export default r;
