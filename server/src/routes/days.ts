import { Router } from 'express';
import { z } from 'zod';
import type { DB } from '../db.ts';
import { HttpError, UPLOAD_PATH, ageOn, me, requireAdmin, requireAuth } from '../lib.ts';

interface DayRow {
  id: number;
  day: string;
  emoji: string;
  title: string;
  message: string;
  banner_url: string | null;
  adults_only: number;
  active: number;
}

const view = (d: DayRow) => ({
  id: d.id,
  day: d.day,
  emoji: d.emoji,
  title: d.title,
  message: d.message,
  bannerUrl: d.banner_url,
  adultsOnly: !!d.adults_only,
  active: !!d.active,
});

const daySchema = z.object({
  day: z
    .string()
    .regex(/^\d\d-\d\d$/, 'Write the date as month and day.')
    // 2024 was a leap year, so 29 February is allowed.
    .refine((d) => new Date(`2024-${d}T00:00:00Z`).toJSON()?.slice(5, 10) === d, 'That date does not exist.'),
  emoji: z.string().trim().min(1, 'Add an emoji.').max(16),
  title: z.string().trim().min(1, 'Add a title.').max(60),
  message: z.string().trim().min(1, 'Add a message.').max(300),
  bannerUrl: z.string().max(500).regex(UPLOAD_PATH).nullable().default(null),
  adultsOnly: z.boolean().default(false),
  active: z.boolean().default(true),
});

/** The person's own date. Checked against ours, as no time zone is more than 14 hours away. */
const localDate = z.iso.date().refine((d) => Math.abs(Date.parse(`${d}T12:00:00Z`) - Date.now()) < 27 * 60 * 60_000, 'Check the date on your phone.');

/** Wishes on special days, such as Valentine Week. */
export function dayRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth);

  r.get('/today', (req, res) => {
    const date = localDate.parse(req.query.date);
    const user = db.prepare('SELECT dob, greeted_on FROM users WHERE id = ?').get(me(req)) as { dob: string; greeted_on: string | null };
    const row = db.prepare('SELECT * FROM special_days WHERE day = ? AND active = 1').get(date.slice(5)) as unknown as DayRow | undefined;
    const show = row && user.greeted_on !== date && (!row.adults_only || ageOn(user.dob) >= 18);
    res.json({ day: show ? view(row) : null });
  });

  /** Closed: not shown again that day, on any device. */
  r.post('/seen', (req, res) => {
    const { date } = z.object({ date: localDate }).parse(req.body);
    db.prepare('UPDATE users SET greeted_on = ? WHERE id = ?').run(date, me(req));
    res.json({ ok: true });
  });

  r.use(requireAdmin(db));

  r.get('/', (_req, res) => {
    res.json({ days: (db.prepare('SELECT * FROM special_days ORDER BY day').all() as unknown as DayRow[]).map(view) });
  });

  const save = (id: number | null, body: unknown) => {
    const d = daySchema.parse(body);
    const taken = db.prepare('SELECT id FROM special_days WHERE day = ?').get(d.day) as { id: number } | undefined;
    if (taken && taken.id !== id) throw new HttpError(409, 'There is already a wish on that day.');
    const values = [d.day, d.emoji, d.title, d.message, d.bannerUrl, d.adultsOnly ? 1 : 0, d.active ? 1 : 0];
    if (id === null) {
      id = Number(db.prepare('INSERT INTO special_days (day, emoji, title, message, banner_url, adults_only, active) VALUES (?, ?, ?, ?, ?, ?, ?)').run(...values).lastInsertRowid);
    } else if (!db.prepare('UPDATE special_days SET day = ?, emoji = ?, title = ?, message = ?, banner_url = ?, adults_only = ?, active = ? WHERE id = ?').run(...values, id).changes) {
      throw new HttpError(404, 'Not found.');
    }
    return { day: view(db.prepare('SELECT * FROM special_days WHERE id = ?').get(id) as unknown as DayRow) };
  };

  r.post('/', (req, res) => res.status(201).json(save(null, req.body)));
  r.put('/:id', (req, res) => res.json(save(Number(req.params.id), req.body)));
  r.delete('/:id', (req, res) => {
    db.prepare('DELETE FROM special_days WHERE id = ?').run(Number(req.params.id));
    res.status(204).end();
  });
  return r;
}
