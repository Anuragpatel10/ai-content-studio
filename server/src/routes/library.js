import { Router } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Character, Film, Series, Video, VoiceSample } from '../models.js';
import { HttpError, UPLOADS, must, pick } from '../lib.js';

const r = Router();
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a' };
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => fs.mkdir(UPLOADS, { recursive: true }, (e) => cb(e, UPLOADS)),
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.${EXT[file.mimetype]}`),
  }),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ok = EXT[file.mimetype] && file.mimetype.startsWith(`${req.uploadKind}/`);
    cb(ok ? null : new HttpError(400, req.uploadKind === 'image' ? 'Use a PNG, JPG or WebP picture' : 'Use a WebM, OGG, MP3, M4A or WAV recording'), !!ok);
  },
});
const accept = (kind) => [(req, res, next) => { req.uploadKind = kind; next(); }, upload.single('file')];

r.post('/uploads', ...accept('image'), (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose a picture');
  res.status(201).json({ url: `/uploads/${req.file.filename}` });
});

const EP = { path: 'episodes', select: 'title art format durationSec status' };
r.get('/series', async (req, res) => res.json(await Series.find().sort('createdAt').populate('channel', 'name').populate(EP)));
r.post('/series', async (req, res) => res.status(201).json(await Series.create(pick(req.body, ['name', 'channel', 'blurb']))));
r.patch('/series/:id', async (req, res) => {
  const s = must(await Series.findById(req.params.id), 'Series');
  s.set(pick(req.body, ['name', 'blurb']));
  if (Array.isArray(req.body?.episodes)) {
    const ids = [...new Set(req.body.episodes.map(String))];
    if ((await Video.countDocuments({ _id: { $in: ids } })) !== ids.length) throw new HttpError(400, 'One of those videos no longer exists');
    s.episodes = ids;
  }
  await s.save();
  res.json(await s.populate(['channel', EP]));
});
r.delete('/series/:id', async (req, res) => { must(await Series.findByIdAndDelete(req.params.id), 'Series'); res.json({ ok: true }); });

const CK = ['name', 'tagline', 'look', 'voice', 'art'];
r.get('/characters', async (req, res) => res.json(await Character.find().sort('createdAt')));
r.get('/characters/:id', async (req, res) => res.json(must(await Character.findById(req.params.id), 'Character')));
r.post('/characters', async (req, res) => res.status(201).json(await Character.create(pick(req.body, CK))));
r.patch('/characters/:id', async (req, res) => {
  const c = must(await Character.findById(req.params.id), 'Character');
  res.json(await c.set(pick(req.body, CK)).save());
});
r.delete('/characters/:id', async (req, res) => { must(await Character.findByIdAndDelete(req.params.id), 'Character'); res.json({ ok: true }); });

r.get('/voices', async (req, res) => res.json(await VoiceSample.find().sort('-createdAt')));
r.post('/voices', ...accept('audio'), async (req, res) => {
  const drop = () => req.file && fs.promises.unlink(req.file.path).catch(() => {});
  if (!req.file) throw new HttpError(400, 'Choose a recording');
  if (req.body.consent !== 'true') { await drop(); throw new HttpError(400, 'Confirm that you have permission to use this voice'); }
  res.status(201).json(await VoiceSample.create({ name: String(req.body.name || 'Voice sample').slice(0, 120), url: `/uploads/${req.file.filename}`, consentAt: new Date() }));
});
r.delete('/voices/:id', async (req, res) => {
  const v = must(await VoiceSample.findByIdAndDelete(req.params.id), 'Voice sample');
  // The person asked for their voice to be removed, so delete the recording as well.
  await fs.promises.unlink(`${UPLOADS}/${v.url.split('/').pop()}`).catch(() => {});
  res.json({ ok: true });
});

const FK = ['template', 'title', 'fields', 'format', 'durationSec', 'status'];
r.get('/films', async (req, res) => res.json(await Film.find().sort('createdAt')));
r.get('/films/:id', async (req, res) => res.json(must(await Film.findById(req.params.id), 'Film')));
r.post('/films', async (req, res) => res.status(201).json(await Film.create(pick(req.body, FK))));
r.patch('/films/:id', async (req, res) => {
  const f = must(await Film.findById(req.params.id), 'Film');
  res.json(await f.set(pick(req.body, FK.filter((k) => k !== 'template'))).save());
});
r.delete('/films/:id', async (req, res) => { must(await Film.findByIdAndDelete(req.params.id), 'Film'); res.json({ ok: true }); });

export default r;
