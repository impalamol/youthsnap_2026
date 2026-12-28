import { Router, type Request } from 'express';
import { z } from 'zod';
import { tx, type DB } from '../db.ts';
import { HttpError, me, notify, requireAuth } from '../lib.ts';
import { MAY_COME_ACROSS, authorView, type UserRow } from '../views.ts';
import { messagingBlockReason } from './messages.ts';

const MAX_REMINDERS = 200;
const MAX_PEOPLE = 30;
const FIVE_YEARS = 5 * 366 * 24 * 60 * 60_000;

interface ReminderRow {
  id: number;
  owner_id: number;
  kind: 'meeting' | 'life_event';
  title: string;
  category: string;
  with_whom: string;
  location: string;
  message: string;
  event_at: number;
  remind_at: number;
  yearly: number;
}

const inputSchema = z
  .object({
    kind: z.enum(['meeting', 'life_event']), // spec: SnapMeeting, SnapLifeEvents
    title: z.string().trim().min(1, 'Write what it is about.').max(100),
    category: z.enum(['Birthday', 'Anniversary', 'Other', '']).default(''),
    withWhom: z.string().trim().max(100).default(''),
    location: z.string().trim().max(200).default(''),
    message: z.string().trim().max(500).default(''),
    eventAt: z.number().int().positive(), // epoch ms
    remindAt: z.number().int().positive(),
    people: z.array(z.string().max(30)).max(MAX_PEOPLE, `You can tag up to ${MAX_PEOPLE} people.`).default([]),
  })
  .refine((r) => r.remindAt <= r.eventAt, 'Set the reminder before the event.')
  .refine((r) => r.kind !== 'meeting' || (r.withWhom && r.location), 'Add who the meeting is with and where it is.')
  .refine((r) => r.kind === 'meeting' || r.people.length === 0, 'Only meetings can have other people.');

/** The same moment in the first year that isn't before `from`. 29 February becomes 1 March in ordinary years. */
export function nextYearly(ms: number, from: number): number {
  let next = ms;
  for (let years = 1; next < from; years++) {
    const d = new Date(ms);
    d.setUTCFullYear(d.getUTCFullYear() + years);
    next = d.getTime();
  }
  return next;
}

/** Turns reminders that are due into notifications. Called when the person looks at their notifications. */
export function fireReminders(db: DB, userId: number, now = Date.now()) {
  const due = db
    .prepare(
      `SELECT r.*, p.next_at FROM reminder_people p JOIN reminders r ON r.id = p.reminder_id
       WHERE p.user_id = ? AND p.next_at <= ?`,
    )
    .all(userId, now) as unknown as (ReminderRow & { next_at: number })[];
  if (!due.length) return;
  tx(db, () => {
    const getUser = (id: number) => db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow;
    for (const r of due) {
      // They may have blocked or unfollowed each other since.
      if (r.owner_id !== userId && messagingBlockReason(db, getUser(r.owner_id), getUser(userId)) !== null) {
        db.prepare('DELETE FROM reminder_people WHERE reminder_id = ? AND user_id = ?').run(r.id, userId);
        continue;
      }
      db.prepare("INSERT INTO notifications (user_id, actor_id, type, entity_id) VALUES (?, ?, 'reminder', ?)").run(userId, r.owner_id, r.id);
      db.prepare('UPDATE reminder_people SET next_at = ? WHERE reminder_id = ? AND user_id = ?').run(
        r.yearly ? nextYearly(r.remind_at, now + 1) : null,
        r.id,
        userId,
      );
    }
  });
}

export function reminderRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth);
  const getUser = (id: number) => db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow;

  const view = (x: ReminderRow, viewerId: number) => {
    // A yearly event shows its next date, and stays on the day itself.
    const eventAt = x.yearly ? nextYearly(x.event_at, Date.now() - 24 * 60 * 60_000) : x.event_at;
    const people = db
      .prepare(
        // Guests don't learn about each other across a block, or when one is a teen the other has nothing to do with.
        `SELECT u.* FROM reminder_people p JOIN users u ON u.id = p.user_id
         WHERE p.reminder_id = ?2 AND p.user_id != ?3 AND (u.id = ?1 OR ?1 = ?3 OR (${MAY_COME_ACROSS}
           AND u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)))
         ORDER BY u.first_name`,
      )
      .all(viewerId, x.id, x.owner_id) as unknown as UserRow[];
    return {
      id: x.id,
      kind: x.kind,
      title: x.title,
      category: x.category,
      withWhom: x.with_whom,
      location: x.location,
      message: x.message,
      eventAt,
      remindAt: eventAt - (x.event_at - x.remind_at),
      yearly: !!x.yearly,
      isOwner: x.owner_id === viewerId,
      owner: authorView(getUser(x.owner_id)),
      people: people.map(authorView),
    };
  };

  /** Coming up first, then the past ones, newest first. */
  r.get('/', (req, res) => {
    const rows = db
      .prepare('SELECT r.* FROM reminders r JOIN reminder_people p ON p.reminder_id = r.id WHERE p.user_id = ? ORDER BY r.event_at DESC LIMIT 400')
      .all(me(req)) as unknown as ReminderRow[];
    const all = rows.map((x) => view(x, me(req)));
    const start = Date.now() - 24 * 60 * 60_000;
    res.json({
      upcoming: all.filter((x) => x.eventAt >= start).sort((a, b) => a.eventAt - b.eventAt),
      past: all.filter((x) => x.eventAt < start).slice(0, 50),
    });
  });

  const getRow = (req: Request) => {
    const row = db
      .prepare('SELECT r.* FROM reminders r JOIN reminder_people p ON p.reminder_id = r.id WHERE r.id = ? AND p.user_id = ?')
      .get(Number(req.params.id), me(req)) as unknown as ReminderRow | undefined;
    if (!row) throw new HttpError(404, 'Reminder not found.');
    return row;
  };

  r.get('/:id', (req, res) => res.json({ reminder: view(getRow(req), me(req)) }));

  /** Sets who is in the reminder (the owner always is), and when each is reminded. Returns the newly added people. */
  const setPeople = (id: number, owner: UserRow, people: string[], remindAt: number) => {
    const current = new Set((db.prepare('SELECT user_id FROM reminder_people WHERE reminder_id = ?').all(id) as { user_id: number }[]).map((x) => x.user_id));
    const wanted = new Set([owner.id]);
    for (const snapname of new Set(people)) {
      const user = db.prepare('SELECT * FROM users WHERE snapname = ? AND verified = 1').get(snapname) as UserRow | undefined;
      // Tagging someone reaches them directly, so it follows the messaging rules (blocks, teen safety).
      const allowed = user && messagingBlockReason(db, owner, user) === null;
      // Someone who was in it and may not be reached any more drops out quietly.
      if (user && !allowed && current.has(user.id) && user.id !== owner.id) continue;
      if (!user || !allowed) throw new HttpError(400, `You can’t add @${snapname}.`);
      wanted.add(user.id);
    }
    const nextAt = remindAt > Date.now() ? remindAt : null;
    db.prepare('DELETE FROM reminder_people WHERE reminder_id = ?').run(id);
    for (const userId of wanted) {
      db.prepare('INSERT INTO reminder_people (reminder_id, user_id, next_at) VALUES (?, ?, ?)').run(id, userId, nextAt);
      if (!current.has(userId)) notify(db, userId, owner.id, 'meeting', id);
    }
  };

  const read = (req: Request) => {
    const input = inputSchema.parse(req.body);
    const now = Date.now();
    const yearly = input.kind === 'life_event';
    // Life events come back every year, so a past date (a birthday) is fine and starts from its next return.
    if (!yearly && input.remindAt <= now) throw new HttpError(400, 'Choose a reminder time that hasn’t passed.');
    if (input.eventAt > now + FIVE_YEARS) throw new HttpError(400, 'Choose a date within the next 5 years.');
    const remindAt = yearly ? nextYearly(input.remindAt, now + 1) : input.remindAt;
    return { ...input, yearly, remindAt, eventAt: input.eventAt + (remindAt - input.remindAt) };
  };

  r.post('/', (req, res) => {
    const input = read(req);
    const { n } = db.prepare('SELECT COUNT(*) n FROM reminders WHERE owner_id = ?').get(me(req)) as { n: number };
    if (n >= MAX_REMINDERS) throw new HttpError(400, `You can have up to ${MAX_REMINDERS} reminders. Delete some old ones first.`);
    const id = tx(db, () => {
      const { lastInsertRowid } = db
        .prepare(
          `INSERT INTO reminders (owner_id, kind, title, category, with_whom, location, message, event_at, remind_at, yearly)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(me(req), input.kind, input.title, input.category, input.withWhom, input.location, input.message, input.eventAt, input.remindAt, input.yearly ? 1 : 0);
      setPeople(Number(lastInsertRowid), getUser(me(req)), input.people, input.remindAt);
      return Number(lastInsertRowid);
    });
    const row = db.prepare('SELECT * FROM reminders WHERE id = ?').get(id) as unknown as ReminderRow;
    res.status(201).json({ reminder: view(row, me(req)) });
  });

  r.put('/:id', (req, res) => {
    const row = getRow(req);
    if (row.owner_id !== me(req)) throw new HttpError(403, 'Only the person who made it can change it.');
    const input = read(req);
    if (input.kind !== row.kind) throw new HttpError(400, 'A reminder can’t change its type.');
    tx(db, () => {
      db.prepare(
        'UPDATE reminders SET title = ?, category = ?, with_whom = ?, location = ?, message = ?, event_at = ?, remind_at = ? WHERE id = ?',
      ).run(input.title, input.category, input.withWhom, input.location, input.message, input.eventAt, input.remindAt, row.id);
      setPeople(row.id, getUser(me(req)), input.people, input.remindAt);
    });
    res.json({ reminder: view(getRow(req), me(req)) });
  });

  /** Deletes your reminder for everyone, or takes you out of someone else's. */
  r.delete('/:id', (req, res) => {
    const row = getRow(req);
    tx(db, () => {
      if (row.owner_id === me(req)) {
        db.prepare('DELETE FROM reminders WHERE id = ?').run(row.id);
        db.prepare("DELETE FROM notifications WHERE type IN ('meeting', 'reminder') AND entity_id = ?").run(row.id);
      } else {
        db.prepare('DELETE FROM reminder_people WHERE reminder_id = ? AND user_id = ?').run(row.id, me(req));
        db.prepare("DELETE FROM notifications WHERE type IN ('meeting', 'reminder') AND entity_id = ? AND user_id = ?").run(row.id, me(req));
      }
    });
    res.status(204).end();
  });

  return r;
}
