/** Receiving a picture. The file is only stored; what uses it saves the address. */
import { Router } from 'express';
import { HttpError } from '../../core/lib.js';
import { accept } from '../../core/web.js';

const r = Router();

r.post('/uploads', ...accept('image'), (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose a picture');
  res.status(201).json({ url: `/uploads/${req.file.filename}` });
});

export default r;
