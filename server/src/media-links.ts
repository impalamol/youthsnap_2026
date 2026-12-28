import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DB } from './db.ts';
import { HttpError, UPLOAD_PATH } from './lib.ts';

const DAY_MS = 24 * 60 * 60_000;
/** The fields that hold files. Only these are signed: a text that looks like a file must not become a working link. */
const FILE_FIELD = /(url|urls|cutout|media|photo|photos|files)$/i;
const EVIDENCE = /^\/evidence\/[A-Za-z0-9._-]+$/;

/**
 * Photos and videos open only with a signed link, and only people who may see a post get one. A link that was copied
 * and passed on stops working after one to two days. It stays the same for a day, so phones can keep the picture.
 */
export function mediaLinks(db: DB, now: () => number = Date.now) {
  db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('media_secret', ?)").run(randomBytes(32).toString('hex'));
  const { value: secret } = db.prepare("SELECT value FROM settings WHERE key = 'media_secret'").get() as { value: string };
  const signature = (path: string, day: number) => createHmac('sha256', secret).update(`${path}|${day}`).digest('base64url').slice(0, 22);
  const today = () => Math.floor(now() / DAY_MS);

  const sign = (path: string) => {
    const day = today() + 2;
    return `${path}?d=${day}&s=${signature(path, day)}`;
  };
  const isValid = (path: string, day: unknown, s: unknown) => {
    if (typeof day !== 'string' || typeof s !== 'string' || !/^\d{1,8}$/.test(day) || Number(day) <= today()) return false;
    const [given, right] = [Buffer.from(s), Buffer.from(signature(path, Number(day)))];
    return given.length === right.length && timingSafeEqual(given, right);
  };

  const signOne = (value: unknown) => (typeof value === 'string' && (UPLOAD_PATH.test(value) || EVIDENCE.test(value)) ? sign(value) : value);
  /** For every answer of the API: files get their signature. */
  const replacer = (key: string, value: unknown) => (!FILE_FIELD.test(key) ? value : Array.isArray(value) ? value.map(signOne) : signOne(value));

  const unsign = (value: string) => {
    if (!value.startsWith('/uploads/')) return value;
    const [path, query] = value.split('?');
    const q = new URLSearchParams(query);
    if (!isValid(path, q.get('d'), q.get('s'))) throw new HttpError(400, 'This page was open for too long. Go back and choose the photo or video again.');
    return path;
  };
  const clean = (value: unknown, key = ''): unknown => {
    if (typeof value === 'string') return FILE_FIELD.test(key) ? unsign(value) : value;
    if (Array.isArray(value)) return value.map((x) => clean(x, key));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clean(v, k)]));
    return value;
  };
  /** What the app sends back is stored without the signature. Without a valid one nobody can use a file they were not shown. */
  const incoming = (req: Request, _res: Response, next: NextFunction) => {
    if (req.is('json') && req.body) req.body = clean(req.body);
    next();
  };
  const guard = (req: Request, res: Response, next: NextFunction) => {
    if ((req.method === 'GET' || req.method === 'HEAD') && !isValid(req.baseUrl + req.path, req.query.d, req.query.s)) {
      res.status(403).json({ error: 'This link has expired.' });
      return;
    }
    // A phone may keep a picture only as long as its link works, and nobody in between may keep it at all.
    res.set('cache-control', `private, max-age=${Math.max(0, Math.floor((Number(req.query.d) * DAY_MS - now()) / 1000))}`);
    next();
  };
  return { sign, replacer, incoming, guard };
}
