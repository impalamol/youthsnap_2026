import { Router, type Request } from 'express';
import { z } from 'zod';
import { CATEGORIES, CONTEST_KINDS, ENTRY_SHOWN, MAX_PHOTOS, chooseNominees, nextStart, type Category, type ContestKind } from '../contests.ts';
import { tx, type DB } from '../db.ts';
import { HttpError, UPLOAD_PATH, me, requireAuth } from '../lib.ts';
import { CAN_SEE_POST, authorView, type UserRow } from '../views.ts';

interface ContestRow {
  id: number;
  kind: ContestKind;
  task: string;
  starts_at: string;
  ends_at: string;
  closed: number;
  live: number;
  prize: string | null;
  sponsor: string | null;
}
interface EntryRow {
  id: number;
  author_id: number;
  category: Category;
  won: number;
}

const CONTEST = "SELECT *, closed = 0 AND ends_at > datetime('now') live FROM contests";
const NOT_BLOCKED = 'u.id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1)';
const iso = (time: string) => `${time.replace(' ', 'T')}Z`;
/** Photos shown of one person: the profile picture, what they added for the task, then their best posts. */
const SHOWN_PHOTOS = 8;

/** Miss / Mr. Nation and Miss / Mr. World. The most followed people are in it, everyone votes. */
export function contestRoutes(db: DB, beta = false): Router {
  const r = Router();
  r.use(requireAuth);

  const find = (req: Request) => {
    const row = db.prepare(`${CONTEST} WHERE id = ?`).get(Number(req.params.id)) as ContestRow | undefined;
    if (!row) throw new HttpError(404, 'Contest not found.');
    return row;
  };
  const findLive = (req: Request) => {
    const row = find(req);
    if (!row.live) throw new HttpError(400, 'This contest is over.');
    return row;
  };
  const myEntry = (req: Request, contestId: number) =>
    db.prepare('SELECT * FROM contest_entries WHERE contest_id = ? AND author_id = ? AND declined = 0').get(contestId, me(req)) as EntryRow | undefined;
  const photosOf = (entryId: number) => db.prepare('SELECT id, url FROM contest_photos WHERE entry_id = ? ORDER BY id').all(entryId) as { id: number; url: string }[];
  /** Everything there is to see of a person in the contest. */
  const gallery = (viewer: number, entryId: number, u: UserRow) => {
    const best = db
      .prepare(
        `SELECT (SELECT url FROM post_photos WHERE post_id = p.id ORDER BY position LIMIT 1) url FROM posts p
         WHERE p.author_id = ?2 AND p.kind = 'photo' AND ${CAN_SEE_POST}
         ORDER BY (SELECT COUNT(*) FROM post_reactions r WHERE r.post_id = p.id AND r.value = 1) DESC, p.id DESC LIMIT ${SHOWN_PHOTOS}`,
      )
      .all(viewer, u.id) as { url: string | null }[];
    const urls = [u.avatar_url, ...photosOf(entryId).map((p) => p.url), ...best.map((b) => b.url)].filter((url): url is string => !!url);
    return [...new Set(urls)].slice(0, SHOWN_PHOTOS);
  };

  const winners = (viewer: number, contestId: number) =>
    (
      db
        .prepare(
          `SELECT u.*, e.id entry_id, e.category
           FROM contest_entries e JOIN users u ON u.id = e.author_id WHERE e.contest_id = ?2 AND e.won = 1 AND ${NOT_BLOCKED} ORDER BY e.category`,
        )
        .all(viewer, contestId) as unknown as (UserRow & { category: Category; entry_id: number })[]
    ).map((w) => ({ category: w.category, photoUrl: gallery(viewer, w.entry_id, w)[0] ?? null, user: authorView(w) }));

  const view = (req: Request, c: ContestRow) => ({
    id: c.id,
    kind: c.kind,
    task: c.task,
    startsAt: iso(c.starts_at),
    endsAt: iso(c.ends_at),
    live: !!c.live,
    // No prizes during the first test.
    prizesOff: beta,
    prize: beta ? null : c.prize,
    sponsor: beta ? null : c.sponsor,
    maxPhotos: MAX_PHOTOS,
    winners: c.closed ? winners(me(req), c.id) : [],
  });

  r.get('/', (req, res) => {
    const live = db.prepare(`${CONTEST} WHERE closed = 0 AND ends_at > datetime('now') ORDER BY id DESC`).all() as unknown as ContestRow[];
    const past = db.prepare(`${CONTEST} WHERE closed = 1 ORDER BY ends_at DESC, id DESC LIMIT 10`).all() as unknown as ContestRow[];
    res.json({
      live: live.map((c) => view(req, c)),
      next: CONTEST_KINDS.map((kind) => ({ kind, startsAt: new Date(nextStart(kind)).toISOString() })),
      past: past.map((c) => view(req, c)),
    });
  });

  r.get('/:id', (req, res) => {
    const contest = find(req);
    const mine = myEntry(req, contest.id);
    const votes = db.prepare('SELECT category, entry_id FROM contest_votes WHERE contest_id = ? AND voter_id = ?').all(contest.id, me(req)) as { category: Category; entry_id: number }[];
    res.json({
      contest: view(req, contest),
      myEntry: mine ? { id: mine.id, category: mine.category, photos: photosOf(mine.id) } : null,
      myVotes: Object.fromEntries(votes.map((v) => [v.category, v.entry_id])),
    });
  });

  /**
   * People to vote for. While the contest runs, everyone gets a different order and no numbers, so nobody wins by being
   * shown first. Afterwards the best come first, with their votes.
   */
  r.get('/:id/entries', (req, res) => {
    const contest = find(req);
    const { category } = z.object({ category: z.enum(CATEGORIES) }).parse(req.query);
    const order = contest.closed ? 'e.won DESC, votes DESC, e.id' : '(e.id * 7919 + ?1 * 104729) % 1000003, e.id';
    const rows = db
      .prepare(
        `SELECT u.*, e.id entry_id, e.won, (SELECT COUNT(*) FROM contest_votes v WHERE v.entry_id = e.id) votes
         FROM contest_entries e JOIN users u ON u.id = e.author_id
         WHERE e.contest_id = ?2 AND e.category = ?3 AND ${ENTRY_SHOWN} AND ${NOT_BLOCKED} ORDER BY ${order}`,
      )
      .all(me(req), contest.id, category) as unknown as (UserRow & { entry_id: number; won: number; votes: number })[];
    res.json({
      entries: rows.map((e) => ({ id: e.entry_id, user: authorView(e), won: !!e.won, votes: contest.closed ? e.votes : null, photos: gallery(me(req), e.entry_id, e) })),
    });
  });

  const entered = (req: Request) => {
    const contest = findLive(req);
    const entry = myEntry(req, contest.id);
    if (!entry) throw new HttpError(400, 'You are not in this contest.');
    return { contest, entry };
  };

  /** People are chosen without asking, so they can always step out. The next most followed person takes the place. */
  r.post('/:id/decline', (req, res) => {
    const { contest, entry } = entered(req);
    tx(db, () => {
      db.prepare('UPDATE contest_entries SET declined = 1 WHERE id = ?').run(entry.id);
      db.prepare('DELETE FROM contest_votes WHERE entry_id = ?').run(entry.id);
      db.prepare('DELETE FROM contest_photos WHERE entry_id = ?').run(entry.id);
      chooseNominees(db, contest.id);
    });
    res.json({ ok: true });
  });

  r.post('/:id/photos', (req, res) => {
    const { url } = z.object({ url: z.string().max(500).regex(UPLOAD_PATH, 'Attach the photo again.').regex(/\.(jpe?g|png|webp|gif|heic)$/i, 'Choose a photo.') }).parse(req.body);
    const { entry } = entered(req);
    if (photosOf(entry.id).length >= MAX_PHOTOS) throw new HttpError(400, `You can add ${MAX_PHOTOS} photos.`);
    db.prepare('INSERT INTO contest_photos (entry_id, url) VALUES (?, ?)').run(entry.id, url);
    res.status(201).json({ photos: photosOf(entry.id) });
  });

  r.delete('/:id/photos/:photoId', (req, res) => {
    const { entry } = entered(req);
    db.prepare('DELETE FROM contest_photos WHERE id = ? AND entry_id = ?').run(Number(req.params.photoId), entry.id);
    res.json({ photos: photosOf(entry.id) });
  });

  /** One vote for Miss and one for Mr. It can be moved to someone else until the end. */
  r.post('/:id/vote', (req, res) => {
    const { entryId } = z.object({ entryId: z.number().int() }).parse(req.body);
    const contest = findLive(req);
    const entry = db
      .prepare(`SELECT e.* FROM contest_entries e JOIN users u ON u.id = e.author_id WHERE e.id = ?2 AND e.contest_id = ?3 AND ${ENTRY_SHOWN} AND ${NOT_BLOCKED}`)
      .get(me(req), entryId, contest.id) as EntryRow | undefined;
    if (!entry) throw new HttpError(404, 'This entry is no longer there.');
    if (entry.author_id === me(req)) throw new HttpError(400, "You can't vote for yourself.");
    db.prepare(
      `INSERT INTO contest_votes (contest_id, category, voter_id, entry_id) VALUES (?, ?, ?, ?)
       ON CONFLICT (contest_id, category, voter_id) DO UPDATE SET entry_id = excluded.entry_id`,
    ).run(contest.id, entry.category, me(req), entry.id);
    res.json({ ok: true });
  });

  return r;
}
