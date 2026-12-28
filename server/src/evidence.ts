import { copyFileSync, existsSync, linkSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { DB } from './db.ts';

/** How to find what was reported: its table, its author, its text and its files. */
export const TARGETS = {
  post: { table: 'posts', author: 'author_id', text: "TRIM(COALESCE(x.title, '') || ' ' || x.body)", files: 'SELECT url FROM post_photos WHERE post_id = ?1 UNION SELECT media_url FROM posts WHERE id = ?1' },
  comment: { table: 'comments', author: 'author_id', text: 'x.body', files: null },
  discussion: { table: 'discussions', author: 'author_id', text: "x.topic || ' ' || x.description", files: null },
  discussion_reply: { table: 'discussion_replies', author: 'author_id', text: 'x.body', files: null },
  story: { table: 'stories', author: 'author_id', text: "TRIM(x.caption || ' ' || COALESCE((SELECT group_concat(json_extract(value, '$.text'), ' ') FROM json_each(x.overlays)), ''))", files: 'SELECT media_url FROM stories WHERE id = ?1' },
  challenge: { table: 'challenges', author: 'author_id', text: "x.title || ' ' || x.description", files: 'SELECT media_url FROM challenges WHERE id = ?1' },
  contest_entry: { table: 'contest_entries', author: 'author_id', text: "'Miss / Mr. contest entry'", files: `SELECT url FROM contest_photos WHERE entry_id = ?1 UNION SELECT u.avatar_url FROM contest_entries e JOIN users u ON u.id = e.author_id WHERE e.id = ?1
      UNION SELECT * FROM (SELECT (SELECT url FROM post_photos WHERE post_id = p.id ORDER BY position LIMIT 1) FROM posts p
        WHERE p.author_id = (SELECT author_id FROM contest_entries WHERE id = ?1) AND p.kind = 'photo' AND p.archived_at IS NULL
        ORDER BY (SELECT COUNT(*) FROM post_reactions r WHERE r.post_id = p.id AND r.value = 1) DESC, p.id DESC LIMIT 8)` },
  story_reply: { table: 'story_comments', author: 'author_id', text: 'x.body', files: null },
  message: { table: 'messages', author: 'sender_id', text: 'x.body', files: 'SELECT media_url FROM messages WHERE id = ?1' },
  user: { table: 'users', author: 'id', text: "COALESCE(x.bio, '')", files: 'SELECT avatar_url FROM users WHERE id = ?1 UNION SELECT c.value FROM users, json_each(users.cover_urls) c WHERE users.id = ?1' },
} as const;
export type TargetType = keyof typeof TARGETS;
export const TARGET_TYPES = Object.keys(TARGETS) as [TargetType, ...TargetType[]];

export interface Evidence {
  text: string;
  files: string[];
  /** Name and SnapName at that moment, in case the account is gone later. */
  name: string;
}

export const evidenceDir = (uploadDir: string) => `${uploadDir}-evidence`;

export const filesOf = (db: DB, type: TargetType, id: number) => {
  const { files } = TARGETS[type];
  return files ? (db.prepare(files).all(id) as Record<string, string | null>[]).map((x) => Object.values(x)[0]).filter((x): x is string => !!x) : [];
};

/** Keeps what was reported as it is now: the author can change it, delete it or take it back a minute later. */
export function takeEvidence(db: DB, uploadDir: string, type: TargetType, id: number): { authorId: number; evidence: Evidence } | null {
  const { table, author, text } = TARGETS[type];
  const row = db.prepare(`SELECT ${text} body, u.id author_id, u.first_name || ' ' || u.last_name || ' (@' || u.snapname || ')' name FROM ${table} x JOIN users u ON u.id = x.${author} WHERE x.id = ?`).get(id) as
    | { body: string; author_id: number; name: string }
    | undefined;
  if (!row) return null;
  const files = filesOf(db, type, id).map((url) => {
    if (!url.startsWith('/uploads/')) return url;
    const [from, to] = [join(uploadDir, basename(url)), join(evidenceDir(uploadDir), basename(url))];
    if (existsSync(from) && !existsSync(to)) {
      mkdirSync(evidenceDir(uploadDir), { recursive: true });
      try {
        linkSync(from, to); // the same bytes under a second name, so it takes no space
      } catch {
        copyFileSync(from, to);
      }
    }
    return `/evidence/${basename(url)}`;
  });
  return { authorId: row.author_id, evidence: { text: row.body, files, name: row.name } };
}

/**
 * A number can be given again to something new once the last row of a table is deleted. So a report lets go of what was
 * deleted: `gone` is set, and it never points at somebody else's post. The evidence stays.
 */
export function watchReported(db: DB) {
  for (const type of TARGET_TYPES) {
    db.exec(`CREATE TRIGGER IF NOT EXISTS reported_gone_${type} AFTER DELETE ON ${TARGETS[type].table} BEGIN
      UPDATE reports SET gone = (SELECT MAX(id) FROM reports) WHERE target_type = '${type}' AND target_id = OLD.id AND gone = 0; END`);
  }
  db.exec('CREATE TRIGGER IF NOT EXISTS reported_author_gone AFTER DELETE ON users BEGIN UPDATE reports SET author_id = NULL WHERE author_id = OLD.id; END');
  // Reports from before evidence was kept: find the author, but only if what is there now is older than the report.
  for (const type of TARGET_TYPES) {
    const { table, author } = TARGETS[type];
    if (!(db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === 'created_at')) continue;
    db.exec(`UPDATE reports SET author_id = (SELECT x.${author} FROM ${table} x WHERE x.id = reports.target_id AND x.created_at <= reports.created_at)
      WHERE target_type = '${type}' AND evidence IS NULL AND author_id IS NULL AND gone = 0`);
  }
  db.exec('UPDATE reports SET gone = id WHERE evidence IS NULL AND author_id IS NULL AND gone = 0');
}
