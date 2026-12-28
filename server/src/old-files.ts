import { rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import type { DB } from './db.ts';
import { HttpError, UPLOAD_PATH } from './lib.ts';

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
  // Files from before this table have no owner here and are left alone.
  db.exec('CREATE TABLE IF NOT EXISTS upload_owners (url TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE) WITHOUT ROWID');
  db.exec('CREATE INDEX IF NOT EXISTS upload_owners_user ON upload_owners(user_id)');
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
export function noteUpload(db: DB, url: string, userId: number) {
  db.prepare(`INSERT OR IGNORE INTO old_files (url, due) VALUES (?, datetime('now', ${UNUSED}))`).run(url);
  db.prepare('INSERT OR IGNORE INTO upload_owners (url, user_id) VALUES (?, ?)').run(url, userId);
}

const filesIn = (value: unknown): string[] =>
  typeof value === 'string' ? (UPLOAD_PATH.test(value) ? [value] : []) : value && typeof value === 'object' ? Object.values(value).flatMap(filesIn) : [];

/**
 * Being shown a photo doesn't make it yours: nobody can put somebody else's file into their own post or message, where
 * it would stay after the owner deletes it. Admins change banners that another admin uploaded.
 */
export function ownFilesOnly(db: DB) {
  const foreign = db.prepare('SELECT 1 FROM upload_owners WHERE url = ?1 AND user_id != ?2 AND NOT EXISTS (SELECT 1 FROM users WHERE id = ?2 AND is_admin = 1)');
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.userId && filesIn(req.body).some((url) => foreign.get(url, req.userId!))) throw new HttpError(403, 'You can only use photos and videos you uploaded yourself.');
    next();
  };
}

/** Someone else's post can point at the same file. */
export const isUsed = (db: DB, url: string) =>
  UPLOAD_COLUMNS.some(([table, column]) => db.prepare(`SELECT 1 FROM ${table} WHERE ${column} = ? LIMIT 1`).get(url)) ||
  !!db.prepare("SELECT 1 FROM users, json_each(users.cover_urls) c WHERE users.cover_urls != '[]' AND c.value = ? LIMIT 1").get(url);

/** Deletes the files that are due and that nothing uses. */
export async function removeOldFiles(db: DB, uploadDir: string) {
  const due = db.prepare("SELECT url FROM old_files WHERE due <= datetime('now') LIMIT 500").all() as { url: string }[];
  for (const { url } of due) {
    if (FILE.test(url) && !isUsed(db, url)) {
      await rm(join(uploadDir, basename(url)), { force: true });
      db.prepare('DELETE FROM upload_owners WHERE url = ?').run(url);
    }
    db.prepare('DELETE FROM old_files WHERE url = ?').run(url);
  }
}
