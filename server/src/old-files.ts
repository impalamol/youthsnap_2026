import { rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { DB } from './db.ts';

/** Every column that holds an uploaded file: table, column, and the owner's id column (or a way to reach it). */
export const UPLOAD_COLUMNS = [
  ['users', 'avatar_url', 'id = ?'],
  ['posts', 'media_url', 'author_id = ?'],
  ['post_photos', 'url', 'post_id IN (SELECT id FROM posts WHERE author_id = ?)'],
  ['stories', 'media_url', 'author_id = ?'],
  ['challenges', 'media_url', 'author_id = ?'],
  ['contest_photos', 'url', 'entry_id IN (SELECT id FROM contest_entries WHERE author_id = ?)'],
  ['messages', 'media_url', 'sender_id = ?'],
  ['famebox', 'cutout_url', 'user_id = ?'],
  // Belongs to YouthSnap, so it never goes with an account.
  ['special_days', 'banner_url', 'id < 0 AND id = ?'],
] as const;

const FILE = /^\/uploads\/[A-Za-z0-9_-]+\.[a-z0-9]+$/;
/** An upload that isn't used within this time was given up. Its link has ended by then, so it can't be used any more. */
const UNUSED = "'+3 days'";
/** Removing by an admin moves the file to a safe place right after the row is gone, so a deleted file waits a moment. */
const DELETED = "'+5 minutes'";

/**
 * Notes every uploaded file that loses its place: a deleted post, an unsent photo, a replaced profile picture.
 * Triggers do it, so no way of deleting can be forgotten. removeOldFiles then deletes what nothing uses any more.
 */
export function watchFiles(db: DB) {
  db.exec('CREATE TABLE IF NOT EXISTS old_files (url TEXT PRIMARY KEY, due TEXT NOT NULL) WITHOUT ROWID');
  const note = `INSERT INTO old_files (url, due) SELECT value, datetime('now', ${DELETED})`;
  const upsert = 'ON CONFLICT DO UPDATE SET due = excluded.due';
  for (const [table, column] of UPLOAD_COLUMNS) {
    db.exec(`CREATE INDEX IF NOT EXISTS file_${table} ON ${table}(${column}) WHERE ${column} IS NOT NULL`);
    const add = `BEGIN ${note} FROM (SELECT OLD.${column} value) WHERE value LIKE '/uploads/%' ${upsert}; END`;
    db.exec(`CREATE TRIGGER IF NOT EXISTS file_gone_${table} AFTER DELETE ON ${table} ${add}`);
    db.exec(`CREATE TRIGGER IF NOT EXISTS file_changed_${table} AFTER UPDATE OF ${column} ON ${table} WHEN OLD.${column} IS NOT NEW.${column} ${add}`);
  }
  const covers = `BEGIN ${note} FROM json_each(OLD.cover_urls) WHERE value LIKE '/uploads/%' ${upsert}; END`;
  db.exec(`CREATE TRIGGER IF NOT EXISTS covers_gone AFTER DELETE ON users ${covers}`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS covers_changed AFTER UPDATE OF cover_urls ON users WHEN OLD.cover_urls IS NOT NEW.cover_urls ${covers}`);
}

/** A new upload belongs to nothing yet. */
export const noteUpload = (db: DB, url: string) => db.prepare(`INSERT OR IGNORE INTO old_files (url, due) VALUES (?, datetime('now', ${UNUSED}))`).run(url);

/** Someone else's post can point at the same file. */
export const isUsed = (db: DB, url: string) =>
  UPLOAD_COLUMNS.some(([table, column]) => db.prepare(`SELECT 1 FROM ${table} WHERE ${column} = ? LIMIT 1`).get(url)) ||
  !!db.prepare("SELECT 1 FROM users, json_each(users.cover_urls) c WHERE users.cover_urls != '[]' AND c.value = ? LIMIT 1").get(url);

/** Deletes the files that are due and that nothing uses. */
export async function removeOldFiles(db: DB, uploadDir: string) {
  const due = db.prepare("SELECT url FROM old_files WHERE due <= datetime('now') LIMIT 500").all() as { url: string }[];
  for (const { url } of due) {
    if (FILE.test(url) && !isUsed(db, url)) await rm(join(uploadDir, basename(url)), { force: true });
    db.prepare('DELETE FROM old_files WHERE url = ?').run(url);
  }
}
