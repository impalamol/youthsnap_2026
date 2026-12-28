import { Router, type Request } from 'express';
import { z } from 'zod';
import { tx, type DB } from '../db.ts';
import { HttpError, me, requireAuth } from '../lib.ts';
import { canTag } from '../tags.ts';
import { authorView, type UserRow } from '../views.ts';

const MAX_GROUPS = 20;
const MAX_MEMBERS = 50;

const groupSchema = z.object({
  name: z.string().trim().min(1, 'Give the group a name.').max(30),
  members: z.array(z.string().max(30)).max(MAX_MEMBERS, `A group can have up to ${MAX_MEMBERS} people.`),
});

/** People the viewer can tag, and their saved tag groups. */
export function tagRoutes(db: DB) {
  const r = Router();
  r.use(requireAuth);
  const getMe = (req: Request) => db.prepare('SELECT * FROM users WHERE id = ?').get(me(req)) as unknown as UserRow;

  /** ?q= searches everyone; without it, people the viewer follows or is followed by. */
  r.get('/people', (req, res) => {
    const self = getMe(req);
    const q = String(req.query.q ?? '').trim().slice(0, 50);
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const rows = db
      .prepare(
        `SELECT u.* FROM users u
         WHERE u.id != ?1 AND u.verified = 1
           AND (?2 != '%%' OR u.id IN (SELECT followee_id FROM follows WHERE follower_id = ?1 UNION SELECT follower_id FROM follows WHERE followee_id = ?1))
           AND (u.snapname LIKE ?2 ESCAPE '\\' OR u.first_name || ' ' || u.last_name LIKE ?2 ESCAPE '\\'
             OR u.nickname LIKE ?2 ESCAPE '\\' OR u.native_name LIKE ?2 ESCAPE '\\')
         ORDER BY u.id IN (SELECT followee_id FROM follows WHERE follower_id = ?1) DESC, u.first_name LIMIT 200`,
      )
      .all(self.id, like) as unknown as UserRow[];
    res.json({ users: rows.filter((u) => canTag(db, self, u)).slice(0, 50).map(authorView) });
  });

  const groupView = (self: UserRow, g: { id: number; name: string }) => {
    const members = db
      .prepare('SELECT u.* FROM tag_group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY u.first_name, u.id')
      .all(g.id) as unknown as UserRow[];
    // Someone who can't be tagged any more (block, changed permission) is left out until they can be again.
    return { id: g.id, name: g.name, members: members.filter((u) => canTag(db, self, u)).map(authorView) };
  };

  r.get('/groups', (req, res) => {
    const self = getMe(req);
    const groups = db.prepare('SELECT id, name FROM tag_groups WHERE owner_id = ? ORDER BY name, id').all(self.id) as { id: number; name: string }[];
    res.json({ groups: groups.map((g) => groupView(self, g)) });
  });

  const setMembers = (self: UserRow, groupId: number, members: string[]) => {
    db.prepare('DELETE FROM tag_group_members WHERE group_id = ?').run(groupId);
    for (const snapname of new Set(members)) {
      const user = db.prepare('SELECT * FROM users WHERE snapname = ?').get(snapname) as UserRow | undefined;
      if (!user || !canTag(db, self, user)) throw new HttpError(400, `@${snapname} can’t be tagged.`);
      db.prepare('INSERT INTO tag_group_members (group_id, user_id) VALUES (?, ?)').run(groupId, user.id);
    }
  };

  r.post('/groups', (req, res) => {
    const self = getMe(req);
    const input = groupSchema.parse(req.body);
    const { n } = db.prepare('SELECT COUNT(*) n FROM tag_groups WHERE owner_id = ?').get(self.id) as { n: number };
    if (n >= MAX_GROUPS) throw new HttpError(400, `You can have up to ${MAX_GROUPS} groups.`);
    const id = tx(db, () => {
      const groupId = Number(db.prepare('INSERT INTO tag_groups (owner_id, name) VALUES (?, ?)').run(self.id, input.name).lastInsertRowid);
      setMembers(self, groupId, input.members);
      return groupId;
    });
    res.status(201).json({ group: groupView(self, { id, name: input.name }) });
  });

  const ownGroup = (req: Request) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 FROM tag_groups WHERE id = ? AND owner_id = ?').get(id, me(req))) throw new HttpError(404, 'Group not found.');
    return id;
  };

  r.put('/groups/:id', (req, res) => {
    const id = ownGroup(req);
    const self = getMe(req);
    const input = groupSchema.parse(req.body);
    tx(db, () => {
      db.prepare('UPDATE tag_groups SET name = ? WHERE id = ?').run(input.name, id);
      setMembers(self, id, input.members);
    });
    res.json({ group: groupView(self, { id, name: input.name }) });
  });

  r.delete('/groups/:id', (req, res) => {
    db.prepare('DELETE FROM tag_groups WHERE id = ?').run(ownGroup(req));
    res.status(204).end();
  });

  return r;
}
