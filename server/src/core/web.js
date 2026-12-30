/** Helpers for routes: receiving a file, and work that stops when the page is closed. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import multer from 'multer';
import { HttpError, UPLOADS } from './lib.js';

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/wave': 'wav', 'audio/vnd.wave': 'wav', 'audio/flac': 'flac' };
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const dir = req.uploadDir ?? UPLOADS; fs.mkdir(dir, { recursive: true }, (e) => cb(e, dir)); },
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.${EXT[file.mimetype]}`),
  }),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ok = EXT[file.mimetype] && file.mimetype.startsWith(`${req.uploadKind}/`);
    cb(ok ? null : new HttpError(400, req.uploadKind === 'image' ? 'Use a PNG, JPG or WebP picture' : 'Use a WebM, OGG, MP3, M4A or WAV recording'), !!ok);
  },
});
/** Receive one picture or recording into the uploads folder, or into `dir` when it is not for everybody. */
export const accept = (kind, dir) => [(req, res, next) => { req.uploadKind = kind; req.uploadDir = dir; next(); }, upload.single('file')];

/** Send what `work` makes. It gets a signal that stops it when the page is closed, so the AI does not run for nobody. */
export async function whileOpen(res, work) {
  const stop = new AbortController();
  res.on('close', () => stop.abort());
  try { res.json(await work({ signal: stop.signal })); } catch (e) { if (!stop.signal.aborted) throw e; }
}
