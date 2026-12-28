import { INDIA_MS, sqlTime } from './awards.ts';
import { tx, type DB } from './db.ts';
import { adultBornBy } from './lib.ts';

export type ContestKind = 'nation' | 'world';
export const CONTEST_KINDS = ['nation', 'world'] as const;
export const CATEGORIES = ['miss', 'mr'] as const;
export type Category = (typeof CATEGORIES)[number];

const DAY_MS = 24 * 60 * 60_000;
const WEEK_MS = 7 * DAY_MS;
/** Months (0 = January) whose first Monday starts a contest. Document: Nation every 6 months, World every year, one week each. */
const MONTHS: Record<ContestKind, number[]> = { nation: [0, 6], world: [9] };
/** How many of the most followed women and men are chosen. */
const NOMINEES = 10;
/** Photos somebody can add for the task. */
export const MAX_PHOTOS = 5;

/** Used in turn, unless the YouthSnap team starts a contest with a task of its own. */
const TASKS: Record<ContestKind, string[]> = {
  nation: [
    'Wear the traditional dress of your state.',
    'Show the talent you are most proud of.',
    'Help someone in your neighbourhood today.',
    'Take us to a place in your state that everyone should see.',
  ],
  world: ['Show your culture to the world.', 'Do one thing that is good for the planet.', 'Show what you would teach the world.'],
};

const firstMonday = (year: number, month: number) => {
  const weekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return Date.UTC(year, month, 1 + ((8 - weekday) % 7)) - INDIA_MS;
};
const startsAround = (kind: ContestKind, now: number) => {
  const year = new Date(now + INDIA_MS).getUTCFullYear();
  return [year - 1, year, year + 1].flatMap((y) => MONTHS[kind].map((m) => firstMonday(y, m)));
};
export const nextStart = (kind: ContestKind, now = Date.now()) => startsAround(kind, now).find((s) => s > now)!;

export const liveContest = (db: DB, kind: ContestKind) => db.prepare('SELECT id FROM contests WHERE kind = ? AND closed = 0').get(kind) as { id: number } | undefined;

/** Whose entry may be shown. For contest_entries `e` joined to users `u`. */
export const ENTRY_SHOWN = `e.declined = 0 AND u.is_private = 0 AND (u.suspended_until IS NULL OR u.suspended_until <= datetime('now'))`;

export interface Extras {
  task?: string;
  prize?: string;
  sponsor?: string;
}

/**
 * Fills the contest up to the 10 most followed women (Miss) and men (Mr.). Only public accounts of adults, nobody
 * with an open report against them, and nobody who said no or was removed. They are told, and can step out.
 */
export function chooseNominees(db: DB, contestId: number) {
  for (const [category, gender] of [['miss', 'female'], ['mr', 'male']] as const) {
    const { n } = db
      .prepare(`SELECT COUNT(*) n FROM contest_entries e JOIN users u ON u.id = e.author_id WHERE e.contest_id = ? AND e.category = ? AND ${ENTRY_SHOWN}`)
      .get(contestId, category) as { n: number };
    if (n >= NOMINEES) continue;
    const people = db
      .prepare(
        `SELECT u.id FROM (SELECT followee_id, COUNT(*) followers FROM follows GROUP BY followee_id) f JOIN users u ON u.id = f.followee_id
         WHERE u.gender = ?1 AND u.verified = 1 AND u.is_private = 0 AND u.dob <= ${adultBornBy()}
           AND (u.suspended_until IS NULL OR u.suspended_until <= datetime('now'))
           AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.target_type = 'user' AND r.target_id = u.id AND r.status = 'open' AND r.gone = 0)
           AND u.id NOT IN (SELECT author_id FROM contest_entries WHERE contest_id = ?2)
           AND NOT EXISTS (SELECT 1 FROM moderation_log m WHERE m.target_type = 'contest_entry' AND m.action != 'dismiss' AND m.author_id = u.id
             AND m.created_at >= (SELECT starts_at FROM contests WHERE id = ?2))
         ORDER BY f.followers DESC, u.id LIMIT ?3`,
      )
      .all(gender, contestId, NOMINEES - n) as { id: number }[];
    for (const { id } of people) {
      db.prepare('INSERT INTO contest_entries (contest_id, author_id, category) VALUES (?, ?, ?)').run(contestId, id, category);
      db.prepare("INSERT INTO notifications (user_id, actor_id, type, entity_id) VALUES (?1, ?1, 'contest_nominated', ?2)").run(id, contestId);
    }
  }
}

/** Opens a contest, chooses who is in it and tells everyone. */
export function startContest(db: DB, kind: ContestKind, start: number, end: number, { task, prize, sponsor }: Extras = {}) {
  return tx(db, () => {
    const { n } = db.prepare('SELECT COUNT(*) n FROM contests WHERE kind = ?').get(kind) as { n: number };
    const id = Number(
      db
        .prepare('INSERT INTO contests (kind, task, starts_at, ends_at, prize, sponsor) VALUES (?, ?, ?, ?, ?, ?)')
        .run(kind, task ?? TASKS[kind][n % TASKS[kind].length], sqlTime(start), sqlTime(end), prize ?? null, sponsor ?? null).lastInsertRowid,
    );
    db.prepare('INSERT INTO notifications (user_id, actor_id, type, entity_id) SELECT id, id, ?, ? FROM users WHERE verified = 1').run(`contest_${kind}`, id);
    chooseNominees(db, id);
    return id;
  });
}

/** Starts what is due and crowns the winners of what is over. Safe to run as often as you like. */
export function runContests(db: DB, now = Date.now()) {
  const over = db.prepare('SELECT id FROM contests WHERE closed = 0 AND ends_at <= ?').all(sqlTime(now)) as { id: number }[];
  for (const { id } of over) {
    tx(db, () => {
      // Accounts that were suspended don't decide who wins.
      db.prepare("DELETE FROM contest_votes WHERE contest_id = ? AND voter_id IN (SELECT id FROM users WHERE suspended_until > datetime('now'))").run(id);
      for (const category of CATEGORIES) {
        // The most votes win; with the same number, whoever was followed more when it began.
        const winner = db
          .prepare(
            `SELECT e.id, e.author_id FROM contest_entries e JOIN users u ON u.id = e.author_id JOIN contest_votes v ON v.entry_id = e.id
             WHERE e.contest_id = ? AND e.category = ? AND ${ENTRY_SHOWN} GROUP BY e.id ORDER BY COUNT(*) DESC, e.id LIMIT 1`,
          )
          .get(id, category) as { id: number; author_id: number } | undefined;
        if (!winner) continue;
        db.prepare('UPDATE contest_entries SET won = 1 WHERE id = ?').run(winner.id);
        db.prepare("INSERT INTO notifications (user_id, actor_id, type, entity_id) VALUES (?1, ?1, 'contest_won', ?2)").run(winner.author_id, id);
      }
      db.prepare('UPDATE contests SET closed = 1 WHERE id = ?').run(id);
    });
  }
  // Somebody may have stepped out.
  for (const { id } of db.prepare('SELECT id FROM contests WHERE closed = 0').all() as { id: number }[]) tx(db, () => chooseNominees(db, id));
  for (const kind of CONTEST_KINDS) {
    const start = startsAround(kind, now).findLast((s) => s <= now)!;
    if (now >= start + WEEK_MS || liveContest(db, kind)) continue;
    if (!db.prepare('SELECT 1 FROM contests WHERE kind = ? AND starts_at >= ?').get(kind, sqlTime(start))) startContest(db, kind, start, start + WEEK_MS);
  }
}
