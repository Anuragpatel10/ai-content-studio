import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const UPLOADS = process.env.UPLOADS_DIR || path.join(ROOT, 'uploads');
export const BACKUPS = process.env.BACKUPS_DIR || path.join(ROOT, 'backups');

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const must = (doc, what = 'Item') => {
  if (!doc) throw new HttpError(404, `${what} not found`);
  return doc;
};

/** Copy only the allowed keys that are present in the body. */
export const pick = (body = {}, keys) =>
  Object.fromEntries(keys.filter((k) => body?.[k] !== undefined).map((k) => [k, body[k]]));

export const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.round(s) % 60).padStart(2, '0')}`;

export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** True when `now` is inside a window such as 22:30–06:00 (may cross midnight). */
export function inWindow(from, to, now = new Date()) {
  const m = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const n = now.getHours() * 60 + now.getMinutes();
  const [a, b] = [m(from), m(to)];
  return a <= b ? n >= a && n < b : n >= a || n < b;
}

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Local-time yyyy-mm-dd. */
export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function monday(d = new Date()) {
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return m;
}
